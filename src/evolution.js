import { decode, encode } from './program.js'
import { strategyTitle, sql } from './db.js'
import { selectProgram } from './designer.js'

export const budget = 4
export const evolving = (mode) => ['evolve', 'adaptive', 'replay'].includes(mode)
export function replayKey(record, id) {
  const first = record?.history?.find((t) => t.origin === 'model')
  if (
    !['model', 'adaptive'].includes(record?.mode) ||
    record.frozen ||
    record.campaign.id !== id ||
    !first ||
    !strategyTitle(first.key) ||
    first.key === 'base'
  )
    throw Error('没有可回放的同场模型提案')
  return first.key
}

// Static order is fixed before seeing any execution timings.
export function schedule(ranking) {
  const order = []
  for (let i = 0; i < budget; i++) order.push(selectProgram(ranking, order))
  return order
}
const spec = (key) =>
  decode(key) ??
  (['safe', 'split'].includes(key)
    ? {
        shape: 'inline',
        shared: key === 'safe' ? 'filter' : 'push',
        mixed: 'filter',
        join: 'left',
        missing: 'zero',
      }
    : null)
const dims = ['shape', 'shared', 'mixed']
export function feedback(history) {
  const last = history.at(-1)
  if (!last) return '比较分组方式和过滤位置，优先减少重复扫描。'
  if (last.error)
    return last.error === 'rows'
      ? '发现漏行，改用左连接并保留全部商品。'
      : '修复结果差异，保留全部商品并将缺失值补零。'
  const worst = last.checks
    .filter((c) => !c.same)
    .sort((a, b) => b.after / b.before - a.after / a.before)[0]
  if (!worst) return '本轮没有改变查询，换一组参数。'
  const change = 100 * (worst.after / worst.before - 1)
  return (
    '相对表现最弱的是 ' +
    worst.id +
    '（耗时' +
    (change > 0 ? '增加' : '减少') +
    Math.abs(change).toFixed(1) +
    '%）。' +
    (worst.id === 'Q06' ? '比较混合条件的聚合方式。' : '检查公共条件的过滤位置和扫描次数。')
  )
}

// Log ratios are per-template and relative to the incumbent in that round.
// Attribute only to changed dimensions. Shrink sparse evidence toward zero.
export function choose(ranking, history, current, memory) {
  const blocked = new Set([
    current,
    ...history.map((t) => t.key),
    ...memory.failures.map((t) => t.key),
  ])
  const stats = new Map()
  for (const h of history) {
    const p = spec(h.key),
      base = spec(h.from)
    if (h.error || !p || !base) continue
    for (const c of h.checks) {
      if (c.same || !(c.before > 0 && c.after > 0)) continue
      const changed = ['shape', c.id === 'Q06' ? 'mixed' : 'shared'].filter((k) => p[k] !== base[k])
      for (const k of changed) {
        const name = k + '=' + p[k],
          s = stats.get(name) ?? { sum: 0, n: 0 }
        s.sum += Math.max(-1, Math.min(1, Math.log(c.after / c.before))) / changed.length
        s.n++
        stats.set(name, s)
      }
    }
  }
  const tried = history.map((t) => spec(t.key)).filter(Boolean)
  const ranked = []
  for (const r of ranking) {
    if (blocked.has(r.key)) continue
    const p = decode(r.key)
    const votes = memory.ranked
      .filter((m) => m.key === r.key || (spec(m.key) && encode(spec(m.key)) === r.key))
      .reduce((s, m) => s + m.count, 0)
    const prior = Math.log((1 + r.cost) / (1 + ranking[0].cost))
    let score = prior - 0.045 * Math.min(3, votes)
    for (const k of dims) {
      const s = stats.get(k + '=' + p[k])
      if (s) score += s.sum / (s.n + 2)
      if (!tried.some((t) => t[k] === p[k])) score -= k === 'shared' ? 0.075 : 0.035
    }
    ranked.push({ ...r, score, votes })
  }
  ranked.sort((a, b) => a.score - b.score)
  const next = ranked[0]
  if (!next) throw Error('没有可用的组合')
  return {
    ...next,
    why: '结合计划代价、历史表现与本轮计时选择候选。同策略在其他活动中胜出 ' + next.votes + ' 次。',
    weights: Object.fromEntries([...stats].map(([k, s]) => [k, +(s.sum / (s.n + 2)).toFixed(4)])),
  }
}

export function modelTask(task, next, round, history) {
  return {
    ...task,
    task: task.task.replace(
      '已完成可以返回 {"stop":true}。',
      '请给出未测试的改写，基准为当前最快的已验收策略。',
    ),
    round,
    budget,
    reflection: feedback(history),
    hint: decode(next.key),
    priorWins: next.votes,
    observedLogCosts: next.weights,
    baseline:
      'safe 表示先按活动过滤，以 FILTER 分组汇总，再 LEFT JOIN 并补零。重点尝试将相同过滤条件下推。',
  }
}

// The four/five arms share each timing round. Deduplicate equal SQL strings,
// rotate execution order, and withhold all timing for incorrect results.
export async function measureArms(db, job, id, arms, reference, difference, median) {
  const groups = new Map(),
    rows = []
  for (const [label, key] of arms) {
    const text = sql(job, id, key)
    if (!groups.has(text)) {
      const diff = difference(reference, await db.query(text))
      groups.set(text, { label, error: diff?.reason, samples: [] })
    }
    const s = groups.get(text)
    rows.push({
      label,
      key,
      title: strategyTitle(key),
      sameAs: label === s.label ? null : s.label,
      error: s.error,
      samples: s.samples,
    })
  }
  const valid = [...groups].filter(([, s]) => !s.error)
  for (let i = 0; i < 9; i++) {
    for (let j = 0; j < valid.length; j++) {
      const [q, s] = valid[(i + j) % valid.length]
      const start = performance.now()
      await db.query(q)
      s.samples.push(+(performance.now() - start).toFixed(3))
    }
  }
  return rows.map((r) => ({ ...r, ms: r.error ? null : median(r.samples) }))
}
export function summarize(held) {
  return held[0].rows.map(({ label, key, title }, i) => {
    const rows = held.map((h) => h.rows[i]),
      ok = rows.filter((r) => !r.error).length
    const total = ok === held.length ? +rows.reduce((s, r) => s + r.ms, 0).toFixed(3) : null
    return { label, key, title, ok, total, values: rows.map((r) => r.ms) }
  })
}
