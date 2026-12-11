import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Segmenter } from '../index.js'
import { realKhmer } from './fixtures/real-khmer.mjs'
import { boundaryF1 } from './helpers.mjs'

const dataDir = new URL('../crates/kh-lang-core/data/', import.meta.url)
const words = (file) =>
  readFileSync(new URL(file, dataDir), 'utf8').split(/\r?\n/).map((line) => line.split('\t')[0].trim())

test('real Khmer gold tokens reconstruct every sentence', () => {
  for (const { id, text, gold } of realKhmer) {
    assert.equal(gold.join(''), text, id)
    assert.ok(gold.every(Boolean), `empty token in ${id}`)
  }
})

// supplement.txt only takes effect after `node scripts/build-dict.mjs`.
test('every supplement word is embedded and used by the fixture', () => {
  const dictionary = new Set(words('khmer.lbdict.txt'))
  const goldTokens = new Set(realKhmer.flatMap(({ gold }) => gold))
  for (const word of words('supplement.txt').filter((w) => w && !w.startsWith('#'))) {
    assert.ok(dictionary.has(word), `supplement word not rebuilt into khmer.lbdict.txt: ${word}`)
    assert.ok(goldTokens.has(word), `supplement word not justified by the fixture: ${word}`)
  }
})

const genres = new Set(realKhmer.map(({ genre }) => genre))
// Measured after T20 (Khmer-digit separators, dotted abbreviations, ។ល។):
// bimm 0.9594, viterbi 0.9739 (was 0.9152 / 0.9298). Same metric as
// gold-100, but not directly comparable: this fixture's space, punctuation and
// Latin/digit boundaries are nearly free and raise the score.
for (const [mode, floor] of [['bimm', 0.95], ['viterbi', 0.97]]) {
  test(`real Khmer boundary F1 meets the ${mode} floor`, (t) => {
    const segmenter = new Segmenter({ mode })
    const overall = boundaryF1(realKhmer, segmenter)
    t.diagnostic(`${mode} overall F1: ${overall.toFixed(4)}`)
    for (const genre of genres) {
      const score = boundaryF1(realKhmer.filter((entry) => entry.genre === genre), segmenter)
      t.diagnostic(`${mode} ${genre} F1: ${score.toFixed(4)}`)
    }
    assert.ok(overall >= floor, `${mode} boundary F1 ${overall.toFixed(4)} < ${floor}`)
  })
}
