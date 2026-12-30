// Loaded before app.js. These functions share the navigation and formatting helpers.
function transferSummary(compact = false) {
  const m = d.memory,
    c = d.comparison
  if (!m) return ''
  if (!m.ranked.length) return '<div class="note">暂无适用的历史经验，本次已从头搜索。</div>'
  const accepted = d.history[0]?.accepted
  const summary = `<div class="between"><div class="row">${tag('跨活动', 'ok')}<h3>历史策略${accepted ? '通过验证' : '未通过验证'}</h3></div>${compact ? link('go', '查看依据', 3) : ''}</div>
    <p>参考 ${m.sources.length} 次搜索，首选「${m.ranked[0].title}」。</p>`
  const times = c
    ? [
        [c.searchMs, c.history.length, '从头搜索'],
        [d.searchMs, d.history.length, '经验搜索'],
      ]
    : []
  const pct = c ? 100 * (1 - d.searchMs / c.searchMs) : 0
  const bars = c
    ? `<div class="comparebars">${times.map(([ms, n, title], i) => `<div><small>${title} · ${n} 轮</small><span><i style="width:${(ms / Math.max(c.searchMs, d.searchMs, 1)) * 100}%;background:${i ? '#00aa95' : '#7393ed'}"></i></span><b>${(ms / 1000).toFixed(2)} s</b></div>`).join('')}</div>
   <p>搜索耗时${pct >= 0 ? '减少' : '增加'} <b class="${pct >= 0 ? 'green' : 'warn'}">${Math.abs(pct).toFixed(1)}%</b>，不含最终评测。</p>`
    : ''
  if (compact) return `<div class="transfer">${summary}${bars || timeline()}</div>`
  return `<div class="card pad stack">${summary}${bars}
    ${
      c
        ? `<p>本次先运行${c.coldFirst ? '从头搜索' : '经验搜索'}。从头搜索选出「${c.title}」，经验搜索选出「${d.title}」。两组均通过的留出查询有 ${c.held.filter((t) => t.ok).length}/3 项。</p>
      ${table(
        ['留出模板', '结果校验', '两组最终 SQL', '从头 / 经验耗时'],
        c.held.map(
          (t) =>
            `<tr><td>${t.id}</td><td>${t.ok ? '均通过' : '有差异'}</td><td>${t.identical ? '相同' : '不同'}</td><td>${t.times ? fmt(t.times.before) + ' / ' + fmt(t.times.after) + ' ms' : t.identical ? '相同 SQL，免重复比较' : '校验失败'}</td></tr>`,
        ),
      )}
      <details><summary>从头搜索的 ${c.history.length} 轮记录</summary>${c.history.map((t) => `<p>${t.title} · ${t.accepted ? '采纳' : '拒绝'}　${esc(t.reason)}</p>`).join('')}</details>`
        : ''
    }
    <details><summary>查看经验来源和跳过的错误策略</summary>
      <p>仅使用其他活动在同一数据库引擎上的独立搜索记录。按各策略最终胜出的次数排序，忽略留出成绩、冻结复测及经过经验引导的实验。</p>
      ${m.failures.map((f) => `<p>${f.title} · ${f.count} 次结果错误　${esc(f.reason)}</p>`).join('')}
      ${m.sources.map((s) => `<p>${link('source', s.name + ' · ' + s.uuid.slice(0, 8), s.uuid)}</p>`).join('')}
    </details></div>`
}

let lastQuestion = '',
  answerData = null,
  questionBusy = false
