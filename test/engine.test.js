import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { cases, campaigns, connect, sql } from '../src/db.js'
import { difference, run, gate, propose, median } from '../src/engine.js'
let db
before(async () => {
  db = await connect('')
})
after(async () => {
  await db?.close()
})
test('SQL 只接受注册模板、活动与策略', () => {
  assert.throws(() => sql(cases[0], '1101; select 1'))
  assert.throws(() => sql(cases[0], 1101, 'new'))
  assert.throws(() => sql({}, 1101))
})
test('保留顺序、重复行、空值与零的差别', () => {
  const a = { id: 1, n: 0 },
    b = { id: 2, n: 1 }
  assert.equal(difference([a, a], [a]).kind, 'rows')
  assert.equal(difference([a, b], [b, a]).kind, 'value')
  assert.equal(difference([a], [{ ...a, n: null }]).kind, 'null')
  assert.equal(difference([a, a], [a, a]), null)
})
test('采纳需全量正确，总耗时降幅至少 5%，单项退步不超过 20%', () => {
  const rows = (n) => Array.from({ length: 6 }, () => ({ before: 100, after: n }))
  assert.equal(gate(rows(95)).accepted, true)
  assert.equal(gate(rows(96)).accepted, false)
  const slow = rows(40)
  slow[0].after = 121
  assert.equal(gate(slow).accepted, false)
  assert.equal(gate(rows(50).slice(1)).accepted, false)
  assert.equal(median([9, 1, 5]), 5)
})
test('真实漏行与 NULL 触发不同修复', async () => {
  const base = await db.query(sql(cases[0], 1101))
  const failures = []
  for (const key of ['inner', 'nullable', 'safe']) {
    assert.equal(propose(failures, 'base'), key)
    const diff = difference(base, await db.query(sql(cases[0], 1101, key)))
    failures.push({ key, error: diff?.kind })
  }
  assert.deepEqual(
    failures.map((t) => t.error),
    ['rows', 'null', undefined],
  )
  assert.equal(base.filter((r) => Number(r.qty) === 0).length, 22)
})
test('三场活动的 27 个模板与三种正确改写均等价，成交件数与销售额独立核算', async () => {
  for (const c of campaigns) {
    const [raw] = await db.query(
      'SELECT count(*) AS size, sum(qty) FILTER (WHERE NOT refunded) AS qty, sum(qty*cents) FILTER (WHERE NOT refunded) AS amount FROM ql_lines WHERE campaign=' +
        c.id,
    )
    assert.equal(Number(raw.size), c.count)
    for (const j of cases) {
      const rows = await db.query(sql(j, c.id))
      assert.equal(rows.length, 240)
      if (j === cases[0])
        for (const k of ['qty', 'amount'])
          assert.equal(
            rows.reduce((s, r) => s + Number(r[k]), 0),
            Number(raw[k]),
          )
      for (const key of ['safe', 'split', 'all'])
        assert.equal(difference(rows, await db.query(sql(j, c.id, key))), null)
    }
  }
})
test('选策只使用前六个模板，冻结复测不再搜索', async () => {
  const t = await run(db, 1212)
  assert.ok(t.history.every((h) => h.checks.every((c) => Number(c.id.slice(1)) <= 6)))
  assert.ok(t.history.every((h) => !h.accepted || gate(h.checks).accepted))
  const u = await run(db, 618, { prior: t, frozen: true })
  assert.equal(u.key, t.key)
  assert.equal(u.history.length, 0)
  assert.ok(u.results.every((r) => r.ok && r.x.length === 9 && r.y.length === 9))
  assert.equal(u.results.filter((r) => r.control).length, 3)
})
test('模拟模型选策接口，非法策略回退本地，原始文本不进入 SQL', async () => {
  const orig = global.fetch
  process.env.QUERYLAB_API_KEY = 'test'
  process.env.QUERYLAB_MODEL = 'test'
  let attempts = 0
  global.fetch = async (url, opts) => {
    const prompt = JSON.parse(JSON.parse(opts.body).messages[0].content)
    assert.ok(prompt.features.length)
    return Response.json({
      choices: [{ message: { content: JSON.stringify({ key: attempts++ ? 'invalid' : 'safe' }) } }],
      usage: { total_tokens: 10 },
    })
  }
  try {
    const t = await run(db, 618, { mode: 'model' })
    assert.equal(t.history[0].key, 'safe')
    assert.ok(t.warning)
    assert.equal(t.usage.tokens, 20)
    assert.ok(t.results.every((r) => r.ok))
  } finally {
    global.fetch = orig
  }
})
