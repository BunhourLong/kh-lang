import { Segmenter } from '../index.js'
import { gold100 } from '../test/fixtures/gold-100.mjs'
import { realKhmer } from '../test/fixtures/real-khmer.mjs'
import { boundaryF1 } from '../test/helpers.mjs'

const intl = new Intl.Segmenter('km', { granularity: 'word' })
if (intl.resolvedOptions().locale !== 'km') {
  throw new Error('This comparison requires Node.js with Khmer ICU data')
}

const segmenters = [
  new Segmenter({ mode: 'bimm' }),
  new Segmenter({ mode: 'viterbi' }),
  {
    segment(text) {
      // Keep spaces and punctuation so all three score the same UTF-16 boundaries.
      return Array.from(intl.segment(text), ({ segment, index }) => ({
        text: segment, start: index, end: index + segment.length,
      }))
    },
  },
]

function compare(label, sentences) {
  const scores = segmenters.map((s) => boundaryF1(sentences, s).toFixed(4))
  console.log(`| ${label} | ${scores.join(' | ')} |`)
}

console.log(`Boundary F1 on Node.js ${process.version}, ICU ${process.versions.icu}\n`)
console.log('| Fixture | `bimm` | `viterbi` | `Intl.Segmenter` |')
console.log('| --- | ---: | ---: | ---: |')
compare('gold-100', gold100)
compare('real-khmer', realKhmer)
for (const genre of new Set(realKhmer.map((entry) => entry.genre))) {
  compare(`real-khmer / ${genre}`, realKhmer.filter((entry) => entry.genre === genre))
}
