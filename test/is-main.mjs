import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { isMain } from '../src/is-main.mjs'

// Two real files with the same last name in two folders, the way src/attempt-identity.mjs and test/attempt-identity.mjs are.
function twoFiles() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'is-main-'))
  fs.mkdirSync(path.join(dir, 'src'))
  fs.mkdirSync(path.join(dir, 'test'))
  const src = path.join(dir, 'src', 'tool.mjs')
  const tst = path.join(dir, 'test', 'tool.mjs')
  fs.writeFileSync(src, '// module\n')
  fs.writeFileSync(tst, '// test\n')
  return { dir, src, tst }
}

test('a module started directly is the program', () => {
  const { src } = twoFiles()
  assert.equal(isMain(pathToFileURL(src).href, src), true)
})

test('planted fault: a test file with the same last name only imports the module, so it is not the program', () => {
  const { src, tst } = twoFiles()
  // The old check was entry.endsWith('tool.mjs'), which says yes here. The real paths differ, so this must say no.
  assert.ok(tst.endsWith('tool.mjs'))
  assert.equal(isMain(pathToFileURL(src).href, tst), false)
})

test('a symlink to the module counts as the program, the way node_modules/.bin links it', (t) => {
  const { dir, src } = twoFiles()
  const link = path.join(dir, 'link.mjs')
  try {
    fs.symlinkSync(src, link)
  } catch {
    t.skip('this system does not allow creating a symlink here')
    return
  }
  assert.equal(isMain(pathToFileURL(src).href, link), true)
})

test('no entry, an entry that does not exist, or a module that does not exist all count as not the program', () => {
  const { src } = twoFiles()
  assert.equal(isMain(pathToFileURL(src).href, undefined), false)
  assert.equal(isMain(pathToFileURL(src).href, path.join(os.tmpdir(), 'no-such-entry.mjs')), false)
  assert.equal(isMain(pathToFileURL(path.join(os.tmpdir(), 'no-such-module.mjs')).href, src), false)
})
