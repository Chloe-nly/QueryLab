const dimensionNames = {
  shape: '聚合方式',
  shared: '相同筛选条件',
  mixed: '混合筛选条件',
  join: '商品连接',
  missing: '缺失指标',
}
const labels = {
  inline: '派生表',
  materialized: '物化结果',
  lateral: '逐商品聚合',
  push: '提前过滤',
  filter: '独立过滤',
  case: '条件聚合',
  prune: '按条件并集预筛',
  left: '保留全部商品',
  inner: '仅保留匹配商品',
  zero: '补零',
  null: '保留 NULL',
}
const sourceNames = {
  baseline: '固定基准',
  adaptive: '本地反馈',
  replay: '历史提案',
  planner: '本地计划分析',
  model: '模型生成',
  interactive: '离线交互',
  manual: '手动组合',
  memory: '历史经验',
  rules: '本地规则',
}
let recipe = null,
  studioId = null,
  previewIndex = 0,
  previewRevision = 0
function programTags(p) {
  if (!p) return ''
  return (
    '<div class="tools">' +
    Object.keys(dimensionNames)
      .map((k) => tag(labels[p[k]], 'blue'))
      .join('') +
    '</div>'
  )
}
function studio() {
  if (!recipe)
    recipe = {
      ...(d.program || {
        shape: 'inline',
        shared: 'push',
        mixed: 'filter',
        join: 'left',
        missing: 'zero',
      }),
    }
  studioId ??= d.campaign.id
  const config = Object.entries(statusData.schema)
    .map(
      ([k, opts]) =>
        `<label>${dimensionNames[k]}<div class="segments">${opts.map((o) => btn('opt', labels[o], null, k + ':' + o, recipe[k] === o ? 'on' : '')).join('')}</div></label>`,
    )
    .join('')
  const recent = statusData.history
    .filter(
      (t) =>
        ['evolve', 'adaptive', 'replay', 'model', 'interactive', 'manual', 'design'].includes(
          t.mode,
        ) && !t.frozen,
    )
    .slice(0, 5)
  return (
    title(
      '改写实验室',
      '预览改写后的 SQL，运行查询并验证效果。',
      pick('studio', options(), studioId, 'calendar-days'),
    ) +
    `<div class="stack">
 <div class="card pad stack"><div class="between tools"><div class="row"><span class="tile teal">${ico('git-compare')}</span><h2>反馈搜索与静态对照</h2></div>${tag('每组 4 轮', 'blue')}</div>
 <p>先用固定预聚合建立基准，再让两组分别按预定顺序和实际反馈选择候选。冻结后比较原始查询、固定预聚合、首轮提案和两组最终策略。</p>
 <div class="tools">${btn('start', '运行本地对照', 'play', 'evolve', 'btn primary')}${statusData.model ? btn('start', '运行模型对照', 'brain-circuit', 'adaptive') : btn('connection', '连接模型', 'plug')}</div>
 ${adviceId ? `<div class="note">模型对照将附加实验 ${esc(adviceId.slice(0, 8))} 的全商品训练耗时比与建议。只作用于这里的「运行模型对照」。 ${btn('clear-advice', '移除建议', null, '', 'link')}</div>` : ''}
 <small>本地对照无需密钥。模型对照会向所选服务发送合成 SQL、计划和筛选反馈，最多 4 次请求，可能产生费用。</small></div>
 <div class="grid studio-layout">
 <div class="card pad stack"><div class="between"><h2>组合策略</h2>${btn('reset-plan', '恢复默认', 'rotate-ccw', '', 'link')}</div>
 <div class="config">${config}</div>
 <div id="caution"></div>
 <button class="btn primary full" ${act('start', 'manual')}>${ico('play')}验证当前组合</button></div>
 <div class="card pad stack"><div class="between tools"><h2>SQL 预览</h2><div class="segments">${['Q01 动销', 'Q06 净成交'].map((v, i) => btn('preview', v, null, i, previewIndex === i ? 'on' : '')).join('')}</div></div>
 <div id="preview" aria-live="polite">正在生成 SQL…</div>
 <small>SQL 由服务端根据上述参数生成。预览不会执行查询。</small></div></div>
 <div class="grid duo">
 <div class="card pad stack"><div class="row"><div class="tile teal">${ico('workflow')}</div><h2>本地组合搜索</h2></div>
 <p>保留所有商品并补零，分析 27 种组合的执行计划，最多实测 4 种。按正确性和实际耗时决定晋升。</p>
 ${btn('start', '自动搜索', 'sparkles', 'design', 'btn primary')}</div>
 <div class="card pad stack"><div class="row"><div class="tile purple">${ico('brain-circuit')}</div><h2>大模型改写</h2>${tag(statusData.model ? '已配置' : '未配置', statusData.model ? 'ok' : '')}</div>
 ${statusData.model ? `<p>使用 ${esc(activeConnection.model)} 处理 Q01、Q06 的 SQL、执行计划和验证摘要。最多 4 次请求，可能产生费用。</p><div class="tools">${btn('start', '调用模型并验证', 'sparkles', 'model', 'btn primary')}${btn('connection', '管理连接', 'settings-2')}</div>` : `<p>使用自己的 DeepSeek 或其他兼容服务。密钥仅在本机临时使用。未连接时仍可运行本地搜索。</p>${btn('connection', '连接我的模型', 'plug', '', 'btn primary')}`}
 </div></div>
 ${
   recent.length
     ? `<div class="card">${section('近期改写实验', link('go', '全部记录', 5))}${table(
         ['时间', '活动', '来源', '最终策略', ''],
         recent.map(
           (t) =>
             `<tr ${act('source', t.uuid)}><td>${formDate(t.date)}</td><td>${t.campaign.name}</td><td>${modeText(t)}</td><td>V${t.version} · ${t.title}</td><td>${link('source', '查看过程', t.uuid)}</td></tr>`,
         ),
       )}</div>`
     : ''
 }</div>`
  )
}
async function refreshPreview() {
  const seq = ++previewRevision
  const box = $('#preview')
  if (!box) return
  const risks = []
  if (recipe.join === 'inner') risks.push('内连接可能漏掉零成交商品')
  if (recipe.missing === 'null') risks.push('NULL 可能与原始报表中的零值不一致')
  $('#caution').innerHTML = risks.length
    ? '<p class="warn">' + risks.join('。') + '。验证未通过时将保留原查询。</p>'
    : '<p>六个筛选模板必须全部正确，合计耗时至少降低 5%，单项退步不超过 20%。</p>'
  try {
    const result = await api(
      'preview?id=' + studioId + '&program=' + encodeURIComponent(JSON.stringify(recipe)),
      { method: 'POST', headers: { 'X-QueryLab': '1' } },
    )
    if (seq === previewRevision && box.isConnected)
      box.innerHTML = highlight(result.examples[previewIndex].sql)
  } catch (err) {
    if (seq === previewRevision) box.textContent = err.message
  }
}
function rankingPanel() {
  if (!d.ranking) return ''
  const rows = d.ranking.map((r, i) => {
    const [_, shape, shared, mixed] = r.key.split(':')
    const trial = d.history.find((t) => t.key === r.key)
    return `<tr><td>${i + 1}</td><td>${labels[shape]}</td><td>${labels[shared]}</td><td>${labels[mixed]}</td><td>${r.cost}</td><td>${trial ? tag(trial.accepted ? '采纳' : '拒绝', trial.accepted ? 'ok' : 'bad') : '未实测'}</td></tr>`
  })
  return `<details class="card pad"><summary>展开 ${rows.length} 种组合的执行计划估计代价</summary><p>累计六个筛选模板的估计代价，仅用于优先选择候选。为覆盖不同过滤和聚合方式，实测顺序可能与排名不同。</p>${table(['排名', '聚合方式', '相同条件', '混合条件', '估计代价', '实测结果'], rows)}</details>`
}

