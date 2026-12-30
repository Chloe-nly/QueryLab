import { randomUUID } from 'node:crypto'
import { setImmediate as pause } from 'node:timers/promises'
import { workload, generate, original, protocol } from './workload.js'
import { difference, median, sum } from './engine.js'

export const checkpoints = [0, 25, 50, 75, 100]
const featureNames = [
  '计划代价',
  '逐商品',
  '范围聚合',
  '并集预筛',
  '拆分次数',
  '逐商品×范围',
  '逐商品×指标数',
  '预筛×条件数',
  '范围聚合×范围',
  '多组×范围',
  '单一过滤下推',
  '窄范围逐商品',
  '拆分×条件数',
]
const diff = (x, y) => x.map((v, i) => v - y[i])
const dot = (x, y) => sum(x.map((v, i) => v * y[i]))
function features(q, p, cost) {
  const width = q.width / 240,
    n = q.metrics.length / 4,
    terms = new Set(q.metrics.map((m) => m.where)).size
  const lateral = +(p.style === 'lateral'),
    range = +(p.style === 'range'),
    prune = +(p.style === 'prune'),
    extra = p.groups - 1
  return [
    Math.log(1 + cost),
    lateral,
    range,
    prune,
    extra,
    lateral * width,
    lateral * n,
    (prune * terms) / 4,
    range * width,
    extra * width,
    +(terms === 1 && p.style !== 'fixed'),
    +(lateral && q.width <= 20),
    (extra * terms) / 4,
  ]
}

// Recursive least squares on log time relative to the fixed plan. Start from
// optimizer cost. The inverse information matrix regularizes sparse features.
export function learner() {
  const weights = featureNames.map((_, i) => (i === 0 ? 1 : 0))
  const inverse = featureNames.map((_, i) => featureNames.map((_, j) => (i === j ? 1 : 0)))
  return {
    snapshot: () => Object.freeze([...weights]),
    observe(x, y) {
      const z = inverse.map((row) => dot(row, x)),
        scale = 1 + dot(x, z)
      const residual = y - dot(x, weights)
      for (let i = 0; i < weights.length; i++) {
        weights[i] += (z[i] * residual) / scale
        for (let j = 0; j < weights.length; j++) inverse[i][j] -= (z[i] * z[j]) / scale
      }
    },
  }
}

async function candidates(db, q) {
  const out = []
  for (const p of generate(q)) {
    const data = await db.query('EXPLAIN (FORMAT JSON) ' + p.text)
    const cost = data[0]['QUERY PLAN'][0].Plan['Total Cost']
    if (!Number.isFinite(cost)) throw Error('无法读取计划代价')
    out.push({ ...p, cost, x: features(q, p, cost) })
  }
  return out
}
export function select(plans, weights) {
  return plans.reduce((a, b) => (dot(b.x, weights) < dot(a.x, weights) ? b : a))
}
async function measure(db, q, plans, rounds, offset) {
  const reference = await db.query(original(q))
  if (reference.length !== q.width) throw Error('原始查询行数异常')
  const rows = []
  for (const p of plans) {
    const failure = difference(reference, await db.query(p.text))
    if (failure) throw Error(q.id + ' ' + p.key + ' 结果不一致，已中止评分')
    rows.push({ key: p.key, label: p.label, cost: p.cost, samples: [] })
  }
  for (let r = 0; r < rounds; r++) {
    for (let j = 0; j < plans.length; j++) {
      const i = (offset + r + j) % plans.length
      const start = performance.now()
      await db.query(plans[i].text)
      rows[i].samples.push(Math.max(0.001, +(performance.now() - start).toFixed(4)))
    }
    await pause()
  }
  for (const row of rows) row.ms = median(row.samples)
  return rows
}
const info = (q) => ({
  id: q.id,
  family: q.family,
  lo: q.lo,
  hi: q.hi,
  width: q.width,
  campaign: q.campaign,
  metrics: q.metrics.length,
})
const group = (q) => (q.width <= 30 ? '小范围' : q.width === 240 ? '全商品' : '中范围')

