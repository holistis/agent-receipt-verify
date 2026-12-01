// The guardrail rules. Each check takes a map { file path: source text } and returns violations { key, text, value }.
// key is stable (rule, file, subject) so a baseline can refer to it; value is a number (a length or a count) so "not worse" can be judged.
import { stripNoise, functionLengths } from './noise.mjs'

const viol = (rule, file, subject, text, value = 0) => ({ key: [rule, file, subject].join('|'), text, value })

export function checkBudget(files, { maxFileLines, maxFunctionLines, maxLineLength }) {
  const v = []
  for (const [file, src] of Object.entries(files)) {
    const lines = src.split('\n')
    if (lines.length > maxFileLines) v.push(viol('file-lines', file, '-', `${file}: ${lines.length} lines, the budget is ${maxFileLines}`, lines.length))
    const long = lines.map((l, i) => [l.length, i + 1]).filter(([n]) => n > maxLineLength)
    if (long.length) {
      const worst = Math.max(...long.map(([n]) => n))
      v.push(viol('line-length', file, '-', `${file}:${long[0][1]}: ${long.length} line(s) over ${maxLineLength} characters, the longest has ${worst}`, long.length))
    }
    const seen = {}
    for (const f of functionLengths(src)) {
      seen[f.name] = (seen[f.name] || 0) + 1
      if (f.lines > maxFunctionLines) v.push(viol('function-lines', file, `${f.name}#${seen[f.name]}`, `${file}:${f.line}: function ${f.name} is ${f.lines} lines, the budget is ${maxFunctionLines}`, f.lines))
    }
  }
  return v
}

// Imports are read from the raw source (the module names are inside quotes), after dropping comments.
const dropComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
const moduleNames = (src) => [...dropComments(src).matchAll(/(?:import|export)\s[^;]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|import\s*['"]([^'"]+)['"]/g)].map((m) => m[1] || m[2] || m[3])

// Every file in src is either declared pure or declared I/O, so a new file cannot slip past the purity rule by being listed nowhere.
export function checkClassified(files, { pure, io, srcDir = 'src/' }) {
  const v = []
  for (const file of Object.keys(files).filter((f) => f.startsWith(srcDir))) {
    const n = (pure.includes(file) ? 1 : 0) + (io.includes(file) ? 1 : 0)
    if (n === 0) v.push(viol('classified', file, 'unlisted', `${file}: not listed as pure or as io in guardrails.config.json`))
    if (n === 2) v.push(viol('classified', file, 'both', `${file}: listed as both pure and io`))
  }
  return v
}

export function checkLayers(files, { pure, forbiddenImports, forbiddenCalls, srcDir = 'src/' }) {
  const v = []
  for (const [file, src] of Object.entries(files)) {
    if (pure.includes(file)) {
      const code = stripNoise(src)
      for (const imp of moduleNames(src)) if (forbiddenImports.includes(imp)) v.push(viol('layer-import', file, imp, `${file}: pure module imports ${imp}`))
      for (const call of forbiddenCalls) if (code.includes(call)) v.push(viol('layer-call', file, call, `${file}: pure module uses ${call}`))
    }
    if (file.startsWith(srcDir)) for (const imp of moduleNames(src)) if (/^\.\.\/(bin|tools|test)\//.test(imp)) v.push(viol('direction', file, imp, `${file}: src imports from ${imp}`))
  }
  return v
}

const exportedNames = (src) => {
  const names = []
  for (const m of src.matchAll(/export\s+(?:async\s+)?(?:function\*?|const|let|class)\s+([A-Za-z0-9_$]+)/g)) names.push(m[1])
  for (const m of src.matchAll(/export\s*\{([^}]*)\}/g)) names.push(...m[1].split(',').map((s) => s.trim().split(/\s+as\s+/).pop()).filter(Boolean))
  return names
}

// Every character that means something inside a regular expression, backslash included, so a name can be searched for literally.
const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function checkUnusedExports(files, { srcDir = 'src/' } = {}) {
  const v = []
  for (const [file, src] of Object.entries(files)) {
    if (!file.startsWith(srcDir)) continue
    for (const name of exportedNames(src)) {
      // \b does not work next to a $ (it is not a word character), so the edges are spelled out: not part of a longer identifier.
      const re = new RegExp(`(?<![A-Za-z0-9_$])${escapeRegExp(name)}(?![A-Za-z0-9_$])`)
      if (!Object.entries(files).some(([other, s]) => other !== file && re.test(s))) v.push(viol('unused-export', file, name, `${file}: export ${name} is not used by any other file`))
    }
  }
  return v
}

// The guardrail code and its tests must contain the word TODO to describe and test the rule, so they are exempt.
const TODO_EXEMPT = new Set(['tools/guardrails.mjs', 'tools/guardrails-rules.mjs', 'test/guardrails.test.mjs'])
export function checkTodos(files) {
  const v = []
  const marker = /\b(TODO|FIXME|XXX)\b(?!\(#\d+\))/
  for (const [file, src] of Object.entries(files).filter(([f]) => !TODO_EXEMPT.has(f))) {
    const hits = src.split('\n').map((l, i) => [marker.test(l), i + 1]).filter(([h]) => h)
    if (hits.length) v.push(viol('todo', file, '-', `${file}:${hits[0][1]}: ${hits.length} TODO or FIXME without an issue reference like TODO(#12)`, hits.length))
  }
  return v
}

export function checkNoDependencies(pkg) {
  const v = []
  for (const k of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
    if (pkg[k] && Object.keys(pkg[k]).length) v.push(viol('dependencies', 'package.json', k, `package.json: ${k} must be empty, this project has no dependencies`, Object.keys(pkg[k]).length))
  }
  for (const k of ['preinstall', 'install', 'postinstall', 'prepare']) if (pkg.scripts && pkg.scripts[k]) v.push(viol('install-script', 'package.json', k, `package.json: script ${k} runs code at install time`))
  return v
}

// A baseline maps a violation key to the worst value that is still tolerated. Not worse is allowed; better means the baseline must shrink.
export function applyBaseline(violations, baseline = {}) {
  const out = []
  const present = new Map(violations.map((v) => [v.key, v]))
  for (const v of violations) if (!(v.key in baseline) || v.value > baseline[v.key]) out.push(v)
  for (const [key, allowed] of Object.entries(baseline)) {
    const v = present.get(key)
    const fix = '(node tools/guardrails.mjs --write-baseline)'
    if (!v) out.push({ key, value: 0, text: `baseline entry ${key} is fixed: remove it ${fix}` })
    else if (v.value < allowed) out.push({ key, value: 0, text: `baseline entry ${key} can be lowered from ${allowed} to ${v.value} ${fix}` })
  }
  return out
}

export function makeBaseline(violations) {
  return Object.fromEntries(violations.map((v) => [v.key, v.value]).sort(([a], [b]) => a.localeCompare(b)))
}
