import test from 'node:test'
import assert from 'node:assert/strict'
import { connect } from '../src/db.js'
import { run } from '../src/engine.js'

test('双十一：本地策略保留零成交商品，冻结后通过留出集', async (t) => {
  // Explicitly use embedded PostgreSQL even if QUERYLAB_PG is set.
  const db = await connect(null)
  t.after(() => db.close())
  const report = await run(db, 1101, { mode: 'local' })

  assert.equal(report.usage.calls, 0)
  assert.equal(report.products.length, 240)
  // This campaign only has order lines for product IDs 1–218.
  const unsold = report.products.filter((p) => p.id > 218)
  assert.equal(unsold.length, 22)
  for (const p of unsold) {
    assert.deepEqual([p.qty, p.amount, p.orders], [0, 0, 0], p.name)
  }

  // Timings vary across runners. Only assert correctness and coverage.
  assert.equal(report.results.length, 9)
  const held = report.results.filter((row) => row.set === '留出')
  assert.equal(held.length, 3)
  for (const row of report.results) {
    assert.equal(row.ok, true, row.id + ' ' + row.reason)
  }
  for (const row of held) {
    assert.ok(row.control, row.id + ' 缺少固定策略对照')
    assert.ok(
      !report.history.some((step) => step.checks.some((c) => c.id === row.id)),
      row.id + ' 不应参与策略选择',
    )
  }
})
