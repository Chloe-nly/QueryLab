let studyId = null,
  studyData = null,
  studyStage = 4,
  studyFilter = '全部',
  adviceId = null
const stageChange = (n) =>
  Math.abs(n) < 0.005 ? '持平' : (n > 0 ? '↓ ' : '↑ ') + Math.abs(n).toFixed(2) + '%'
async function loadResearch() {
  if (!studyId || studyData?.uuid === studyId) return
  const id = studyId
  try {
    const r = await api('research?uuid=' + id)
    if (page === 8 && id === studyId) {
      studyData = r
      render()
    }
  } catch {
    if (page === 8 && id === studyId)
      $('#study-loading').textContent = '无法读取这份实验，请切换记录或重新训练。'
  }
}
function studyGraph(groups) {
  const values = groups.map((s) => s.gain)
  const min = Math.floor(Math.min(...values) * 2) / 2 - 0.5,
    max = Math.ceil(Math.max(...values) * 2) / 2 + 0.5
  const x = (i) => 58 + i * 119,
    y = (v) => 26 + (145 * (max - v)) / (max - min)
  const points = groups.map((s, i) => x(i) + ',' + y(s.gain)).join(' ')
  const grid = [min, 0, max]
    .map(
      (v) =>
        `<line x1="49" y1="${y(v)}" x2="554" y2="${y(v)}" stroke="${v ? '#e6edf2' : '#96a8bc'}" stroke-dasharray="5 4"/><text x="43" y="${y(v) + 4}" text-anchor="end">${v.toFixed(1)}%</text>`,
    )
    .join('')
  return `<svg class="progress-chart" role="img" viewBox="0 0 584 209" aria-label="五个阶段相对初始排序的耗时降幅">
 <defs><linearGradient id="progress-fill" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#16b394" stop-opacity=".20"/><stop offset="100%" stop-color="#16b394" stop-opacity=".02"/></linearGradient></defs>
 ${grid}<polygon points="${x(0)},${y(0)} ${points} ${x(4)},${y(0)}" fill="url(#progress-fill)"/>
 <polyline points="${points}" fill="none" stroke="#009a83" stroke-width="3" stroke-linejoin="round"/>
 ${groups
   .map(
     (
       s,
       i,
     ) => `<g ${act('study-stage', i)}><rect x="${x(i) - 40}" y="6" width="80" height="196" fill="transparent"/>
 <circle cx="${x(i)}" cy="${y(s.gain)}" r="${i === studyStage ? 7 : 4}" fill="${i === studyStage ? '#008978' : '#fff'}" stroke="#008978" stroke-width="2"/>
 <text x="${x(i)}" y="${y(s.gain) - 13}" class="point-label">${s.gain.toFixed(2)}%</text><text x="${x(i)}" y="199" text-anchor="middle">${s.count} 项</text></g>`,
   )
   .join('')}</svg>`
}
function researchView() {
  const ids = statusData.research || []
  if (!ids.includes(studyId)) studyId = ids[0]
  const picker = ids.length
    ? `<select id="study-list" aria-label="选择学习记录">${ids.map((id, i) => `<option value="${esc(id)}" ${id === studyId ? 'selected' : ''}>${i === 0 ? '最新' : '实验 ' + (ids.length - i)} · ${esc(id.slice(0, 8))}</option>`).join('')}</select>`
    : ''
  const head = title(
    '学习实验',
    '同样的候选集，每个阶段为每道新题选一条 SQL。',
    picker + btn('new-study', ids.length ? '重新训练' : '开始训练', 'play', '', 'btn primary'),
  )
  if (!ids.length)
    return (
      head +
      `<div class="card pad stack"><h2>经过 100 项训练，SQL 会执行得更快吗？</h2><p>用双十一和 618 的数据学习查询排序。每完成 25 项任务保留一份权重，在双十二的 40 项留出任务上比较全部阶段。无需模型密钥。</p></div>`
    )
  const r = studyData
  if (!r || studyId !== r.uuid)
    return head + '<div id="study-loading" class="card empty">正在加载实验记录…</div>'
  const s = r.summary[studyStage],
    base = r.summary[0]
  const pct = (row) => 100 * (1 - row.stages[studyStage].ms / row.stages[0].ms)
  const filters = {
    全部: () => true,
    '提速 > 5%': (t) => pct(t) > 5,
    '退步 > 5%': (t) => pct(t) < -5,
    '相同 SQL': (t) => t.stages[0].key === t.stages[studyStage].key,
  }
  const shown = r.tests.map((t, i) => ({ t, i })).filter(({ t }) => filters[studyFilter](t))
  const url = '/api/research?uuid=' + r.uuid
  const counts = [
    ['提速超过 5%', s.wins, '#00a58e'],
    ['变化在 5% 以内', 40 - s.wins - s.losses, '#9aadc6'],
    ['退步超过 5%', s.losses, '#e38762'],
  ]
  return (
    head +
    `<div class="grid stats">
 ${stat('所选阶段', s.count, '/ 100', '每 25 项冻结一次权重', 'graduation-cap', 'purple')}
 ${stat('留出查询合计', fmt(s.total), 'ms', '初始排序 ' + fmt(base.total) + ' ms', 'timer')}
 ${stat('较初始耗时变化', stageChange(s.gain), '', '下降表示更快', 'activity', 'teal')}
 ${stat('结果一致', r.tests.length, '/ 40', '按商品核对每个指标', 'shield-check', 'teal')}</div>
 <div class="stack research">
 <div class="grid split">
 <div class="card pad"><div class="between tools"><h2>学习曲线</h2><div class="segments">${r.summary.map((t, i) => btn('study-stage', t.count + ' 项', null, i, i === studyStage ? 'on' : '')).join('')}</div></div>
 <p>相对初始排序的耗时降幅，越高越好</p>${studyGraph(r.summary)}</div>
 <div class="card pad stack"><div class="between"><h2>哪些查询变快了</h2>${tag(s.count + ' 项后', 'blue')}</div>
 <div class="result-strip">${counts.map(([, n, color]) => `<i style="width:${n * 2.5}%;background:${color}"></i>`).join('')}</div>
 ${counts.map(([name, n, color]) => `<div class="row outcome"><i style="background:${color}"></i>${name}<b class="push">${n} 项</b></div>`).join('')}
 <p>${s.same} 项沿用初始 SQL，共用计时样本。相对固定预聚合的耗时变化为 ${stageChange(s.vsFixed)}。</p></div>
 </div>
 <div class="card pad stack">
 <div class="between tools"><h2>从训练中提取的经验</h2>${btn('study-advice', '带入改写实验室', 'arrow-up-right')}</div>
 <div class="note">${esc(r.prompt || '无训练提示')}</div>
 <p>带入后，仅在手动启动模型对照时附加上述建议。此实验只更新本地排序权重。</p>
 <details><summary>查看三种商品范围下的计时和 13 个排序权重</summary>
 ${table(
   ['训练范围', '任务', '逐商品 / 固定', '范围聚合 / 固定'],
   r.lessons.map(
     (l) =>
       `<tr><td>${l.scope}</td><td>${l.count}</td>${l.relative.map((t) => '<td>' + fmt(t.ratio) + ' 倍</td>').join('')}</tr>`,
   ),
 )}
 <p>数值为相对固定预聚合的耗时比中位数，低于 1 表示更快。下表是各阶段用于预测相对耗时的系数。</p>
 ${table(
   ['特征', ...r.checkpoints.map((v) => v + ' 项')],
   r.featureNames.map(
     (k, i) =>
       '<tr><td>' +
       esc(k) +
       '</td>' +
       r.frozen.map((row) => '<td>' + row[i].toFixed(3) + '</td>').join('') +
       '</tr>',
   ),
 )}</details></div>
 <div class="card">${section(
   '留出任务 · ' + shown.length + ' 项',
   '<div class="segments">' +
     Object.keys(filters)
       .map((v) => btn('study-filter', v, null, v, v === studyFilter ? 'on' : ''))
       .join('') +
     '</div>',
 )}
 ${
   shown.length
     ? table(
         ['任务', '商品数', '初始方案', '当前方案', '初始 ms', '当前 ms', '耗时变化', ''],
         shown.map(({ t, i }) => {
           const a = t.stages[0],
             b = t.stages[studyStage]
           return `<tr ${act('study-detail', i)}><td><span class="code">${t.id}</span>${t.family}</td><td>${t.width}</td><td>${a.label}</td><td>${b.label}</td><td>${fmt(a.ms)}</td><td>${fmt(b.ms)}</td><td class="${pct(t) < -5 ? 'warn' : pct(t) > 5 ? 'green' : ''}">${stageChange(pct(t))}</td><td>${link('study-detail', '查 SQL', i)}</td></tr>`
         }),
       )
     : '<div class="pad">当前阶段没有符合筛选条件的任务。</div>'
 }</div>
 <div class="card pad stack"><div class="between tools"><h2>实验条件</h2><div class="tools"><a class="btn" href="${url}&format=json">原始 JSON</a><a class="btn" href="${url}&format=md">导出报告</a></div></div>
 <p>${formDate(r.date)} · ${esc(r.engine)} · 训练用时 ${(r.trainMs / 1000).toFixed(2)} 秒 · 实验用时 ${(r.elapsed / 1000).toFixed(2)} 秒</p>
 <p>100 项训练任务来自双十一与 618。40 项留出任务来自双十二，含训练未见的移动端与复购组合。先冻结所有选择，再轮换顺序计时 7 轮，合计各项中位数。初始方案按执行计划代价选取。合计耗时不含训练和计划生成。重复运行复用相同的合成任务。</p></div></div>`
  )
}
function studyDetail(i) {
  const t = studyData.tests[i],
    a = t.stages[0],
    b = t.stages[studyStage]
  const text = t.sql[b.key]
  modal(
    t.id + ' · ' + t.family,
    `<p>商品编号 ${t.lo} 至 ${t.hi} · ${t.metrics} 个指标 · ${t.poolSize} 个候选</p>
 ${table(
   ['方案', '耗时中位数', '7 轮计时 (ms)'],
   [a, b].map(
     (s, j) =>
       `<tr><td>${j ? '当前' : '初始'} · ${s.label}</td><td>${s.ms.toFixed(3)} ms</td><td>${t.timings.find((r) => r.key === s.key).samples.join(' / ')}</td></tr>`,
   ),
 )}
 <h3>初始 SQL · ${a.label}</h3>${highlight(t.cold)}
 <h3>学习 ${studyData.checkpoints[studyStage]} 项后 · ${b.label}</h3>${a.key === b.key ? '<p>与初始 SQL 一致。</p>' : text ? highlight(text) : '<p>' + esc(b.key) + '</p>'}
 <details><summary>用于校验的原始查询</summary>${highlight(t.original)}</details>`,
  )
}
