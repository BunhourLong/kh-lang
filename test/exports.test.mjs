import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'

// Package self-reference: resolves `kh-lang` through package.json "exports".
const require = createRequire(import.meta.url)
const NAMES = [
  'Segmenter',
  'asciiDigitsToKhmer',
  'clusters',
  'khmerDigitsToAscii',
  'normalize',
  'segment',
  'splitSentences',
]

test('import and require resolve kh-lang to the same functions', async () => {
  const esm = await import('kh-lang')
  const cjs = require('kh-lang')
  for (const name of NAMES) {
    assert.equal(typeof esm[name], 'function', `import ${name}`)
    assert.equal(esm[name], cjs[name], name)
  }
  assert.equal(esm.default, cjs)
})

test('kh-lang/package.json is exported and other subpaths are not', async () => {
  assert.equal(require('kh-lang/package.json').name, 'kh-lang')
  const { default: pkg } = await import('kh-lang/package.json', { with: { type: 'json' } })
  assert.equal(pkg.name, 'kh-lang')
  assert.throws(() => require('kh-lang/index.js'), { code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' })
})

test('runtime exports match the value exports declared in index.d.ts', () => {
  const types = readFileSync(new URL('../index.d.ts', import.meta.url), 'utf8')
  const declared = [...types.matchAll(/^export (?:declare )?(?:const|let|var|function|class|enum|namespace) (\w+)/gm)]
    .map((match) => match[1])
  assert.deepEqual(new Set(declared), new Set(Object.keys(require('kh-lang'))))
})
