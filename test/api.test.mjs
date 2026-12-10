import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { runInNewContext } from 'node:vm'
import {
  SegmentMode,
  Segmenter,
  asciiDigitsToKhmer,
  clusters,
  khmerDigitsToAscii,
  normalize,
  segment,
  splitSentences,
} from '../index.js'
import { tokenTexts } from './helpers.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')

const CUSTOM_WORD = 'ស្រលាញ់ភ្នំពេញ'
const OTHER_CUSTOM_WORD = 'ភ្នំពេញខ្ញុំ'

/** @param {() => unknown} fn @param {string} code */
function assertThrowsCode(fn, code) {
  assert.throws(fn, (error) => {
    assert.ok(error instanceof Error)
    assert.equal(error.code, code)
    return true
  })
}

test('package exposes the documented named exports', () => {
  assert.equal(typeof segment, 'function')
  assert.equal(typeof normalize, 'function')
  assert.equal(typeof Segmenter, 'function')

  const instance = new Segmenter()
  for (const method of ['segment', 'split', 'insertZwsp', 'addWords']) {
    assert.equal(typeof instance[method], 'function', method)
  }
})

test('index.d.ts documents the public surface and is listed in package.json', () => {
  const types = readFileSync(join(root, 'index.d.ts'), 'utf8')
  // napi's .d.ts generator shifts some Khmer combining marks (U+17D2, U+17C6)
  // down by 0xA0 into U+1700..U+177F; keep such examples out of `///` docs.
  assert.doesNotMatch(types, /[ᜀ-᝿]/u, 'mangled Khmer in index.d.ts')
  for (const fragment of [
    'export declare function segment',
    'export declare function normalize',
    'export declare function clusters',
    'export declare function splitSentences',
    'export declare function khmerDigitsToAscii',
    'export declare function asciiDigitsToKhmer',
    'export declare class Segmenter',
    'export type SegmentMode',
    'export declare const SegmentMode',
    'export interface SegmenterOptions',
    'export interface SegmentOptions',
    'export interface Token',
    'insertZwsp',
    'addWords',
    'dictionary',
    'start: number',
    'end: number',
  ]) {
    assert.ok(types.includes(fragment), fragment)
  }

  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  assert.equal(pkg.name, 'kh-lang')
  assert.equal(pkg.types, 'index.d.ts')
  assert.ok(pkg.files.includes('index.js'))
  assert.ok(pkg.files.includes('index.d.ts'))
  assert.ok(pkg.files.includes('crates/kh-lang-core/licenses/khmerlbdict-LICENSE'))
})

test('the kh-lang-core crate ships the project LICENSE unchanged', () => {
  // Cargo only packages files inside the crate directory, so the crate keeps a copy.
  const crateLicense = readFileSync(join(root, 'crates', 'kh-lang-core', 'LICENSE'), 'utf8')
  assert.equal(crateLicense, readFileSync(join(root, 'LICENSE'), 'utf8'))
})

test('constructor dictionary arrays add words without replacing embedded ones', () => {
  const segmenter = new Segmenter({ dictionary: [CUSTOM_WORD] })

  assert.deepEqual(tokenTexts(segmenter.segment(CUSTOM_WORD)), [CUSTOM_WORD])
  // Embedded words still segment: custom words are additive.
  assert.deepEqual(tokenTexts(segmenter.segment('ខ្ញុំ')), ['ខ្ញុំ'])
  assert.deepEqual(
    segment('ខ្ញុំស្រលាញ់ភ្នំពេញ'),
    ['ខ្ញុំ', 'ស្រលាញ់', 'ភ្នំពេញ'],
  )
})

test('constructor dictionary objects accept explicit frequencies', () => {
  const segmenter = new Segmenter({
    mode: 'bimm',
    dictionary: { [CUSTOM_WORD]: 50_000 },
  })

  assert.deepEqual(tokenTexts(segmenter.segment(CUSTOM_WORD)), [CUSTOM_WORD])
  assert.deepEqual(tokenTexts(segmenter.segment('ខ្ញុំ')), ['ខ្ញុំ'])
})

