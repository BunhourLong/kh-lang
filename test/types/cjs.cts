// Type-checked by `npx tsc --noEmit` (tsconfig.json, NodeNext): the package
// self-reference must resolve through the "exports" map from CommonJS.
// Strip-only syntax, because `node --test` also runs this file on Node >= 23.
declare function require(id: 'kh-lang'): typeof import('kh-lang')

const kh = require('kh-lang')
const words: string[] = kh.segment('ខ្ញុំ')
const parts: string[] = kh.clusters('ខ្ញុំ')
const sentences: string[] = kh.splitSentences('ក។ ខ')
const digits: string = kh.khmerDigitsToAscii(kh.asciiDigitsToKhmer('2026'))
const segmenter: InstanceType<typeof kh.Segmenter> = new kh.Segmenter()
const viterbi: 'viterbi' = kh.SegmentMode.Viterbi
const moded: string[] = new kh.Segmenter({ mode: kh.SegmentMode.Bimm }).segment('ខ្ញុំ').map((token) => token.text)
void [words, parts, sentences, digits, segmenter, viterbi, moded]
