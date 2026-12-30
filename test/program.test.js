import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { connect, cases, sql, strategyTitle } from '../src/db.js'
import { schema, encode, decode } from '../src/program.js'
import { parseSuggestion } from '../src/designer.js'
import { run, difference } from '../src/engine.js'
import { recall } from '../src/memory.js'
import { answer } from '../src/questions.js'
let db
before(async () => {
  db = await connect('')
})
after(async () => {
  await db.close()
})
const first = { shape: 'inline', shared: 'push', mixed: 'filter', join: 'left', missing: 'zero' }
test('组合编号可复现，输入中不能携带 SQL 或未知参数', () => {
  assert.deepEqual(decode(encode(first)), first)
  for (const p of [
    { ...first, join: 'right' },
    { ...first, shape: 'inline;select' },
    { ...first, sql: 'SELECT 1' },
    null,
  ])
    assert.throws(() => encode(p))
  assert.throws(() => sql(cases[0], 618, encode(first) + ':x'))
  assert.throws(() => parseSuggestion({ program: first, sql: 'SELECT 1' }, [], 'base'))
  assert.throws(() => parseSuggestion({ program: first }, [{ key: encode(first) }], 'base'))
  assert.throws(() => parseSuggestion({ stop: true }, [], 'base'))
})
test('27 种保留零值的组合在九个查询模板上全部与原始结果一致', async () => {
  let n = 0
  for (const c of cases) {
    const expected = await db.query(sql(c, 1101))
    for (const shape of schema.shape)
      for (const shared of schema.shared)
        for (const mixed of schema.mixed) {
          const key = encode({ ...first, shape, shared, mixed })
          assert.equal(
            difference(expected, await db.query(sql(c, 1101, key))),
            null,
            c.id + ' ' + key,
          )
          n++
        }
  }
  assert.equal(n, 243)
})
test('策略错误时退回 V0，不得从相同 SQL 的时钟噪声中获取收益', async () => {
  const d = await run(db, 618, { mode: 'manual', program: { ...first, join: 'inner' } })
  assert.equal(d.key, 'base')
  assert.equal(d.history[0].error, 'rows')
  assert.ok(d.results.every((t) => t.ok && t.before === t.after))
})
test('模型收到执行计划和错误反馈，输出受限参数，策略可跨活动复测', async (t) => {
  const mock = global.fetch
  const keys = ['QUERYLAB_MODEL', 'QUERYLAB_API_KEY']
  const old = keys.map((k) => process.env[k])
  t.after(() => {
    global.fetch = mock
    keys.forEach((k, i) => {
      if (old[i] === undefined) delete process.env[k]
      else process.env[k] = old[i]
    })
  })
  process.env.QUERYLAB_MODEL = 'unit-test'
  process.env.QUERYLAB_API_KEY = 'test'
  const seen = []
  global.fetch = async (url, opts) => {
    const input = JSON.parse(JSON.parse(opts.body).messages[0].content)
    seen.push(input)
    const response = [
      { program: { ...first, missing: 'null' } },
      { program: first, why: '测试建议' },
      { stop: true },
    ][seen.length - 1]
    return Response.json({
      choices: [{ message: { content: JSON.stringify(response) } }],
      usage: { total_tokens: 7 },
    })
  }
  const d = await run(db, 1101, { mode: 'model' })
  assert.equal(d.warning, '')
  assert.equal(d.usage.tokens, 21)
  assert.match(seen[1].feedback[0].reason, /NULL/)
  assert.ok(
    seen.every((input) =>
      input.examples.every((e) => e.plan.length && ['Q01', 'Q06'].includes(e.id)),
    ),
  )
  assert.deepEqual(d.program, first)
  assert.equal(d.title, strategyTitle(encode(first)))
  const re = recall([d], 618, db.engine)
  assert.equal(re.ranked[0].key, d.key)
  const f = await run(db, 618, { prior: d, frozen: true })
  assert.equal(f.key, d.key)
  assert.ok(f.results.every((t) => t.ok))
  const a = await answer(db, '各品类销量', 1212, d.key)
  assert.equal(a.error, null)
  assert.equal(a.rows.length, 4)
})
test('本地组合搜索保留 27 个估计代价，最多实测四种候选', async () => {
  const d = await run(db, 1212, { mode: 'design' })
  assert.equal(d.ranking.length, 27)
  assert.equal(new Set(d.ranking.map((t) => t.key)).size, 27)
  assert.ok(d.ranking.every((r, i, a) => i === 0 || a[i - 1].cost <= r.cost))
  assert.equal(d.history.length, 4)
  assert.equal(d.usage.calls, 0)
  assert.ok(d.results.every((t) => t.ok))
})
