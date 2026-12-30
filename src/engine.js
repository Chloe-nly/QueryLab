import {
  budget,
  evolving,
  replayKey,
  schedule,
  choose,
  feedback,
  modelTask,
  measureArms,
  summarize,
} from './evolution.js'
import { cliConfig } from './model-access.js'
import { programRule, decode, encode } from './program.js'
import { problem, parseSuggestion, requestModel, rankPrograms, selectProgram } from './designer.js'
import { cases, campaigns, sql, strategyTitle } from './db.js'
import { recall, nextCandidate } from './memory.js'
import { randomUUID } from 'node:crypto'
import { setImmediate as pause } from 'node:timers/promises'

export const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]
export const sum = (xs) => xs.reduce((a, b) => a + b, 0)
export function difference(a, b) {
  if (a.length !== b.length) {
    const miss = a.find((x) => !b.some((y) => y.id === x.id))
    return {
      kind: 'rows',
      reason:
        `应返回 ${a.length} 行，实际 ${b.length} 行` +
        (miss ? '，漏掉「' + miss.name + '」等商品。' : '。'),
    }
  }
  for (let i = 0; i < a.length; i++) {
    if (Object.keys(a[i]).length !== Object.keys(b[i]).length)
      return { kind: 'columns', reason: '列数不一致' }
    for (const k of Object.keys(a[i]))
      if (a[i][k] !== b[i][k])
        return {
          kind: b[i][k] === null ? 'null' : 'value',
          reason: `「${a[i].name}」的 ${k} 应为 ${a[i][k]}，实际为 ${b[i][k] ?? 'NULL'}。`,
        }
  }
  return null
}
export function gate(checks) {
  const slower = checks.find((t) => t.after > t.before * 1.2)
  return {
    slower,
    accepted:
      checks.length === 6 &&
      checks.every((c) => !c.error && c.before > 0 && c.after > 0) &&
      !slower &&
      sum(checks.map((c) => c.after)) <= 0.95 * sum(checks.map((c) => c.before)),
  }
}
export async function pair(db, a, b, n) {
  const x = [],
    y = []
  const timed = async (q, arr) => {
    const s = performance.now()
    await db.query(q)
    arr.push(+(performance.now() - s).toFixed(3))
  }
  for (let i = 0; i < n; i++) {
    await pause()
    if (i % 2) {
      await timed(b, y)
      await timed(a, x)
    } else {
      await timed(a, x)
      await timed(b, y)
    }
  }
  return { before: median(x), after: median(y), x, y }
}
async function plan(db, q) {
  const obj = (await db.query('EXPLAIN (FORMAT JSON) ' + q))[0]['QUERY PLAN'][0].Plan
  const nodes = []
  function visit(o, depth) {
    nodes.push({
      type: o['Node Type'],
      name: o['Relation Name'] || o['Index Name'] || o['Join Type'] || '',
      rows: o['Plan Rows'],
      cost: o['Total Cost'],
      depth,
    })
    for (const p of o.Plans || []) visit(p, depth + 1)
  }
  visit(obj, 0)
  return nodes
}
const rules = {
  base: '按商品分别计算每个指标，作为原始基线。',
  inner: '将多次关联扫描合并为一次分组聚合，以内连接匹配商品。',
  nullable: '保留商品表全部行，改用 LEFT JOIN 关联聚合结果。',
  safe: '用 LEFT JOIN 保留全部商品，并用 COALESCE 将缺失指标补为 0。',
  split: '当所有指标过滤条件一致时，先过滤再聚合。条件不同时保留独立 FILTER。',
  all: '对商品和活动一起分组，在连接阶段限定活动并保留全部商品。',
}
export function propose(history, current) {
  const tried = new Set([current, ...history.map((t) => t.key)])
  const last = history.at(-1)
  const prefs =
    last?.error === 'rows'
      ? ['nullable', 'safe', 'split']
      : last?.error === 'null'
        ? ['safe', 'split']
        : current === 'base'
          ? ['inner', 'nullable', 'safe', 'split']
          : ['split', 'safe', 'all']
  return prefs.find((k) => !tried.has(k))
}
async function verify(db, id, train, refs, { key, why, origin }, current, version) {
  const entry = {
    key,
    title: strategyTitle(key),
    rule: programRule(key) || rules[key],
    program: decode(key),
    origin,
    why,
    from: current,
    accepted: false,
    version,
    checks: [],
    sql: sql(train[0], id, key),
  }
  for (const c of train) {
    const candidate = sql(c, id, key)
    const diff = difference(refs.get(c), await db.query(candidate))
    if (diff) {
      entry.error = diff.kind
      entry.reason = c.id + ' · ' + diff.reason
      entry.checks.push({ id: c.id, error: diff.reason })
      break
    }
    const inc = sql(c, id, current)
    await db.query(inc)
    const p = await pair(db, inc, candidate, 5)
    // Identical SQL contributes one symmetric timing to the promotion
    // gate. Keep raw samples for inspection, never credit random drift.
    const same = inc === candidate
    if (same) p.before = p.after = (p.before + p.after) / 2
    entry.checks.push({ id: c.id, ...p, same })
  }
  if (entry.error) return entry
  const total = (k) => sum(entry.checks.map((t) => t[k]))
  const gain = 100 * (1 - total('after') / total('before'))
  const { slower, accepted } = gate(entry.checks)
  entry.accepted = accepted
  entry.reason = slower
    ? slower.id + ' 耗时上升超过 20%，保留原策略。'
    : `六项结果一致，耗时${gain >= 0 ? '降低' : '增加'} ${Math.abs(gain).toFixed(1)}%` +
      (entry.accepted ? '。' : '，未达到 5% 改进门槛。')
  return entry
}

