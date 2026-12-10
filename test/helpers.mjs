import assert from 'node:assert/strict'

export const ZWSP = '\u200B'
export const BOM = '\uFEFF'

/** @param {string} text */
export function stripZwsp(text) {
  return text.replaceAll(ZWSP, '')
}

/** @param {string} text */
export function stripBomAndZwsp(text) {
  return text.replaceAll(ZWSP, '').replaceAll(BOM, '')
}

/** @param {string} text */
export function countZwsp(text) {
  return [...text].filter((char) => char === ZWSP).length
}

/**
 * N-API encodes JavaScript strings as UTF-8, so lone UTF-16 surrogates reach
 * the core as U+FFFD; this mirrors that conversion.
 *
 * @param {string} text
 */
export function wellFormed(text) {
  return text.toWellFormed()
}

/** @param {number} code */
export function isKhmerCodeUnit(code) {
  return code >= 0x1780 && code <= 0x17ff
}

/**
 * Asserts the token invariants shared by `Segmenter#segment` and `#split`.
 *
 * @param {string} text
 * @param {{ text: string, start: number, end: number }[]} tokens
 */
export function assertTokenInvariants(text, tokens) {
  let cursor = 0
  for (const token of tokens) {
    assert.equal(typeof token.text, 'string')
    assert.equal(text.slice(token.start, token.end), token.text)
    assert.equal(token.end - token.start, token.text.length)
    assert.equal(token.start, cursor)
    cursor = token.end
  }
  assert.equal(cursor, text.length)
}

/**
 * @param {{ text: string }[]} tokens
 */
export function tokenTexts(tokens) {
  return tokens.map((token) => token.text)
}

/**
 * Internal boundary offsets (UTF-16) between consecutive tokens.
 *
 * @param {string[]} tokens
 */
export function boundaries(tokens) {
  const result = new Set()
  let offset = 0
  for (let index = 0; index < tokens.length - 1; index += 1) {
    offset += tokens[index].length
    result.add(offset)
  }
  return result
}

/**
 * Micro-averaged boundary F1 over a gold fixture.
 *
 * @param {{ text: string, gold: string[] }[]} sentences
 * @param {import('../index.js').Segmenter} segmenter
 */
export function boundaryF1(sentences, segmenter) {
  let truePositive = 0
  let falsePositive = 0
  let falseNegative = 0

  for (const { text, gold } of sentences) {
    const tokens = segmenter.segment(text)
    assertTokenInvariants(text, tokens)
    assert.equal(tokenTexts(tokens).join(''), text)

    const predicted = boundaries(tokenTexts(tokens))
    const expected = boundaries(gold)
    for (const offset of predicted) {
      if (expected.has(offset)) truePositive += 1
      else falsePositive += 1
    }
    for (const offset of expected) {
      if (!predicted.has(offset)) falseNegative += 1
    }
  }

  const precision = truePositive / (truePositive + falsePositive)
  const recall = truePositive / (truePositive + falseNegative)
  return (2 * precision * recall) / (precision + recall)
}
