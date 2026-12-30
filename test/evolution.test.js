import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { run, gate } from '../src/engine.js'
import { connect } from '../src/db.js'
import { markdown } from '../src/store.js'
import { choose, replayKey, budget, feedback } from '../src/evolution.js'
import { decode, encode } from '../src/program.js'
let db
before(async () => {
  db = await connect('')
})
after(async () => {
  await db.close()
})
const slow = 'plan1:lateral:filter:case:left:zero'
const source = {
  uuid: 'reference',
  campaign: { id: 1212 },
  mode: 'model',
  history: [{ origin: 'model', key: slow }],
}

test('回放仅读取同场真实模型提案，拒绝非法键和冻结实验', () => {
  assert.equal(replayKey(source, 1212), slow)
  assert.throws(() => replayKey(source, 618))
  for (const r of [
    { ...source, frozen: true },
    { ...source, mode: 'local' },
    { ...source, history: [{ origin: 'model', key: 'SELECT 1' }] },
  ])
    assert.throws(() => replayKey(r, 1212))
})
test('反馈影响候选排序，性能退步的聚合方式被降权', () => {
  const left = encode({ ...decode(slow), shared: 'push' })
  const right = encode({ ...decode(left), shape: 'materialized' })
  const ranks = [
    { key: left, cost: 1 },
    { key: right, cost: 1 },
  ]
  const prior = { ranked: [], failures: [] }
  const history = [{ key: slow, from: 'safe', checks: [{ id: 'Q01', before: 10, after: 30 }] }]
  assert.equal(choose(ranks, [], 'safe', prior).key, left)
  assert.equal(choose(ranks, history, 'safe', prior).key, right)
  assert.match(feedback(history), /Q01/)
  assert.match(feedback([{ error: 'rows' }]), /左连接/)
})
function audit(d) {
  const e = d.evolution
  assert.equal(d.history.length, budget + 1)
  assert.equal(e.static.history.length, budget)
  assert.equal(e.summary.length, 5)
  assert.equal(e.held.length, 3)
  assert.ok(d.results.every((r) => r.ok))
  for (const h of [...d.history, ...e.static.history]) {
    assert.ok(h.checks.every((c) => /^Q0[1-6]$/.test(c.id)))
    assert.equal(h.accepted, gate(h.checks).accepted)
  }
  for (const h of e.held) {
    for (const r of h.rows) {
      assert.equal(r.samples.length, r.error ? 0 : 9)
      if (r.sameAs) assert.deepEqual(r.samples, h.rows.find((t) => t.label === r.sameAs).samples)
    }
  }
  assert.match(markdown(d), /留出集同轮对照/)
}
test('回放与静态搜索各验证四项，留出集同轮计时，历史成绩不进入选策', async () => {
  const replay = {
    ...source,
    get results() {
      throw Error('不应读取历史留出成绩')
    },
  }
  const d = await run(db, 1212, { mode: 'replay', replay, staticFirst: false })
  audit(d)
  assert.equal(d.usage.calls, 0)
  assert.equal(d.evolution.first, slow)
  assert.equal(d.history[1].origin, 'replay')
  assert.ok(d.history.slice(2).every((t) => t.origin === 'adaptive'))
  assert.equal(d.evolution.source, 'reference')
})
test('模型停止后由本地完成剩余预算，首轮错误不得计分，提示词只含筛选集', async (t) => {
  const original = global.fetch,
    seen = []
  t.after(() => {
    global.fetch = original
  })
  global.fetch = async (url, opts) => {
    seen.push(JSON.parse(JSON.parse(opts.body).messages[0].content))
    const proposal = seen.length === 1 ? { key: 'inner' } : { stop: true }
    return Response.json({
      choices: [{ message: { content: JSON.stringify(proposal) } }],
      usage: { total_tokens: 9 },
    })
  }
  const d = await run(db, 618, {
    mode: 'adaptive',
    lesson: { id: 'training', text: '仅使用训练数据' },
    connection: { base: 'https://example.invalid', model: 'test', key: 'test' },
  })
  audit(d)
  assert.equal(seen.length, 2)
  assert.ok(seen.every((input) => input.trainingAdvice === '仅使用训练数据'))
  assert.equal(d.evolution.lessonId, 'training')
  assert.equal(d.usage.tokens, 18)
  assert.equal(d.evolution.summary[2].total, null)
  assert.match(seen[1].reflection, /漏行/)
  assert.doesNotMatch(JSON.stringify(seen), /Q0[789]/)
  assert.equal(d.history[1].error, 'rows')
  assert.match(d.history[2].decision.note, /本地/)
  assert.ok(d.history.slice(2).every((t) => t.origin === 'adaptive'))
})

test('三场重复对照保留平局，拒绝缺失、错误及顺序失衡的成绩', async () => {
  const { report } = await import('../scripts/compare.js')
  const rows = [1101, 618, 1212].flatMap((id) =>
    Array.from({ length: 6 }, (_, i) => ({
      id,
      round: i + 1,
      staticFirst: i % 2 === 0,
      mode: 'evolve',
      calls: 0,
      correct: 9,
      summary: [100, 50, 40, 40, 40].map((total) => ({ total, ok: 3 })),
      staticMs: 200,
      adaptiveMs: 250,
      equal: true,
    })),
  )
  assert.match(report(rows), /18\/18/)
  assert.match(report(rows), /20.0%/)
  assert.throws(() => report(rows.slice(1)))
  rows[0].staticFirst = false
  assert.throws(() => report(rows))
  rows[0].staticFirst = true
  rows[0].summary[2].total = null
  assert.throws(() => report(rows))
})