async function evolve(db, id, { mode, lesson, records, connection, onStep, replay, staticFirst }) {
  const online = mode === 'adaptive'
  if (online && !connection) throw Error('没有配置模型')
  const seed = mode === 'replay' ? replayKey(replay, id) : null
  const start = performance.now(),
    usage = { calls: 0, tokens: 0 },
    examples = []
  const train = cases.filter((c) => c.set !== '留出'),
    refs = new Map()
  const prior = recall(records, id, db.engine)
  onStep('分析 27 种计划并确定静态对照顺序', 2)
  const ranking = await rankPrograms(train, id, (q) => plan(db, q))
  const order = schedule(ranking)
  for (const c of train) {
    const q = sql(c, id)
    refs.set(c, await db.query(q))
    if (online && ['Q01', 'Q06'].includes(c.id))
      examples.push({ id: c.id, sql: q, plan: await plan(db, q) })
  }
  onStep('固定预聚合与原始查询配对验证', 4)
  const baseline = await verify(
    db,
    id,
    train,
    refs,
    { key: 'safe', origin: 'baseline', why: '两组共享同一轮基准验收。' },
    'base',
    0,
  )
  if (baseline.accepted) baseline.version = 1
  const initial = baseline.accepted ? 'safe' : 'base'
  const makeArm = () => ({ current: initial, version: baseline.version, history: [], ms: 0 })
  const adaptive = makeArm(),
    fixed = makeArm()
  let warning = '',
    stopped = false
  const trace = {
    lessonId: lesson?.id,
    budget,
    baseline,
    staticFirst,
    source: seed ? replay.uuid : null,
    held: [],
    experience: {
      sources: prior.sources,
      ranked: prior.ranked,
      excluded: prior.failures.map((f) => f.key),
    },
  }
  for (let i = 0; i < budget; i++) {
    // Alternate which search policy gets the warm cache in each round.
    const first = i % 2 === 0 ? staticFirst : !staticFirst
    for (const [j, isStatic] of [first, !first].entries()) {
      const arm = isStatic ? fixed : adaptive,
        clock = performance.now()
      const { current, history, version } = arm
      onStep(
        (isStatic ? '静态对照' : '反馈搜索') + ' · 第 ' + (i + 1) + ' / ' + budget + ' 轮',
        6 + 6 * (i * 2 + j),
      )
      let pick = { ...order[i], origin: 'planner' },
        note = '',
        next
      if (!isStatic) {
        next = choose(ranking, history, current, prior)
        pick = { ...next, origin: 'adaptive' }
        if (seed && i === 0)
          pick = { key: seed, origin: 'replay', why: '重测原模型首个提案，不使用历史计时。' }
        if (online && !stopped) {
          const input = modelTask(problem(examples, history, current), next, i + 1, history)
          if (lesson) input.trainingAdvice = lesson.text
          try {
            const response = await requestModel(input, usage, connection)
            if (response?.stop === true && Object.keys(response).length === 1) {
              note = '模型建议停止，剩余轮次由本地搜索完成。'
              stopped = true
            } else {
              const suggestion = parseSuggestion(response, history, current)
              pick = { ...suggestion, origin: 'model' }
            }
          } catch (e) {
            note = '模型未返回可用的新方案，本轮改用本地搜索。'
            warning = note + (e.message.startsWith('模型接口') ? e.message : '')
            if (!/重复/.test(e.message)) stopped = true
          }
        }
      }
      const entry = await verify(db, id, train, refs, pick, current, version)
      if (!isStatic) {
        entry.reflection = feedback(history)
        entry.decision = { suggested: next.key, weights: next.weights, score: next.score, note }
      }
      history.push(entry)
      if (entry.accepted) {
        arm.current = entry.key
        entry.version = ++arm.version
      }
      arm.ms += performance.now() - clock
    }
  }
  trace.static = { key: fixed.current, history: fixed.history, ms: Math.round(fixed.ms) }
  trace.adaptiveMs = Math.round(adaptive.ms)
  trace.first = adaptive.history[0].key
  return {
    key: adaptive.current,
    version: adaptive.version,
    history: [baseline, ...adaptive.history],
    usage,
    warning,
    ranking,
    interactionMs: 0,
    searchMs: Math.round(performance.now() - start),
    evolution: trace,
  }
}

