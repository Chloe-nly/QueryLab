import { randomBytes } from 'node:crypto'

export const deepseek = 'https://api.deepseek.com'
export const lifetime = 2 * 60 * 60 * 1000
export class ConfigError extends Error {}
function fail(message) {
  throw new ConfigError(message)
}

function normalizeUrl(value) {
  if (typeof value !== 'string' || value.length > 350 || /[\s?#@\\%]/.test(value))
    fail('请填写不含凭据、参数或片段的 API 根地址。')
  let url
  try {
    url = new URL(value)
  } catch {
    fail('API 根地址格式不正确。')
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (
    (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) ||
    url.username ||
    url.password ||
    !/^\/[a-zA-Z0-9_./~-]*$/.test(url.pathname)
  )
    fail('远程服务必须使用 HTTPS。HTTP 仅允许本机回环地址。')
  if (/\/chat\/completions\/*$/i.test(url.pathname))
    fail('请移除末尾的 /chat/completions，只填 API 根地址。')
  return { base: url.href.replace(/\/+$/, ''), local }
}

export function validateConfig(data) {
  if (!data || !['deepseek', 'custom'].includes(data.service)) fail('请选择服务。')
  const { base, local } = normalizeUrl(data.service === 'deepseek' ? deepseek : data.base)
  const model = typeof data.model === 'string' ? data.model.trim() : ''
  const key = typeof data.key === 'string' ? data.key.trim() : ''
  if (!/^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,159}$/.test(model) || /sk-|bearer/i.test(model))
    fail('请填写有效的模型 ID，不要在此处填写密钥。')
  if (data.service === 'deepseek' && !['deepseek-flash', 'deepseek-v4-pro'].includes(model))
    fail('请选择 DeepSeek 模型。')
  if ((!local && !key) || (key && !/^[!-~]{1,2048}$/.test(key)))
    fail('请输入有效的 API Key，不要加 Bearer 前缀。')
  if (/sk-|bearer/i.test(base) || (key.length >= 6 && (model.includes(key) || base.includes(key))))
    fail('密钥只能填在 API Key 一栏。')
  return Object.freeze({ base, model, key, service: data.service })
}

// A CLI process may explicitly use environment variables. The web service
// obtains credentials only from the capability of the current page.
export function cliConfig() {
  const { QUERYLAB_API_KEY: key, QUERYLAB_MODEL: model, QUERYLAB_BASE_URL: base } = process.env
  if (!key || !model) return null
  return validateConfig({
    service: 'custom',
    base: base || 'https://api.openai.com/v1',
    model,
    key,
  })
}

export async function chat(config, input, probe = false) {
  const { base, model, key } = config
  const headers = { 'Content-Type': 'application/json' }
  if (key) headers.Authorization = 'Bearer ' + key
  const body = {
    model,
    messages: [{ role: 'user', content: JSON.stringify(input) }],
    response_format: { type: 'json_object' },
  }
  if (base === deepseek || base === deepseek + '/v1') body.thinking = { type: 'disabled' }
  if (probe) body.max_tokens = 64
  let res
  try {
    res = await fetch(base + '/chat/completions', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(probe ? 18000 : 30000),
      headers,
      body: JSON.stringify(body),
    })
  } catch {
    fail('无法连接模型服务。请检查网络、地址和超时设置。')
  }
  if (!res.ok) {
    const detail = {
      400: '请检查模型名称和 JSON 输出支持。',
      401: '请检查 API Key。',
      402: '请检查账户余额。',
      403: '请检查模型访问权限。',
      404: '请检查服务地址和模型名称。',
      429: '请求过于频繁或已达到限额。',
    }
    fail('模型接口返回 HTTP ' + Number(res.status) + '。' + (detail[res.status] || '请稍后重试。'))
  }
  try {
    const data = await res.json()
    const content = data.choices[0].message.content
    if (typeof content !== 'string' || content.length > 32000) throw Error()
    const value = JSON.parse(content)
    // Never store provider-supplied free text that reflects credentials.
    if (key && key.length >= 6 && JSON.stringify(value).includes(key)) throw Error()
    const tokens = data.usage?.total_tokens
    return { value, tokens: Number.isSafeInteger(tokens) && tokens >= 0 ? tokens : null }
  } catch {
    fail('模型未返回有效 JSON。请确认服务支持 Chat Completions 和 JSON 输出。')
  }
}

export class Connections {
  #active = new Map()
  constructor(now = Date.now) {
    this.now = now
  }
  expire() {
    for (const [id, entry] of this.#active) if (entry.expiry <= this.now()) this.#active.delete(id)
  }
  get(token) {
    this.expire()
    return this.#active.get(token)?.config
  }
  forget(token) {
    this.#active.delete(token)
  }
  async connect(data, oldToken) {
    this.expire()
    if (this.#active.size >= 64 && !this.get(oldToken)) fail('会话数已达上限，请清除不用的连接。')
    const config = validateConfig(data)
    const { value, tokens } = await chat(
      config,
      { task: 'Return only this JSON object: {"ok":true}' },
      true,
    )
    if (value?.ok !== true) fail('测试回复不符合预期，请确认模型支持 JSON 输出。')
    const token = randomBytes(32).toString('hex')
    const expiry = this.now() + lifetime
    this.forget(oldToken)
    this.#active.set(token, { config, expiry })
    return { token, expiry, tokens, service: config.service, model: config.model }
  }
}
