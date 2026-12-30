import fs from 'node:fs'
import { protocol } from './workload.js'
import { median } from './engine.js'

const dir = new URL('../runs/research/', import.meta.url)
fs.mkdirSync(dir, { recursive: true })
const valid = (id) =>
  typeof id === 'string' && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)
function url(id) {
  if (!valid(id)) throw Error('无效的研究编号')
  return new URL(id + '.json', dir)
}
export function saveResearch(d) {
  if (d.protocol !== protocol || d.training.length !== 100 || d.tests.length !== 40)
    throw Error('未完成的实验')
  const f = url(d.uuid),
    tmp = new URL(f.href + '.tmp')
  fs.writeFileSync(tmp, JSON.stringify(d))
  fs.renameSync(tmp, f)
}
export function readResearch(id) {
  const d = JSON.parse(fs.readFileSync(url(id)))
  if (d.protocol !== protocol || d.uuid !== id) throw Error('实验协议不匹配')
  return d
}
export function researchList() {
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json') && valid(f.slice(0, -5)))
    .map((f) => ({ id: f.slice(0, -5), mtime: fs.statSync(new URL(f, dir)).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime)
    .map((t) => t.id)
}
const pct = (x) => x.toFixed(2) + '%'
const method = `每轮在双十一和 618 的 100 项合成查询上重新学习。每项先用原始相关子查询逐行核对，再交替测量 3 轮。递归最小二乘利用相对固定预聚合的耗时对数比更新 13 个排序权重。初始权重只看 PostgreSQL 计划代价。

训练到 0、25、50、75、100 项时各保留一个快照。所有快照先在双十二的同一批 40 项任务上各选一个方案。全部选择锁定后才执行测试，每项轮换顺序测量 7 轮。相同 SQL 共用样本。每个阶段的总耗时是 40 项耗时中位数之和，不含训练、计划生成和原始结果核对。正降幅表示更快，负降幅表示更慢。

测试活动和移动端、复购组合条件没有参与训练。两个集合共用合成表、指标和五类查询结构。重复实验用于检查波动，只覆盖这 40 个测试任务。结果不能外推到未知业务库。没有模型调用或大模型权重更新。`
export function researchReport(d) {
  return `# QueryLab 3.0 · 查询排序学习

${d.engine} · ${d.date} · ${d.uuid}

## 分阶段评测

| 已学任务 | 总耗时 ms | 相对初始降幅 | 相对固定预聚合降幅 | 快于初始超过 5% | 慢于初始超过 5% | SQL 相同 |
|---:|---:|---:|---:|---:|---:|---:|
${d.summary.map((s) => '| ' + [s.count, s.total, pct(s.gain), pct(s.vsFixed), s.wins, s.losses, s.same].join(' | ') + ' |').join('\n')}

训练用时 ${d.trainMs} ms，实验总用时 ${d.elapsed} ms。

## 仅根据训练记录生成的模型提示

${d.prompt || '暂无足够样本。'}

## 任务明细

| 编号 | 条件 | 商品数 | 初始选择 | 毫秒 | 学习后选择 | 毫秒 | 耗时降幅 |
|---|---|---:|---|---:|---|---:|---:|
${d.tests
  .map((t) => {
    const a = t.stages[0],
      b = t.stages.at(-1)
    return (
      '| ' +
      [t.id, t.family, t.width, a.key, a.ms, b.key, b.ms, pct(100 * (1 - b.ms / a.ms))].join(
        ' | ',
      ) +
      ' |'
    )
  })
  .join('\n')}

## 评测方法

${method}
`
}
export function repeatReport(group) {
  if (
    group.length !== 5 ||
    new Set(group.map((t) => t.uuid)).size !== 5 ||
    group.some(
      (d) =>
        d.protocol !== protocol ||
        d.engine !== group[0].engine ||
        d.tests.length !== 40 ||
        d.training.length !== 100,
    )
  )
    throw Error('五轮协议不匹配')
  const final = group.map((t) => t.summary.at(-1)),
    gains = final.map((t) => t.gain)
  const gain = median(gains)
  return `# QueryLab 3.0 · 五轮学习对照

**训练 100 项后，40 项留出查询的总耗时相对初始排序的降幅中位数为 ${pct(gain)}。** 五轮中有 ${gains.filter((n) => n > 0).length} 轮总用时缩短。单轮降幅范围为 ${pct(Math.min(...gains))} 到 ${pct(Math.max(...gains))}。

相对固定预聚合的降幅中位数为 ${pct(median(final.map((t) => t.vsFixed)))}。初始排序已经结合了候选生成和执行计划，只有与初始排序的差异能用于判断这次学习的额外价值。五次训练耗时中位数为 ${median(group.map((t) => t.trainMs))} ms，训练开销单独列出。

## 五次独立重训

| 轮次 | 初始 ms | 训练后 ms | 相对初始降幅 | 快超过 5% | 慢超过 5% | SQL 相同 | 训练 ms |
|---:|---:|---:|---:|---:|---:|---:|---:|
${group.map((d, i) => '| ' + [i + 1, d.summary[0].total, final[i].total, pct(final[i].gain), final[i].wins, final[i].losses, final[i].same, d.trainMs].join(' | ') + ' |').join('\n')}

## 学习进度

| 已学任务 | 合计耗时中位数 ms | 相对初始降幅中位数 |
|---:|---:|---:|
${group[0].summary.map((s, i) => '| ' + [s.count, median(group.map((t) => t.summary[i].total)), pct(median(group.map((t) => t.summary[i].gain)))].join(' | ') + ' |').join('\n')}

## 测试协议

${group[0].engine} · ${protocol}。执行 \`npm run research -- --repeat\` 可重复该流程。

${method}

## 实验编号

${group.map((d, i) => i + 1 + '. ' + d.uuid).join('\n')}
`
}
