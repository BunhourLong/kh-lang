// Dropped `Segmenter`s must release their custom words even in a loop that never
// returns to the event loop, where Node runs no finalizer. Each scenario runs in
// its own `node` process: its peak RSS is its own, and a native crash fails one
// test instead of the runner.
import test, { describe } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const run = promisify(execFile)
const index = new URL('../index.js', import.meta.url)

/** Runs `main(Segmenter, options)` in a child and returns the JSON it prints. */
async function inChild(main, options) {
  const script = `
    import { Segmenter } from ${JSON.stringify(index.href)}
    const result = await (${main})(Segmenter, ${JSON.stringify(options)})
    process.stdout.write(JSON.stringify(result))
  `
  const node = [process.execPath, '--expose-gc', '--input-type=module']
  node.push('-e', script)
  // RSS misses pages macOS has compressed, so a leak can look small on a busy
  // Mac: there the kernel's peak footprint is read as well.
  const [command, ...args] =
    process.platform === 'darwin' ? ['/usr/bin/time', '-l', ...node] : node
  const { stdout, stderr } = await run(command, args)
  const footprint = /(\d+) +peak memory footprint/.exec(stderr)?.[1] ?? 0
  return { footprint: Number(footprint), ...JSON.parse(stdout) }
}

/** Creates and drops `rounds` Segmenters of `count` words of `length` characters. */
async function churn(Segmenter, { rounds, count, length, viaAddWords }) {
  let seed = 1
  const letter = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return String.fromCharCode(0x1780 + ((seed >>> 16) % 33))
  }
  const words = Array.from({ length: count }, () =>
    Array.from({ length }, letter).join(''),
  )
  const create = (dictionary) =>
    viaAddWords
      ? new Segmenter().addWords(dictionary)
      : new Segmenter({ dictionary })

  // Each is one token only while its custom word is loaded.
  const first = 'ស្រលាញ់ភ្នំពេញ'
  const second = 'ភ្នំពេញខ្ញុំ'
  const kept = create([first])
  let peak = 0
  for (let round = 0; round < rounds; round += 1) {
    create(words)
    peak = Math.max(peak, process.memoryUsage.rss())
  }
  const before = kept.segment(first).length
  kept.addWords([second])

  // Let the deferred finalizers run, then churn again, so that a sweep also
  // meets Segmenters that are already finalized.
  globalThis.gc()
  await new Promise((resolve) => setImmediate(resolve))
  for (let round = 0; round < rounds / 8; round += 1) create(words)

  const after = [first, second].map((word) => kept.segment(word).length)
  return { peak, tokens: [before, ...after] }
}

/** Exits a Worker that has both swept and still-live Segmenters. */
async function inWorker(Segmenter, { path }) {
  const { once } = await import('node:events')
  const { Worker } = await import('node:worker_threads')
  const kept = new Segmenter({ dictionary: ['ស្រលាញ់ភ្នំពេញ'] })
  const code = `
    const { Segmenter } = require(${JSON.stringify(path)})
    const words = Array.from({ length: 2000 }, (_, i) => 'ក'.repeat(1 + (i % 9)) + i)
    for (let i = 0; i < 40; i += 1) new Segmenter({ dictionary: words })
    globalThis.kept = new Segmenter().addWords(words)
  `
  const worker = new Worker(code, { eval: true, execArgv: [] })
  const [exit] = await once(worker, 'exit')
  return { exit, tokens: kept.segment('ស្រលាញ់ភ្នំពេញ').length }
}

describe('dropped Segmenters release their custom words', { concurrency: true }, () => {
  for (const [name, limit, options] of [
    ['10,000 small glossaries', 400e6, { rounds: 10_000, count: 50, length: 10 }],
    [
      '24 large dictionaries added with addWords',
      850e6,
      { rounds: 24, count: 1200, length: 250, viaAddWords: true },
    ],
  ]) {
    test(`synchronous loop of ${name} stays bounded`, async () => {
      const { peak, footprint, tokens } = await inChild(churn, options)
      assert.deepEqual(tokens, [1, 1, 1], 'a live Segmenter lost a custom word')
      assert.ok(
        Math.max(peak, footprint) < limit,
        `peak RSS ${peak} B, footprint ${footprint} B, limit ${limit} B`,
      )
    })
  }

  // Nothing in JavaScript shows what an addon reported to V8; its GC trace does.
  test('V8 is told only about the custom words still held', async () => {
    const script = `
      import assert from 'node:assert/strict'
      import { Segmenter } from ${JSON.stringify(index.href)}
      const dictionary = Array.from({ length: 100 }, (_, i) =>
        'ក'.repeat(200) + String.fromCharCode(0x1780 + (i % 33), 0x1780 + (i >> 5)),
      )
      const held = new Segmenter({ dictionary })
      // napi cannot wrap an object twice, so these throw after building.
      for (let i = 0; i < 20; i += 1) {
        assert.throws(() => Segmenter.call(held, { dictionary }))
      }
      // Dropped ones: some freed by a sweep, the rest by their finalizer.
      for (let i = 0; i < 25; i += 1) {
        new Segmenter({ dictionary })
        new Segmenter().addWords(dictionary)
      }
      for (let i = 0; i < 3; i += 1) {
        gc()
        await new Promise((resolve) => setImmediate(resolve))
      }
      gc()
      assert.equal(held.segment(dictionary[0]).length, 1)
    `
    const flags = ['--expose-gc', '--trace-gc', '--trace-gc-verbose']
    flags.push('--input-type=module', '-e', script)
    const { stdout } = await run(process.execPath, flags)
    const reports = stdout.matchAll(/External memory reported: +(\d+) KB/g)
    const told = Number([...reports].at(-1)?.[1])
    // `held` alone is about 3,200 KB; any other dictionary would double it.
    assert.ok(told > 3000 && told < 6000, `V8 was told ${told} KB`)
  })

  test('a Worker that used custom words exits cleanly', async () => {
    const path = fileURLToPath(index)
    const { exit, tokens } = await inChild(inWorker, { path })
    assert.deepEqual({ exit, tokens }, { exit: 0, tokens: 1 })
  })
})
