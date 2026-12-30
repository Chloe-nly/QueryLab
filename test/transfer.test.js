import test from 'node:test'
import assert from 'node:assert/strict'
import { connect, reportSQL } from '../src/db.js'
import { run } from '../src/engine.js'
import { recall, nextCandidate } from '../src/memory.js'
import { parseQuestion, answer, QuestionError } from '../src/questions.js'
const checks = Array.from({ length: 6 }, (_, i) => ({ id: 'Q0' + (i + 1), before: 100, after: 60 }))
const seed = {
  engine: 'e',
  uuid: 'a',
  campaign: { id: 1101 },
  history: [
    { key: 'inner', error: 'rows', checks: checks.slice(0, 1) },
    { key: 'safe', accepted: true, checks },
    { key: 'split', accepted: true, checks },
  ],
}
test('经验隔离，防止同场活动、复测、跨引擎和留出成绩参与推荐', () => {
  const recs = [
    seed,
    seed,
    { ...seed, uuid: 'b', memory: {} },
    { ...seed, uuid: 'c', frozen: true },
    { ...seed, uuid: 'd', engine: 'x' },
    { ...seed, uuid: 'e', campaign: { id: 618 } },
    {
      ...seed,
      uuid: 'f',
      history: [{ key: 'safe', accepted: true, checks: [...checks, { id: 'Q07' }] }],
    },
  ]
  const r = recall(recs, 618, 'e')
  assert.equal(r.sources.length, 1)
  assert.equal(r.failures.length, 1)
  assert.equal(nextCandidate(r, []), 'split')
  assert.equal(nextCandidate(r, [{ key: 'split' }]), 'safe')
  assert.deepEqual(recall([{ ...seed, results: [{ ok: false }] }], 618, 'e'), r)
})
test('不支持的问题、错误输入和无关 SQL 不执行', () => {
  for (const q of [
    '双十一和618销量',
    '今天销售额',
    '毛利率',
    '销售额;delete',
    '销量前100',
    '数码家居销量',
    '销售额大于100',
  ])
    assert.throws(() => parseQuestion(q, 1101), QuestionError)
  assert.throws(() => reportSQL(618, 'safe', ['missing']))
  assert.throws(() => reportSQL(618, 'unknown', []))
})
test('中文组合查询与独立汇总一致，策略漏行则回退原始结果', async (t) => {
  const db = await connect('')
  t.after(() => db.close())
  const a = await answer(db, '双十二各品类会员退款金额', 618, 'split')
  const [row] = await db.query(
    'SELECT sum(qty*cents) AS amount FROM ql_lines WHERE refunded AND member AND campaign=1212',
  )
  assert.equal(a.total, Number(row.amount))
  assert.equal(a.rows.length, 4)
  assert.equal(a.error, null)
  assert.equal(a.timing.x.length, 5)
  const b = await answer(db, '618 零成交商品', 1101, 'inner')
  assert.equal(b.count, 37)
  assert.equal(b.error.kind, 'rows')
  assert.equal(b.timing, null)
  const c = await answer(db, '双十一数码商品销量前 5', 1212, 'safe')
  assert.equal(c.count, 60)
  assert.equal(c.rows.length, 5)
  assert.ok(c.rows.every((x, i) => i === 0 || x.value <= c.rows[i - 1].value))
})
test('经验对照在两组冻结后才读留出模板，经验推荐仍需通过六项验证', async (t) => {
  const db = await connect('')
  t.after(() => db.close())
  const r = await run(db, 1212, {
    mode: 'compare',
    records: [{ ...seed, engine: db.engine }],
    coldFirst: false,
  })
  assert.equal(r.history[0].key, 'split')
  assert.equal(r.history[0].checks.length, 6)
  assert.ok(r.comparison.held.every((q) => q.ok))
  assert.ok(r.comparison.held.length === 3)
  assert.ok(r.comparison.history.every((h) => h.checks.every((q) => Number(q.id.slice(1)) <= 6)))
  assert.ok(r.results.every((q) => q.ok))
})

test('常用排行、排除退款和多指标歧义', () => {
  assert.equal(parseQuestion('双十一数码类销售额前五名', 618).limit, 5)
  assert.equal(parseQuestion('会员订单金额', 618).metric, 'amount')
  assert.deepEqual(parseQuestion('不含退款的销售额', 1212).filters, [])
  assert.throws(() => parseQuestion('销售额和销量', 1212), QuestionError)
  assert.throws(() => parseQuestion('食品销售额', 1212), QuestionError)
})
