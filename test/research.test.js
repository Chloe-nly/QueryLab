import test from 'node:test'
import assert from 'node:assert/strict'
import { connect } from '../src/db.js'
import { difference } from '../src/engine.js'
import { workload, original, generate } from '../src/workload.js'
import { research, select, learner, checkpoints, summarizeResearch } from '../src/research.js'
import { researchReport, readResearch, repeatReport } from '../src/research-store.js'

test('140 个不同任务，训练不出现测试条件，未注册对象无法进入编译器', () => {
  const train = workload('train'),
    held = workload('test')
  assert.equal(train.length, 100)
  assert.equal(held.length, 40)
  const all = [...train, ...held]
  assert.equal(
    new Set(
      all.map((q) =>
        original(q)
          .split('FROM ql_products')[0]
          .replace(/campaign = \d+/g, ''),
      ),
    ).size,
    140,
  )
  for (const q of train) assert.doesNotMatch(original(q), /mobile|returning_buyer|campaign = 1212/)
  for (const q of held) {
    assert.equal(q.campaign, 1212)
    assert.match(original(q), /mobile/)
    assert.match(original(q), /returning_buyer/)
  }
  assert.throws(() => generate({ ...train[0], lo: '0;SELECT 1' }))
  assert.throws(() => original({ ...train[0] }))
  assert.throws(() => (train[0].metrics[0].where = 'TRUE'))
  assert.throws(() => readResearch('../'))
  assert.throws(() => repeatReport([]))
})

test('所有动态分组、范围裁剪及预筛均与原始 SQL 一致', async (t) => {
  const db = await connect('')
  t.after(() => db.close())
  let checks = 0
  for (const q of [...workload('train'), ...workload('test')]) {
    const ref = await db.query(original(q)),
      pool = generate(q)
    assert.equal(new Set(pool.map((p) => p.text)).size, pool.length)
    assert.equal(ref.length, q.width)
    for (const p of pool) {
      assert.equal(difference(ref, await db.query(p.text)), null, q.id + ' ' + p.key)
      checks++
    }
  }
  assert.equal(checks, 1086)
})
test('递归最小二乘可调整排序，冻结的初始权重不变', () => {
  const model = learner(),
    cold = model.snapshot(),
    x = cold.map((_, i) => +(i === 1))
  const a = cold.map(() => 0),
    b = [0.2, ...x.slice(1)]
  const pool = [{ x: a }, { x: b }]
  assert.equal(select(pool, cold), pool[0])
  model.observe(x, -1)
  assert.equal(select(pool, model.snapshot()), pool[1])
  assert.equal(cold[1], 0)
  assert.throws(() => (cold[0] = 0))
})
test('锁定 40 项任务后才开始评测，重复 SQL 共用样本且报告可重算', async (t) => {
  const real = await connect('')
  t.after(() => real.close())
  let frozen = 0,
    heldStarted = false
  const db = {
    engine: real.engine,
    query: async (text) => {
      if (/campaign = 1212/.test(text)) {
        if (text.startsWith('EXPLAIN')) assert.ok(!heldStarted)
        else {
          assert.equal(frozen, 40)
          heldStarted = true
        }
      }
      return real.query(text)
    },
  }
  const d = await research(db, (text) => {
    if (text.includes('冻结排序')) frozen++
  })
  assert.ok(heldStarted)
  assert.deepEqual(d.summary, summarizeResearch(d.tests))
  assert.equal(d.training.length, 100)
  assert.equal(d.tests.length, 40)
  assert.equal(d.frozen.length, checkpoints.length)
  for (const row of d.tests) {
    assert.equal(new Set(row.timings.map((t) => t.key)).size, row.timings.length)
    for (const [i, stage] of row.stages.entries()) {
      const sample = row.timings.find((t) => t.key === stage.key)
      assert.equal(sample.samples.length, 7)
      assert.equal(stage.ms, sample.ms)
      assert.ok(row.sql[stage.key].startsWith('SELECT'))
      assert.equal(select(row.plans, d.frozen[i]).key, stage.key)
    }
  }
  assert.ok(d.prompt.length)
  assert.match(researchReport(d), /H040/)
  assert.throws(() => repeatReport(Array(5).fill(d)))
})
