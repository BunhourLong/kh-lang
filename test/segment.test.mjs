import test from 'node:test'
import assert from 'node:assert/strict'
import { Segmenter, normalize, segment } from '../index.js'
import {
  BOM,
  ZWSP,
  assertTokenInvariants,
  countZwsp,
  isKhmerCodeUnit,
  stripBomAndZwsp,
  stripZwsp,
  tokenTexts,
} from './helpers.mjs'

const MODES = ['bimm', 'viterbi']

const validInputs = [
  ['empty', ''],
  ['one Khmer word', 'ខ្ញុំ'],
  ['Khmer compounds', 'ខ្ញុំស្រលាញ់ភ្នំពេញ'],
  ['Latin', 'Hello, world!'],
  ['ASCII digits', '0123456789'],
  ['Khmer digits', '០១២៣៤៥៦៧៨៩'],
  ['whitespace', ' \t\n\r\u00A0'],
  ['punctuation', '.,;:!?()[]{}«»—…'],
  ['emoji', '😀🇰🇭👨‍👩‍👧‍👦'],
  ['ZWSP', `ខ្ញុំ${ZWSP}ស្រលាញ់`],
  ['BOM', `${BOM}ខ្ញុំ`],
  ['mixed', `ខ្ញុំ loves ភ្នំពេញ 123 😀${ZWSP}!`],
  ['trailing coeng', 'ខ្ញុំក\u17D2'],
  ['lone coeng', '\u17D2'],
  ['high code points', '\u{10FFFF}\u{1D11E}'],
]

test('segments the documented example exactly', () => {
  assert.deepEqual(segment('ខ្ញុំស្រលាញ់ភ្នំពេញ'), ['ខ្ញុំ', 'ស្រលាញ់', 'ភ្នំពេញ'])
})

test('bimm is the default mode', () => {
  const text = 'ខ្ញុំស្រលាញ់ភ្នំពេញ'
  assert.deepEqual(segment(text), segment(text, { mode: 'bimm' }))
  assert.deepEqual(
    tokenTexts(new Segmenter().segment(text)),
    tokenTexts(new Segmenter({ mode: 'bimm' }).segment(text)),
  )
  assert.deepEqual(segment(text, { mode: 'viterbi' }).join(''), text)
})

test('segmentation is lossless for both modes', () => {
  for (const [label, text] of validInputs) {
    for (const mode of MODES) {
      assert.equal(segment(text, { mode }).join(''), text, `${label} (${mode})`)
      assert.equal(
        tokenTexts(new Segmenter({ mode }).segment(text)).join(''),
        text,
        `${label} (${mode}) class`,
      )
    }
  }
})

test('normalize only removes ZWSP and BOM from well-formed input', () => {
  for (const [label, text] of validInputs) {
    assert.equal(normalize(text), stripBomAndZwsp(text), label)
  }
  assert.equal(normalize('ក្សា'), 'ក្សា')
  assert.equal(normalize(`ក${ZWSP}្សា${BOM}`), 'ក្សា')
  assert.equal(normalize(`a${ZWSP}b${BOM}c`), 'abc')
})

test('tokens have exact UTF-16 offsets and are contiguous', () => {
  const inputs = [...validInputs.map(([, text]) => text), 'a😀b', '😀😀', 'ក\u17D2']

  for (const text of inputs) {
    for (const mode of MODES) {
      const segmenter = new Segmenter({ mode })
      const tokens = segmenter.segment(text)
      assertTokenInvariants(text, tokens)
      assert.deepEqual(tokenTexts(tokens), segment(text, { mode }))
      assert.deepEqual(segmenter.split(text), tokens)
      assert.deepEqual(tokenTexts(segmenter.split(text)), tokenTexts(tokens))
    }
  }
})

test('empty input stays empty', () => {
  for (const mode of MODES) {
    assert.deepEqual(segment('', { mode }), [])
    const segmenter = new Segmenter({ mode })
    assert.deepEqual(segmenter.segment(''), [])
    assert.deepEqual(segmenter.split(''), [])
    assert.equal(segmenter.insertZwsp(''), '')
  }
})

