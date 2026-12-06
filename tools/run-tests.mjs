// Runs every test file one after the other and reports ALL failures at the end.
// The old test line joined the files with &&, so the first failure stopped the line and everything after it silently never ran.
// The list lives in tools/test-suite.json. A test file on disk that is neither in the list nor in notRun with a reason is an error,
// so a new test cannot be left out by accident, and a name in the list that no longer exists is an error too.
// Usage: node tools/run-tests.mjs
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { isMain } from '../src/is-main.mjs'

// Problems with the list itself, given the test files that really exist and a function that says whether any other listed file exists.
// Returns a list of sentences; empty means the list is sound.
export function suiteProblems(suite, filesOnDisk, exists) {
  const problems = []
  const run = Array.isArray(suite.run) ? suite.run : []
  const notRun = suite.notRun && typeof suite.notRun === 'object' ? suite.notRun : {}
  const seen = new Set()
  for (const f of run) {
    if (seen.has(f)) problems.push(`${f} is in the list twice`)
    seen.add(f)
    if (f in notRun) problems.push(`${f} is both in run and in notRun`)
  }
  for (const [f, reason] of Object.entries(notRun)) {
    if (typeof reason !== 'string' || reason.trim().length < 10) problems.push(`${f} is in notRun without a reason of at least ten characters`)
  }
  const known = new Set([...run, ...Object.keys(notRun)])
  for (const f of known) if (!filesOnDisk.includes(f) && !exists(f)) problems.push(`${f} is listed but does not exist`)
  for (const f of filesOnDisk) if (!known.has(f)) problems.push(`${f} exists but is neither in run nor in notRun`)
  return problems
}

// Runs each entry with the given function (entry -> exit code) and keeps going after a failure.
export function runAll(entries, runOne) {
  const results = []
  for (const file of entries) {
    const started = Date.now()
    const code = runOne(file)
    results.push({ file, code, seconds: (Date.now() - started) / 1000 })
  }
  return results
}

export function summary(results) {
  const failed = results.filter((r) => r.code !== 0)
  const lines = [`${results.length - failed.length} of ${results.length} test files passed`]
  for (const r of failed) lines.push(`FAILED  ${r.file}  (exit ${r.code})`)
  return { failed, text: lines.join('\n') }
}

function testFilesOnDisk(root) {
  return fs.readdirSync(path.join(root, 'test')).filter((f) => f.endsWith('.mjs')).sort().map((f) => `test/${f}`)
}

if (isMain(import.meta.url)) {
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
  const suite = JSON.parse(fs.readFileSync(path.join(root, 'tools', 'test-suite.json'), 'utf8'))
  const problems = suiteProblems(suite, testFilesOnDisk(root), (f) => fs.existsSync(path.join(root, f)))
  if (problems.length) {
    for (const p of problems) console.error(`test list: ${p}`)
    process.exit(1)
  }
  const results = runAll(suite.run, (file) => {
    console.log(`\n=== ${file}`)
    return spawnSync(process.execPath, [file], { cwd: root, stdio: 'inherit' }).status ?? 1
  })
  const s = summary(results)
  console.log(`\n${s.text}`)
  process.exit(s.failed.length ? 1 : 0)
}
