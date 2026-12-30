// Only factory-created, immutable tasks may be compiled. No input strings are SQL.
const ops = [
  'count(*)',
  'sum(qty)',
  'sum(qty * cents)',
  'min(cents)',
  'max(qty * cents)',
  'sum(CASE WHEN refunded THEN -qty ELSE qty END)',
]
const train = [
  'NOT refunded',
  'member',
  'discounted',
  'qty >= 3',
  'refunded',
  'qty * cents >= 50000',
  'cents < 20000',
  'NOT discounted',
]
const held = [
  'mobile AND returning_buyer',
  'mobile AND NOT returning_buyer',
  'NOT mobile AND returning_buyer',
  'NOT mobile AND NOT returning_buyer',
  '(mobile OR returning_buyer)',
  '(mobile <> returning_buyer)',
]
const families = ['共同条件', '混合条件', '共享前缀', '多组指标', '部分重叠']
const valid = new WeakSet()
export const protocol = 'scope-2'
export function workload(split) {
  if (!['train', 'test'].includes(split)) throw Error('无效分组')
  const test = split === 'test',
    out = []
  const widths = test ? [5, 26, 108, 240] : [3, 15, 55, 156, 240]
  for (let round = 0; round < widths.length; round++) {
    for (let j = 0; j < (test ? 10 : 20); j++) {
      const family = j % 5,
        g = Math.floor(j / 5)
      const width = widths[(round + j + g) % widths.length]
      const lo = width === 240 ? 1 : 1 + ((j * 41 + round * 67 + 11) % (241 - width))
      const campaign = test ? 1212 : (j + round) % 2 ? 618 : 1101
      const a = (test ? held : train)[j % (test ? held.length : train.length)]
      const pool = train.filter((t) => t !== a && t !== 'NOT ' + a && a !== 'NOT ' + t)
      const b = pool[(j + 3) % pool.length],
        c = pool[(j + 5) % pool.length]
      const patterns = [
        [a, a, a],
        [a, b],
        [a + ' AND ' + b, a + ' AND ' + c, a],
        [a, a, b, b],
        [a, b, c, a],
      ]
      const metrics = patterns[family].map((where, k) =>
        Object.freeze({
          where,
          op: ops[(g + round + 2 * k + Math.floor(k / 3) + family) % ops.length],
          index: k,
        }),
      )
      const task = Object.freeze({
        id: (test ? 'H' : 'T') + String(out.length + 1).padStart(3, '0'),
        campaign,
        family: families[family],
        lo,
        hi: lo + width - 1,
        width,
        metrics: Object.freeze(metrics),
      })
      valid.add(task)
      out.push(task)
    }
  }
  return out
}

function partitions(list) {
  if (!list.length) return [[]]
  const [head, ...tail] = list
  return partitions(tail).flatMap((groups) => [
    [[head], ...groups],
    ...groups.map((_, i) => groups.map((g, k) => (k === i ? [head, ...g] : g))),
  ])
}
const scope = (q, field) => (q.width === 240 ? '' : field + ' BETWEEN ' + q.lo + ' AND ' + q.hi)
const wrap = (q, fields, joins) =>
  'SELECT p.id,\n  ' +
  fields.join(',\n  ') +
  '\nFROM ql_products p' +
  joins +
  (q.width === 240 ? '' : '\nWHERE ' + scope(q, 'p.id')) +
  '\nORDER BY p.id'
export function original(q) {
  if (!valid.has(q)) throw Error('未注册的查询')
  return wrap(
    q,
    q.metrics.map(
      (m) =>
        'COALESCE((SELECT ' +
        m.op +
        ' FROM ql_lines WHERE product_id = p.id AND campaign = ' +
        q.campaign +
        ' AND ' +
        m.where +
        '), 0)::bigint AS m' +
        m.index,
    ),
    '',
  )
}
function build(q, groups, style) {
  const cols = [],
    joins = []
  for (const [i, group] of groups.entries()) {
    const terms = [...new Set(group.map((m) => m.where))]
    const single = terms.length === 1 && style !== 'fixed'
    const pred = ['campaign = ' + q.campaign]
    if (style === 'lateral') pred.push('product_id = p.id')
    if (style !== 'lateral' && style !== 'fixed' && q.width !== 240)
      pred.push(scope(q, 'product_id'))
    if (single) pred.push(terms[0])
    else if (style === 'prune') pred.push('(' + terms.map((t) => '(' + t + ')').join(' OR ') + ')')
    const expressions = group.map((m) => {
      const name = 'm' + m.index
      cols[m.index] = 'COALESCE(t' + i + '.' + name + ', 0)::bigint AS ' + name
      return m.op + (single ? '' : ' FILTER (WHERE ' + m.where + ')') + ' AS ' + name
    })
    const lateral = style === 'lateral'
    joins.push(
      'LEFT JOIN ' +
        (lateral ? 'LATERAL ' : '') +
        '(\n  SELECT ' +
        (lateral ? '' : 'product_id, ') +
        expressions.join(',\n    ') +
        '\n  FROM ql_lines\n  WHERE ' +
        pred.join(' AND ') +
        (lateral ? '' : '\n  GROUP BY product_id') +
        '\n) t' +
        i +
        ' ON ' +
        (lateral ? 'TRUE' : 't' + i + '.product_id = p.id'),
    )
  }
  return wrap(q, cols, '\n' + joins.join('\n'))
}

// Generate disjoint metric groups recursively, then order by number of scans
// and predicate sharing. Limit optimizer work before looking at any timings.
export function generate(q) {
  if (!valid.has(q)) throw Error('未注册的查询')
  const plans = new Map()
  const add = (groups, style) => {
    const text = build(q, groups, style)
    if (plans.has(text)) return
    const key = style + '-' + groups.map((g) => g.map((m) => m.index).join('')).join('.')
    const label = {
      fixed: '固定预聚合',
      lateral: '按商品聚合',
      range: '范围预聚合',
      prune: '条件并集预筛',
    }[style]
    plans.set(text, {
      key,
      text,
      style,
      groups: groups.length,
      label: groups.length > 1 ? '拆分 ' + groups.length + ' 组 · ' + label : label,
    })
  }
  for (const style of ['fixed', 'lateral', 'range', 'prune']) add([q.metrics], style)
  const sharing = (groups) => groups.reduce((n, g) => n + new Set(g.map((m) => m.where)).size, 0)
  const rest = partitions(q.metrics)
    .filter((g) => g.length > 1)
    .sort((a, b) => sharing(a) - sharing(b) || a.length - b.length)
  for (const groups of rest) {
    add(groups, 'range')
    add(groups, 'prune')
    if (plans.size >= 9) break
  }
  return [...plans.values()].slice(0, 9)
}