test('addWords is additive, chains, and returns a Segmenter', () => {
  const segmenter = new Segmenter()
  const returned = segmenter.addWords([CUSTOM_WORD])

  assert.ok(returned instanceof Segmenter)
  assert.deepEqual(tokenTexts(returned.segment(CUSTOM_WORD)), [CUSTOM_WORD])
  assert.deepEqual(tokenTexts(segmenter.segment(CUSTOM_WORD)), [CUSTOM_WORD])

  const chained = new Segmenter()
    .addWords([CUSTOM_WORD])
    .addWords({ [OTHER_CUSTOM_WORD]: 25_000 })
  assert.ok(chained instanceof Segmenter)
  assert.deepEqual(tokenTexts(chained.segment(CUSTOM_WORD)), [CUSTOM_WORD])
  assert.deepEqual(tokenTexts(chained.segment(OTHER_CUSTOM_WORD)), [OTHER_CUSTOM_WORD])
  assert.deepEqual(tokenTexts(chained.segment('ខ្ញុំ')), ['ខ្ញុំ'])
})

test('non-string text throws a TypeError with code ERR_KH_INPUT', () => {
  const segmenter = new Segmenter()
  const entryPoints = {
    segment: (text) => segment(text),
    normalize: (text) => normalize(text),
    clusters: (text) => clusters(text),
    splitSentences: (text) => splitSentences(text),
    khmerDigitsToAscii: (text) => khmerDigitsToAscii(text),
    asciiDigitsToKhmer: (text) => asciiDigitsToKhmer(text),
    'Segmenter#segment': (text) => segmenter.segment(text),
    'Segmenter#split': (text) => segmenter.split(text),
    'Segmenter#insertZwsp': (text) => segmenter.insertZwsp(text),
  }
  let coerced = false
  const stringLike = {
    toString() {
      coerced = true
      return 'x'
    },
  }
  // Boxed strings are rejected like any other object: only primitive strings
  // are accepted, so no user `toString`/`valueOf` ever runs.
  const invalid = [null, undefined, 1, 0n, true, Symbol('x'), {}, [], stringLike, new String('x'), () => 'x']
  for (const [name, call] of Object.entries(entryPoints)) {
    for (const value of invalid) {
      assert.throws(
        () => call(value),
        (error) => {
          assert.ok(error instanceof TypeError, name)
          assert.equal(error.code, 'ERR_KH_INPUT', name)
          assert.match(error.message, /\btext\b/, name)
          return true
        },
        `${name}(${typeof value})`,
      )
    }
  }
  assert.throws(() => segment(), { code: 'ERR_KH_INPUT', name: 'TypeError' })
  assert.throws(() => segmenter.segment(), { code: 'ERR_KH_INPUT', name: 'TypeError' })
  assert.equal(coerced, false)
  // The receiver stays usable after a rejected call.
  assert.deepEqual(tokenTexts(segmenter.segment('ខ្ញុំ')), ['ខ្ញុំ'])
})

test('SegmentMode is a runtime object of the accepted mode strings', () => {
  assert.deepEqual({ ...SegmentMode }, { Bimm: 'bimm', Viterbi: 'viterbi' })
  assert.deepEqual(segment('ខ្ញុំស្រលាញ់', { mode: SegmentMode.Viterbi }), segment('ខ្ញុំស្រលាញ់', { mode: 'viterbi' }))
})

test('invalid modes and options throw ERR_KH_OPTIONS', () => {
  for (const mode of ['nope', '', 'Bimm', 42]) {
    assertThrowsCode(() => segment('ខ្ញុំ', { mode }), 'ERR_KH_OPTIONS')
    assertThrowsCode(() => new Segmenter({ mode }), 'ERR_KH_OPTIONS')
  }
})

