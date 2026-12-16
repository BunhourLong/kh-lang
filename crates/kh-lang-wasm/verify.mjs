// Build first (wasm-bindgen CLI must equal the pinned crate, 0.2.130), from this directory:
//   cargo build --release --target wasm32-unknown-unknown
//   wasm-bindgen --target web --remove-name-section --out-dir target/web target/wasm32-unknown-unknown/release/kh_lang_wasm.wasm
//   mv target/web/kh_lang_wasm.js target/web/kh_lang_wasm.mjs
// Then from the repo root, after `npm run build`: node crates/kh-lang-wasm/verify.mjs
import '../../bench/release-addon.mjs'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { gold100 } from '../../test/fixtures/gold-100.mjs'
import { realKhmer } from '../../test/fixtures/real-khmer.mjs'
import { boundaryF1 } from '../../test/helpers.mjs'

const start = performance.now()
const wasm = await import('./index.mjs')
const bytes = readFileSync(new URL('target/web/kh_lang_wasm_bg.wasm', import.meta.url))
await wasm.default(bytes)
const ready = performance.now()
wasm.segment(gold100[0].text)
const nativeStart = performance.now()
const native = await import('../../index.js')
const nativeReady = performance.now()
native.segment(gold100[0].text)
const end = performance.now()
console.log('Wasm bytes (raw, gzip)', bytes.length, gzipSync(bytes).length)
console.log('Wasm ms (load, first segment)', ready - start, nativeStart - ready)
console.log('Native ms (load, first segment)', nativeReady - nativeStart, end - nativeReady)

for (const fn of ['segment', 'clusters', 'normalize', 'splitSentences', 'insertZwsp']) {
  assert.throws(() => wasm[fn](123), { name: 'TypeError', code: 'ERR_KH_INPUT' })
}
for (const options of [[], 1, { mode: 'bad' }, { get mode() { throw Error() } }]) {
  assert.throws(() => wasm.segment('', options), { code: 'ERR_KH_OPTIONS' })
}

const bimm = new native.Segmenter()
const viterbi = new native.Segmenter({ mode: 'viterbi' })
for (const fixture of [gold100, realKhmer]) {
  const scores = [bimm, viterbi].map((s) => boundaryF1(fixture, s))
  console.log(fixture === gold100 ? 'gold-100' : 'real-khmer', 'native F1', scores)
  if (fixture === gold100) assert.ok(scores[1] >= scores[0])
  else assert.ok(scores[0] >= 0.95 && scores[1] >= 0.97)
}

const texts = [...gold100, ...realKhmer].map(({ text }) => text)
texts.push('', '\uFEFFខ្ញុំ\u200Bស្រឡាញ់។ Hi! 😀', 'ក្ ខ\u200Dក\u200C', '\uD800')
const cases = texts.map((text) => ({
  text,
  expected: {
    segment: native.segment(text),
    'segment/bimm': native.segment(text, { mode: 'bimm' }),
    'segment/viterbi': native.segment(text, { mode: 'viterbi' }),
    clusters: native.clusters(text),
    normalize: native.normalize(text),
    splitSentences: native.splitSentences(text),
    insertZwsp: bimm.insertZwsp(text),
    'insertZwsp/viterbi': viterbi.insertZwsp(text),
  },
}))
assert.ok(cases.slice(0, 100).filter(({ expected: e }) =>
  JSON.stringify(e.segment) !== JSON.stringify(e['segment/viterbi'])).length >= 25)
const { check, throughput } = await import('./check.mjs')
console.log(check(cases))
const corpus = gold100.map(({ text }) => text).join(' ')
writeFileSync(new URL('target/web/cases.json', import.meta.url), JSON.stringify({ cases, corpus }))
console.log('MB/s', throughput(corpus, { native, wasm }))
