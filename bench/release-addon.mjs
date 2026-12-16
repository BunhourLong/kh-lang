// Refuse to print numbers for a debug or stale addon: the loaded .node must be
// byte-identical to a cargo release artifact (napi build copies it verbatim).
// Import this module before ../index.js.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))

// The override env var would make index.js load a different file than the one checked.
if (process.env.NAPI_RS_NATIVE_LIBRARY_PATH) {
  throw new Error('unset NAPI_RS_NATIVE_LIBRARY_PATH to benchmark the local release addon')
}
const addons = readdirSync(root).filter((name) => /^kh-lang\..+\.node$/.test(name))
if (addons.length !== 1) {
  throw new Error(`expected one kh-lang.*.node in ${root}, found ${addons.length}; run npm run build`)
}
const addon = readFileSync(join(root, addons[0]))
const lib = { darwin: 'libkh_lang.dylib', win32: 'kh_lang.dll' }[process.platform] ?? 'libkh_lang.so'
const targetDir = process.env.CARGO_TARGET_DIR ?? join(root, 'target')
const isRelease = ['', ...readdirSync(targetDir)].some((dir) => {
  try {
    return addon.equals(readFileSync(join(targetDir, dir, 'release', lib)))
  } catch {
    return false
  }
})
if (!isRelease) {
  throw new Error(`${addons[0]} is not a release build (npm test builds a debug addon); run npm run build`)
}