function hints(traces) {
  return ['小范围', '中范围', '全商品'].map((scope) => {
    const rows = traces.filter((t) => t.scope === scope)
    const relative = ['lateral', 'range'].map((style) => {
      const ratios = rows.flatMap((t) => {
        const arm = t.timings.find((p) => p.key.startsWith(style + '-') && !p.key.includes('.'))
        return arm ? [arm.ms / t.timings[0].ms] : []
      })
      return {
        style,
        count: ratios.length,
        ratio: ratios.length ? +median(ratios).toFixed(3) : null,
      }
    })
    return { scope, count: rows.length, relative }
  })
}
export function guidance(lessons) {
  const global = lessons.find((t) => t.scope === '全商品')
  const [lateral, range] = global.relative.map((t) => t.ratio)
  if (!(lateral > 0 && range > 0)) return ''
  const shape = lateral < range ? 'lateral' : 'inline'
  return (
    '在本机全商品训练查询中，逐商品聚合与固定预聚合的耗时比中位数为 ' +
    lateral +
    '，范围预聚合为 ' +
    range +
    '。可优先考虑 ' +
    shape +
    '，结合当前过滤条件调整，必须再次验证。'
  )
}

function midpoint(xs) {
  const a = [...xs].sort((a, b) => a - b)
  return (a[Math.floor((a.length - 1) / 2)] + a[Math.floor(a.length / 2)]) / 2
}
export function summarizeResearch(rows) {
  const base = sum(rows.map((t) => t.stages[0].ms))
  const fixed = sum(rows.map((t) => t.fixed.ms))
  return checkpoints.map((count, i) => {
    const times = rows.map((t) => t.stages[i].ms)
    const total = sum(times)
    const wins = rows.filter((t) => t.stages[i].ms < t.stages[0].ms * 0.95).length
    const losses = rows.filter((t) => t.stages[i].ms > t.stages[0].ms * 1.05).length
    return {
      count,
      total: +total.toFixed(3),
      gain: 100 * (1 - total / base),
      vsFixed: 100 * (1 - total / fixed),
      wins,
      losses,
      same: rows.filter((t) => t.stages[i].key === t.stages[0].key).length,
      medianGain: 100 * midpoint(rows.map((t) => 1 - t.stages[i].ms / t.stages[0].ms)),
    }
  })
}

export async function research(db, onStep = () => {}) {
  const start = performance.now(),
    model = learner(),
    training = [],
    tests = []
  const frozen = [model.snapshot()]
  for (const q of workload('train')) {
    const i = training.length
    onStep('学习排序 · ' + q.id + ' / 100', Math.floor((70 * i) / 100) + 1)
    const pool = await candidates(db, q)
    // Ensure the three single-scan families are observed. Explore one extra
    // partition and include the current recommendation if not covered.
    const core = pool.filter((p) => p.groups === 1)
    const others = pool.filter((p) => p.groups > 1)
    const recommended = select(pool, model.snapshot())
    const probes = [...new Set([...core, others[i % others.length], recommended])]
    const timings = await measure(db, q, probes, 3, i)
    for (const [j, p] of probes.entries()) {
      if (j) model.observe(diff(p.x, probes[0].x), Math.log(timings[j].ms / timings[0].ms))
    }
    training.push({ ...info(q), scope: group(q), recommended: recommended.key, timings })
    if (checkpoints.includes(i + 1)) frozen.push(model.snapshot())
  }
  const trainMs = Math.round(performance.now() - start)
  const lessons = hints(training),
    prompt = guidance(lessons)
  // Commit every holdout decision before timing even the first holdout SQL.
  const decisions = []
  for (const q of workload('test')) {
    onStep('冻结排序 · ' + q.id, 71 + Math.floor(decisions.length / 5))
    const pool = await candidates(db, q)
    const picks = frozen.map((w) => select(pool, w))
    decisions.push({ q, pool, picks })
  }
  for (const { q, pool, picks } of decisions) {
    onStep('独立评测 · ' + q.id + ' / 40', 79 + Math.floor(tests.length / 2))
    const unique = [...new Set([pool[0], ...picks])]
    const timings = await measure(db, q, unique, 7, tests.length)
    const stages = picks.map((p) => ({
      key: p.key,
      label: p.label,
      ms: timings[unique.indexOf(p)].ms,
    }))
    tests.push({
      ...info(q),
      poolSize: pool.length,
      original: original(q),
      cold: picks[0].text,
      learned: picks.at(-1).text,
      sql: Object.fromEntries(unique.map((p) => [p.key, p.text])),
      fixed: timings[0],
      stages,
      timings,
      plans: pool.map(({ key, label, cost, x }) => ({ key, label, cost, x })),
    })
  }
  return {
    uuid: randomUUID(),
    protocol,
    date: new Date().toISOString(),
    engine: db.engine,
    trainMs,
    elapsed: Math.round(performance.now() - start),
    featureNames,
    checkpoints,
    frozen,
    lessons,
    prompt,
    training,
    tests,
    summary: summarizeResearch(tests),
  }
}