test('insertZwsp restores the input and is idempotent', () => {
  const segmenter = new Segmenter()
  const plain = [
    'ខ្ញុំស្រលាញ់ភ្នំពេញ',
    'សូមស្វាគមន៍មកកាន់ប្រទេសកម្ពុជា',
    'ខ្ញុំ',
    'abc ខ្ញុំ 123',
    'ក្សា',
    // Adjacent unknown clusters form one token, so no ZWSP goes inside.
    'ក្សាក្សា',
  ]

  for (const text of plain) {
    const output = segmenter.insertZwsp(text)
    assert.equal(stripZwsp(output), text)
    assert.equal(segmenter.insertZwsp(output), output)
  }
  assert.equal(segmenter.insertZwsp('ក្សាក្សា'), 'ក្សាក្សា')

  const multiWord = [
    'ខ្ញុំស្រលាញ់ភ្នំពេញ',
    'សូមស្វាគមន៍មកកាន់ប្រទេសកម្ពុជា',
    // A dictionary word, then an unknown word (`ក្សាក្សា` alone is one token).
    'ងងឹតក្សា',
  ]
  for (const text of multiWord) {
    assert.ok(countZwsp(segmenter.insertZwsp(text)) > countZwsp(text))
  }
  assert.equal(
    segmenter.insertZwsp('ខ្ញុំស្រលាញ់ភ្នំពេញ'),
    `ខ្ញុំ${ZWSP}ស្រលាញ់${ZWSP}ភ្នំពេញ`,
  )
})

test('insertZwsp keeps pre-existing ZWSP', () => {
  const segmenter = new Segmenter()
  for (const text of [
    `ខ្ញុំ${ZWSP}ស្រលាញ់`,
    `ខ្ញុំស្រលាញ់${ZWSP}ភ្នំពេញ`,
    `a${ZWSP}b ${ZWSP} ខ្ញុំ`,
  ]) {
    const output = segmenter.insertZwsp(text)
    assert.equal(stripZwsp(output), stripZwsp(text))
    assert.ok(countZwsp(output) >= countZwsp(text))
    assert.equal(segmenter.insertZwsp(output), output)
  }
})

test('insertZwsp never touches Latin, ASCII digits, whitespace, or emoji', () => {
  const segmenter = new Segmenter()
  const boundaries = [
    'abcខ្ញុំ',
    'ខ្ញុំabc',
    '123ខ្ញុំ',
    'ខ្ញុំ123',
    ' ខ្ញុំ',
    'ខ្ញុំ ',
    'ខ្ញុំ\nស្រលាញ់',
    'ខ្ញុំ\tស្រលាញ់',
    'ខ្ញុំ😀ស្រលាញ់',
    'ខ្ញុំ!ស្រលាញ់',
    'ខ្ញុំ-ស្រលាញ់',
  ]
  for (const text of boundaries) {
    assert.equal(segmenter.insertZwsp(text), text, JSON.stringify(text))
  }
})

test('insertZwsp only inserts between Khmer letters and skips coeng tails', () => {
  const segmenter = new Segmenter()
  const output = segmenter.insertZwsp('ខ្ញុំស្រលាញ់ភ្នំពេញ')

  for (let index = 0; index < output.length; index += 1) {
    if (output[index] !== ZWSP) continue
    assert.ok(isKhmerCodeUnit(output.charCodeAt(index - 1)))
    assert.ok(isKhmerCodeUnit(output.charCodeAt(index + 1)))
  }

  // A word ending in coeng U+17D2 must not gain a boundary after the coeng.
  assert.ok(!/\u17D2\u200B/u.test(output))
  assert.ok(!/\u17D2\u200B/u.test(segmenter.insertZwsp('ខ្ញុំក\u17D2ខ្ញុំ')))
  assert.equal(segmenter.insertZwsp('១២៣'), '១២៣')
})

test('OOV diacritics and Khmer digits segment exactly with exact offsets', () => {
  const cases = [
    ['គ់', ['គ់']],
    ['គ៉ា', ['គ៉ា']],
    ['គ៍', ['គ៍']],
    ['ក័ង', ['ក័', 'ង']],
    ['ឆ្នាំ២០២៦', ['ឆ្នាំ', '២០២៦']],
    ['តម្លៃ១០០០៛', ['តម្លៃ', '១០០០', '៛']],
    ['០១២៣៤៥៦៧៨៩', ['០១២៣៤៥៦៧៨៩']],
    ['ទី១០', ['ទី', '១០']],
    ['១\u17D2ក', ['១', '\u17D2ក']],
    ['យូររបៀបថៃក្រម៉ា', ['យូរ', 'របៀប', 'ថៃ', 'ក្រ', 'ម៉ា']],
  ]
  for (const mode of MODES) {
    const segmenter = new Segmenter({ mode })
    for (const [text, expected] of cases) {
      const tokens = segmenter.segment(text)
      assert.deepEqual(tokenTexts(tokens), expected, `${text} (${mode})`)
      assertTokenInvariants(text, tokens)
    }
  }
})

