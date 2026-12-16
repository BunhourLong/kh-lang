// Zero-dependency benchmark of the release addon.
// Run: npm run build && node bench/bench.mjs
import './release-addon.mjs'
import { Segmenter, segment } from '../index.js'
import { gold100 } from '../test/fixtures/gold-100.mjs'

const words = gold100.map((entry) => entry.text)
const corpus = words.join(' ')
const corpusBytes = Buffer.byteLength(corpus)
const SAMPLES = 11

/**
 * Runs `fn` `iters` times as warm-up, then times SAMPLES batches of `iters`
 * calls and prints the median time per call.
 *
 * @param {string} name
 * @param {number} iters
 * @param {() => unknown} fn
 * @param {number} [bytes] input size, to also print throughput
 */
function bench(name, iters, fn, bytes) {
  for (let i = 0; i < iters; i++) fn()
  const times = []
  for (let s = 0; s < SAMPLES; s++) {
    const start = performance.now()
    for (let i = 0; i < iters; i++) fn()
    times.push((performance.now() - start) / iters)
  }
  const ms = times.sort((a, b) => a - b)[SAMPLES >> 1]
  const rate = bytes ? `  ${(bytes / ms / 1e3).toFixed(1).padStart(7)} MB/s` : ''
  console.log(`${name.padEnd(44)}${(ms * 1e6).toFixed(1).padStart(12)} ns/op${rate}`)
}

console.log(`node ${process.version}, corpus: ${words.length} gold-100 sentences, ${corpusBytes} UTF-8 bytes, median of ${SAMPLES}`)
bench('segment(corpus) bimm', 500, () => segment(corpus), corpusBytes)
bench("segment(corpus, { mode: 'viterbi' })", 500, () => segment(corpus, { mode: 'viterbi' }), corpusBytes)
bench('new Segmenter()', 20000, () => new Segmenter())
bench(`new Segmenter({ dictionary: ${words.length} words })`, 2000, () => new Segmenter({ dictionary: words }))
bench(`new Segmenter().addWords(${words.length} words)`, 2000, () => new Segmenter().addWords(words))
