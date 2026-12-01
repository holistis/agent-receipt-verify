import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { stripNoise, functionLengths, checkBudget, checkClassified, checkLayers, checkUnusedExports, checkTodos, checkNoDependencies } from '../tools/guardrails.mjs'
import { applyBaseline, makeBaseline, runGuardrails, collectViolations } from '../tools/guardrails.mjs'
import os from 'node:os'
const tmpDir = (prefix = 'guardrails-') => fs.mkdtempSync(path.join(os.tmpdir(), prefix))

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const texts = (v) => v.map((x) => x.text)

test('the real project obeys every guardrail', () => {
  assert.deepEqual(runGuardrails(root), [])
})

// ---- the guardrails themselves must catch planted faults (test the tester) ----
test('stripNoise blanks strings, comments, templates and regex literals but keeps real braces and line numbers', () => {
  const src = 'const a = "{ not code }" // { comment }\nconst b = `x ${ f({ k: 1 }) } {` /* { */\nconst r = /[{]\\//.test(a)\nfunction g() { return 1 }\n'
  const out = stripNoise(src)
  assert.equal(out.split('\n').length, src.split('\n').length)
  assert.equal((out.match(/\{/g) || []).length, (out.match(/\}/g) || []).length)
  assert.equal(out.includes('not code'), false)
  assert.equal(out.includes('comment'), false)
})

test('functionLengths measures function bodies and arrow bodies, including nested ones', () => {
  const src = 'function a() {\n  const b = () => {\n    return 1\n  }\n  return b()\n}\nconst c = (x) => x\n'
  assert.deepEqual(functionLengths(src).map((f) => [f.name, f.lines]).sort(), [['(arrow)', 3], ['a', 6]])
})

const budget = { maxFileLines: 50, maxFunctionLines: 60, maxLineLength: 100 }

test('planted fault: a too long function, file and line are each reported (budget)', () => {
  const body = Array.from({ length: 70 }, (_, i) => `  const v${i} = ${i}`).join('\n')
  const v = texts(checkBudget({ 'src/big.mjs': `function big() {\n${body}\n}\n` + 'x'.repeat(150) }, budget))
  assert.equal(v.filter((x) => /function big is/.test(x)).length, 1)
  assert.equal(v.filter((x) => /lines, the budget is 50/.test(x)).length, 1)
  assert.equal(v.filter((x) => /over 100 characters/.test(x)).length, 1)
  assert.deepEqual(checkBudget({ 'a.mjs': 'function f() {\n  return 1\n}\n' }, budget), [])
})

const layers = { pure: ['src/pure.mjs'], forbiddenImports: ['node:fs', 'node:child_process'], forbiddenCalls: ['fetch(', 'process.', 'Date.now(', 'new Date(', 'Math.random(', 'require('] }

test('planted fault: a pure module that reads files, fetches, uses the clock or randomness is reported', () => {
  for (const src of ["import fs from 'node:fs'\n", 'const x = await fetch(u)\n', 'const t = Date.now()\n', 'const t = Math.random()\n', 'const d = new Date()\n', "const x = require('node:fs')\n", "import('node:child_process')\n"]) {
    assert.equal(checkLayers({ 'src/pure.mjs': src }, layers).length, 1, src)
  }
})

test('a forbidden word inside a string or a comment of a pure module is not a violation, a real use is', () => {
  assert.deepEqual(checkLayers({ 'src/pure.mjs': "// we do not call fetch( here\nconst s = 'process.env'\n" }, layers), [])
})

test('planted fault: src importing from bin, tools or test is reported, an io module may use node:fs', () => {
  assert.equal(checkLayers({ 'src/other.mjs': "import x from '../tools/y.mjs'\n" }, layers).length, 1)
  assert.deepEqual(checkLayers({ 'src/github.mjs': "import fs from 'node:fs'\nfetch(u)\n" }, layers), [])
})

test('planted fault: a source file listed nowhere, or listed twice, is reported (it could escape the purity rule)', () => {
  const v = texts(checkClassified({ 'src/a.mjs': '', 'src/b.mjs': '', 'src/new.mjs': '', 'bin/run.mjs': '' }, { pure: ['src/a.mjs'], io: ['src/b.mjs', 'src/a.mjs'] }))
  assert.deepEqual(v.sort(), ['src/a.mjs: listed as both pure and io', 'src/new.mjs: not listed as pure or as io in guardrails.config.json'])
})

test('planted fault: an export that nobody uses is reported, a used one is not', () => {
  const files = { 'src/a.mjs': 'export function used() {}\nexport const lonely = 1\n', 'src/b.mjs': "import { used } from './a.mjs'\n" }
  assert.deepEqual(texts(checkUnusedExports(files)), ['src/a.mjs: export lonely is not used by any other file'])
})

