// Offline, fixed-history replication. No external model access or changes to runs/.
import { run } from '../src/engine.js'
import { trainingRecords, read } from '../src/store.js'
import { connect, campaigns } from '../src/db.js'
import { replayKey } from '../src/evolution.js'
import { pathToFileURL } from 'node:url'

function median(xs) {
  const sorted = [...xs].sort((a, b) => a - b)
  return (sorted[Math.floor((xs.length - 1) / 2)] + sorted[Math.floor(xs.length / 2)]) / 2
}
const pct = (a, i) =>
  median(a.map((r) => 100 * (1 - r.summary[4].total / r.summary[i].total))).toFixed(1) + '%'
const ms = (a, k) => median(a.map((r) => r[k]))
const equal = (a) => a.filter((r) => r.equal).length
const correct = (a) => a.reduce((n, r) => n + r.correct, 0)
export function report(rows) {
  if (
    rows.length !== 18 ||
    rows.some(
      (r) =>
        r.calls || r.summary.length !== 5 || r.summary.some((s) => s.ok !== 3 || !(s.total > 0)),
    )
  )
    throw Error('五组数据缺失或有结果错误，不汇总速度。')
  const groups = campaigns.map((c) => {
    const a = rows.filter((r) => r.id === c.id).sort((x, y) => x.round - y.round)
    if (
      a.length !== 6 ||
      a.some((r, i) => r.round !== i + 1 || r.staticFirst !== (i % 2 === 0) || r.mode !== a[0].mode)
    )
      throw Error('对照轮次不完整或不平衡')
    return { c, a }
  })
  const same = equal(rows)
  const replay = groups.find(({ a }) => a[0].mode === 'replay')
  const compare = replay
    ? replay.c.name +
      '的六次实验均回放同一份历史模型首轮参数，反馈组相对该提案的耗时降幅中位数为 ' +
      pct(replay.a, 2) +
      '。其余活动从本地推荐起步。'
    : '全部活动均从本地推荐起步。'
  return `# QueryLab 2.0 | 三场活动的反馈搜索对照

在三场合成活动中各运行六次。最终策略通过 ${correct(rows)}/162 次逐行逐列检查。留出集耗时相对原始 SQL 的降幅中位数为 **${pct(rows, 0)}**，相对固定预聚合为 **${pct(rows, 1)}**。负值表示耗时增加。

**反馈搜索是否优于静态搜索？** ${same}/18 次在三个留出模板上生成完全相同的 SQL，反馈组对静态组的降幅中位数为 ${pct(rows, 3)}。${same >= 10 ? '本批实验未显示反馈排序带来稳定优势。' : ''}两组搜索用时中位数分别为 ${ms(rows, 'adaptiveMs')} 和 ${ms(rows, 'staticMs')} 毫秒，均不含共享准备及最终评测。

${compare}这批实验没有调用外部模型。回放仅使用方案参数，不采用旧计时作对照。

## 各活动结果

| 活动 | 订单 | 结果一致 | 相对原始 SQL 降幅 | 相对固定预聚合降幅 | 相对静态搜索降幅 | 留出 SQL 相同 |
|---|---:|---:|---:|---:|---:|---:|
${groups.map(({ c, a }) => '| ' + [c.name, c.count, correct(a) + '/54', pct(a, 0), pct(a, 1), pct(a, 3), equal(a) + '/6'].join(' | ') + ' |').join('\n')}

## 每轮留出集计时

单位为毫秒。五组按相同顺序列出，每格为三个模板的耗时中位数之和。首轮列为反馈搜索实际测试的第一个候选。末列仅比较两组最终生成的三个留出查询。

| 活动 | 轮次 | 原始 SQL | 固定预聚合 | 首轮提案 | 静态搜索 | 反馈搜索 | SQL 相同 |
|---|---:|---:|---:|---:|---:|---:|---|
${groups.flatMap(({ c, a }) => a.map((r) => '| ' + [c.name, r.round, ...r.summary.map((s) => s.total.toFixed(3)), r.equal ? '是' : '否'].join(' | ') + ' |')).join('\n')}

## 方法与边界

- 数据库为本地 PGlite。三场活动共享合成商品表和订单表。复用同一批模板会重复测量相同查询，162 次检查覆盖 27 个活动与模板组合。
- 在开始前固定历史记录。仅借鉴其他活动的筛选结果。两组先共同验收固定预聚合，再各自验证四个候选。奇数轮静态组先行，偶数轮反馈组先行。组内逐次交换验证顺序。两组的候选次数相同，实际计算耗时不强制相同。
- 两组冻结后，对 Q07、Q08、Q09 轮换顺序计时九轮。相同 SQL 共用样本。每轮降幅按 1 减去反馈组总耗时与对应对照组总耗时之比计算，汇总取轮次中位数。
- 计时会随本机负载波动。结论限于本机和这组已知合成模板，无法证明对未知业务或生产数据库的收益。实验未训练模型权重。

## 复现

在项目目录执行 \`npm run study${replay ? ' -- <同场模型实验编号>' : ''}\`。不传编号可运行纯本地版本。原始运行记录和密钥不随源码分发。复现实验时历史来源、数据引擎版本和负载的变化均可能影响结果。
`
}

async function main() {
  const replay = process.argv[2] ? read(process.argv[2]) : null
  if (replay) replayKey(replay, replay.campaign.id)
  const records = trainingRecords(),
    rows = []
  const db = await connect('')
  try {
    for (let i = 0; i < 6; i++)
      for (let j = 0; j < campaigns.length; j++) {
        const id = campaigns[(i + j) % campaigns.length].id
        const mode = replay?.campaign.id === id ? 'replay' : 'evolve'
        const d = await run(db, id, {
          records,
          mode,
          staticFirst: i % 2 === 0,
          replay: mode === 'replay' ? replay : null,
        })
        const e = d.evolution
        rows.push({
          id,
          mode,
          round: i + 1,
          staticFirst: e.staticFirst,
          correct: d.results.filter((r) => r.ok).length,
          calls: d.usage.calls,
          summary: e.summary,
          equal: e.held.every((h) => (h.rows[3].sameAs || h.rows[3].label) === h.rows[4].sameAs),
          staticMs: e.static.ms,
          adaptiveMs: e.adaptiveMs,
        })
        console.error('已完成 ' + rows.length + ' / 18')
      }
    console.log(report(rows))
  } finally {
    await db.close()
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
