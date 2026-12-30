import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { cases, campaigns } from './db.js'
import { sum } from './engine.js'
const folder = fileURLToPath(new URL('../runs/', import.meta.url))
fs.mkdirSync(folder, { recursive: true })
export function save(data) {
  const f = path.join(folder, data.uuid + '.json')
  fs.writeFileSync(f + '.tmp', JSON.stringify(data))
  fs.renameSync(f + '.tmp', f)
}
export function read(uuid) {
  if (!/^[0-9a-f-]{36}$/.test(uuid)) throw Error('无效实验编号')
  return JSON.parse(fs.readFileSync(path.join(folder, uuid + '.json')))
}
export function list() {
  return fs
    .readdirSync(folder)
    .filter((s) => s.endsWith('.json'))
    .map((f) => {
      const { uuid, date, campaign, version, title, mode, engine, frozen, round, warning } = read(
        f.slice(0, -5),
      )
      return { uuid, date, campaign, version, title, mode, engine, frozen, round, warning }
    })
    .sort((a, b) => b.date.localeCompare(a.date))
}
export function trainingRecords() {
  return list()
    .filter(
      (t) =>
        !t.frozen &&
        ['local', 'model', 'interactive', 'design', 'evolve', 'adaptive', 'replay'].includes(
          t.mode,
        ),
    )
    .map((t) => {
      const { uuid, campaign, engine, history, evolution } = read(t.uuid)
      // Only the precommitted static arm is independent of past recommendations.
      if (evolution)
        return {
          uuid,
          campaign,
          engine,
          history: [evolution.baseline, ...evolution.static.history],
        }
      return { uuid, campaign, engine, history }
    })
}
function study(e) {
  if (!e) return ''
  return `## 留出集同轮对照

${e.lessonId ? '模型对照使用了实验 ' + e.lessonId + ' 的训练提示。' : ''}

两组共享固定预聚合的验收结果，各有 ${e.budget} 次候选验证。静态搜索预先排定顺序，反馈搜索逐轮更新。静态组用时 ${e.static.ms} ms，反馈组用时 ${e.adaptiveMs} ms，不含共享准备和最终评测。参考其他活动的 ${e.experience.sources.length} 份历史记录。${e.source ? '首轮回放来自 ' + e.source + '，仅取提案参数。' : ''}

| 方案 | 策略 | 通过 | Q07 ms | Q08 ms | Q09 ms | 合计 ms |
|---|---|---:|---:|---:|---:|---:|
${e.summary.map((r) => '| ' + [r.label, r.title, r.ok + '/3', ...r.values.map((x) => x ?? '—'), r.total ?? '—'].join(' | ') + ' |').join('\n')}

${e.held.every((h) => h.rows[3].error == null && h.rows[4].sameAs !== null && (h.rows[3].sameAs || h.rows[3].label) === h.rows[4].sameAs) ? '静态搜索与反馈搜索在三项留出查询上生成相同 SQL，结果持平。' : ''}

各组冻结后轮换执行顺序，9 轮取中位数。相同 SQL 共用样本，错误方案不计总分。此表和前面的双组配对独立计时。首轮提案只代表本次搜索的起点。两组候选预算相同，模型调用量和总用时可能不同。

### 静态组候选

${e.static.history.map((t, i) => '- 第 ' + (i + 1) + ' 轮　' + t.key + ' · ' + (t.accepted ? '采纳' : '拒绝') + ' · ' + t.reason).join('\n')}
`
}
export function markdown(d) {
  function gain(group) {
    return group.length
      ? (100 - (100 * sum(group.map((i) => i.after))) / sum(group.map((i) => i.before))).toFixed(
          1,
        ) + '%'
      : '—'
  }
  const held = d.results.filter((t) => t.set === '留出' && t.ok)
  return `# QueryLab | ${d.campaign.name} · SQL 对照报告

${d.date} · ${d.engine} · ${d.uuid}

- 固定合成数据，活动 ${d.campaign.id}，${d.campaign.count} 笔订单，240 件商品。金额按分计算。
- ${d.frozen ? '冻结复测' : d.evolution ? { adaptive: '模型反馈搜索', evolve: '本地反馈搜索', replay: '历史提案回放' }[d.mode] : d.mode === 'model' ? (d.warning ? '模型与本地规则' : '模型改写') : d.mode === 'interactive' ? '离线交互改写' : d.mode === 'manual' ? '手动验证' : d.mode === 'design' ? '本地组合搜索' : d.memory ? '跨活动经验搜索' : '本地规则'} · V${d.version} ${d.title}。来源实验 ${d.source || d.evolution?.source || '无'}。
- ${d.rule}
- 正确性 ${d.results.filter((t) => t.ok).length}/${cases.length}。留出集通过 ${held.length}/3，通过的用例相对原始查询耗时下降 ${gain(held)}。
- 独立配对测试中，相对固定 LEFT JOIN + COALESCE 预聚合的耗时下降 ${gain(held.map((t) => t.control).filter(Boolean))}。负数表示退步。
- 搜索耗时 ${d.searchMs} ms，${d.interactionMs ? '另计交互等待 ' + d.interactionMs + ' ms，' : ''}实验总耗时 ${d.elapsed} ms。模型请求 ${d.usage.calls} 次，返回的 token 数 ${d.usage.tokens ?? '未知'}，未折算金额。${d.warning}

| 查询 | 分组 | 原始 ms | 策略 ms | 降幅 | 正确性 |
|---|---|---:|---:|---:|---|
${d.results.map((t) => `| ${t.id} ${t.title} | ${t.set} | ${t.before ?? '—'} | ${t.after ?? '—'} | ${t.ok ? gain([t]) : '—'} | ${t.ok ? '一致' : t.reason} |`).join('\n')}

${d.memory ? '## 历史经验\n\n独立来源 ' + d.memory.sources.map((s) => s.name + ' ' + s.uuid).join('、') + '。历史失败规则 ' + (d.memory.failures.map((f) => f.title).join('、') || '无') + '。' + (d.memory.ranked.length ? '优先验证 ' + d.memory.ranked[0].title : '未找到适用经验，回退从头搜索') + '。\n' : ''}
${d.comparison ? '同场对照中，从头搜索尝试 ' + d.comparison.history.length + ' 轮，耗时 ' + d.comparison.searchMs + ' ms，选出「' + d.comparison.title + '」。经验搜索尝试 ' + d.history.length + ' 轮，耗时 ' + d.searchMs + ' ms。两组留出结果均正确的模板为 ' + d.comparison.held.filter((t) => t.ok).length + '/3。相同 SQL 共 ' + d.comparison.held.filter((t) => t.identical).length + ' 项。搜索耗时不含最终评测。\n' : ''}
${study(d.evolution)}
## 迭代记录

${d.history.map((t) => '- ' + (d.evolution ? '[' + t.origin + '] ' : '') + t.title + ' · ' + (t.accepted ? '采纳' : '拒绝') + ' · ' + t.reason + (t.reflection && t.origin !== 'adaptive' ? '\n  - 搜索反馈　' + t.reflection + (t.decision.note || '') : '') + (t.why ? '\n  - 提案依据　' + t.why.replace(/[<>]/g, '') : '') + (t.program ? '\n  - 组合编号　' + t.key : '')).join('\n') || '沿用已冻结策略。'}

逐行逐列比较有序结果。预热后交替运行 9 轮，取客户端耗时中位数，含结果传输。汇总使用各模板中位数之和。策略筛选时计时 5 轮，要求六项结果一致，总耗时降低至少 5%，单项退步不超过 20%。留出模板不参与搜索。重复查看同一留出集不构成新的盲测。结果仅代表该设备及合成工作负载。
`
}