async function search(
  db,
  id,
  { onStep, mode, prior, frozen, memory, consult, program, connection },
) {
  const campaign = campaigns.find((c) => c.id === id)
  if (!campaign) throw Error('找不到该活动')
  if (mode === 'model' && !connection) throw Error('没有配置模型')
  const start = performance.now(),
    history = [],
    usage = { calls: 0, tokens: 0 }
  const train = cases.filter((c) => c.set !== '留出')
  const refs = new Map()
  let current = prior?.key || 'base',
    version = prior?.version || 0,
    warning = ''
  let ranking = null
  const examples = []
  let interactionMs = 0
  if (!frozen && ['model', 'interactive'].includes(mode)) {
    for (const i of [0, 5]) {
      const text = sql(train[i], id)
      examples.push({ id: train[i].id, sql: text, plan: await plan(db, text) })
    }
  }
  if (!frozen && mode === 'design') {
    onStep('生成组合策略并分析执行计划', 2)
    ranking = await rankPrograms(train, id, (text) => plan(db, text))
  }
  if (!frozen) {
    onStep('分析执行计划，建立基线', 3)
    for (const c of train) refs.set(c, await db.query(sql(c, id)))
    for (let i = 0; i < (mode === 'manual' ? 1 : 4); i++) {
      let key = memory?.ranked.length ? nextCandidate(memory, history) : propose(history, current),
        why = ''
      let origin = memory?.ranked.length ? 'memory' : 'rules'
      if (mode === 'manual') {
        key = encode(program)
        origin = 'manual'
      }
      if (ranking) {
        ;({ key, why } = selectProgram(ranking, history))
        origin = 'planner'
      }
      if ((mode === 'model' || mode === 'interactive') && !warning) {
        onStep('等待新一轮改写方案', 5 + i * 12)
        const input = problem(examples, history, current)
        const waitStart = performance.now()
        try {
          const obj =
            mode === 'interactive'
              ? await consult(input)
              : await requestModel(input, usage, connection)
          const suggestion = parseSuggestion(obj, history, current)
          if (suggestion.stop) break
          ;({ key, why } = suggestion)
          origin = mode
        } catch (e) {
          if (mode === 'interactive') throw e
          warning =
            '模型未提供可用方案，后续改用本地规则。' +
            (e.message.startsWith('模型接口') ? e.message : '')
        } finally {
          if (mode === 'interactive') interactionMs += performance.now() - waitStart
        }
      }
      if (!key) break
      await pause()
      onStep('验证策略 · ' + strategyTitle(key), 8 + i * 12)
      const entry = await verify(db, id, train, refs, { key, why, origin }, current, version)
      history.push(entry)
      if (entry.accepted) {
        current = key
        entry.version = ++version
        if (memory?.ranked.length) break
      }
    }
  }
  return {
    key: current,
    version,
    history,
    usage,
    warning,
    ranking,
    interactionMs: Math.round(interactionMs),
    searchMs: Math.round(performance.now() - start - interactionMs),
  }
}

