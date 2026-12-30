// Page-local capability only. The credential is removed from the input on submit.
let activeConnection = null
let expiryTimer
function sessionHeaders() {
  return activeConnection ? { 'X-QueryLab-Session': activeConnection.token } : {}
}
function connectionButton() {
  return `<button class="btn connection-btn ${activeConnection ? 'connected' : ''}" data-act="connection" aria-label="模型设置">${ico('settings-2')}<span>${activeConnection ? '模型已连接' : '模型设置'}</span></button>`
}
function clearField() {
  const field = $('#api-key')
  if (field) field.value = ''
}
function forgetPage() {
  clearField()
  if (!activeConnection) return
  const headers = { ...sessionHeaders(), 'Content-Type': 'application/json', 'X-QueryLab': '1' }
  activeConnection = null
  clearTimeout(expiryTimer)
  fetch('/api/connection', {
    method: 'POST',
    headers,
    body: '{"action":"forget"}',
    keepalive: true,
    redirect: 'error',
  }).catch(() => {})
}
window.addEventListener('pagehide', forgetPage)
window.addEventListener('pageshow', (e) => {
  if (e.persisted && d) {
    statusData.model = false
    dialog.close()
    render()
  }
})
function connectionWindow(service = 'deepseek', editing = false) {
  clearField()
  if (activeConnection && !editing) {
    const a = activeConnection
    modal(
      '模型设置',
      `<div class="stack credentials">
     <div class="model-notice">${ico('circle-check')}<div><h3>连接测试通过</h3><p>${a.service === 'deepseek' ? 'DeepSeek' : '自定义兼容接口'} · ${esc(a.model)}</p></div></div>
     <p>本次连接仅在当前页面有效，最晚于 ${new Date(a.expiry).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })} 失效。刷新后需重新输入密钥。</p>
     <p>启动模型改写或模型反馈对照时会发送合成 SQL 和执行计划。每次实验最多调用 4 次。</p>
     <div class="tools">${btn('disconnect', '清除连接', 'unplug', '', 'btn warn')}${btn('switch-model', '更换配置', null, '', 'btn')}${btn('to-studio', '去实验室', 'arrow-up-right', '', 'btn primary push')}</div>
     <p class="warn" id="connection-msg" role="status"></p></div>`,
    )
    return
  }
  const deep = service === 'deepseek'
  modal(
    '模型设置',
    `<div class="credentials stack">
   <div class="segments model-options">${btn('service', 'DeepSeek', null, 'deepseek', deep ? 'on' : '')}${btn('service', '自定义兼容接口', null, 'custom', deep ? '' : 'on')}</div>
   <label>API 根地址<input id="model-url" type="url" autocomplete="off" spellcheck="false" ${deep ? 'readonly value="https://api.deepseek.com"' : 'placeholder="https://example.com/v1"'}></label>
   ${
     deep
       ? `<label>模型<select id="model-name"><option value="deepseek-flash">deepseek-flash</option><option value="deepseek-v4-pro">deepseek-v4-pro</option></select></label>`
       : `<label>模型 ID<input id="model-name" placeholder="填写服务商提供的模型名称" spellcheck="false" autocomplete="off"></label><small>支持 OpenAI 兼容的 Chat Completions 接口。请确认服务商可信，系统会自动追加 /chat/completions。</small>`
   }
   <label>API Key<input id="api-key" type="password" autocomplete="off" spellcheck="false" autocapitalize="off" maxlength="2048" placeholder="${deep ? '在此粘贴你的 DeepSeek 密钥' : '填写自己的密钥，本机免密服务可留空'}"></label>
   <div class="model-notice">${ico('shield-check')}<div><h3>仅在本机临时使用</h3><p>密钥只暂存在本机服务内存中，最长 2 小时。刷新页面需重新填写。不会写进源码、实验报告或发布包。</p></div></div>
   <p id="connection-msg" role="status">测试会向上面的服务发送密钥和一条简短的 JSON 请求，可能产生少量费用。不会发送实验数据。</p>
   <div class="tools">${btn('cancel-model', '取消', null, '', 'btn')}${btn('connect', '测试并启用', 'plug', service, 'btn primary push')}</div>
 </div>`,
  )
  $('#model-url').addEventListener('input', clearField)
  if (deep) $('#api-key').focus()
  else $('#model-url').focus()
}
async function changeConnection(action, service) {
  const msg = $('#connection-msg')
  const connect = action === 'connect'
  const data = { action }
  if (connect) {
    Object.assign(data, {
      service,
      base: $('#model-url').value.trim(),
      model: $('#model-name').value.trim(),
      key: $('#api-key').value.trim(),
    })
    if (!data.base || !data.model || (service === 'deepseek' && !data.key)) {
      msg.className = 'warn'
      msg.textContent = '请填写接口地址、模型名称和密钥。'
      return
    }
  }
  clearField()
  working = true
  const controls = [...dialog.querySelectorAll('button,input,select')]
  controls.forEach((c) => (c.disabled = true))
  msg.className = 'muted'
  msg.textContent = connect ? '正在验证连接和 JSON 输出能力…' : '正在清除连接…'
  try {
    const request = api('connection', {
      method: 'POST',
      redirect: 'error',
      headers: { 'X-QueryLab': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    })
    delete data.key
    const response = await request
    clearTimeout(expiryTimer)
    activeConnection = connect ? response : null
    statusData.model = !!activeConnection
    if (connect)
      expiryTimer = setTimeout(
        () => {
          activeConnection = null
          statusData.model = false
          if ($('.credentials')) dialog.close()
          if (!working) render()
          toast('模型连接已到期，请重新配置。')
        },
        Math.max(1, response.expiry - Date.now()),
      )
    render()
    if (connect) connectionWindow()
    else {
      dialog.close()
      toast('已清除本页的模型连接')
    }
  } catch (e) {
    msg.className = 'warn'
    msg.textContent =
      (e instanceof TypeError ? '本机服务暂时不可用。' : e.message) +
      (activeConnection && connect ? ' 原连接仍有效。' : '')
  } finally {
    working = false
    controls.forEach((c) => (c.disabled = false))
  }
}