test('Khmer-digit numbers, dotted abbreviations and ។ល។ stay whole', () => {
  const cases = [
    ['៧:៣០ ប.ស.ស. ។ល។', ['៧:៣០', ' ', 'ប.ស.ស.', ' ', '។ល។']],
    ['ថ្លៃដឹកសរុប៥,៥០០រៀល។', ['ថ្លៃ', 'ដឹក', 'សរុប', '៥,៥០០', 'រៀល', '។']],
    ['មក ឧ. ចេក', ['មក', ' ', 'ឧ.', ' ', 'ចេក']],
    ['ទទឹង៨០ស.ម. ដូច', ['ទទឹង', '៨០', 'ស.ម.', ' ', 'ដូច']],
    ['ឆ្នាំ ព.ស.២៥៥០។', ['ឆ្នាំ', ' ', 'ព.ស.', '២៥៥០', '។']],
    ['ត្រសក់។ល។', ['ត្រសក់', '។ល។']],
    ['ខ្ញុំទៅផ្សារ.', ['ខ្ញុំ', 'ទៅ', 'ផ្សារ', '.']],
  ]
  for (const mode of MODES) {
    const segmenter = new Segmenter({ mode })
    for (const [text, expected] of cases) {
      const tokens = segmenter.segment(text)
      assert.deepEqual(tokenTexts(tokens), expected, `${text} (${mode})`)
      assertTokenInvariants(text, tokens)
    }
    const spaced = segmenter.insertZwsp('ត្រសក់។ល។ស្ពៃ ៧:៣០')
    assert.equal(spaced, `ត្រសក់។ល។${ZWSP}ស្ពៃ ៧:៣០`, mode)
    assert.equal(segmenter.insertZwsp(spaced), spaced, `${mode} idempotent`)
  }
})

test('adjacent unknown clusters form one token', () => {
  for (const mode of MODES) {
    const segmenter = new Segmenter({ mode })
    for (const [text, expected] of [
      ['ងងឹតឃ្ឈញ្ឈ', ['ងងឹត', 'ឃ្ឈញ្ឈ']],
      // Single-letter dictionary words (`គ`) are not unknown.
      ['ងងឹតគគ', ['ងងឹត', 'គ', 'គ']],
    ]) {
      const tokens = segmenter.segment(text)
      assert.deepEqual(tokenTexts(tokens), expected, `${text} (${mode})`)
      assertTokenInvariants(text, tokens)
    }
    assert.equal(segmenter.insertZwsp('ងងឹតឃ្ឈញ្ឈ'), `ងងឹត${ZWSP}ឃ្ឈញ្ឈ`, mode)
  }
})

