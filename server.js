import { pathToFileURL } from 'node:url'
import { research, guidance } from './src/research.js'
import { readResearch, saveResearch, researchList, researchReport } from './src/research-store.js'
import { evolving, replayKey } from './src/evolution.js'
import { Connections, ConfigError } from './src/model-access.js'
import { benchmark, batchReport } from './src/benchmark.js'
import http from 'node:http'
import fs from 'node:fs'
import { connect, campaigns, sql, cases } from './src/db.js'
import { run } from './src/engine.js'
import { list, read, save, markdown, trainingRecords } from './src/store.js'
import { encode, schema } from './src/program.js'
import { answer, QuestionError } from './src/questions.js'
import { recall } from './src/memory.js'
let asking = false,
  testing = false
const connections = new Connections()

const port = Number(process.env.PORT || 4175)
const host = '127.0.0.1'
const assets = {
  '/research-ui.js': ['public/research-ui.js', 'text/javascript'],
  '/connection.js': ['public/connection.js', 'text/javascript'],
  '/studio.js': ['public/studio.js', 'text/javascript'],
  '/experience.js': ['public/experience.js', 'text/javascript'],
  '/icon.svg': ['public/icon.svg', 'image/svg+xml'],
  '/': ['public/index.html', 'text/html'],
  '/style.css': ['public/style.css', 'text/css'],
  '/app.js': ['public/app.js', 'text/javascript'],
  '/lucide.js': ['node_modules/lucide/dist/umd/lucide.min.js', 'text/javascript'],
}
let progress = null,
  lastError = '',
  db
