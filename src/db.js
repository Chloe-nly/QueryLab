import { decode, compileProgram, programTitle } from './program.js'
import { PGlite } from '@electric-sql/pglite'
import pg from 'pg'

export const campaigns = [
  { id: 1101, name: '双十一大促', count: 12400 },
  { id: 618, name: '618 年中大促', count: 9200 },
  { id: 1212, name: '双十二返场', count: 6600 },
]
export const cases = [
  ['商品动销明细', '改进', 'qty', 'amount', 'orders'],
  ['退款商品统计', '改进', 'returns', 'lost'],
  ['会员专享销量', '改进', 'members', 'memberSales'],
  ['全价订单统计', '回归', 'regular', 'regularSales'],
  ['高客单商品', '回归', 'large', 'largeSales', 'largeQty'],
  ['净成交件数', '回归', 'net', 'qty', 'returns'],
  ['移动端成交分析', '留出', 'mobile', 'mobileSales', 'mobileQty'],
  ['折扣订单分析', '留出', 'promo', 'promoQty'],
  ['复购客户贡献', '留出', 'repeat', 'repeatSales', 'repeatQty'],
].map(([title, set, ...keys], i) => ({ id: 'Q0' + (i + 1), title, set, keys }))
const fields = {
  qty: ['sum(qty)'],
  amount: ['sum(qty * cents)'],
  orders: ['count(*)'],
  returns: ['sum(qty)', 'refunded', true],
  lost: ['sum(qty * cents)', 'refunded', true],
  members: ['count(*)', 'member'],
  memberSales: ['sum(qty * cents)', 'member'],
  regular: ['count(*)', 'NOT discounted'],
  regularSales: ['sum(qty * cents)', 'NOT discounted'],
  large: ['count(*)', 'qty * cents >= 50000'],
  largeSales: ['sum(qty * cents)', 'qty * cents >= 50000'],
  largeQty: ['sum(qty)', 'qty * cents >= 50000'],
  net: ['sum(CASE WHEN refunded THEN -qty ELSE qty END)', 'TRUE', true],
  mobile: ['count(*)', 'mobile'],
  mobileSales: ['sum(qty * cents)', 'mobile'],
  mobileQty: ['sum(qty)', 'mobile'],
  promo: ['count(*)', 'discounted'],
  promoQty: ['sum(qty)', 'discounted'],
  repeat: ['count(*)', 'returning_buyer'],
  repeatSales: ['sum(qty * cents)', 'returning_buyer'],
  repeatQty: ['sum(qty)', 'returning_buyer'],
}
export const strategies = {
  base: '逐商品关联查询',
  inner: '内连接预聚合',
  nullable: '外连接预聚合',
  safe: '保留零成交并补零',
  split: '按条件提前过滤',
  all: '全活动分组聚合',
}
export function strategyTitle(k) {
  return typeof k === 'string' && Object.hasOwn(strategies, k) ? strategies[k] : programTitle(k)
}
// Restrict the search to typed templates. Neither user input nor model text is SQL.
export function sql(job, id, strategy = 'base') {
  if (!campaigns.some((c) => c.id === id) || !cases.includes(job) || !strategyTitle(strategy))
    throw Error('未知的查询参数')
  const cols = job.keys.map((k) => {
    const [agg, cond, includeRefunds] = fields[k]
    return {
      k,
      agg,
      where: [!includeRefunds && 'NOT refunded', cond].filter(Boolean).join(' AND '),
    }
  })
  return compile(cols, id, strategy)
}
// A business question can combine these predicates. Text never becomes SQL.
const predicates = {
  paid: 'NOT refunded',
  refund: 'refunded',
  member: 'member',
  mobile: 'mobile',
  discount: 'discounted',
  repeat: 'returning_buyer',
}
export function reportSQL(id, strategy, filters) {
  if (
    !campaigns.some((c) => c.id === id) ||
    !strategyTitle(strategy) ||
    !Array.isArray(filters) ||
    filters.some((f) => typeof f !== 'string' || !Object.hasOwn(predicates, f))
  )
    throw Error('未知的查询参数')
  const where = [
    filters.includes('refund') ? 'refunded' : 'NOT refunded',
    ...filters.filter((f) => f !== 'refund').map((f) => predicates[f]),
  ].join(' AND ')
  return compile(
    ['qty', 'orders', 'amount'].map((k) => ({ k, agg: fields[k][0], where })),
    id,
    strategy,
  )
}
function compile(cols, id, strategy) {
  const spec = decode(strategy)
  if (spec) return compileProgram(cols, id, spec)
  if (strategy === 'base')
    return `SELECT p.id, p.name, p.category,
  ${cols
    .map(
      ({ agg, where, k }) => `COALESCE((SELECT ${agg} FROM ql_lines l
    WHERE l.product_id = p.id AND l.campaign = ${id}
      AND ${where}), 0)::bigint AS ${k}`,
    )
    .join(',\n  ')}
FROM ql_products p
ORDER BY p.id`
  const all = strategy === 'all'
  const pre = strategy === 'split' && cols.every((c) => c.where === cols[0].where)
  const join = strategy === 'inner' ? 'INNER' : 'LEFT'
  return `WITH totals AS (
  SELECT product_id,${all ? ' campaign,' : ''}
    ${cols.map(({ agg, where, k }) => `${agg}${pre ? '' : ' FILTER (WHERE ' + where + ')'}::bigint AS ${k}`).join(',\n    ')}
  FROM ql_lines${all ? '' : '\n  WHERE campaign = ' + id + (pre ? ' AND ' + cols[0].where : '')}
  GROUP BY product_id${all ? ', campaign' : ''}
)
SELECT p.id, p.name, p.category,
  ${cols.map(({ k }) => (strategy === 'nullable' ? 't.' + k : 'COALESCE(t.' + k + ', 0)') + ' AS ' + k).join(',\n  ')}
FROM ql_products p
${join} JOIN totals t ON p.id = t.product_id${all ? ' AND t.campaign = ' + id : ''}
ORDER BY p.id`
}
export async function connect(url = process.env.QUERYLAB_PG) {
  const db = url ? new pg.Client({ connectionString: url }) : new PGlite()
  if (url) await db.connect()
  const query = async (s) => (await db.query(s)).rows
  const version = (await query('SHOW server_version'))[0].server_version
  // Temporary relations shadow any permanent names. All DML explicitly targets pg_temp.
  for (const stmt of [
    'SET statement_timeout = 15000',
    `CREATE TEMP TABLE ql_products AS SELECT n AS id,
      (ARRAY['降噪耳机','随行杯','机械键盘','帆布背包','阅读灯','瑜伽垫','运动手表','露营椅'])[1+(n-1)%8]
      || ' ' || (ARRAY['Air','Pro','Lite','Max','Plus'])[1+((n-1)/8)%5] || ' ' || (1+(n-1)/40) AS name,
      (ARRAY['数码','家居','数码','出行','家居','运动','运动','出行'])[1+(n-1)%8] AS category
      FROM generate_series(1,240) n`,
    `CREATE TEMP TABLE ql_lines AS SELECT campaign, pid AS product_id,
      (1+(h/11)%4)::int AS qty, (900+pid*163%59900)::int AS cents,
      h%13=0 AS refunded, h%3=0 AS member, h%5<2 AS discounted,
      h%11<7 AS mobile, h%7<2 AS returning_buyer
    FROM (SELECT campaign, 1+((n*7919+campaign+((n*n)%173))%active) AS pid,
      abs(hashtext(campaign::text||'-'||n::text)::bigint) AS h
      FROM (VALUES (1101,12400,218),(618,9200,203),(1212,6600,192)) AS c(campaign,size,active)
      CROSS JOIN LATERAL generate_series(1,size) n) s`,
    'CREATE INDEX ON pg_temp.ql_lines(product_id)',
    'ANALYZE pg_temp.ql_products',
    'ANALYZE pg_temp.ql_lines',
  ])
    await query(stmt)
  return {
    query,
    engine: (url ? 'PostgreSQL ' : 'PGlite · PostgreSQL ') + version.split(' ')[0],
    close: () => (url ? db.end() : db.close()),
  }
}