test('malformed option shapes throw ERR_KH_OPTIONS', () => {
  const malformed = [
    () => segment('x', 42),
    () => segment('x', { mode: 5 }),
    () => new Segmenter('x'),
    () => new Segmenter({ dictionary: 42 }),
  ]

  for (const call of malformed) {
    assertThrowsCode(call, 'ERR_KH_OPTIONS')
  }

  // The process survived every malformed call.
  assert.deepEqual(segment('ខ្ញុំ'), ['ខ្ញុំ'])
})

test('invalid custom words throw ERR_KH_WORDS', () => {
  for (const word of ['', '   ', 'a\tb', 'a\rb', 'a\nb']) {
    assertThrowsCode(() => new Segmenter({ dictionary: [word] }), 'ERR_KH_WORDS')
    assertThrowsCode(() => new Segmenter().addWords([word]), 'ERR_KH_WORDS')
  }
})

test('custom words are capped at 256 characters', () => {
  // Code points, not UTF-16 units: 256 emoji are 512 UTF-16 units.
  for (const longest of ['ក'.repeat(256), '😀'.repeat(256)]) {
    const texts = new Segmenter({ dictionary: [longest] }).segment(longest).map((token) => token.text)
    assert.deepEqual(texts, [longest])
  }
  for (const word of ['ក'.repeat(257), '😀'.repeat(257)]) {
    assertThrowsCode(() => new Segmenter({ dictionary: [word] }), 'ERR_KH_WORDS')
    assertThrowsCode(() => new Segmenter({ dictionary: { [word]: 5 } }), 'ERR_KH_WORDS')
    assertThrowsCode(() => new Segmenter().addWords([word]), 'ERR_KH_WORDS')
    assertThrowsCode(() => new Segmenter().addWords({ [word]: 5 }), 'ERR_KH_WORDS')
  }

  const segmenter = new Segmenter()
  const before = segmenter.segment(CUSTOM_WORD)
  assertThrowsCode(() => segmenter.addWords([CUSTOM_WORD, 'ក'.repeat(257)]), 'ERR_KH_WORDS')
  assert.deepEqual(segmenter.segment(CUSTOM_WORD), before)
})

test('an overlong word is rejected before later entries are read', () => {
  // Each entry is copied into native memory, so an array repeating one huge
  // string must fail on its first entry instead of copying them all.
  const overlong = 'ក'.repeat(257)
  for (const make of [
    (read) => Object.defineProperty([overlong, 'x'], 1, { get: read }),
    (read) => Object.defineProperty({ [overlong]: 5 }, 'x', { get: read, enumerable: true }),
  ]) {
    let reads = 0
    const read = () => {
      reads += 1
      return reads
    }
    assertThrowsCode(() => new Segmenter({ dictionary: make(read) }), 'ERR_KH_WORDS')
    assertThrowsCode(() => new Segmenter().addWords(make(read)), 'ERR_KH_WORDS')
    assert.equal(reads, 0)
  }
})

test('custom words share a per-Segmenter budget of 100000 words', () => {
  const segmenter = new Segmenter({ dictionary: Array(50_000).fill('a') })
  segmenter.addWords(Array(50_000).fill('a'))
  const before = segmenter.segment(CUSTOM_WORD)
  assertThrowsCode(() => segmenter.addWords([CUSTOM_WORD]), 'ERR_KH_WORDS')
  assert.deepEqual(segmenter.segment(CUSTOM_WORD), before)
  assertThrowsCode(() => new Segmenter({ dictionary: Array(100_001).fill('a') }), 'ERR_KH_WORDS')

  // The budget is charged while parsing, so later entries are never read.
  let reads = 0
  const words = Object.defineProperty(Array(100_001).fill('a'), 100_001, {
    get: () => {
      reads += 1
      return 'a'
    },
  })
  assertThrowsCode(() => new Segmenter().addWords(words), 'ERR_KH_WORDS')
  assert.equal(reads, 0)
})