async function execute(id, opts) {
  progress = { text: '正在准备演示数据', pct: 1 }
  lastError = ''
  try {
    if (opts.mode === 'research') {
      const local = await connect('')
      try {
        saveResearch(
          await research(local, (text, pct) => {
            progress = { text, pct }
          }),
        )
      } finally {
        await local.close()
      }
      return
    }
    db ??= await connect()
    const records =
      evolving(opts.mode) || ['learn', 'compare', 'batch'].includes(opts.mode)
        ? trainingRecords()
        : []
    if (['compare', 'batch'].includes(opts.mode) && !recall(records, id, db.engine).ranked.length) {
      lastError = '没有可借鉴的历史策略。请先在另一场活动运行「从头搜索」。'
      return
    }
    if (opts.mode === 'batch') {
      const group = await benchmark(db, id, records, (text, pct) => {
        progress = { text, pct }
      })
      group.forEach(save)
      return
    }
    const d = await run(db, id, {
      ...opts,
      records,
      onStep: (text, pct) => {
        progress = { text, pct }
      },
    })
    save(d)
  } catch {
    lastError = '实验失败，请检查本地数据库或终端日志。'
  } finally {
    progress = null
  }
}
export async function handle(req, res) {
  function send(data, type = 'application/json', code = 200) {
    res.writeHead(code, {
      'Content-Type': type + '; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy':
        "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; form-action 'none'; base-uri 'none'",
    })
    res.end(type === 'application/json' ? JSON.stringify(data) : data)
  }
  const address = req.headers.host
  if (![host + ':' + port, 'localhost:' + port].includes(address))
    return send({}, 'application/json', 403)
  let u
  try {
    u = new URL(req.url, 'http://' + address)
  } catch {
    return send({}, 'application/json', 400)
  }
  const p = u.pathname
  try {
    if (Object.hasOwn(assets, p)) {
      const [f, t] = assets[p]
      return send(fs.readFileSync(new URL(f, import.meta.url)), t)
    }
    const token = req.headers['x-querylab-session']
    if (p === '/api/status')
      return send({
        version: '3.0',
        research: researchList(),
        schema,
        progress,
        lastError,
        model: !!connections.get(token),
        campaigns,
        history: list(),
      })
    if (p === '/api/research') {
      const d = readResearch(u.searchParams.get('uuid'))
      const format = u.searchParams.get('format')
      if (format === 'md' || format === 'json')
        res.setHeader(
          'Content-Disposition',
          'attachment; filename="QueryLab-Research-' + d.uuid.slice(0, 8) + '.' + format + '"',
        )
      return format === 'md' ? send(researchReport(d), 'text/markdown') : send(d)
    }
    if (p === '/api/connection') {
      if (
        req.method !== 'POST' ||
        req.headers.origin !== 'http://' + address ||
        req.headers['x-querylab'] !== '1' ||
        req.headers['content-type'] !== 'application/json' ||
        u.search
      )
        return send({}, 'application/json', 403)
      if (testing) return send({ error: '连接测试进行中，请稍后重试。' }, 'application/json', 409)
      testing = true
      try {
        let payload = ''
        req.setEncoding('utf8')
        for await (const chunk of req) {
          if (payload.length + chunk.length > 4096)
            return send({ error: '配置长度超出限制。' }, 'application/json', 413)
          payload += chunk
        }
        const input = JSON.parse(payload)
        if (input.action === 'forget') {
          connections.forget(token)
          return send({ ok: true })
        }
        if (input.action !== 'connect') throw Error()
        const result = await connections.connect(input, token)
        if (res.destroyed) connections.forget(result.token)
        else return send(result)
        return
      } catch (e) {
        return send(
          { error: e instanceof ConfigError ? e.message : '无法读取模型配置。' },
          'application/json',
          400,
        )
      } finally {
        testing = false
      }
    }
    if ((p === '/api/run' || p === '/api/ask' || p === '/api/preview') && req.method === 'POST') {
      if (req.headers.origin !== 'http://' + address || req.headers['x-querylab'] !== '1')
        return send({}, 'application/json', 403)
      if (p === '/api/preview') {
        const key = encode(JSON.parse(u.searchParams.get('program')))
        const id = Number(u.searchParams.get('id'))
        return send({
          key,
          examples: [0, 5].map((i) => ({
            id: cases[i].id,
            title: cases[i].title,
            sql: sql(cases[i], id, key),
          })),
        })
      }
      if (progress || asking)
        return send({ error: '本机正在执行查询，请稍后再试。' }, 'application/json', 409)
      if (p === '/api/run' && u.searchParams.get('mode') === 'research') {
        void execute(null, { mode: 'research' })
        return send({ ok: true })
      }
      if (p === '/api/ask') {
        asking = true
        try {
          let body = ''
          req.setEncoding('utf8')
          for await (const chunk of req) {
            body += chunk
            if (body.length > 1500) return send({ error: '问题过长' }, 'application/json', 413)
          }
          const { uuid, text } = JSON.parse(body)
          const record = read(uuid)
          db ??= await connect()
          return send(await answer(db, text, record.campaign.id, record.key))
        } catch (e) {
          return send(
            { error: e instanceof QuestionError ? e.message : '查询失败，请检查实验记录。' },
            'application/json',
            400,
          )
        } finally {
          asking = false
        }
      }
      const id = Number(u.searchParams.get('id')),
        mode = u.searchParams.get('mode'),
        reuse = u.searchParams.get('reuse')
      if (
        !campaigns.some((c) => c.id === id) ||
        (reuse && mode !== 'local') ||
        ![
          'adaptive',
          'evolve',
          'replay',
          'model',
          'local',
          'learn',
          'compare',
          'batch',
          'design',
          'manual',
        ].includes(mode)
      )
        throw Error()
      const online = ['adaptive', 'model'].includes(mode)
      const connection = online ? connections.get(token) : null
      if (online && !connection)
        return send({ error: '请先在「模型设置」连接你自己的模型。' }, 'application/json', 403)
      const program = mode === 'manual' ? JSON.parse(u.searchParams.get('program')) : null
      if (mode === 'manual') encode(program)
      const replay = mode === 'replay' ? read(u.searchParams.get('source')) : null
      if (replay) replayKey(replay, id)
      const lessonId = u.searchParams.get('lesson')
      let lesson = null
      if (lessonId) {
        if (mode !== 'adaptive') throw Error()
        const log = readResearch(lessonId)
        // Build from numeric training summaries only. Never forward stored text or evaluation results.
        const ratios = log.lessons.find((l) => l.scope === '全商品')?.relative
        if (
          !Array.isArray(ratios) ||
          ratios.length !== 2 ||
          !ratios.every((r) => Number.isFinite(r.ratio) && r.ratio > 0)
        )
          throw Error()
        lesson = { id: log.uuid, text: guidance(log.lessons) }
      }
      void execute(id, {
        mode,
        lesson,
        program,
        connection,
        replay,
        staticFirst: list().filter((t) => evolving(t.mode)).length % 2 === 0,
        coldFirst: list().filter((t) => t.mode === 'compare').length % 2 === 0,
        prior: reuse ? read(reuse) : null,
        frozen: !!reuse,
      })
      return send({ ok: true })
    }
    if (p === '/api/result' || p === '/api/export') {
      const d = read(u.searchParams.get('uuid'))
      if (p === '/api/result') return send(d)
      if (u.searchParams.get('format') === 'batch' && d.batch) {
        res.setHeader(
          'Content-Disposition',
          'attachment; filename="QueryLab-Benchmark-' + d.batch.uuid.slice(0, 8) + '.md"',
        )
        return send(batchReport(d.batch), 'text/markdown')
      }
      const md = u.searchParams.get('format') === 'md'
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="QueryLab-' +
          d.campaign.id +
          '-' +
          d.uuid.slice(0, 8) +
          (md ? '.md"' : '.json"'),
      )
      return md ? send(markdown(d), 'text/markdown') : send(d)
    }
    send({}, 'application/json', 404)
  } catch {
    send({ error: '无效请求或记录不存在' }, 'application/json', 400)
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  setInterval(() => connections.expire(), 30000).unref()
  http.createServer(handle).listen(port, host, () => {
    console.log('QueryLab  http://' + host + ':' + port)
    if (!list().length) void execute(1101, { mode: 'local' })
  })
}
