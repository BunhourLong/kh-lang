import * as wasm from './index.mjs'

export function check(cases) {
  for (const { text, expected } of cases) {
    for (const [name, value] of Object.entries(expected)) {
      const [fn, mode] = name.split('/')
      const result = mode ? wasm[fn](text, { mode }) : wasm[fn](text)
      if (JSON.stringify(result) !== JSON.stringify(value)) {
        throw new Error(`${name} differs from native for ${JSON.stringify(text)}`)
      }
    }
  }
  return `Matched native on ${cases.length} inputs`
}

// Alternate engines within each sample to share changes in machine load.
export function throughput(corpus, engines) {
  const bytes = new TextEncoder().encode(corpus).length
  const rates = {}
  for (const mode of ['bimm', 'viterbi']) {
    const batches = Object.entries(engines).map(([name, { segment }]) => {
      const run = mode === 'bimm' ? () => segment(corpus) : () => segment(corpus, { mode })
      const samples = []
      return { name, run, samples }
    })
    for (let round = 0; round <= 11; round++) {
      for (const { run, samples } of batches.reverse()) {
        const start = performance.now()
        for (let i = 0; i < 500; i++) run()
        if (round) samples.push(bytes * 500 / (performance.now() - start) / 1000)
      }
    }
    for (const { name, samples } of batches) {
      rates[`${name}/${mode}`] = samples.sort((a, b) => a - b)[5]
    }
  }
  return rates
}