function questions() {
  const examples = [
    '双十二各品类销售额',
    '双十一数码商品销量前 5',
    '618 零成交商品',
    '各品类会员退款金额',
    '移动端折扣订单数前 8',
  ]
  return (
    title('经营问数', '默认 ' + d.campaign.name + ' · ' + d.title, campaigns()) +
    `<div class="stack"><div class="card askBox stack">
 <div class="between"><div class="row"><span class="tile teal">${ico('message-square-text')}</span><h2>想查什么经营数据？</h2></div>${tag('本地解析', 'ok')}</div>
 <form id="ask-form" class="row"><input id="question" autocomplete="off" aria-label="输入经营问题" maxlength="100" required placeholder="例如，双十二各品类会员销售额" value="${esc(lastQuestion)}"><button class="btn primary" type="submit">${ico('arrow-up-right')}查询</button></form>
 <div class="tools examples">${examples.map((q, i) => btn('example', q, null, q, 'btn')).join('')}</div>
 <details><summary>支持哪些提问？</summary><p>一次选择一场活动和一个指标。可按商品排名或按品类汇总销售额、销量、订单数和零成交商品，也可叠加会员、移动端、复购、折扣、退款条件。品类可选数码、家居、运动或出行。排行最多 50 项。当前采用关键词规则，提问后请核对结果上方的条件。</p></details>
 </div><div id="answer" aria-live="polite">${answerData ? answerView() : `<div class="card pad stack"><h2>查询如何验证</h2><p>系统会先运行原始查询，再把当前策略应用到你的问题上。两组完整结果逐行一致后才对比速度。如果出现差异，页面会显示原始结果。</p>${link('go', '查看当前策略', 3)}</div>`}</div></div>`
  )
}
function answerView() {
  const {
    spec: s,
    campaign,
    label,
    segment,
    total,
    count,
    rows,
    timing: t,
    original,
    candidate,
    error,
    strategy,
  } = answerData
  const money = s.metric === 'amount'
  const display = (n) => (money ? currency(n) : num(n) + (s.metric === 'orders' ? ' 单' : ' 件'))
  const top = Math.max(1, ...rows.map((r) => r.value))
  const zero = s.metric === 'zero' && !s.byCategory
  return `<div class="stack">
 <div class="card pad stack">
 <div class="between"><h2>${campaign.name} · ${label}</h2>${error ? tag('已回退原始结果', 'bad') : tag(ico('check') + ' 全量结果一致', 'ok')}</div>
 <p>${segment} · 按${s.byCategory ? '品类' : '商品'}${zero ? '列出' : s.ascending ? '升序' : '降序'} · 模拟数据</p>
 <div class="between"><div><small>全部匹配结果合计</small><div class="metric green">${display(total)}</div></div><small>展示 ${rows.length} / ${count} 项</small></div>
 ${rows.length ? `<div class="rank">${rows.map((r, i) => `<div><small>${i + 1}</small><b>${esc(r.name)}</b><span class="${zero ? 'blank' : ''}">${zero ? '' : `<i style="width:${(100 * r.value) / top}%"></i>`}</span><strong>${zero ? 'ID ' + r.id : display(r.value)}</strong></div>`).join('')}</div>` : '<p>当前条件下没有匹配结果。</p>'}
 </div>
 <div class="card pad stack"><h2>本次 SQL 验证</h2>
 <p>${strategy}　·　${error ? '校验失败，' + esc(error.reason) : t ? '原始 ' + fmt(t.before) + ' ms　→　策略 ' + fmt(t.after) + ' ms　' + gain({ ...t, ok: true }) + '　·　5 轮中位数' : '原始与策略 SQL 相同，无需重复测量。'}</p>
 <details><summary>展开两条实际查询</summary><div class="grid duo"><div><h3>原始 SQL</h3>${highlight(original)}</div><div><h3>策略 SQL</h3>${highlight(candidate)}</div></div></details></div></div>`
}
async function askQuestion() {
  if (questionBusy || !$('#question')) return
  const text = $('#question').value.trim()
  if (!text) return
  const box = $('#answer')
  questionBusy = true
  lastQuestion = text
  answerData = null
  $('#ask-form button').disabled = true
  box.innerHTML = '<div class="note">正在执行 SQL 并核对结果…</div>'
  try {
    const response = await api('ask', {
      method: 'POST',
      headers: { 'X-QueryLab': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, uuid: d.uuid }),
    })
    if (!box.isConnected) return
    answerData = response
    box.innerHTML = answerView()
    icons()
  } catch (e) {
    box.innerHTML = '<div class="note">' + esc(e.message) + '</div>'
  } finally {
    questionBusy = false
    if ($('#ask-form button')) $('#ask-form button').disabled = false
  }
}
document.addEventListener('submit', (e) => {
  if (e.target.id === 'ask-form') {
    e.preventDefault()
    askQuestion()
  }
})
function batchPanel() {
  const b = d.batch
  if (!b) {
    const prev = statusData.history.find((t) => t.campaign.id === d.campaign.id && t.round === 6)
    return `<div class="card section"><h2>多轮搜索对照</h2><div class="tools">${prev ? link('round', '查看最近六轮', prev.uuid) : ''}${btn('batch', '运行六轮对照', 'repeat-2')}</div></div>`
  }
  const peak = Math.max(...b.rows.flatMap((r) => [r.cold, r.warm]))
  return `<div class="card pad stack batch"><div class="between tools"><h2>六轮搜索对照</h2><div class="tools no-print"><a class="btn" href="/api/export?uuid=${d.uuid}&format=batch">${ico('download')}导出六轮报告</a>${btn('batch', '重新对照', 'repeat-2')}</div></div>
 <div class="note">搜索耗时中位数从 <b>${b.cold} ms</b> 变为 <b>${b.warm} ms</b>，${b.gain >= 0 ? '减少' : '增加'} <b>${Math.abs(b.gain).toFixed(1)}%</b>。经验搜索在 ${b.wins}/6 轮用时更短，两组共同通过 ${b.correct}/18 项留出检查。</div>
 <div class="between tools"><small>策略搜索耗时（ms）</small><div class="legend"><span><i style="--c:#7393ed"></i>从头搜索</span><span><i style="--c:#00a891"></i>经验搜索</span></div></div>
 <div>${b.rows
   .map(
     (
       r,
       i,
     ) => `<button class="arm ${d.uuid === r.uuid ? 'active' : ''}" ${act('round', r.uuid)} title="查看本轮详情">
 <span>第 ${i + 1} 轮<small>${r.coldFirst ? '从头优先' : '经验优先'}</small></span>
 <span class="bars">${[r.cold, r.warm].map((ms) => `<span><i style="width:${(ms / peak) * 100}%"></i><b>${ms}</b></span>`).join('')}</span>
 <span class="hide">${r.coldSteps} → ${r.warmSteps} 个候选</span>${ico('chevron-right')}</button>`,
   )
   .join('')}</div>
 <p>每轮使用相同的 3 个留出模板。共 ${b.identical} 轮产生完全相同的留出 SQL。计时仅覆盖策略搜索，点击任一轮可查看该次的 SQL 和评测详情。</p></div>`
}
