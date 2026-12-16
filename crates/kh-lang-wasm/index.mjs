import * as wasm from './target/web/kh_lang_wasm.mjs'

export default function init(source) {
  return source === undefined ? wasm.default() : wasm.default({ module_or_path: source })
}

function textArg(text) {
  if (typeof text !== 'string') {
    throw Object.assign(new TypeError('text must be a string'), { code: 'ERR_KH_INPUT' })
  }
  return text
}

function viterbi(options) {
  if (options == null) return false
  try {
    const proto = Object.getPrototypeOf(options)
    if (typeof options === 'object' && !Array.isArray(options) &&
        (proto === Object.prototype || proto === null)) {
      const mode = Object.hasOwn(options, 'mode') ? options.mode : undefined
      if (mode == null || mode === 'bimm') return false
      if (mode === 'viterbi') return true
    }
  } catch (cause) {
    throw Object.assign(new Error('Cannot read options', { cause }), { code: 'ERR_KH_OPTIONS' })
  }
  throw Object.assign(new Error('Expected options with mode bimm or viterbi'), { code: 'ERR_KH_OPTIONS' })
}

export const segment = (text, options) => wasm.segment(textArg(text), viterbi(options))
export const insertZwsp = (text, options) => wasm.insertZwsp(textArg(text), viterbi(options))
export const clusters = (text) => wasm.clusters(textArg(text))
export const normalize = (text) => wasm.normalize(textArg(text))
export const splitSentences = (text) => wasm.splitSentences(textArg(text))