test('joiners stay attached to the preceding cluster', () => {
  const ZWJ = '\u200D'
  const ZWNJ = '\u200C'
  const cases = [
    [`ខ្ញុំ${ZWNJ}ស្រលាញ់`, [`ខ្ញុំ${ZWNJ}`, 'ស្រលាញ់']],
    [`ខ្ញុំ${ZWJ}ស្រលាញ់`, [`ខ្ញុំ${ZWJ}`, 'ស្រលាញ់']],
    // A joiner after a multi-cluster word keeps the dictionary match.
    [`ស្រលាញ់${ZWNJ}ខ្ញុំ`, [`ស្រលាញ់${ZWNJ}`, 'ខ្ញុំ']],
    [`ស្រលាញ់${ZWJ}ខ្ញុំ`, [`ស្រលាញ់${ZWJ}`, 'ខ្ញុំ']],
    [`ភ្នំពេញ${ZWNJ}`, [`ភ្នំពេញ${ZWNJ}`]],
    [`ភ្នំ${ZWNJ}ពេញ`, [`ភ្នំ${ZWNJ}ពេញ`]],
    [`ក${ZWJ}x`, [`ក${ZWJ}`, 'x']],
    [`១${ZWJ}ពូជ`, [`១${ZWJ}`, 'ពូជ']],
    // A leading joiner has nothing to attach to and stays its own token.
    [`${ZWJ}ពូជ`, [ZWJ, 'ពូជ']],
    [`${ZWNJ}ពូជ`, [ZWNJ, 'ពូជ']],
    // Non-Khmer joiner sequences are untouched.
    ['👨\u200D👩', ['👨\u200D👩']],
    [`می${ZWNJ}خواهم`, [`می${ZWNJ}خواهم`]],
  ]
  for (const mode of MODES) {
    const segmenter = new Segmenter({ mode })
    for (const [text, expected] of cases) {
      const tokens = segmenter.segment(text)
      assert.deepEqual(tokenTexts(tokens), expected, `${text} (${mode})`)
      assertTokenInvariants(text, tokens)
    }
  }
  const segmenter = new Segmenter()
  assert.equal(segmenter.insertZwsp(`ខ្ញុំ${ZWNJ}ស្រលាញ់`), `ខ្ញុំ${ZWNJ}${ZWSP}ស្រលាញ់`)
  assert.equal(segmenter.insertZwsp(`ស្រលាញ់${ZWNJ}ខ្ញុំ`), `ស្រលាញ់${ZWNJ}${ZWSP}ខ្ញុំ`)
  // Never break right after a ZWJ, which asks to join with what follows.
  assert.equal(segmenter.insertZwsp(`ខ្ញុំ${ZWJ}ស្រលាញ់`), `ខ្ញុំ${ZWJ}ស្រលាញ់`)
})

test('a stray coeng does not swallow non-Khmer text', () => {
  for (const mode of MODES) {
    assert.deepEqual(segment('ខ្ញុំក\u17D2 abc', { mode }), ['ខ្ញុំ', 'ក\u17D2', ' abc'])
    assert.deepEqual(segment('ក\u17D2។', { mode }), ['ក\u17D2', '។'])
  }
})

test('insertZwsp skips closing signs but separates words and Khmer digits', () => {
  const segmenter = new Segmenter()
  const cases = [
    ['ខ្ញុំស្រលាញ់ភ្នំពេញ។', `ខ្ញុំ${ZWSP}ស្រលាញ់${ZWSP}ភ្នំពេញ។`],
    ['តម្លៃ១០០០៛', `តម្លៃ${ZWSP}១០០០៛`],
    ['ខ្ញុំ៕', 'ខ្ញុំ៕'],
    ['ខ្ញុំ៖', 'ខ្ញុំ៖'],
    ['ខ្ញុំៗ', 'ខ្ញុំៗ'],
    ['ខ្ញុំ៚', 'ខ្ញុំ៚'],
    ['ខ្ញុំ៛', 'ខ្ញុំ៛'],
    ['ខ្ញុំ។ស្រលាញ់', `ខ្ញុំ។${ZWSP}ស្រលាញ់`],
    ['ឆ្នាំ២០២៦', `ឆ្នាំ${ZWSP}២០២៦`],
  ]
  for (const [text, expected] of cases) {
    const output = segmenter.insertZwsp(text)
    assert.equal(output, expected, text)
    assert.equal(segmenter.insertZwsp(output), output, `${text} idempotent`)
  }
})

test('insertZwsp is idempotent when a closing sign starts a dictionary word', () => {
  for (const mode of MODES) {
    const segmenter = new Segmenter({ mode, dictionary: ['ក។', '។ខគ', 'ខគ', 'ខគឃ', 'ឃងច'] })
    const once = segmenter.insertZwsp('ក។ខគឃងច')
    assert.equal(once, `ក។${ZWSP}ខគ${ZWSP}ឃងច`, mode)
    assert.equal(segmenter.insertZwsp(once), once, `${mode} idempotent`)
  }
})

test('insertZwsp is idempotent in viterbi across floating-point ties', () => {
  const segmenter = new Segmenter({
    mode: 'viterbi',
    dictionary: { ឝ: 855080, ឞ: 855080, ឝឞ: 85508, ឤ: 10988 },
  })
  const once = segmenter.insertZwsp('ឝឞឣ')
  assert.equal(stripZwsp(once), 'ឝឞឣ')
  assert.ok(once.endsWith(`${ZWSP}ឣ`))
  assert.equal(segmenter.insertZwsp(once), once)
})