test('planted fault: TODO without an issue reference is reported, TODO(#12) is not', () => {
  assert.equal(checkTodos({ 'src/a.mjs': '// TODO fix later\n' }).length, 1)
  assert.equal(checkTodos({ 'src/a.mjs': '// FIXME broken\n' }).length, 1)
  assert.deepEqual(checkTodos({ 'src/a.mjs': '// TODO(#12) fix later\n' }), [])
})

test('planted fault: any dependency or install-time script in package.json is reported', () => {
  assert.equal(checkNoDependencies({ dependencies: { left: '1' } }).length, 1)
  assert.equal(checkNoDependencies({ devDependencies: { eslint: '9' } }).length, 1)
  assert.equal(checkNoDependencies({ scripts: { postinstall: 'node x' } }).length, 1)
  assert.deepEqual(checkNoDependencies({ scripts: { test: 'node --test' }, dependencies: {} }), [])
})

// ---- baseline: adopt the rules in an existing project without a flag day, but never get worse ----
const v = (key, value) => ({ key, value, text: key })

test('baseline: a tolerated violation passes, a worse or a new one fails', () => {
  const baseline = { 'function-lines|a.mjs|f#1': 100 }
  assert.deepEqual(applyBaseline([v('function-lines|a.mjs|f#1', 100)], baseline), [])
  assert.equal(applyBaseline([v('function-lines|a.mjs|f#1', 101)], baseline).length, 1)
  assert.equal(applyBaseline([v('function-lines|a.mjs|f#1', 100), v('function-lines|a.mjs|g#1', 70)], baseline).length, 1)
})

test('baseline: it must shrink, a fixed entry and an improved entry both fail until the baseline is rewritten', () => {
  const baseline = { 'function-lines|a.mjs|f#1': 100, 'todo|b.mjs|-': 3 }
  const fixed = applyBaseline([v('function-lines|a.mjs|f#1', 80), v('todo|b.mjs|-', 3)], baseline)
  assert.match(fixed[0].text, /can be lowered from 100 to 80/)
  const gone = applyBaseline([v('function-lines|a.mjs|f#1', 100)], baseline)
  assert.match(gone[0].text, /is fixed: remove it/)
  assert.deepEqual(makeBaseline([v('b', 2), v('a', 1)]), { a: 1, b: 2 })
})

test('a project with another layout and a long legacy function: fails without a baseline, passes with it, fails again when the function grows', () => {
  const dir = tmpDir('guardrails-')
  fs.mkdirSync(path.join(dir, 'lib'))
  fs.mkdirSync(path.join(dir, 'spec'))
  const fn = (n) => `export function big() {\n${Array.from({ length: n }, (_, i) => `  const v${i} = ${i}`).join('\n')}\n}\n`
  fs.writeFileSync(path.join(dir, 'lib/a.mjs'), fn(80))
  fs.writeFileSync(path.join(dir, 'lib/b.mjs'), "import { big } from './a.mjs'\nexport const x = big\n")
  fs.writeFileSync(path.join(dir, 'spec/a.test.mjs'), "import { x } from '../lib/b.mjs'\nx\n")
  fs.writeFileSync(path.join(dir, 'package.json'), '{"name":"x"}')
  fs.writeFileSync(path.join(dir, 'guardrails.config.json'), JSON.stringify({ dirs: { code: ['lib'], tests: ['spec'] }, budget: { maxFileLines: 200, maxFunctionLines: 60, maxLineLength: 240 } }))
  assert.equal(runGuardrails(dir).length, 1)
  fs.writeFileSync(path.join(dir, 'guardrails-baseline.json'), JSON.stringify(makeBaseline(collectViolations(dir))))
  assert.deepEqual(runGuardrails(dir), [])
  fs.writeFileSync(path.join(dir, 'lib/a.mjs'), fn(90))
  assert.equal(runGuardrails(dir).length, 1)
})

test('unused-export: a name with a dollar sign is searched for literally, and is still reported when nobody uses it', () => {
  const used = { 'src/a.mjs': 'export const $helper = 1\nexport function plain() {}', 'src/b.mjs': 'import { $helper } from "./a.mjs"\nplain()' }
  assert.deepEqual(texts(checkUnusedExports(used)), [])
  const lonely = { 'src/a.mjs': 'export const $alone = 1', 'src/b.mjs': 'const alone = 2' }
  assert.deepEqual(texts(checkUnusedExports(lonely)), ['src/a.mjs: export $alone is not used by any other file'])
})
