import { connect } from '../src/db.js'
import { research } from '../src/research.js'
import { researchReport, repeatReport, saveResearch } from '../src/research-store.js'
const repeat = process.argv.includes('--repeat')
const db = await connect('')
try {
  const group = []
  for (let i = 0; i < (repeat ? 5 : 1); i++) {
    const d = await research(db)
    saveResearch(d)
    group.push(d)
    console.error(d.uuid + ' · 训练 100 项 · 留出 40 项')
  }
  console.log(repeat ? repeatReport(group) : researchReport(group[0]))
} finally {
  await db.close()
}
