import { cases, campaigns, strategyTitle } from './db.js'

// Only training traces from independent cold searches. No report results, frozen
// runs or previous transfers can vote for themselves or feed back holdout scores.
const eligible = cases.filter((c) => c.set !== '留出').map((c) => c.id)
export function recall(records, id, engine) {
  const votes = new Map(),
    failures = new Map(),
    sources = []
  for (const r of records) {
    if (
      r.frozen ||
      r.memory ||
      r.engine !== engine ||
      r.campaign.id === id ||
      !campaigns.some((c) => c.id === r.campaign.id) ||
      sources.some((s) => s.uuid === r.uuid)
    )
      continue
    let winner = null
    for (const t of r.history) {
      if (
        !strategyTitle(t.key) ||
        t.key === 'base' ||
        !t.checks?.length ||
        t.checks.some((c) => !eligible.includes(c.id))
      )
        continue
      if (t.error && !t.accepted) {
        const f = failures.get(t.key) || {
          key: t.key,
          title: strategyTitle(t.key),
          count: 0,
          reason: t.reason,
        }
        f.count++
        failures.set(t.key, f)
      }
      if (
        t.accepted &&
        !t.error &&
        t.checks.length === eligible.length &&
        eligible.every((q) =>
          t.checks.some((c) => c.id === q && !c.error && c.after > 0 && c.before > 0),
        )
      )
        winner = t.key
    }
    if (!winner) continue
    sources.push({ uuid: r.uuid, name: r.campaign.name, id: r.campaign.id, key: winner })
    votes.set(winner, (votes.get(winner) || 0) + 1)
  }
  const ranked = [...votes]
    .filter(([k]) => !failures.has(k))
    .sort((a, b) => b[1] - a[1])
    .map(([key, count]) => ({ key, count, title: strategyTitle(key) }))
  return { sources, ranked, failures: [...failures.values()] }
}

export function nextCandidate(memory, history) {
  if (!memory?.ranked.length) return
  const skip = new Set([...history, ...memory.failures].map((t) => t.key))
  return [...memory.ranked.map((r) => r.key), 'split', 'safe', 'all'].find((k) => !skip.has(k))
}
