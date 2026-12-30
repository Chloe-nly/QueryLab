import { campaigns, reportSQL, strategyTitle } from './db.js'
import { pair, difference } from './engine.js'

const metrics = { amount: '销售额', qty: '成交件数', orders: '订单数', zero: '零成交商品' }
const conditions = {
  refund: '退款',
  member: '会员',
  mobile: '移动端',
  discount: '折扣',
  repeat: '复购',
}
const categories = ['数码', '家居', '运动', '出行']
const aliases = [/双十一|1101|双11/, /618|年中/, /双十二|1212|双12/]
export class QuestionError extends Error {}
const reject = (msg) => {
  throw new QuestionError(msg)
}
export function parseQuestion(text, defaultId) {
  if (typeof text !== 'string' || !text.trim() || text.length > 100)
    reject('请输入 1 到 100 个字的问题。')
  const q = text
    .normalize('NFKC')
    .replace(/\s+/g, '')
    .replace(/(不含|剔除|排除)退款(订单)?/g, '')
  const found = campaigns.filter((_, i) => aliases[i].test(q))
  const cats = categories.filter((c) => q.includes(c))
  if (found.length > 1 || cats.length > 1)
    reject('一次可选一个活动、一个品类。跨品类对比可以问「各品类销售额」。')
  // Decline unrecognised qualifiers instead of silently widening the query.
  const rest = q.replace(
    /双十一|双十二|双11|双12|年中大促|大促|返场|年中|618|1212|1101|数码|运动|出行|家居|退款额|退款|退货|会员|移动端|手机端|折扣|打折|复购|零成交|未动销|无销量|零销量|没有成交|没卖出|没有销量|成交件数|件数|销量|销售量|卖出|订单数|单量|订单|金额|销售额|成交额|营收|GMV|按品类|各品类|各个品类|哪个品类|按类别|各类别|品类分布|品类排行|品类|排行榜|排行|排名|查看|帮我|请问|查询|比较|统计|看看|哪些|哪个|什么|总计|合计|共有|一共|总|卖了|商品|产品|活动|多少|最高|最低|最多|最少|前|后|倒数|top|[一二三四五六七八九十0-9?？,，。个款名的类有是和与了单件元里中为按下]/gi,
    '',
  )
  if (rest)
    reject(
      '暂不支持「' +
        rest.slice(0, 16) +
        '」。可按活动和品类查询销售额、销量、订单数、退款或零成交商品。',
    )
  const filters = []
  if (/退款|退货/.test(q)) filters.push('refund')
  if (q.includes('会员')) filters.push('member')
  if (/移动端|手机端/.test(q)) filters.push('mobile')
  if (/折扣|打折/.test(q)) filters.push('discount')
  if (q.includes('复购')) filters.push('repeat')
  const zero = /零成交|未动销|无销量|零销量|没有成交|没卖出|没有销量/.test(q)
  const matches = [
    /件数|销量|销售量|卖出|卖了/.test(q) && 'qty',
    /订单数|单量|多少单/.test(q) && 'orders',
    /金额|销售额|成交额|退款额|营收|GMV/i.test(q) && 'amount',
  ].filter(Boolean)
  if (matches.length > 1) reject('一次只能查询一个指标，请将问题拆开。')
  const metric = zero ? 'zero' : matches[0] || (/订单/.test(q) ? 'orders' : null)
  if (!metric) reject('请指定指标，例如「双十二各品类销售额」或「数码商品销量前 5」。')
  const byCategory = /按品类|各品类|各个品类|哪个品类|按类别|各类别|品类分布|品类排行/.test(q)
  const ranked = q.replace(
    /(前|后|倒数|最高的?|最低的?|最多的?|最少的?)([一二三四五六七八九十])(?=名|个|款|$)/g,
    (_, p, n) => p + String('一二三四五六七八九十'.indexOf(n) + 1),
  )
  const limitText = ranked.match(/(?:前|后|倒数|top|最高的?|最低的?|最多的?|最少的?)(\d+)/i)?.[1]
  const limit = limitText === undefined ? (byCategory ? 4 : 10) : Number(limitText)
  if (limit < 1 || limit > 50) reject('排行榜可展示 1 至 50 项。')
  const id = found[0]?.id ?? defaultId
  if (!campaigns.some((c) => c.id === id)) reject('无法识别活动。')
  return {
    id,
    metric,
    byCategory,
    filters,
    category: cats[0] || '',
    limit,
    ascending: /最低|最少|倒数|后\d/.test(ranked),
  }
}

export async function answer(db, text, defaultId, strategy) {
  const spec = parseQuestion(text, defaultId)
  const { id, metric, category, filters, limit, ascending, byCategory } = spec
  const label = filters.includes('refund')
    ? { amount: '退款金额', qty: '退款件数', orders: '退款单数', zero: '无退款商品' }[metric]
    : metrics[metric]
  const campaign = campaigns.find((c) => c.id === id)
  const build = (key) => {
    const inner = reportSQL(id, key, filters)
    const value = metric === 'zero' ? '1' : metric
    const filter = [
      category && "category = '" + category + "'",
      metric === 'zero' && 'orders = 0',
    ].filter(Boolean)
    return `WITH per_item AS (
${inner}
)
SELECT ${byCategory ? 'category AS id, category AS name, SUM(' + value + ')::bigint' : 'id, name, ' + value} AS result
FROM per_item${filter.length ? '\nWHERE ' + filter.join(' AND ') : ''}${byCategory ? '\nGROUP BY category' : ''}
ORDER BY result ${ascending ? 'ASC' : 'DESC'}, id`
  }
  const original = build('base'),
    candidate = build(strategy)
  const expected = await db.query(original),
    rows = await db.query(candidate)
  const error = difference(expected, rows)
  const timing = error || original === candidate ? null : await pair(db, original, candidate, 5)
  const values = (error ? expected : rows).map((r) => ({
    id: r.id,
    name: r.name,
    value: Number(r.result),
  }))
  return {
    spec,
    label,
    campaign,
    segment: [
      filters.includes('refund') ? '退款订单' : '已剔除退款',
      ...filters.filter((k) => k !== 'refund').map((k) => conditions[k]),
      category || '全部品类',
    ].join(' · '),
    total: values.reduce((s, v) => s + v.value, 0),
    count: values.length,
    rows: values.slice(0, limit),
    timing,
    error,
    original,
    candidate,
    strategy: strategyTitle(strategy),
  }
}
