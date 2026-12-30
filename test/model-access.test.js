import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { Connections, lifetime, validateConfig, chat } from '../src/model-access.js'
import { run } from '../src/engine.js'
import { connect } from '../src/db.js'
import { markdown } from '../src/store.js'

function synthetic() {
  return { service: 'deepseek', model: 'deepseek-flash', key: randomBytes(24).toString('hex') }
}
function response(value) {
  return Response.json({
    choices: [{ message: { content: JSON.stringify(value) } }],
    usage: { total_tokens: 6 },
  })
}
test('固定 DeepSeek 地址，拒绝不安全的远程地址、带凭据的地址和嵌入密钥的字段', () => {
  const input = synthetic()
  assert.equal(
    validateConfig({ ...input, base: 'https://other.invalid' }).base,
    'https://api.deepseek.com',
  )
  const custom = { ...input, service: 'custom' }
  for (const base of [
    'http://example.com',
    'https://me:pw@example.com',
    'https://example.com/v1?token=value',
    'https://example.com/' + input.key,
    'https://example.com/chat/completions',
  ])
    assert.throws(() => validateConfig({ ...custom, base }))
  assert.throws(() => validateConfig({ ...custom, model: input.key, base: 'https://example.com' }))
  assert.equal(
    validateConfig({ ...custom, key: '', base: 'http://127.0.0.1:4100/v1/' }).base,
    'http://127.0.0.1:4100/v1',
  )
})
test('不同连接互相隔离，更新替换后旧凭证作废，清除与超时均有效', async (t) => {
  const orig = global.fetch
  t.after(() => {
    global.fetch = orig
  })
  const input = synthetic()
  let now = 0
  const pool = new Connections(() => now)
  global.fetch = async (url, req) => {
    assert.equal(url, 'https://api.deepseek.com/chat/completions')
    assert.equal(req.redirect, 'error')
    assert.equal(req.headers.Authorization, 'Bearer ' + input.key)
    assert.ok(!req.body.includes(input.key))
    assert.ok(!req.body.includes('ql_lines'))
    return response({ ok: true })
  }
  const a = await pool.connect(input),
    b = await pool.connect(input)
  assert.notEqual(a.token, b.token)
  assert.ok(!JSON.stringify(a).includes(input.key))
  assert.equal(pool.get(undefined), undefined)
  const c = await pool.connect(input, a.token)
  assert.equal(pool.get(a.token), undefined)
  pool.forget(c.token)
  assert.equal(pool.get(c.token), undefined)
  assert.equal(pool.get(b.token).model, input.model)
  now = lifetime
  assert.equal(pool.get(b.token), undefined)
})
test('拒绝供应商回显的密钥，报错不转发原始内容', async (t) => {
  const orig = global.fetch
  t.after(() => {
    global.fetch = orig
  })
  const input = synthetic(),
    cfg = validateConfig(input)
  for (const reply of [
    () => {
      throw Error(input.key)
    },
    () => new Response(input.key, { status: 401 }),
    () => response({ ok: true, why: input.key }),
  ]) {
    global.fetch = reply
    await assert.rejects(chat(cfg, {}), (e) => !e.message.includes(input.key))
  }
})
test('模型请求使用当前页面独立配置，实验 JSON 与报告不保存连接', async (t) => {
  const db = await connect('')
  const orig = global.fetch
  t.after(async () => {
    global.fetch = orig
    await db.close()
  })
  const cfg = validateConfig(synthetic())
  let count = 0
  global.fetch = async (url, req) => {
    assert.equal(req.headers.Authorization, 'Bearer ' + cfg.key)
    count++
    return response({
      program: { shape: 'inline', shared: 'push', mixed: 'filter', join: 'left', missing: 'zero' },
      why: cfg.key,
    })
  }
  const d = await run(db, 618, { mode: 'model', connection: cfg })
  assert.equal(count, 1)
  assert.ok(d.warning)
  for (const s of [JSON.stringify(d), markdown(d)])
    assert.ok(!s.includes(cfg.key) && !s.includes(cfg.base))
})