test('custom words share a per-Segmenter budget of 1000000 characters', () => {
  // 3906 * 256 + 64 = 1000000 characters.
  const segmenter = new Segmenter({ dictionary: Array(3906).fill('a'.repeat(256)) })
  // A failed call must not spend budget: its 64 characters stay available.
  assertThrowsCode(() => segmenter.addWords({ ['a'.repeat(64)]: 5, b: 0 }), 'ERR_KH_WORDS')
  segmenter.addWords({ ['a'.repeat(64)]: 5 })
  assertThrowsCode(() => segmenter.addWords(['a']), 'ERR_KH_WORDS')
  assertThrowsCode(() => new Segmenter().addWords(Array(3907).fill('a'.repeat(256))), 'ERR_KH_WORDS')
})

test('invalid frequencies throw ERR_KH_WORDS', () => {
  for (const frequency of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 32]) {
    assertThrowsCode(
      () => new Segmenter({ dictionary: { [CUSTOM_WORD]: frequency } }),
      'ERR_KH_WORDS',
    )
    assertThrowsCode(
      () => new Segmenter().addWords({ [CUSTOM_WORD]: frequency }),
      'ERR_KH_WORDS',
    )
  }
})

test('null and omitted options use the defaults', () => {
  assert.deepEqual(segment('ខ្ញុំ', null), ['ខ្ញុំ'])
  assert.deepEqual(segment('ខ្ញុំ', undefined), ['ខ្ញុំ'])
  assert.deepEqual(tokenTexts(new Segmenter(null).segment('ខ្ញុំ')), ['ខ្ញុំ'])
})

test('addWords returns the exact receiver', () => {
  const segmenter = new Segmenter()
  const returned = segmenter.addWords([CUSTOM_WORD])
  assert.strictEqual(returned, segmenter)

  returned.addWords([OTHER_CUSTOM_WORD])
  assert.deepEqual(tokenTexts(segmenter.segment(OTHER_CUSTOM_WORD)), [OTHER_CUSTOM_WORD])
  segmenter.addWords({ abc: 10 })
  assert.deepEqual(tokenTexts(returned.segment(CUSTOM_WORD)), [CUSTOM_WORD])
})

test('failed addWords leaves the receiver unchanged', () => {
  const segmenter = new Segmenter({ dictionary: [CUSTOM_WORD] })
  const before = tokenTexts(segmenter.segment(OTHER_CUSTOM_WORD))
  assert.notDeepEqual(before, [OTHER_CUSTOM_WORD])

  assertThrowsCode(() => segmenter.addWords([OTHER_CUSTOM_WORD, '']), 'ERR_KH_WORDS')
  assertThrowsCode(() => segmenter.addWords(new Map([[OTHER_CUSTOM_WORD, 5]])), 'ERR_KH_WORDS')

  assert.deepEqual(tokenTexts(segmenter.segment(OTHER_CUSTOM_WORD)), before)
  assert.deepEqual(tokenTexts(segmenter.segment(CUSTOM_WORD)), [CUSTOM_WORD])
})

