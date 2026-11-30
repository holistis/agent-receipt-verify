// Reading JavaScript without a parser: blank out everything that is not code, then measure function bodies.
const blank = (s) => s.replace(/[^\n]/g, ' ')

// Replace comments, strings, template text and regex literals by spaces (newlines kept), so braces and keywords can be counted reliably.
// A small state machine: 'code' or 'template'. Inside a template, ${ opens code again; a counter per ${ tells which } closes it.
export function stripNoise(src) {
  let out = ''
  let i = 0
  let prev = '' // last significant character of code, to tell a regex from a division
  const modes = ['code']
  const braces = []
  while (i < src.length) {
    const c = src[i]
    const n = src[i + 1]
    if (modes[modes.length - 1] === 'template') {
      if (c === '\\') { out += blank(src.slice(i, i + 2)); i += 2; continue }
      if (c === '`') { out += ' '; i++; modes.pop(); prev = '`'; continue }
      if (c === '$' && n === '{') { out += '${'; i += 2; modes.push('code'); braces.push(0); continue }
      out += c === '\n' ? '\n' : ' '; i++; continue
    }
    if (c === '/' && n === '/') { const e = src.indexOf('\n', i); const end = e < 0 ? src.length : e; out += blank(src.slice(i, end)); i = end; continue }
    if (c === '/' && n === '*') { const e = src.indexOf('*/', i + 2); const end = e < 0 ? src.length : e + 2; out += blank(src.slice(i, end)); i = end; continue }
    if (c === '"' || c === "'") {
      let j = i + 1
      while (j < src.length && src[j] !== c && src[j] !== '\n') j += src[j] === '\\' ? 2 : 1
      out += blank(src.slice(i, j + 1)); i = j + 1; prev = c; continue
    }
    if (c === '`') { out += ' '; i++; modes.push('template'); continue }
    if (c === '{') { if (braces.length) braces[braces.length - 1]++; out += c; i++; prev = c; continue }
    if (c === '}') {
      if (braces.length && braces[braces.length - 1] === 0) { braces.pop(); modes.pop(); out += '}'; i++; continue }
      if (braces.length) braces[braces.length - 1]--
      out += c; i++; prev = c; continue
    }
    if (c === '/' && (prev === '' || /[(,=:[!&|?{};+\-*%<>~^]/.test(prev))) {
      let j = i + 1
      let inClass = false
      while (j < src.length && src[j] !== '\n') {
        if (src[j] === '\\') { j += 2; continue }
        if (src[j] === '[') inClass = true
        else if (src[j] === ']') inClass = false
        else if (src[j] === '/' && !inClass) break
        j++
      }
      out += blank(src.slice(i, j + 1)); i = j + 1; prev = ')'; continue
    }
    out += c
    if (!/\s/.test(c)) prev = c
    i++
  }
  return out
}

// Lengths (in lines) of function bodies: "function ... {" and "=> {".
export function functionLengths(src) {
  const code = stripNoise(src)
  const lineAt = (pos) => code.slice(0, pos).split('\n').length
  const starts = []
  for (const m of code.matchAll(/\bfunction\b[^{;]*?\)\s*\{/g)) starts.push({ name: (m[0].match(/function\s*\*?\s*([A-Za-z0-9_$]*)/) || [])[1] || '(anonymous)', brace: m.index + m[0].length - 1 })
  for (const m of code.matchAll(/=>\s*\{/g)) starts.push({ name: '(arrow)', brace: m.index + m[0].length - 1 })
  return starts.map((s) => {
    let depth = 0
    let j = s.brace
    for (; j < code.length; j++) { if (code[j] === '{') depth++; else if (code[j] === '}') { depth--; if (depth === 0) break } }
    return { name: s.name, line: lineAt(s.brace), lines: lineAt(j) - lineAt(s.brace) + 1 }
  })
}
