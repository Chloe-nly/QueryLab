// Canonical, portable rewrite programs. All SQL identifiers and expressions
// come from db.js. The model provides no fragments of SQL.
export const schema = {
  shape: ['inline', 'materialized', 'lateral'],
  shared: ['push', 'filter', 'case'],
  mixed: ['filter', 'case', 'prune'],
  join: ['left', 'inner'],
  missing: ['zero', 'null'],
}
const names = Object.keys(schema)
export function encode(program) {
  if (
    !program ||
    typeof program !== 'object' ||
    Array.isArray(program) ||
    Object.keys(program).length !== names.length ||
    !names.every((k) => Object.hasOwn(program, k) && schema[k].includes(program[k]))
  )
    throw Error('改写参数无效')
  return 'plan1:' + names.map((k) => program[k]).join(':')
}
export function decode(key) {
  if (typeof key !== 'string' || !key.startsWith('plan1:')) return null
  const parts = key.split(':')
  const p = Object.fromEntries(names.map((k, i) => [k, parts[i + 1]]))
  try {
    return encode(p) === key ? p : null
  } catch {
    return null
  }
}
const shapes = { inline: '派生表', materialized: '物化聚合', lateral: '逐行聚合' }
const labels = { push: '提前过滤', filter: '独立过滤', case: '条件聚合', prune: '合并条件' }
export function programTitle(key) {
  const p = decode(key)
  return p ? shapes[p.shape] + ' · ' + labels[p.shared] : null
}
export function programRule(key) {
  const p = decode(key)
  if (!p) return null
  return (
    [
      shapes[p.shape],
      '相同条件采用' + labels[p.shared],
      '混合条件采用' + labels[p.mixed],
      p.join === 'left' ? '保留全部商品' : '只保留匹配商品',
      p.missing === 'zero' ? '缺失值补零' : '允许空值',
    ].join('，') + '。'
  )
}
function aggregate({ agg, where }, mode) {
  if (mode === 'push') return agg
  if (mode === 'case') {
    const expr = agg === 'count(*)' ? '1' : agg.slice(4, -1)
    return 'sum(CASE WHEN ' + where + ' THEN ' + expr + ' ELSE 0 END)'
  }
  return agg + ' FILTER (WHERE ' + where + ')'
}
export function compileProgram(cols, id, p) {
  const terms = [...new Set(cols.map((c) => c.where))]
  const mode = terms.length === 1 ? p.shared : p.mixed
  const predicates = ['campaign = ' + id]
  if (mode === 'push') predicates.push(terms[0])
  if (mode === 'prune') predicates.push('(' + terms.map((t) => '(' + t + ')').join(' OR ') + ')')
  const correlated = p.shape === 'lateral'
  if (correlated) predicates.push('product_id = p.id')
  const metrics = cols.map((c) => aggregate(c, mode) + '::bigint AS ' + c.k).join(',\n    ')
  const group = `(
  SELECT product_id,
    ${metrics}
  FROM ql_lines
  WHERE ${predicates.join(' AND ')}
  GROUP BY product_id
)`
  const materialized = p.shape === 'materialized'
  const source = materialized ? 'totals' : (correlated ? 'LATERAL ' : '') + group
  const fields = cols.map((c) => {
    const ref = 't.' + c.k
    return (p.missing === 'zero' ? 'COALESCE(' + ref + ', 0)' : ref) + ' AS ' + c.k
  })
  return `${materialized ? 'WITH totals AS MATERIALIZED ' + group + '\n' : ''}SELECT p.id, p.name, p.category,
  ${fields.join(',\n  ')}
FROM ql_products p
${p.join === 'left' ? 'LEFT' : 'INNER'} JOIN ${source} t ON ${correlated ? 'TRUE' : 't.product_id = p.id'}
ORDER BY p.id`
}
