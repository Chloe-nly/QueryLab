import test from 'node:test'
import assert from 'node:assert/strict'
import { summarize, batchReport } from '../src/benchmark.js'

function sample() {
  return Array.from({ length: 6 }, (_, i) => ({
    uuid: String(i),
    campaign: { id: 1212, name: '双十二返场', count: 6600 },
    engine: 'test',
    history: [{}],
    memory: { sources: [{ uuid: 'training' }] },
    searchMs: [10, 20, 40, 30, 50, 60][i],
    comparison: {
      coldFirst: i % 2 === 0,
      searchMs: 70,
      history: [{}, {}],
      held: Array.from({ length: 3 }, () => ({ identical: true, ok: true })),
    },
  }))
}
test('六轮对照取中间两次均值，保留退步和错误结果', () => {
  const runs = sample()
  const b = summarize(runs)
  assert.equal(b.cold, 70)
  assert.equal(b.warm, 35)
  assert.equal(b.gain, 50)
  assert.equal(b.wins, 6)
  assert.equal(b.correct, 18)
  runs.forEach((t) => {
    t.searchMs = 105
  })
  runs[2].comparison.held[0].ok = false
  assert.equal(summarize(runs).correct, 17)
  assert.match(batchReport(summarize(runs)), /增加 50.0%/)
})
test('拒绝不完整、重复、顺序不平衡或历史来源不同的批次', () => {
  const group = sample()
  assert.throws(() => summarize(group.slice(1)))
  assert.throws(() => summarize([group[0], ...group.slice(0, 5)]))
  assert.throws(() => summarize([...group].reverse()))
  group[3].memory.sources = []
  assert.throws(() => summarize(group))
})
