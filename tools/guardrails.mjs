// Guardrails: rules that make the build fail when the structure drifts. No dependencies; every rule has planted-fault tests in test/guardrails.test.mjs.
// Usage: node tools/guardrails.mjs [folder]            exit 1 and a list of violations when a rule is broken
//        node tools/guardrails.mjs [folder] --write-baseline   record today's violations as a baseline that may only shrink
//
// 1. Layers: modules marked pure may not touch the file system, the network, the clock, randomness or the process. Every src file is pure or io.
// 2. Direction: src never imports from bin, tools or test.
// 3. Budget: a file, a function and a line may not be longer than the configured limits.
// 4. Unused exports: every export of src must be used by some other file.
// 5. No TODO or FIXME without an issue reference. 6. No dependencies in package.json.
//
// A baseline lets an existing project adopt the rules without a flag day: a violation listed in guardrails-baseline.json is allowed as long as it
// does not get worse, and the baseline must shrink when something is fixed (a stale entry fails). New violations always fail.
// Configuration is guardrails.config.json: { layers?, budget, testBudget?, dirs?: { code: [...], tests: [...] } }.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkBudget, checkClassified, checkLayers, checkUnusedExports, checkTodos, checkNoDependencies, applyBaseline, makeBaseline } from './guardrails-rules.mjs'

export * from './noise.mjs'
export * from './guardrails-rules.mjs'

export function readTree(root, dirs, exts = /\.(mjs|js)$/) {
  const files = {}
  const walk = (dir) => {
    if (!fs.existsSync(path.join(root, dir))) return
    for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const rel = `${dir}/${e.name}`
      if (e.isDirectory()) { if (!['node_modules', 'snapshots', 'golden'].includes(e.name)) walk(rel) } else if (exts.test(e.name)) files[rel] = fs.readFileSync(path.join(root, rel), 'utf8')
    }
  }
  for (const d of dirs) walk(d)
  return files
}

export function collectViolations(root) {
  const config = JSON.parse(fs.readFileSync(path.join(root, 'guardrails.config.json'), 'utf8'))
  const dirs = config.dirs || { code: ['src', 'bin', 'tools'], tests: ['test'] }
  const code = readTree(root, dirs.code)
  const tests = readTree(root, dirs.tests)
  const all = { ...code, ...tests }
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
  const layers = config.layers ? [...checkClassified(all, config.layers), ...checkLayers(all, config.layers)] : []
  return [
    ...layers, ...checkBudget(code, config.budget), ...checkBudget(tests, config.testBudget || config.budget),
    ...checkUnusedExports(all), ...checkTodos(all), ...checkNoDependencies(pkg),
  ]
}

export function runGuardrails(root) {
  const file = path.join(root, 'guardrails-baseline.json')
  const baseline = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}
  return applyBaseline(collectViolations(root), baseline).map((v) => v.text)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const folder = process.argv.slice(2).find((a) => !a.startsWith('--'))
  const root = path.resolve(folder || path.join(path.dirname(fileURLToPath(import.meta.url)), '..'))
  if (process.argv.includes('--write-baseline')) {
    const v = collectViolations(root)
    fs.writeFileSync(path.join(root, 'guardrails-baseline.json'), JSON.stringify(makeBaseline(v), null, 2) + '\n')
    console.log(`guardrails-baseline.json written with ${v.length} tolerated violation(s)`)
  } else {
    const v = runGuardrails(root)
    if (v.length) { console.log(v.join('\n')); console.log(`\n${v.length} guardrail violation(s)`); process.exit(1) }
    console.log('guardrails: all rules hold')
  }
}
