import { chat, cliConfig } from './model-access.js'
import { schema, encode, decode } from './program.js'
import { sql } from './db.js'

export function problem(examples, history, current) {
  return {
    task: '针对 PostgreSQL 电商报表，从下列每个维度选择一个值，组合出可复用的改写。返回 JSON {"program":{...},"why":"一句简短技术依据"}。已完成可以返回 {"stop":true}。保证全部商品、顺序及缺失值补零。不要输出 SQL。避免重复，依据真实反馈调整。通过门槛为六个模板全对，总耗时降低至少 5%，单项退步不超过 20%。',
    dimensions: schema,
    meanings: {
      shape: '派生表 / 物化公共表表达式 / 逐商品相关聚合',
      shared: '条件相同时提前过滤 / FILTER / CASE',
      mixed: '条件不同时 FILTER / CASE / 过滤条件取并集再 FILTER',
      join: '左连接或内连接',
      missing: '缺失值补零或保留 NULL',
    },
    examples,
    current: decode(current) || current,
    features: examples[0].plan,
    feedback: history.map((t) => ({
      program: decode(t.key) || t.key,
      accepted: t.accepted,
      reason: t.reason,
      checks: t.checks.map(({ id, before, after, error }) => ({ id, before, after, error })),
    })),
  }
}

export function parseSuggestion(obj, history, current) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw Error('无效响应')
  if (obj.stop === true && history.some((t) => t.accepted) && Object.keys(obj).length === 1)
    return { stop: true }
  if (Object.keys(obj).some((k) => !['program', 'why', 'key'].includes(k)))
    throw Error('返回了不支持的字段')
  // Legacy providers can still return a registered key.
  const key = obj.program ? encode(obj.program) : obj.key
  if (
    (obj.key && obj.program) ||
    (!obj.program && !['inner', 'nullable', 'safe', 'split', 'all'].includes(key)) ||
    current === key ||
    history.some((t) => t.key === key)
  )
    throw Error('方案无效或重复')
  return {
    key,
    why: typeof obj.why === 'string' ? obj.why.replace(/[\x00-\x1f]/g, ' ').slice(0, 180) : '',
  }
}

export async function requestModel(input, usage, config = cliConfig()) {
  usage.calls++
  const { value, tokens } = await chat(config, input)
  usage.tokens = tokens !== null && usage.tokens !== null ? usage.tokens + tokens : null
  return value
}

// Score each distinct single-template SQL only once. Use optimizer costs to
// prioritize the search; only observed correctness and timings can promote it.
export async function rankPrograms(train, id, explain) {
  const costs = new Map()
  const scores = []
  for (const shape of schema.shape)
    for (const shared of schema.shared)
      for (const mixed of schema.mixed) {
        const key = encode({ shape, shared, mixed, join: 'left', missing: 'zero' })
        let cost = 0
        for (const job of train) {
          const text = sql(job, id, key)
          if (!costs.has(text)) costs.set(text, (await explain(text))[0].cost)
          cost += costs.get(text)
        }
        scores.push({ key, cost: +cost.toFixed(2) })
      }
  return scores.sort((a, b) => a.cost - b.cost)
}
export function selectProgram(ranked, history) {
  const tried = history.map((t) => decode(t.key)).filter(Boolean)
  const viable = ranked.filter((r) => !history.some((t) => t.key === r.key))
  // First test different shared predicates, then compare materialization.
  const diverse = viable.find((r) => !tried.some((t) => decode(r.key).shared === t.shared))
  const alternate = viable.find((r) => !tried.some((t) => decode(r.key).shape === t.shape))
  const best = diverse ?? alternate ?? viable[0]
  return {
    key: best.key,
    why:
      '六个模板的计划总估计代价为 ' +
      best.cost +
      '。' +
      (diverse ? '优先比较不同过滤方式。' : '比较其他聚合方式。'),
  }
}
