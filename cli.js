import { evolving } from './src/evolution.js'
import { encode } from './src/program.js'
import { parseSuggestion } from './src/designer.js'
import { createInterface } from 'node:readline/promises'
import { benchmark, batchReport } from './src/benchmark.js'
import { connect, campaigns } from './src/db.js'
import { run } from './src/engine.js'
import { save, read, list, markdown, trainingRecords } from './src/store.js'
const args = process.argv.slice(2)
if (args.includes('--list')) {
  console.table(list())
  process.exit(0)
}
const at = args.indexOf('--reuse')
const prior = at >= 0 ? read(args[at + 1]) : null
const id = Number(args[0] || 1101)
const switches = [
  '--evolve',
  '--adaptive',
  '--replay',
  '--design',
  '--interactive',
  '--model',
  '--learn',
  '--compare',
  '--batch',
  '--reuse',
].filter((k) => args.includes(k))
if (!campaigns.some((c) => c.id === id) || switches.length > 1)
  throw Error(
    '用法：node cli.js 1101|618|1212 [--evolve | --adaptive | --replay 实验编号 | --reuse 实验编号 | --interactive | --design | --model | --learn | --compare | --batch]',
  )
const mode = prior ? 'local' : switches[0]?.slice(2) || 'local'
const replay = mode === 'replay' ? read(args[args.indexOf('--replay') + 1]) : null
const db = await connect()
const terminal =
  mode === 'interactive' ? createInterface({ input: process.stdin, output: process.stdout }) : null
async function consult(task) {
  if (!task.feedback.length) console.log(JSON.stringify(task))
  else console.log(JSON.stringify({ current: task.current, feedback: task.feedback.at(-1) }))
  for (;;) {
    const line = await terminal.question('提交单行 JSON 方案，采纳后可用 {"stop":true} 结束搜索 > ')
    try {
      const obj = JSON.parse(line)
      parseSuggestion(
        obj,
        task.feedback.map((t) => ({
          key: typeof t.program === 'string' ? t.program : encode(t.program),
          accepted: t.accepted,
        })),
        typeof task.current === 'string' ? task.current : encode(task.current),
      )
      return obj
    } catch {
      console.log('无效或重复方案，请根据 dimensions 重试。')
    }
  }
}
try {
  if (mode === 'batch') {
    const group = await benchmark(db, id, trainingRecords())
    group.forEach(save)
    console.log(batchReport(group[0].batch))
  } else {
    const d = await run(db, id, {
      prior,
      replay,
      consult,
      staticFirst: !args.includes('--warm-first'),
      frozen: !!prior,
      mode,
      records: evolving(mode) || ['learn', 'compare'].includes(mode) ? trainingRecords() : [],
      coldFirst: !args.includes('--warm-first'),
    })
    save(d)
    console.log(markdown(d))
  }
} finally {
  terminal?.close()
  await db.close()
}
