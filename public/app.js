const $ = (s) => document.querySelector(s)
const main = $('main'),
  dialog = $('dialog')
const esc = (s) =>
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const ico = (s) => `<i data-lucide="${s}"></i>`
const icons = () => lucide.createIcons()
const act = (a, v = '') => `data-act="${a}" data-value="${esc(v)}"`
const btn = (a, label, icon, v = '', cls = 'btn') =>
  `<button class="${cls}" ${act(a, v)}>${icon ? ico(icon) : ''}${label}</button>`
const link = (a, label, v = '') => btn(a, label + ico('chevron-right'), null, v, 'link')
const tag = (s, c = '') => `<span class="tag ${c}">${s}</span>`
const pick = (id, opts, value, icon = 'layers') =>
  `<div class="select">${ico(icon)}<select id="${id}" aria-label="${{ campaign: '选择活动', job: '选择查询', category: '品类', mode: '策略来源', target: '目标活动', studio: '实验活动' }[id]}">${opts.map(([v, l]) => `<option value="${v}" ${String(value) === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>${ico('chevron-down')}</div>`
const formDate = (s) =>
  new Date(s)
    .toLocaleString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
    .replaceAll('/', '-')
const num = (n) => n.toLocaleString('zh-CN')
const currency = (n) =>
  '¥' + (n / 100).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const total = (a, k) => a.reduce((s, r) => s + r[k], 0)
const speed = (a) =>
  a.length ? (100 * (1 - total(a, 'after') / total(a, 'before'))).toFixed(1) : '—'
const fmt = (n) => (n == null ? '—' : n.toFixed(2))
const gain = (t) =>
  t.ok
    ? `<b class="${t.after <= t.before ? 'green' : 'warn'}">${t.after <= t.before ? '↓' : '↑'} ${Math.abs(speed([t])).toFixed(1)}%</b>`
    : '—'
const title = (h, desc, buttons = '') =>
  `<div class="head"><div><h1>${h}</h1><p>${desc}</p></div><div class="tools">${buttons}</div></div>`
const section = (name, right = '') => `<div class="section"><h2>${name}</h2>${right}</div>`
const stat = (label, value, unit, foot, icon, color = '', style = '') =>
  `<div class="card stat"><div class="row label"><span class="tile ${color}">${ico(icon)}</span>${label}</div><div class="metric ${style}">${value}<span>${unit}</span></div><small>${foot}</small></div>`
const table = (columns, rows) =>
  `<div class="scroll"><table><thead><tr>${columns.map((c) => '<th>' + c + '</th>').join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`
const nav = [
  ['优化概览', 'layout-dashboard'],
  ['经营报表', 'chart-column-big'],
  ['SQL 诊断', 'scan-line'],
  ['策略迭代', 'git-branch'],
  ['实验评测', 'flask-conical'],
  ['运行历史', 'history'],
  ['经营问数', 'message-square-text'],
  ['改写实验室', 'blocks'],
  ['学习实验', 'graduation-cap'],
]
let d,
  statusData,
  page = 0,
  job = 0,
  group = '全部',
  keyword = '',
  category = '全部品类',
  pn = 1,
  tab = 0,
  target,
  working = false
const options = () => statusData.campaigns.map((c) => [c.id, c.name + ' · ' + c.id])
const campaigns = () => pick('campaign', options(), d.campaign.id, 'calendar-days')
const runBtn = () => btn('setup', '运行优化', 'play', '', 'btn primary')
const modeText = (t) =>
  t.round
    ? '六轮对照 · ' + t.round + '/6'
    : t.frozen
      ? '冻结复测'
      : t.mode === 'adaptive'
        ? '模型反馈对照'
        : t.mode === 'evolve'
          ? '本地反馈对照'
          : t.mode === 'replay'
            ? '历史提案回放'
            : t.mode === 'manual'
              ? '手动组合'
              : t.mode === 'design'
                ? '本地组合搜索'
                : t.mode === 'interactive'
                  ? '离线交互'
                  : t.mode === 'compare'
                    ? '经验对照'
                    : t.mode === 'learn'
                      ? '经验搜索'
                      : t.mode === 'local'
                        ? '从头搜索'
                        : t.warning
                          ? '模型 + 规则'
                          : '模型改写'
function shell() {
  $('aside').innerHTML =
    `<div class="brand"><svg viewBox="0 0 40 40" fill="none"><path d="M3 25L20 35 37 25v6L20 41 3 31Z" fill="#219d99"/><path d="M3 15L20 25 37 15v6L20 31 3 21Z" fill="#3cd6bf"/><path fill-rule="evenodd" d="M20 0L38 10 20 20 2 10Z M20 6L13 10 20 14 27 10Z" fill="#76f5d4"/></svg>QueryLab</div>
  <nav><small>工作空间</small>${[0, 1, 6, 2, 7, 8, 3, 4, 5].map((j) => (j === 7 ? '<div class="divide"></div><small>实验管理</small>' : '') + btn('go', nav[j][0], nav[j][1], j, j === page ? 'active' : '')).join('')}</nav>
  <footer><div class="waves"><svg viewBox="0 0 220 128" preserveAspectRatio="none">${Array.from({ length: 20 }, (_, i) => `<path d="M-5 ${70 + i * 3} C50 ${70 - i * 3}, 120 ${165 - i * 6}, 230 ${12 + i * 4}" stroke="#38c5b4" stroke-opacity="${0.09 + i * 0.012}" fill="none" stroke-width=".8"/>`).join('')}</svg></div>
  ${btn('help', '使用指南', 'book-open', '', 'sidebtn')}
  <div class="profile"><span class="avatar">${ico('hard-drive')}</span><div>本地工作区<small>QueryLab　v3.0</small></div></div></footer>`
  $('header').innerHTML =
    `<button class="icon" aria-label="切换侧栏" data-act="menu">${ico('panel-left')}</button><span class="line hide"></span><span class="muted hide">工作空间</span><span class="muted hide">/</span><b>${nav[page][0]}</b><div class="push status"><i class="dot"></i>${esc(d?.engine || '本地数据库')}</div>${connectionButton()}<div class="line"></div><button class="icon" aria-label="使用指南" data-act="help">${ico('circle-help')}</button>`
}
function timeline() {
  if (!d.history.length)
    return `<div class="pad stack"><h3>V${d.version} · ${d.title}</h3><p>${d.rule}</p><p>本次复测冻结了历史策略，没有生成新候选。</p>${link('source', '查看来源实验', d.source)}</div>`
  return (
    '<div class="timeline">' +
    d.history
      .map(
        (t, i) =>
          `<button class="event" ${act('event', i)}><span class="symbol ${t.accepted ? 'ok' : ''}">${ico(t.accepted ? 'check' : 'x')}</span><span><b>${t.title}</b><small>${t.error === 'rows' ? '结果行数不一致' : t.error === 'null' ? '缺失值校验失败' : t.error ? '校验失败' : t.accepted ? '已晋升至 V' + t.version : '未通过性能门槛'}</small></span>${tag(t.accepted ? '采纳' : '拒绝', (t.accepted ? 'ok' : 'bad') + ' push')}</button>`,
      )
      .join('') +
    '</div>'
  )
}
function queryTable() {
  const filters = ['全部', '改进', '回归', '留出']
  const rows = d.results
    .map((t, i) => [t, i])
    .filter(([t]) => (page === 4 ? t.set === '留出' : group === '全部' || group === t.set))
  return `<div class="card">${section(page === 4 ? '留出集结果' : '查询明细', page === 4 ? '' : `<div class="segments">${filters.map((s) => btn('group', s + (s === '全部' ? '' : '集'), null, s, group === s ? 'on' : '')).join('')}</div>`)}
 ${table(
   ['查询任务', '数据集', '优化前 (ms)', '优化后 (ms)', '耗时变化', '结果校验', '操作'],
   rows.map(
     ([t, i]) =>
       `<tr ${act('job', i)}><td><span class="code">${t.id}</span>${t.title}</td><td>${tag(t.set + '集', t.set === '改进' ? 'blue' : t.set === '留出' ? 'purple' : '')}</td><td>${fmt(t.before)}</td><td>${fmt(t.after)}</td><td>${gain(t)}</td><td>${t.ok ? tag(ico('check') + ' 一致', 'ok') : tag('失败', 'bad')}</td><td>${link('job', '查看分析', i)}</td></tr>`,
   ),
 )}</div>`
}
function overview() {
  const ok = d.results.filter((r) => r.ok),
    n = ok.length || 1
  return (
    title(
      '优化概览',
      `${formDate(d.date)} · ${modeText(d)} · ${num(d.campaign.count)} 笔模拟订单`,
      campaigns() + runBtn(),
    ) +
    `<div class="grid stats">${stat('优化前平均耗时', fmt(total(ok, 'before') / n), 'ms', '原始 SQL · V0', 'clock-3')}
  ${stat('优化后平均耗时', fmt(total(ok, 'after') / n), 'ms', `当前策略 · V${d.version}`, 'zap', 'teal')}
  ${stat('平均耗时降幅', speed(ok) + '%', '', '相对原始 SQL', 'trending-down', 'purple', speed(ok) >= 0 ? 'green' : 'warn')}
  ${stat('结果一致性', ok.length, '/ ' + d.results.length, '逐行逐列校验', 'shield-check', 'orange')}</div>
  <div class="grid split"><div class="card chart">${section('查询耗时对比', `<div class="legend"><span><i style="--c:#6787ed"></i>优化前</span><span><i style="--c:#00a891"></i>优化后</span></div>`)}
  <div class="plot"><svg role="img" aria-label="各查询优化前后耗时，单位毫秒"></svg><div class="tooltip"></div></div></div>
  <div class="card">${section(d.memory?.ranked.length ? '经验验证' : '策略迭代', d.memory?.ranked.length ? '' : link('go', '查看全部', 3))}${d.memory?.ranked.length ? transferSummary(true) : timeline()}</div></div>` +
    queryTable()
  )
}
function plot() {
  const el = $('.plot')
  if (!el) return
  const w = el.clientWidth,
    h = el.clientHeight,
    H = h - 29,
    W = w - 55,
    list = d.results.filter((t) => t.ok)
  if (!list.length) return
  const top = Math.max(...list.map((t) => Math.max(t.before, t.after))),
    tick = Math.max(1, Math.ceil(top / 4 / 2) * 2)
  const x = (i) => 37 + (i * W) / (list.length - 1 || 1),
    y = (v) => H - (v / (4 * tick)) * (H - 28)
  let s = '<text x="11" y="12">ms</text>'
  for (let i = 0; i <= 4; i++) {
    const v = i * tick
    s += `<text x="24" y="${y(v) + 4}" text-anchor="end">${v}</text><line x1="37" x2="${w - 18}" y1="${y(v)}" y2="${y(v)}" stroke="#e1e7ee" stroke-dasharray="${i ? '4 4' : '0'}"/>`
  }
  for (const [key, color] of [
    ['before', '#6787ed'],
    ['after', '#00a891'],
  ]) {
    const path = list
      .map((t, i) =>
        i
          ? `C ${x(i - 0.6)} ${y(list[i - 1][key])} ${x(i - 0.4)} ${y(t[key])} ${x(i)} ${y(t[key])}`
          : `M ${x(i)} ${y(t[key])}`,
      )
      .join(' ')
    s +=
      `<defs><linearGradient id="${key}" x2="0" y2="1"><stop stop-color="${color}" stop-opacity=".18"/><stop offset="100%" stop-color="${color}" stop-opacity=".015"/></linearGradient></defs><path d="${path} L${x(list.length - 1)} ${H} L37 ${H} Z" fill="url(#${key})"/><path d="${path}" stroke="${color}" fill="none" stroke-width="2.4"/>` +
      list
        .map(
          (t, i) =>
            `<circle cx="${x(i)}" cy="${y(t[key])}" r="3.7" stroke-width="2.1" stroke="${color}" fill="white"/>`,
        )
        .join('')
  }
  s += list
    .map(
      (t, i) =>
        `<text x="${x(i)}" y="${h - 6}" text-anchor="middle">${t.id}</text><rect ${act('job', d.results.indexOf(t))} data-point="${i}" x="${x(i) - W / 16}" y="10" width="${W / 8}" height="${H}" fill="transparent" style="cursor:pointer"/>`,
    )
    .join('')
  el.querySelector('svg').innerHTML = `<g fill="#7b899d" font-size="${w < 400 ? 10 : 11}">${s}</g>`
  const tip = el.querySelector('.tooltip')
  el.onpointermove = (e) => {
    const i = Number(e.target.dataset.point),
      t = list[i]
    if (!t) {
      tip.style.display = 'none'
      return
    }
    tip.style.cssText = `display:block;top:15px;left:${Math.min(w - 170, x(i) + 12)}px`
    tip.innerHTML = `<b>${t.id} · ${t.title}</b><br>优化前　${fmt(t.before)} ms<br>优化后　${fmt(t.after)} ms`
  }
  el.onpointerleave = () => (tip.style.display = 'none')
}
window.addEventListener('resize', plot)
function filtered() {
  return d.products.filter(
    (p) =>
      (category === '全部品类' || category === p.category) &&
      (p.name + p.id).toLowerCase().includes(keyword.toLowerCase()),
  )
}
function reportRows() {
  const data = filtered(),
    pages = Math.max(1, Math.ceil(data.length / 10))
  return (
    table(
      ['商品 ID', '商品名称', '品类', '订单数', '成交件数', '销售额', '动销状态'],
      data
        .slice((pn - 1) * 10, pn * 10)
        .map(
          (p) =>
            `<tr><td class="code muted">${String(p.id).padStart(4, '0')}</td><td>${p.name}</td><td>${p.category}</td><td>${p.orders}</td><td>${p.qty}</td><td>${currency(p.amount)}</td><td>${p.qty ? tag('已动销', 'ok') : tag('未动销')}</td></tr>`,
        ),
    ) +
    `<div class="pager">共 ${data.length} 件商品<div class="row"><button class="btn" ${act('pn', -1)} ${pn === 1 ? 'disabled' : ''}>上一页</button>${pn} / ${pages}<button class="btn" ${act('pn', 1)} ${pn >= pages ? 'disabled' : ''}>下一页</button></div></div>`
  )
}
function report() {
  const a = d.products,
    n = a.filter((t) => t.qty).length
  return (
    title(
      '经营报表',
      '商品动销明细 · 合成数据，已剔除退款订单',
      campaigns() + btn('csv', '导出 CSV', 'download', '', 'btn primary'),
    ) +
    `<div class="grid stats">${stat('销售额', currency(total(a, 'amount') / 10000), '万', '人民币 · 全活动', 'wallet', 'teal')}${stat('成交件数', num(total(a, 'qty')), '件', '已支付且未退款', 'package')}${stat('动销商品', n, '/ ' + a.length, '包含零成交商品', 'shopping-bag', 'purple')}${stat('动销率', ((n / a.length) * 100).toFixed(1) + '%', '', '按商品数计算', 'chart-pie', 'orange')}</div>
 <div class="card">${section(
   '商品明细',
   `<div class="tools"><input type="search" id="search" value="${esc(keyword)}" placeholder="搜索商品名称或 ID">${pick(
     'category',
     ['全部品类', ...new Set(a.map((t) => t.category))].map((k) => [k, k]),
     category,
     'filter',
   )}${link('job', '查看 SQL', 0)}</div>`,
 )}<div id="rows">${reportRows()}</div></div>`
  )
}
const highlight = (s) =>
  '<pre>' +
  esc(s).replace(
    /\b(SELECT|FILTER|WHERE|LEFT|INNER|JOIN|AND|FROM|ON|AS|ORDER BY|GROUP BY|WITH|COALESCE|NOT|CASE|END|WHEN|THEN|ELSE)\b/g,
    '<strong>$1</strong>',
  ) +
  '</pre>'
function diagnose() {
  const t = d.results[job]
  const panels = ['原始 SQL', '策略 SQL']
    .map((l, i) => {
      const q = i ? t.candidate : t.original,
        plan = t.plans[i]
      return (
        `<div class="card pad stack"><div class="between"><h2>${l}　<span class="green">${fmt(i ? t.after : t.before)} ms</span></h2>${btn('copy', '复制', 'copy', i, 'link')}</div>` +
        (tab === 0
          ? highlight(q)
          : table(
              ['执行节点', '估计行数', '估计代价'],
              plan.map(
                (n) =>
                  `<tr><td style="padding-left:${10 + 12 * n.depth}px">${n.depth ? '↳ ' : ''}${esc(n.type)}<br><small>${esc(n.name)}</small></td><td>${n.rows}</td><td>${n.cost}</td></tr>`,
              ),
            )) +
        '</div>'
      )
    })
    .join('')
  return (
    title(
      'SQL 诊断',
      d.campaign.name + ' · ' + t.set + '集 · ' + t.rows + ' 行',
      pick(
        'job',
        d.results.map((t) => [t.id, t.id + ' · ' + t.title]),
        t.id,
        'file-code',
      ),
    ) +
    `<div class="stack"><div class="note">${t.ok ? '结果一致，耗时 ' + gain(t) : esc(t.reason)}　·　V${d.version}　${d.rule}</div>
 <div class="between"><h2>改写前后对比</h2><div class="segments">${['SQL 代码', '执行计划'].map((s, i) => btn('tab', s, null, i, tab === i ? 'on' : '')).join('')}</div></div>
 <div class="grid duo">${panels}</div>
 <div class="card">${section('配对计时', '<small>单位 ms · 预热后交替执行，取中位数</small>')}${table(
   ['版本', ...t.x.map((_, i) => '第 ' + (i + 1) + ' 轮')],
   [
     ['原始', t.x],
     ['策略', t.y],
   ].map(
     ([l, a]) =>
       '<tr><td>' + l + '</td>' + a.map((x) => '<td>' + fmt(x) + '</td>').join('') + '</tr>',
   ),
 )}</div></div>`
  )
}
function evolution() {
  return (
    title(
      '策略迭代',
      d.campaign.name + ' · ' + modeText(d) + ' · ' + formDate(d.date),
      btn('reuse', '跨活动复测', 'repeat-2') + runBtn(),
    ) +
    `<div class="stack"><div class="card pad stack"><div class="row">${tag('V' + d.version, 'ok')}<h2>当前策略 · ${d.title}</h2></div><p>${d.rule}</p>
 <div class="note">采纳条件　改进集和回归集全部一致，六项耗时中位数之和降低至少 5%，单项耗时上升不超过 20%。${d.evolution ? '先验收固定基准，再进行 4 轮对照。' : '每次搜索最多 4 轮。'}</div></div>
 ${studyPanel()}${transferSummary()}${rankingPanel()}
 ${['model', 'adaptive'].includes(d.mode) && d.history.some((t) => t.origin === 'model') ? `<div class="card pad between tools"><p>只复用首次模型提案。其余候选在本地生成，不再调用模型。</p>${btn('start', '回放首轮提案', 'repeat-2', 'replay')}</div>` : ''}
 ${
   d.history
     .map(
       (
         t,
         i,
       ) => `<article class="card pad stack" id="trial${i}"><div class="between"><h2><span class="muted">${d.evolution ? (i === 0 ? '基准' : '第 ' + i + ' 轮') : '0' + (i + 1)}　</span>${t.title}</h2>${t.accepted ? tag('采纳 · V' + t.version, 'ok') : tag('拒绝', 'bad')}</div>
 ${programTags(t.program)}
 ${t.reflection ? `<div class="note">${sourceNames[t.origin]} · ${esc(t.reflection)} ${esc(t.decision.note)}</div>` : ''}
 <p>${t.rule}${t.why ? '<br>' + (sourceNames[t.origin] || '提案依据') + ' · ' + esc(t.why) : ''}</p>
 ${
   t.decision
     ? `<details><summary>查看本轮候选排序依据</summary><p>本地建议　${esc(t.decision.suggested)}</p><p>计划代价与经验校正后的排序分数为 ${t.decision.score.toFixed(3)}，越低越优。</p><p>计时校正值　${
         Object.entries(t.decision.weights)
           .map(([k, v]) => esc(k) + ' ' + v)
           .join('，') || '本轮暂无可用的计时反馈'
       }</p></details>`
     : ''
 }
 ${t.program ? btn('edit-plan', '在实验室调整', 'sliders-horizontal', i, 'link') : ''}<h3 class="${t.accepted ? 'green' : 'warn'}">${esc(t.reason)}</h3>
 <details><summary>查看验证记录与 Q01 候选 SQL</summary>${table(
   ['模板', '当轮基准 (ms)', '候选 (ms)', '检查'],
   t.checks.map(
     (c) =>
       `<tr><td>${c.id}</td><td>${fmt(c.before)}</td><td>${fmt(c.after)}</td><td>${esc(c.error || '结果一致')}</td></tr>`,
   ),
 )}${highlight(t.sql)}</details></article>`,
     )
     .join('') ||
   '<div class="card pad">本次沿用冻结的历史策略。 ' +
     link('source', '查看来源实验', d.source) +
     '</div>'
 }</div>`
  )
}
function evaluation() {
  const a = d.results.filter((t) => t.set === '留出'),
    ok = a.filter((t) => t.ok),
    paired = ok.filter((t) => t.control),
    control = paired.map((t) => t.control)
  const url = '/api/export?uuid=' + d.uuid
  return (
    title(
      '实验评测',
      d.campaign.name + ' · V' + d.version + ' · ' + formDate(d.date),
      `<a class="btn" href="${url}">${ico('file-json')}原始 JSON</a><a class="btn" href="${url}&format=md">${ico('download')}导出报告</a>` +
        btn('print', '打印', 'printer'),
    ) +
    `<div class="grid stats">${stat('留出集一致性', ok.length, '/ 3', '未参与策略选择', 'shield-check', 'teal')}${stat('对原始 SQL 降幅', speed(ok) + '%', '', '限结果一致的模板', 'activity')}${stat('对固定策略降幅', speed(control) + '%', '', '负值代表耗时增加', 'git-compare', 'purple')}${stat('策略搜索耗时', (d.searchMs / 1000).toFixed(2), 's', '实验总计 ' + (d.elapsed / 1000).toFixed(2) + ' s', 'timer', 'orange')}</div>
 <div class="stack">${studyPanel(true)}${batchPanel()}${transferSummary()}${queryTable()}<div class="card">${section('固定策略对照', '<small>独立配对测量 · 9 轮</small>')}${table(
   ['查询任务', '固定预聚合 (ms)', '当前策略 (ms)', '耗时变化'],
   paired.map(
     (t) =>
       `<tr><td>${t.title}</td><td>${fmt(t.control.before)}</td><td>${fmt(t.control.after)}</td><td>${gain({ ...t.control, ok: true })}</td></tr>`,
   ),
 )}</div>
 <div class="card pad stack"><h2>实验条件</h2><p>${esc(d.engine)}　·　${num(d.campaign.count)} 笔模拟订单　·　${modeText(d)}　·　模型请求 ${d.usage.calls} 次，${d.usage.tokens ?? '未知'} tokens，未折算金额。</p>
 <p>先用 3 个改进模板和 3 个回归模板筛选策略，冻结后再测试 3 个留出模板。所有结果按商品 ID 排序，逐行逐列检查。预热后交替运行，计时包含结果传输，降幅按各模板中位数之和计算。固定策略使用 LEFT JOIN 和 COALESCE 预聚合。两组对照分别计时，数值会有波动。</p>
 <p>这些模板共用同一张商品表和订单表。结果限于本机和合成数据，反复查看同一留出集不构成新的盲测。</p>${link('reuse', '将当前策略用于其他活动')}</div></div>`
  )
}
function historyView() {
  return (
    title('运行历史', '选择一次实验，查看当时的 SQL、策略和评测结果。', runBtn()) +
    `<div class="card">${table(
      ['运行时间', '活动', '模式', '最终策略', '实验编号', ''],
      statusData.history.map(
        (r) =>
          `<tr ${act('open', r.uuid)}><td>${formDate(r.date)}</td><td>${r.campaign.name}</td><td>${modeText(r)}</td><td>V${r.version} · ${r.title}</td><td class="code muted">${r.uuid.slice(0, 8)}</td><td>${r.uuid === d.uuid ? tag('当前查看', 'ok') : link('open', '查看', r.uuid)}</td></tr>`,
      ),
    )}</div>`
  )
}
function render() {
  shell()
  main.innerHTML =
    (page !== 8 && d.warning ? '<div class="note">' + esc(d.warning) + '</div>' : '') +
    [
      overview,
      report,
      diagnose,
      evolution,
      evaluation,
      historyView,
      questions,
      studio,
      researchView,
    ][page]()
  icons()
  plot()
  if (page === 7) refreshPreview()
  if (page === 8) loadResearch()
}
function go(p) {
  page = p
  window.scrollTo(0, 0)
  if (innerWidth <= 1040) document.body.classList.remove('fold')
  render()
}
function modal(name, html) {
  dialog.innerHTML = `<div class="stack"><div class="between"><h2>${name}</h2><button class="icon" aria-label="关闭" data-act="close">${ico('x')}</button></div>${html}</div>`
  icons()
  dialog.showModal()
}
function setup(id, reuse = false) {
  target = id
  modal(
    reuse ? '冻结策略复测' : '运行优化实验',
    `<div>活动${pick('target', options(), target, 'calendar-days')}</div>` +
      (reuse
        ? `<p>复用 V${d.version} · ${d.title}，跳过策略搜索，在所选活动上重新执行全部评测。</p>`
        : `<div>策略来源${pick(
            'mode',
            [
              ['evolve', '本地反馈对照 · 每组 4 轮'],
              ['design', '本地组合搜索 · 分析 27 种方案'],
              ['learn', '经验搜索 · 优先复用历史策略'],
              ['compare', '经验对照 · 同时测试两种搜索'],
              ['local', '从头搜索 · 不使用历史记录'],
              ...(statusData.model
                ? [
                    ['adaptive', '模型反馈对照 · 最多 4 次请求'],
                    ['model', '大模型选策'],
                  ]
                : []),
            ],
            'evolve',
            'cpu',
          )}</div><p>反馈对照将执行固定基准验收，再比较静态和反馈两组。经验搜索优先验证其他活动选出的策略，验证失败会尝试其他候选。暂无可用经验时自动从头搜索。对照模式要求先在其他活动完成从头搜索。${statusData.model ? '选择模型时将向已配置的服务发送执行计划和合成数据的失败摘要。' : '未连接模型。可在右上角「模型设置」中填写自己的密钥。'}</p>`) +
      `<div class="note">使用本机合成数据。每次运行保留独立的 SQL、执行计划和计时记录。</div><div class="row">${btn('start', reuse ? '开始复测' : '开始运行', 'play', reuse ? 'yes' : '', 'btn primary push')}</div>`,
  )
}
function toast(s) {
  $('#toast').textContent = s
  $('#toast').style.display = 'block'
  setTimeout(() => ($('#toast').style.display = 'none'), 2800)
}
async function api(path, options) {
  const scoped = path === 'connection' || path === 'status' || path.startsWith('run?')
  const r = await fetch('/api/' + path, {
    ...options,
    redirect: 'error',
    headers: { ...options?.headers, ...(scoped ? sessionHeaders() : {}) },
  })
  if (!r.ok) throw Error((await r.json()).error || '请求失败，请检查服务是否还在运行。')
  return r.json()
}
async function openRun(id, p = 0) {
  d = await api('result?uuid=' + id)
  lastQuestion = ''
  answerData = null
  pn = 1
  keyword = ''
  category = '全部品类'
  group = '全部'
  job = tab = 0
  go(p)
}
dialog.addEventListener('close', clearField)
window.addEventListener('hashchange', () => {
  const section = location.hash
  if (d && !working && section === '#models') {
    history.replaceState(null, '', location.pathname)
    connectionWindow()
    return
  }
  if (d && !working && ['#research', '#ask', '#compare', '#studio', '#trace'].includes(section)) {
    history.replaceState(null, '', location.pathname)
    go(
      section === '#research'
        ? 8
        : section === '#studio'
          ? 7
          : section === '#trace'
            ? 3
            : section === '#ask'
              ? 6
              : 4,
    )
  }
})
async function monitor(afterBatch = false, afterDesign = false, afterResearch = false) {
  working = true
  try {
    for (;;) {
      statusData = await api('status')
      if (statusData.version !== '3.0') {
        dialog.close()
        main.innerHTML =
          '<div class="empty">此端口仍在运行旧版服务。<a class="btn primary" href="http://127.0.0.1:4175/">打开 QueryLab 3.0</a></div>'
        return
      }
      if (!statusData.progress) break
      const { pct, text } = statusData.progress
      if (!dialog.open)
        modal(
          '运行中',
          '<div id="phase"></div><div class="progress"><div></div></div><small>正在本机执行 SQL，请稍候。</small>',
        )
      if ($('#phase')) {
        $('#phase').textContent = text
        $('.progress div').style.width = pct + '%'
      }
      await new Promise((r) => setTimeout(r, 350))
    }
    dialog.close()
    if (statusData.history.length) {
      const openSettings = location.hash === '#models'
      if (afterResearch || location.hash === '#research') {
        const requested = new URLSearchParams(location.search).get('study')
        studyId =
          !afterResearch && statusData.research.includes(requested)
            ? requested
            : statusData.research[0]
        studyData = null
        studyStage = 4
        studyFilter = '全部'
      }
      const startTab =
        afterResearch || location.hash === '#research'
          ? 8
          : openSettings
            ? 7
            : afterBatch
              ? 4
              : afterDesign || location.hash === '#trace'
                ? 3
                : location.hash === '#studio'
                  ? 7
                  : location.hash === '#ask'
                    ? 6
                    : location.hash === '#compare'
                      ? 4
                      : 0
      if (location.hash) history.replaceState(null, '', location.pathname)
      const linkId = new URLSearchParams(location.search).get('run')
      const matched = !d && statusData.history.find((t) => t.uuid === linkId)
      await openRun(matched ? matched.uuid : statusData.history[0].uuid, startTab)
      if (openSettings) connectionWindow()
    } else
      main.innerHTML =
        '<div class="empty">未能加载实验，请检查本地服务。' +
        btn('retry', '重试', 'refresh-cw') +
        '</div>'
    if (statusData.lastError) toast(statusData.lastError)
  } finally {
    working = false
  }
}
function csv() {
  const rows = [
    ['商品ID', '商品名称', '品类', '订单数', '成交件数', '销售额（元）'],
    ...filtered().map((t) => [
      t.id,
      t.name,
      t.category,
      t.orders,
      t.qty,
      (t.amount / 100).toFixed(2),
    ]),
  ]
  const a = document.createElement('a')
  a.href = URL.createObjectURL(
    new Blob(['\ufeff' + rows.map((r) => r.join(',')).join('\r\n')], { type: 'text/csv' }),
  )
  a.download = 'QueryLab-' + d.campaign.id + '.csv'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 500)
}
dialog.oncancel = (e) => {
  if (working) e.preventDefault()
  else clearField()
}
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]')
  if (!el) return
  const { act: a, value: v } = el.dataset
  try {
    if (working) return
    switch (a) {
      case 'new-study':
        modal(
          '重新训练并评测',
          `<p>从 PostgreSQL 计划代价开始，在 100 项任务上学习，再用 40 项固定留出任务评测五个阶段。保留已有记录，不会发送模型请求。重复运行使用同一套任务。</p><div class="tools">${btn('close', '取消')}${btn('start-study', '开始本地实验', 'play', '', 'btn primary push')}</div>`,
        )
        break
      case 'start-study': {
        dialog.close()
        working = true
        await api('run?mode=research', { method: 'POST', headers: { 'X-QueryLab': '1' } })
        await monitor(false, false, true)
        break
      }
      case 'study-stage':
        studyStage = +v
        render()
        break
      case 'study-filter':
        studyFilter = v
        render()
        break
      case 'study-detail':
        studyDetail(+v)
        break
      case 'study-advice': {
        adviceId = studyData.uuid
        studioId = 1101
        go(7)
        break
      }
      case 'clear-advice':
        adviceId = null
        render()
        break
      case 'connection':
        connectionWindow()
        break
      case 'disconnect':
        await changeConnection('forget')
        break
      case 'switch-model':
        connectionWindow(activeConnection.service, true)
        break
      case 'service':
        connectionWindow(v, true)
        break
      case 'connect':
        await changeConnection('connect', v)
        break
      case 'cancel-model':
        if (activeConnection) connectionWindow()
        else dialog.close()
        break
      case 'to-studio':
        dialog.close()
        go(7)
        break
      case 'opt': {
        const [k, choice] = v.split(':')
        recipe[k] = choice
        render()
        break
      }
      case 'edit-plan':
        recipe = { ...d.history[+v].program }
        studioId = d.campaign.id
        go(7)
        break
      case 'reset-plan':
        recipe = { shape: 'inline', shared: 'push', mixed: 'filter', join: 'left', missing: 'zero' }
        render()
        break
      case 'preview':
        previewIndex = +v
        render()
        break
      case 'example':
        if (questionBusy) break
        $('#question').value = v
        await askQuestion()
        break
      case 'menu':
        document.body.classList.toggle('fold')
        plot()
        break
      case 'go':
        if ([5, 8].includes(+v)) statusData = await api('status')
        go(+v)
        break
      case 'close':
        clearField()
        dialog.close()
        break
      case 'group':
        group = v
        render()
        break
      case 'tab':
        tab = +v
        render()
        break
      case 'event':
        go(3)
        $('#trial' + v).scrollIntoView({ block: 'center' })
        $('#trial' + v + ' details:last-of-type').open = true
        break
      case 'job':
        job = +v
        go(2)
        break
      case 'copy':
        await navigator.clipboard.writeText(d.results[job][+v ? 'candidate' : 'original'])
        toast('SQL 已复制')
        break
      case 'pn':
        pn += +v
        $('#rows').innerHTML = reportRows()
        break
      case 'csv':
        csv()
        break
      case 'print':
        window.print()
        break
      case 'open':
        await openRun(v)
        break
      case 'source':
        await openRun(v, 3)
        break
      case 'round':
        await openRun(v, 4)
        $('.batch')?.scrollIntoView({ block: 'start' })
        break
      case 'batch': {
        target = d.campaign.id
        modal(
          '六轮搜索对照',
          `<div>目标活动${pick('target', options(), target, 'calendar-days')}</div><p>固定经验来源，交替运行从头搜索与经验搜索，连续执行六次。每次重新验证 9 个模板。运行期间请保持本机空闲。</p><div class="note">需要另一场活动的独立搜索记录。全程使用本地规则，预计需要约半分钟。</div><div class="row">${btn('start', '开始六轮对照', 'play', 'batch', 'btn primary push')}</div>`,
        )
        break
      }
      case 'setup':
        setup(d.campaign.id)
        break
      case 'reuse':
        setup(statusData.campaigns.find((c) => c.id !== d.campaign.id).id, true)
        break
      case 'retry':
      case 'start': {
        const fromStudio = ['manual', 'design', 'model', 'adaptive', 'evolve'].includes(v)
        if (fromStudio) target = studioId
        if (v === 'replay') target = d.campaign.id
        const mode =
          fromStudio || v === 'replay'
            ? v
            : v === 'batch'
              ? 'batch'
              : v === 'yes'
                ? 'local'
                : $('#mode')?.value || 'local'
        dialog.close()
        modal(
          '运行中',
          '<div id="phase">正在启动实验…</div><div class="progress"><div style="width:1%"></div></div><small>正在本机执行 SQL，请稍候。</small>',
        )
        working = true
        await api(
          'run?id=' +
            (target || 1101) +
            '&mode=' +
            mode +
            (v === 'adaptive' && adviceId ? '&lesson=' + adviceId : '') +
            (v === 'replay' ? '&source=' + d.uuid : '') +
            (v === 'yes' ? '&reuse=' + d.uuid : '') +
            (mode === 'manual' ? '&program=' + encodeURIComponent(JSON.stringify(recipe)) : ''),
          { method: 'POST', headers: { 'X-QueryLab': '1' } },
        )
        await monitor(
          ['batch', 'adaptive', 'evolve', 'replay'].includes(mode),
          fromStudio || mode === 'design' || mode === 'model',
        )
        break
      }
      case 'help':
        modal(
          '使用指南',
          `<p><b>01　查看业务结果</b><br>在经营报表筛选商品、查看动销和导出 CSV。选择未运行过的活动会提示启动实验。</p><p><b>02　追踪一条 SQL</b><br>点击图中的查询编号或明细表，比较改写前后的 SQL、执行计划和 9 轮计时。概览展示各正确模板计时中位数的平均值。</p><p><b>03　检查策略</b><br>策略迭代展示失败样本、候选 SQL 和采纳条件。可将已选策略冻结，在另一场活动上重测。实验评测支持导出原始 JSON 和报告。</p><p>在「学习实验」中用 100 项训练任务学习排序，点击阶段切换查看留出查询和退步案例。训练在本地完成，无需 API。数据均为合成数据。本地规则在预定义的 SQL 改写中搜索。在改写实验室中可以组合新策略。配置模型后可由模型提出改写参数，模型无法执行任意 SQL。</p>`,
        )
        break
    }
  } catch (err) {
    working = false
    dialog.close()
    toast(err.message)
  }
})
document.addEventListener('change', async (e) => {
  const { id, value } = e.target
  if (id === 'study-list') {
    studyId = value
    studyData = null
    studyStage = 4
    studyFilter = '全部'
    render()
  }
  if (id === 'campaign') {
    const next = statusData.history.find((t) => t.campaign.id === +value)
    e.target.value = d.campaign.id
    if (next) await openRun(next.uuid, page)
    else setup(+value)
  }
  if (id === 'studio') {
    studioId = +value
    render()
  }
  if (id === 'target') target = +value
  if (id === 'job') {
    job = d.results.findIndex((t) => t.id === value)
    render()
  }
  if (id === 'category') {
    category = value
    pn = 1
    $('#rows').innerHTML = reportRows()
  }
})
document.addEventListener('input', (e) => {
  if (e.target.id === 'search') {
    keyword = e.target.value
    pn = 1
    $('#rows').innerHTML = reportRows()
  }
})
shell()
icons()
monitor().catch((e) => {
  dialog.close()
  main.textContent = e.message
})
