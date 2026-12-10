import test from 'node:test'
import assert from 'node:assert/strict'
import {
  Segmenter,
  asciiDigitsToKhmer,
  clusters,
  khmerDigitsToAscii,
  splitSentences,
} from '../index.js'
import { ZWSP, wellFormed } from './helpers.mjs'

const MIXED = [
  '',
  'ខ្ញុំស្រលាញ់ភ្នំពេញ',
  `ខ្ញុំ${ZWSP}ស្រលាញ់ abc 123 ១២៣ 😀👍🏽\t\n`,
  'ស្ត្រី។ Hello, world! 3.14',
  '្ា lone coeng and mark',
]

test('clusters is lossless and keeps stacked glyphs together', () => {
  for (const text of MIXED) {
    assert.equal(clusters(text).join(''), text, text)
    assert.ok(clusters(text).every((cluster) => cluster.length > 0), text)
  }
  assert.deepEqual(clusters('ខ្ញុំ'), ['ខ្ញុំ'])
  assert.deepEqual(clusters('ស្ត្រី'), ['ស្ត្រី'])
  assert.deepEqual(clusters('aខ្ញb'), ['a', 'ខ្ញ', 'b'])
  assert.deepEqual(clusters(''), [])
  // Non-Khmer characters are one code point each, so ZWJ/skin-tone emoji split.
  assert.deepEqual(clusters('😀👍🏽'), ['😀', '👍', '🏽'])
})

test('clusters bind coeng only to a following Khmer letter and joiners backward', () => {
  assert.deepEqual(clusters('ក្ ខ'), ['ក្', ' ', 'ខ'])
  assert.deepEqual(clusters('ក្a'), ['ក្', 'a'])
  assert.deepEqual(clusters('ខ្ញុំ\u200Cស'), ['ខ្ញុំ\u200C', 'ស'])
  assert.deepEqual(clusters('ក\u200Dខ'), ['ក\u200D', 'ខ'])
  assert.deepEqual(clusters('\u200Dក'), ['\u200D', 'ក'])
  assert.deepEqual(clusters('👨\u200D👩'), ['👨\u200D', '👩'])
})

test('khmerDigitsToAscii and asciiDigitsToKhmer map only digits', () => {
  assert.equal(khmerDigitsToAscii('០១២៣៤៥៦៧៨៩'), '0123456789')
  assert.equal(asciiDigitsToKhmer('0123456789'), '០១២៣៤៥៦៧៨៩')
  const mixed = `តម្លៃ ១២.៥០ ${ZWSP}😀 ៰ ٣ ３`
  assert.equal(khmerDigitsToAscii(mixed), `តម្លៃ 12.50 ${ZWSP}😀 ៰ ٣ ３`)
  assert.equal(asciiDigitsToKhmer(khmerDigitsToAscii(mixed)), mixed)
  assert.equal(khmerDigitsToAscii(''), '')
})

test('splitSentences follows the documented rules', () => {
  const cases = [
    ['', []],
    ['ខ្ញុំទៅផ្សារ។គាត់នៅផ្ទះ៕', ['ខ្ញុំទៅផ្សារ។', 'គាត់នៅផ្ទះ៕']],
    ['ក។៕ខ', ['ក។៕', 'ខ']],
    ['។៕', ['។៕']],
    ['...', ['...']],
    ['Wait... What?! Ok.', ['Wait... ', 'What?! ', 'Ok.']],
    ['Pi is 3.14 today.', ['Pi is 3.14 today.']],
    ['U.S.A and example.com rock', ['U.S.A and example.com rock']],
    ['  Hi.  There.  ', ['  Hi.  ', 'There.  ']],
    ['   ', ['   ']],
    ['no terminator', ['no terminator']],
    ['He said "hi." Then (left.) ok', ['He said "hi." ', 'Then (left.) ', 'ok']],
    ['គាត់ថា «ទៅ។» ហើយ', ['គាត់ថា «ទៅ។» ', 'ហើយ']],
    [`ខ្ញុំ😀។${ZWSP}abc`, [`ខ្ញុំ😀។${ZWSP}`, 'abc']],
    ['អ្វី?ខ្ញុំ', ['អ្វី?', 'ខ្ញុំ']],
    ['Hi!"ក', ['Hi!"', 'ក']],
    ['តម្លៃ ១២.៥០ ដុល្លារ', ['តម្លៃ ១២.៥០ ដុល្លារ']],
    [`Hi.${ZWSP}there`, [`Hi.${ZWSP}`, 'there']],
    // Documented limitation: `ល។` ("etc.") is not special-cased.
    ['ផ្លែឈើ ល។ ទៀត', ['ផ្លែឈើ ល។ ', 'ទៀត']],
  ]
  for (const [text, expected] of cases) {
    assert.deepEqual(splitSentences(text), expected, text)
  }
})

test('splitSentences is lossless and never yields empty strings', () => {
  for (const text of [...MIXED, 'ក។ ខ៕ គ. ឃ! ង? ', '?!។.', '"។"']) {
    const sentences = splitSentences(text)
    assert.equal(sentences.join(''), text, text)
    assert.ok(sentences.every((sentence) => sentence.length > 0), text)
  }
})

test('splitSentences keeps insertZwsp output lossless and ZWSP-attached', () => {
  const zwsp = new Segmenter().insertZwsp('ខ្ញុំស្រលាញ់ភ្នំពេញ។គាត់នៅផ្ទះ។')
  assert.ok(zwsp.includes(ZWSP))
  const sentences = splitSentences(zwsp)
  assert.equal(sentences.join(''), zwsp)
  assert.equal(sentences.length, 2)
  assert.ok(sentences.every((sentence) => !sentence.startsWith(ZWSP)), sentences.join('|'))
})

test('lone surrogates become U+FFFD like the other string APIs', () => {
  const text = 'ក\uD800។ b\uDC00'
  assert.equal(clusters(text).join(''), wellFormed(text))
  assert.equal(splitSentences(text).join(''), wellFormed(text))
  assert.equal(khmerDigitsToAscii(text), wellFormed(text))
  assert.equal(asciiDigitsToKhmer(text), wellFormed(text))
})