test('non-plain objects are rejected in every position', () => {
  const nonPlain = [
    () => new Date(),
    () => new Map(),
    () => new Set(),
    () => /regex/,
    () => Buffer.from('x'),
    () => new Uint8Array([1, 2]),
    () => new ArrayBuffer(4),
    () => new DataView(new ArrayBuffer(4)),
    () => new Error('x'),
    () => Promise.resolve(),
    () => new Segmenter(),
    () => Object.create({}),
    () => new (class Custom {})(),
    () => Object(1),
    () => Object('x'),
    () => Object.setPrototypeOf(new Date(), null),
    () => Object.setPrototypeOf(Buffer.from('x'), Object.prototype),
    () => runInNewContext('new Date()'),
    () => runInNewContext('new Map()'),
    () => Object.setPrototypeOf(new Map(), null),
    () => Object.setPrototypeOf(new Set(), null),
    () => Object.setPrototypeOf(new WeakMap(), null),
    () => Object.setPrototypeOf(new WeakSet(), null),
    () => Object.setPrototypeOf(/x/, null),
    () => Object.setPrototypeOf(Object(1), null),
    () => Object.setPrototypeOf(Object('x'), null),
    () => Object.setPrototypeOf(Object(true), null),
    () => Object.setPrototypeOf(Object(Symbol('s')), null),
    () => Object.setPrototypeOf(Object(1n), null),
    () => Object.setPrototypeOf(new SharedArrayBuffer(4), null),
    () => Object.create(Object.create(null)),
    () => {
      const fake = Object.create(null)
      fake.constructor = Object
      return Object.create(fake)
    },
    () => new Proxy(new Date(), {}),
    () => new Proxy({}, {}),
    () => new Proxy(Object.create(null), {}),
    () => new Proxy([], {}),
    () => runInNewContext('Object.setPrototypeOf(new Map(), null)'),
    () => runInNewContext('new Proxy({}, {})'),
    () => Object.setPrototypeOf(new WeakRef({}), null),
    () => Object.setPrototypeOf(new WeakRef({}), Object.prototype),
    () => Object.setPrototypeOf(new FinalizationRegistry(() => {}), null),
    () => Object.setPrototypeOf(new Segmenter(), null),
    () => Object.setPrototypeOf(new Segmenter(), Object.prototype),
    () => runInNewContext('Object.setPrototypeOf(new WeakRef({}), null)'),
  ]

  for (const make of nonPlain) {
    const label = String(make)
    assert.throws(() => segment('x', make()), { code: 'ERR_KH_OPTIONS' }, label)
    assert.throws(() => new Segmenter(make()), { code: 'ERR_KH_OPTIONS' }, label)
    assert.throws(() => new Segmenter({ dictionary: make() }), { code: 'ERR_KH_OPTIONS' }, label)
    assert.throws(() => new Segmenter().addWords(make()), { code: 'ERR_KH_WORDS' }, label)
  }

  for (const options of [[], ['a'], Object.setPrototypeOf([], null)]) {
    assertThrowsCode(() => segment('x', options), 'ERR_KH_OPTIONS')
    assertThrowsCode(() => new Segmenter(options), 'ERR_KH_OPTIONS')
  }

  for (const words of [null, undefined, 1, 'x', true, Symbol('x'), 10n]) {
    assertThrowsCode(() => new Segmenter().addWords(words), 'ERR_KH_WORDS')
  }
})

test('plain objects are accepted from any realm or with a null prototype', () => {
  const nullProto = Object.assign(Object.create(null), { mode: 'viterbi' })
  const foreign = runInNewContext("({ mode: 'viterbi' })")
  for (const options of [{}, { mode: 'viterbi' }, nullProto, foreign]) {
    assert.deepEqual(segment('ខ្ញុំ', options), ['ខ្ញុំ'])
    assert.deepEqual(tokenTexts(new Segmenter(options).segment('ខ្ញុំ')), ['ខ្ញុំ'])
  }

  const nullWords = Object.assign(Object.create(null), { [CUSTOM_WORD]: 50_000 })
  const foreignWords = runInNewContext('({ [word]: 50_000 })', { word: CUSTOM_WORD })
  for (const words of [{ [CUSTOM_WORD]: 50_000 }, nullWords, foreignWords]) {
    const fromOptions = new Segmenter({ dictionary: words })
    assert.deepEqual(tokenTexts(fromOptions.segment(CUSTOM_WORD)), [CUSTOM_WORD])
    const fromAdd = new Segmenter().addWords(words)
    assert.deepEqual(tokenTexts(fromAdd.segment(CUSTOM_WORD)), [CUSTOM_WORD])
  }
  assert.ok(new Segmenter({ dictionary: {} }) instanceof Segmenter)
  assert.ok(new Segmenter().addWords(Object.create(null)) instanceof Segmenter)
})

