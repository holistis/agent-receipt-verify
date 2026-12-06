import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { suiteProblems, runAll, summary } from '../tools/run-tests.mjs'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const always = () => true

test('the real list is sound: every test file is run or has a reason, and nothing listed is missing', () => {
  const suite = JSON.parse(fs.readFileSync(path.join(root, 'tools', 'test-suite.json'), 'utf8'))
  const onDisk = fs.readdirSync(path.join(root, 'test')).filter((f) => f.endsWith('.mjs')).map((f) => `test/${f}`)
  assert.deepEqual(suiteProblems(suite, onDisk, (f) => fs.existsSync(path.join(root, f))), [])
})

test('a failing file does not stop the files after it, and the exit status is not zero', () => {
  const results = runAll(['a', 'b', 'c'], (f) => (f === 'b' ? 1 : 0))
  assert.deepEqual(results.map((r) => r.file), ['a', 'b', 'c'])
  const s = summary(results)
  assert.equal(s.failed.length, 1)
  assert.match(s.text, /2 of 3 test files passed/)
  assert.match(s.text, /FAILED {2}b/)
})

test('planted fault: a test file nobody runs is reported', () => {
  const p = suiteProblems({ run: ['test/a.mjs'], notRun: {} }, ['test/a.mjs', 'test/forgotten.mjs'], always)
  assert.deepEqual(p, ['test/forgotten.mjs exists but is neither in run nor in notRun'])
})

test('planted fault: a name in the list that no longer exists is reported', () => {
  const p = suiteProblems({ run: ['test/a.mjs', 'test/gone.mjs'], notRun: {} }, ['test/a.mjs'], (f) => f !== 'test/gone.mjs')
  assert.deepEqual(p, ['test/gone.mjs is listed but does not exist'])
})

test('planted fault: a file listed twice, or in both lists, or excluded without a reason, is reported', () => {
  assert.deepEqual(suiteProblems({ run: ['test/a.mjs', 'test/a.mjs'], notRun: {} }, ['test/a.mjs'], always), ['test/a.mjs is in the list twice'])
  assert.deepEqual(suiteProblems({ run: ['test/a.mjs'], notRun: { 'test/a.mjs': 'a long enough reason' } }, ['test/a.mjs'], always), ['test/a.mjs is both in run and in notRun'])
  assert.deepEqual(suiteProblems({ run: [], notRun: { 'test/b.mjs': 'slow' } }, ['test/b.mjs'], always), ['test/b.mjs is in notRun without a reason of at least ten characters'])
})

test('a list file with the wrong shape reports problems instead of crashing', () => {
  assert.deepEqual(suiteProblems({}, [], always), [])
  assert.deepEqual(suiteProblems({ run: 'not a list' }, ['test/a.mjs'], always), ['test/a.mjs exists but is neither in run nor in notRun'])
})
