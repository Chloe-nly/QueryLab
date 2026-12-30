import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import test from 'node:test'
import { handle } from '../server.js'

const host = '127.0.0.1:' + (process.env.PORT || 4175)
const local = {
  host,
  origin: 'http://' + host,
  'x-querylab': '1',
  'content-type': 'application/json',
}

// Exercise the actual HTTP handler without opening a socket, touching credentials,
// or running an initial benchmark in the user's workspace.
async function request(url, { headers = local, method = 'POST', body = '' } = {}) {
  const req = Object.assign(Readable.from([body]), { headers, url, method })
  const res = {
    writeHead(code, fields) {
      this.code = code
      this.fields = fields
    },
    end(data) {
      this.data = data
    },
  }
  await handle(req, res)
  return res
}

test('只允许本机地址和同源的模型配置操作', async () => {
  for (const headers of [
    { ...local, host: 'example.invalid' },
    { ...local, origin: 'https://example.invalid' },
    { ...local, 'x-querylab': undefined },
    { ...local, 'content-type': 'text/plain' },
  ]) {
    const response = await request('/api/connection', { headers })
    assert.equal(response.code, 403)
  }
  assert.equal((await request('/api/connection?debug=1')).code, 403)
  assert.equal((await request('/api/connection', { body: 'x'.repeat(4097) })).code, 413)
  assert.equal((await request('/api/connection', { body: '{"action":"forget"}' })).code, 200)
})

test('静态资源不能读取源码、工作目录或本地配置', async () => {
  const root = await request('/', { method: 'GET' })
  assert.equal(root.code, 200)
  assert.equal(root.fields['Cache-Control'], 'no-store')
  assert.match(root.fields['Content-Security-Policy'], /frame-ancestors 'none'/)
  for (const path of ['/.env', '/.git/config', '/src/db.js', '/work/', '/runs/']) {
    assert.equal((await request(path, { method: 'GET' })).code, 404)
  }
})

test('无连接的页面无法运行模型，禁止跨来源提交及任意 SQL', async () => {
  for (const mode of ['model', 'adaptive']) {
    const r = await request('/api/run?id=618&mode=' + mode)
    assert.equal(r.code, 403)
  }
  assert.equal((await request('/api/run?mode=research', { headers: { host } })).code, 403)
  assert.equal(
    (await request('/api/preview?id=618&program=' + encodeURIComponent('{"sql":"select 1"}'))).code,
    400,
  )
  assert.equal((await request('/api/research?uuid=..%2F')).code, 400)
})
