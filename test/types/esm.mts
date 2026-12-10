// Type-checked by `npx tsc --noEmit` (tsconfig.json, NodeNext): the package
// self-reference must resolve through the "exports" map from ESM; `node --test`
// also runs this file on Node >= 23.
import { asciiDigitsToKhmer, clusters, khmerDigitsToAscii, segment, Segmenter, splitSentences } from 'kh-lang'
import pkg from 'kh-lang/package.json' with { type: 'json' }

const words: string[] = segment('ខ្ញុំ')
const parts: string[] = clusters('ខ្ញុំ')
const sentences: string[] = splitSentences('ក។ ខ')
const digits: string = khmerDigitsToAscii(asciiDigitsToKhmer('2026'))
const segmenter: Segmenter = new Segmenter()
const version: string = pkg.version
void [words, parts, sentences, digits, segmenter, version]