// Both arms finish selecting a policy before either sees any holdout template.
export async function run(
  db,
  id,
  {
    onStep = () => {},
    mode = 'local',
    prior = null,
    frozen = false,
    records = [],
    coldFirst = true,
    consult,
    program,
    replay,
    lesson = null,
    staticFirst = true,
    connection = ['model', 'adaptive'].includes(mode) ? cliConfig() : null,
  } = {},
) {
  const campaign = campaigns.find((c) => c.id === id)
  if (!campaign) throw Error('找不到该活动')
  const start = performance.now()
  const transfer = !frozen && ['learn', 'compare'].includes(mode)
  const memory = transfer ? recall(records, id, db.engine) : null
  const comparing = mode === 'compare' && transfer
  if (comparing && !memory.ranked.length) throw Error('需要先用其他活动完成一次本地规则搜索。')
  let cold = null,
    selected
  const active = !frozen && evolving(mode)
  if (active)
    selected = await evolve(db, id, {
      mode,
      lesson,
      records,
      connection,
      onStep,
      replay,
      staticFirst,
    })
  const arms = active ? [] : comparing ? (coldFirst ? [false, true] : [true, false]) : [transfer]
  if (comparing) {
    onStep('预热数据库', 1)
    for (const c of cases.filter((c) => c.set !== '留出')) await db.query(sql(c, id))
  }
  for (const [i, warm] of arms.entries()) {
    const step = (s, p) =>
      onStep(
        (comparing ? (warm ? '经验搜索 · ' : '从头搜索 · ') : '') + s,
        comparing ? Math.round((i * 54 + p) / 2) : p,
      )
    const outcome = await search(db, id, {
      mode,
      prior,
      frozen,
      consult,
      program,
      connection,
      memory: warm ? memory : null,
      onStep: step,
    })
    if (comparing && !warm) cold = outcome
    else selected = outcome
  }
  const { key: current, version, warning, history, usage, searchMs } = selected
  const comparison = cold ? { ...cold, title: strategyTitle(cold.key), coldFirst, held: [] } : null
  const results = []
  let products = []
  for (const [index, c] of cases.entries()) {
    onStep('策略已冻结 · ' + c.set + '集 / ' + c.title, 55 + index * 5)
    const original = sql(c, id),
      candidate = sql(c, id, current)
    const before = await db.query(original),
      after = await db.query(candidate)
    const diff = difference(before, after)
    const p = diff
      ? { before: null, after: null, x: [], y: [] }
      : await pair(db, original, candidate, 9)
    if (!diff && original === candidate) p.before = p.after = (p.before + p.after) / 2
    let control = null
    if (c.set === '留出' && !diff) {
      const fixed = sql(c, id, 'safe')
      if (!difference(before, await db.query(fixed))) {
        control = await pair(db, fixed, candidate, 9)
        if (fixed === candidate)
          control.before = control.after = (control.before + control.after) / 2
      }
    }
    if (active && c.set === '留出') {
      const e = selected.evolution
      const arms = [
        ['原始 SQL', 'base'],
        ['固定预聚合', 'safe'],
        ['首轮提案', e.first],
        ['静态搜索', e.static.key],
        ['反馈搜索', current],
      ]
      e.held.push({
        id: c.id,
        rows: await measureArms(db, c, id, arms, before, difference, median),
      })
    }
    if (comparison && c.set === '留出') {
      const coldQuery = sql(c, id, cold.key)
      const err = difference(before, await db.query(coldQuery))
      const identical = coldQuery === candidate
      const times = !err && !diff && !identical ? await pair(db, coldQuery, candidate, 9) : null
      comparison.held.push({ id: c.id, ok: !err && !diff, identical, times })
    }
    results.push({
      ...c,
      ...p,
      control,
      original,
      candidate,
      rows: after.length,
      ok: !diff,
      reason: diff?.reason,
      plans: [await plan(db, original), await plan(db, candidate)],
    })
    if (!index)
      products = (diff ? before : after).map((r) => ({
        ...r,
        amount: Number(r.amount),
        orders: Number(r.orders),
        qty: Number(r.qty),
      }))
  }
  if (active) selected.evolution.summary = summarize(selected.evolution.held)
  return {
    evolution: selected.evolution,
    uuid: randomUUID(),
    date: new Date().toISOString(),
    engine: db.engine,
    campaign,
    mode,
    frozen,
    memory,
    comparison,
    key: current,
    version,
    title: strategyTitle(current),
    rule: programRule(current) || rules[current],
    program: decode(current),
    ranking: selected.ranking,
    interactionMs: selected.interactionMs,
    history,
    usage,
    warning,
    searchMs,
    elapsed: Math.round(performance.now() - start),
    results,
    products,
    source: prior?.uuid,
  }
}