test('prototype pollution does not inject options or words', () => {
  const plain = new Segmenter()
  const baseline = tokenTexts(plain.segment(CUSTOM_WORD))
  assert.notDeepEqual(baseline, [CUSTOM_WORD])

  try {
    Object.prototype.mode = 'nope'
    Object.prototype.dictionary = 42
    Object.prototype[CUSTOM_WORD] = 50_000

    assert.deepEqual(segment('ខ្ញុំ', {}), ['ខ្ញុំ'])
    const fromOptions = new Segmenter({})
    assert.deepEqual(tokenTexts(fromOptions.segment(CUSTOM_WORD)), baseline)
    const fromDictionary = new Segmenter({ dictionary: { [OTHER_CUSTOM_WORD]: 25_000 } })
    assert.deepEqual(tokenTexts(fromDictionary.segment(CUSTOM_WORD)), baseline)
    const fromAdd = new Segmenter().addWords({ [OTHER_CUSTOM_WORD]: 25_000 })
    assert.deepEqual(tokenTexts(fromAdd.segment(CUSTOM_WORD)), baseline)
    assert.deepEqual(tokenTexts(fromAdd.segment(OTHER_CUSTOM_WORD)), [OTHER_CUSTOM_WORD])
  } finally {
    delete Object.prototype.mode
    delete Object.prototype.dictionary
    delete Object.prototype[CUSTOM_WORD]
  }
})

test('hostile Proxies are rejected before any trap runs', () => {
  let trapped = false
  const boom = () => {
    trapped = true
    throw new Error('boom')
  }
  const hostile = () =>
    new Proxy({ [CUSTOM_WORD]: 5 }, {
      getPrototypeOf: boom,
      getOwnPropertyDescriptor: boom,
      ownKeys: boom,
      get: boom,
      has: boom,
    })

  assertThrowsCode(() => segment('x', hostile()), 'ERR_KH_OPTIONS')
  assertThrowsCode(() => new Segmenter(hostile()), 'ERR_KH_OPTIONS')
  assertThrowsCode(() => new Segmenter({ dictionary: hostile() }), 'ERR_KH_OPTIONS')
  assertThrowsCode(() => new Segmenter().addWords(hostile()), 'ERR_KH_WORDS')
  assert.equal(trapped, false)
})

test('throwing own getters surface as an Error without aborting', () => {
  const throwing = (key) =>
    Object.defineProperty({}, key, {
      enumerable: true,
      get() {
        throw new Error('boom')
      },
    })

  assert.throws(() => segment('x', throwing('mode')), Error)
  assert.throws(() => new Segmenter(throwing('mode')), Error)
  assert.throws(() => new Segmenter(throwing('dictionary')), Error)
  assert.throws(() => new Segmenter({ dictionary: throwing(CUSTOM_WORD) }), Error)
  assert.throws(() => new Segmenter().addWords(throwing(CUSTOM_WORD)), Error)
  assert.deepEqual(segment('ខ្ញុំ'), ['ខ្ញុំ'])
})

test('sparse word arrays never read inherited entries', () => {
  const baseline = tokenTexts(new Segmenter().segment(CUSTOM_WORD))
  try {
    Array.prototype[0] = CUSTOM_WORD
    assertThrowsCode(() => new Segmenter({ dictionary: Array(1) }), 'ERR_KH_OPTIONS')
    const segmenter = new Segmenter()
    assertThrowsCode(() => segmenter.addWords(Array(1)), 'ERR_KH_WORDS')
    assert.deepEqual(tokenTexts(segmenter.segment(CUSTOM_WORD)), baseline)
  } finally {
    delete Array.prototype[0]
  }
})

