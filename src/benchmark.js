import { run } from './engine.js'

function middle(values) {
  const sorted = [...values].sort((a, b) => a - b)
  return (sorted[2] + sorted[3]) / 2
}

export function summarize(group) {
  if (group.length !== 6 || new Set(group.map((d) => d.uuid)).size !== 6)
    throw Error('对照需要 6 次独立运行')
  const first = group[0]
  const sources = (d) => JSON.stringify(d.memory.sources.map((t) => t.uuid))
  const rows = group.map((d, i) => {
    const cold = d.comparison
    if (
      !cold ||
      d.campaign.id !== first.campaign.id ||
      d.engine !== first.engine ||
      cold.coldFirst !== (i % 2 === 0) ||
      sources(d) !== sources(first)
    )
      throw Error('同一批对照的实验条件不匹配')
    if (!(cold.searchMs > 0 && d.searchMs > 0)) throw Error('搜索计时无效')
    return {
      uuid: d.uuid,
      coldFirst: cold.coldFirst,
      cold: cold.searchMs,
      warm: d.searchMs,
      coldSteps: cold.history.length,
      warmSteps: d.history.length,
      identical: cold.held.length === 3 && cold.held.every((t) => t.identical),
      correct: cold.held.filter((t) => t.ok).length,
      coldTitle: cold.title,
      warmTitle: d.title,
    }
  })
  const cold = middle(rows.map((r) => r.cold)),
    warm = middle(rows.map((r) => r.warm))
  return {
    rows,
    cold,
    warm,
    gain: 100 * (1 - warm / cold),
    wins: rows.filter((x) => x.warm < x.cold).length,
    identical: rows.filter((x) => x.identical).length,
    correct: rows.reduce((n, r) => n + r.correct, 0),
    uuid: group[0].uuid,
    date: group[5].date,
    campaign: first.campaign,
    engine: first.engine,
  }
}
export async function benchmark(db, id, records, onStep = () => {}) {
  const group = []
  for (let i = 0; i < 6; i++) {
    const step = (text, pct) =>
      onStep(`第 ${i + 1} / 6 次 · ${text}`, Math.round((100 * i + pct) / 6))
    group.push(
      await run(db, id, { records, mode: 'compare', coldFirst: i % 2 === 0, onStep: step }),
    )
  }
  const batch = summarize(group)
  return group.map((d, i) => ({ ...d, batch, round: i + 1 }))
}
export function batchReport(b) {
  const change = b.gain < 0 ? '增加' : '降低'
  return `# QueryLab · ${b.campaign.name}历史经验对照

${b.engine} · ${b.date} · ${b.campaign.count} 笔模拟订单

在同一数据库会话内交替交换执行顺序，比较从头搜索与跨活动经验搜索。两种方法都需在当前活动通过相同的正确性和性能检查。

- 从头搜索耗时中位数 ${b.cold} ms，经验搜索 ${b.warm} ms，${change} ${Math.abs(b.gain).toFixed(1)}%。经验搜索用时更短的轮次为 ${b.wins}/6。
- 两组均通过的留出检查共 ${b.correct}/18 项。每次重复使用相同的 3 个留出模板。两组全部留出 SQL 相同的轮次为 ${b.identical}/6。
- 搜索耗时包含候选生成、检查和计时，不含程序初始化、历史文件加载、最终评测和导出。该数值衡量寻找策略所花的时间。最终 SQL 相同时，两组执行的是同一条查询。

| 轮次 | 先执行 | 从头 ms | 经验 ms | 候选数（从头 / 经验） | 留出一致 | 实验记录 |
|---|---|---:|---:|---|---|---|
${b.rows.map((r, i) => `| ${i + 1} | ${r.coldFirst ? '从头' : '经验'} | ${r.cold} | ${r.warm} | ${r.coldSteps} / ${r.warmSteps} | ${r.correct}/3 | ${r.uuid} |`).join('\n')}

## 复现

在项目根目录运行 \`node cli.js ${b.campaign.id} --batch\`。运行前需有其他活动在同一数据库引擎的独立搜索记录。原始实验文件在 runs 目录中，文件名为实验编号加 .json。

每组中位数取排序后第 3 和第 4 个值的平均值，降幅按两组中位数之比计算。这里比较完整的搜索流程，经验模式优先验证历史胜者并在通过时提前停止。数据仅代表本机合成负载，未测量生产环境收益。
`
}
