import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// True when this module is the program node was started with, false when something only imports it.
// Both paths are resolved to their real location before they are compared. That keeps a symlinked entry point
// (node_modules/.bin, npx) working, and it stops a test file with the same last name from counting as the program.
// Anything that cannot be resolved counts as not being the program.
export function isMain(moduleUrl, entry = process.argv[1]) {
  if (!entry) return false
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(moduleUrl))
  } catch {
    return false
  }
}