test('every frequency key is validated, including colliding lone surrogates', () => {
  assertThrowsCode(() => new Segmenter().addWords({ ['\uD800']: false }), 'ERR_KH_WORDS')
  assertThrowsCode(() => new Segmenter({ dictionary: { ['\uD800']: false } }), 'ERR_KH_OPTIONS')
  assertThrowsCode(
    () => new Segmenter().addWords({ ['\uD800']: 0, ['\uD801']: 500 }),
    'ERR_KH_WORDS',
  )

  const withSymbol = { [Symbol('x')]: 'ignored', [CUSTOM_WORD]: 50_000 }
  const segmenter = new Segmenter().addWords(withSymbol)
  assert.deepEqual(tokenTexts(segmenter.segment(CUSTOM_WORD)), [CUSTOM_WORD])
  const fromOptions = new Segmenter({ dictionary: withSymbol })
  assert.deepEqual(tokenTexts(fromOptions.segment(CUSTOM_WORD)), [CUSTOM_WORD])
})

test('brand checks still apply without process.getBuiltinModule', () => {
  const descriptor = Object.getOwnPropertyDescriptor(process, 'getBuiltinModule')
  try {
    delete process.getBuiltinModule
    assert.equal(process.getBuiltinModule, undefined)

    const foreign = runInNewContext("({ mode: 'viterbi' })")
    for (const options of [{}, Object.create(null), foreign]) {
      assert.deepEqual(segment('ខ្ញុំ', options), ['ខ្ញុំ'])
      assert.ok(new Segmenter(options) instanceof Segmenter)
    }
    for (const words of [{}, Object.create(null), runInNewContext('({})')]) {
      assert.ok(new Segmenter({ dictionary: words }) instanceof Segmenter)
      assert.ok(new Segmenter().addWords(words) instanceof Segmenter)
    }

    const nonPlain = [
      () => Object.setPrototypeOf(new Map(), null),
      () => Object.setPrototypeOf(new Set(), null),
      () => Object.setPrototypeOf(/x/, null),
      () => Object.setPrototypeOf(Object(1), null),
      () => Object.setPrototypeOf(new WeakRef({}), null),
      () => Object.setPrototypeOf(new FinalizationRegistry(() => {}), null),
      () => Object.setPrototypeOf(new Segmenter(), null),
      () => new Proxy(new Date(), {}),
      () => new Proxy({}, {}),
      () => new Proxy([], {}),
      () => Object.create(Object.create(null)),
    ]
    for (const make of nonPlain) {
      const label = String(make)
      assert.throws(() => segment('x', make()), { code: 'ERR_KH_OPTIONS' }, label)
      assert.throws(() => new Segmenter(make()), { code: 'ERR_KH_OPTIONS' }, label)
      assert.throws(() => new Segmenter({ dictionary: make() }), { code: 'ERR_KH_OPTIONS' }, label)
      assert.throws(() => new Segmenter().addWords(make()), { code: 'ERR_KH_WORDS' }, label)
    }
  } finally {
    if (descriptor) Object.defineProperty(process, 'getBuiltinModule', descriptor)
  }
  assert.equal(typeof process.getBuiltinModule, 'function')
})

test('Object.prototype.get accessor does not run during brand checks', () => {
  try {
    Object.defineProperty(Object.prototype, 'get', {
      configurable: true,
      get() {
        throw new Error('Object.prototype.get ran')
      },
    })

    assert.deepEqual(segment('ខ្ញុំ', {}), ['ខ្ញុំ'])
    assert.ok(new Segmenter({}) instanceof Segmenter)
    const fromDict = new Segmenter({ dictionary: { [CUSTOM_WORD]: 50_000 } })
    assert.deepEqual(tokenTexts(fromDict.segment(CUSTOM_WORD)), [CUSTOM_WORD])
    const fromAdd = new Segmenter().addWords({ [CUSTOM_WORD]: 50_000 })
    assert.deepEqual(tokenTexts(fromAdd.segment(CUSTOM_WORD)), [CUSTOM_WORD])
  } finally {
    delete Object.prototype.get
  }
})

