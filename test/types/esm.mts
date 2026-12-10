// Type-checked by `npx tsc --noEmit` (tsconfig.json, NodeNext): the package
// self-reference must resolve through the "exports" map from ESM; `node --test`
// also runs this file on Node >= 23.
import {
  asciiDigitsToKhmer,
  clusters,
  khmerDigitsToAscii,
  segment,
  SegmentMode,
  Segmenter,
  splitSentences,
} from 'kh-lang'
import pkg from 'kh-lang/package.json' with { type: 'json' }

const words: string[] = segment('ខ្ញុំ')
const parts: string[] = clusters('ខ្ញុំ')
const sentences: string[] = splitSentences('ក។ ខ')
const digits: string = khmerDigitsToAscii(asciiDigitsToKhmer('2026'))
const segmenter: Segmenter = new Segmenter()
const version: string = pkg.version
// `SegmentMode` is both the runtime value object and the string-literal union.
const viterbi: 'viterbi' = SegmentMode.Viterbi
const mode: SegmentMode = SegmentMode.Bimm
const moded: string[] = segment('ខ្ញុំ', { mode: SegmentMode.Viterbi })
const literal: string[] = segment('ខ្ញុំ', { mode: 'viterbi' })
void [words, parts, sentences, digits, segmenter, version, viterbi, mode, moded, literal]