function studyPanel(detail = false) {
  const e = d.evolution
  if (!e) return ''
  const rows = e.summary
  const [, fixed, first, control, chosen] = rows
  const max = Math.max(...rows.map((r) => r.total || 0), 0.001)
  const delta = (r) => {
    if (!r.total || !chosen.total) return '未全部通过'
    const n = 100 * (chosen.total / r.total - 1)
    return Math.abs(n) < 0.05
      ? '耗时持平'
      : '耗时' + (n > 0 ? '增加 ' : '减少 ') + Math.abs(n).toFixed(1) + '%'
  }
  const same = e.held.every(
    (h) => !h.rows[4].error && (h.rows[3].sameAs || h.rows[3].label) === h.rows[4].sameAs,
  )
  const verdict = same
    ? '两组在留出集生成相同 SQL，结果持平。'
    : '反馈搜索相对静态搜索' + delta(control) + '。'
  const intro =
    d.mode === 'replay'
      ? '重测历史模型首个提案，后续由本地搜索完成。'
      : d.mode === 'adaptive'
        ? '模型提出参数，遇到停止信号或不可用的提案时由本地搜索补充。'
        : '两组使用本地计划分析，不调用模型。'
  return `<section class="card pad stack study">
 <div class="between tools"><div class="row"><span class="tile teal">${ico('git-compare')}</span><h2>留出集同轮对照</h2></div>${link('go', detail ? '查看策略迭代' : '查看完整评测', detail ? 3 : 4)}</div>
 <div class="study-summary"><h3>${verdict}</h3><p>相对首轮提案${delta(first)}，相对固定预聚合${delta(fixed)}。</p></div>
 <div class="study-bars">${rows.map((r, i) => `<div class="study-bar"><span>${r.label}</span><div><i style="width:${(100 * (r.total || 0)) / max}%"></i></div><b>${r.total === null ? r.ok + '/3 通过' : fmt(r.total) + ' ms'}</b></div>`).join('')}</div>
 <small>Q07 至 Q09 的耗时中位数之和，越短越好。五组轮换执行 9 轮，相同 SQL 共用样本。下方的独立配对计时会有波动。</small>
 ${
   detail
     ? table(
         ['方案', '选中策略', '通过', 'Q07 (ms)', 'Q08 (ms)', 'Q09 (ms)'],
         rows.map(
           (r) =>
             `<tr><td>${r.label}</td><td>${esc(r.title)}</td><td>${r.ok}/3</td>${r.values.map((v) => '<td>' + fmt(v) + '</td>').join('')}</tr>`,
         ),
       )
     : ''
 }
 <p>${intro}两组先共享固定基准，再各验证 ${e.budget} 个候选。静态组预先确定顺序，用时 ${e.static.ms} ms。反馈组参考其他活动的 ${e.experience.sources.length} 份记录并根据计时调整排序，用时 ${e.adaptiveMs} ms。两组耗时不含公共准备及最终评测。</p>
 ${e.lessonId ? '<p>模型输入已附加训练建议 · ' + esc(e.lessonId.slice(0, 8)) + '</p>' : ''}
 ${e.source ? link('source', '查看回放来源', e.source) : ''}
 <details><summary>两组如何选出最终策略</summary>
 ${table(
   ['轮次', '静态组', '反馈组', '反馈组提案来源'],
   e.static.history.map((r, i) => {
     const trial = d.history[i + 1]
     const cell = (t) =>
       esc(t.title) + ' ' + tag(t.accepted ? '采纳' : '拒绝', t.accepted ? 'ok' : '')
     return `<tr><td>${i + 1}</td><td>${cell(r)}</td><td>${cell(trial)}</td><td>${sourceNames[trial.origin]}</td></tr>`
   }),
 )}
 <small>两组获得相同的候选验证次数。用时和模型调用量分别记录。首轮提案未经过独立调优。</small></details>
 </section>`
}