test('own enumerable Symbol getters on frequency maps are never invoked', () => {
  const withSymbolGetter = Object.defineProperty({ [CUSTOM_WORD]: 50_000 }, Symbol('probe'), {
    enumerable: true,
    get() {
      throw new Error('symbol getter ran')
    },
  })

  const fromDict = new Segmenter({ dictionary: withSymbolGetter })
  assert.deepEqual(tokenTexts(fromDict.segment(CUSTOM_WORD)), [CUSTOM_WORD])
  const fromAdd = new Segmenter().addWords(withSymbolGetter)
  assert.deepEqual(tokenTexts(fromAdd.segment(CUSTOM_WORD)), [CUSTOM_WORD])
})

test('viterbi honours frequency overrides of embedded words, last write wins', () => {
  const text = 'ខ្ញុំស្រលាញ់ភ្នំពេញ'
  const embedded = ['ខ្ញុំ', 'ស្រលាញ់', 'ភ្នំពេញ']
  const compound = ['ខ្ញុំ', 'ស្រលាញ់ភ្នំ', 'ពេញ']

  // A custom compound outscores the embedded split...
  const segmenter = new Segmenter({ mode: 'viterbi', dictionary: { 'ស្រលាញ់ភ្នំ': 1_000_000 } })
  assert.deepEqual(tokenTexts(segmenter.segment(text)), compound)
  // ...until the embedded word it competes with is boosted, demoted and boosted again.
  segmenter.addWords({ 'ភ្នំពេញ': 4_000_000_000 })
  assert.deepEqual(tokenTexts(segmenter.segment(text)), embedded)
  segmenter.addWords({ 'ភ្នំពេញ': 1 })
  assert.deepEqual(tokenTexts(segmenter.segment(text)), compound)
  segmenter.addWords({ 'ភ្នំពេញ': 4_000_000_000 })
  assert.deepEqual(tokenTexts(segmenter.segment(text)), embedded)

  const fromCtor = new Segmenter({
    mode: 'viterbi',
    dictionary: { 'ស្រលាញ់ភ្នំ': 1_000_000, 'ភ្នំពេញ': 4_000_000_000 },
  })
  assert.deepEqual(tokenTexts(fromCtor.segment(text)), embedded)
  const demoted = new Segmenter({
    mode: 'viterbi',
    dictionary: { 'ភ្នំពេញ': 1, 'ស្រលាញ់ភ្នំ': 1_000_000 },
  })
  assert.deepEqual(tokenTexts(demoted.segment(text)), compound)
})

test('custom words sharing prefixes with embedded words match in both modes', () => {
  for (const mode of ['bimm', 'viterbi']) {
    // Extends embedded words: the longer custom word wins only where it fits.
    const longer = new Segmenter({ mode, dictionary: { 'ខ្ញុំស្រលាញ់ភ្នំ': 4_000_000_000 } })
    assert.deepEqual(tokenTexts(longer.segment('ខ្ញុំស្រលាញ់ភ្នំពេញ')), ['ខ្ញុំស្រលាញ់ភ្នំ', 'ពេញ'], mode)
    assert.deepEqual(tokenTexts(longer.segment('ខ្ញុំស្រលាញ់')), ['ខ្ញុំ', 'ស្រលាញ់'], mode)
    // A custom strict prefix of embedded words leaves full embedded matches intact.
    const prefix = new Segmenter({ mode }).addWords(['ស្រលា'])
    assert.deepEqual(tokenTexts(prefix.segment('ខ្ញុំស្រលាញ់ភ្នំពេញ')), ['ខ្ញុំ', 'ស្រលាញ់', 'ភ្នំពេញ'], mode)
    assert.deepEqual(tokenTexts(prefix.segment('ស្រលា')), ['ស្រលា'], mode)
  }
})
