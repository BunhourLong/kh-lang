// Merges SIL khmerlbdict word-frequency files and the kh-lang supplement.
// Source: https://github.com/silnrsi/khmerlbdict (MIT) — files under src/*.txt
// Usage: node scripts/build-dict.mjs <sources-dir> [out-file]
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const srcDir = process.argv[2] ?? "scripts/data-source";
const out = process.argv[3] ?? "crates/kh-lang-core/data/khmer.lbdict.txt";

// A single Khmer token: has Khmer, no ZWSP, ASCII or spaces. Segmentation looks
// up single cluster runs, so mixed-entry noise would never match. Lookups skip
// ZWNJ/ZWJ, so entries must not contain them (a joiner-spelled duplicate would
// override the plain word's frequency).
const JOINERS = /[\u200C\u200D]/gu;
const isEntry = (word) =>
  /[\u1780-\u17FF\u19E0-\u19FF]/u.test(word) && !/[\s\p{Zs}\u200B-\u200D\x00-\x7F]/u.test(word);

const freq = new Map();
for (const f of readdirSync(srcDir).filter((n) => n.endsWith(".txt"))) {
  let text = readFileSync(join(srcDir, f), "utf8").replace(/^\uFEFF/, "");
  for (const line of text.split("\n")) {
    const line0 = line.replace(/\r$/, "");
    if (!line0) continue;
    const [raw, f] = line0.split("\t");
    // SIL data has a few joiners (TD.txt, villages.txt); keep the bare word.
    const word = raw.replace(JOINERS, "");
    if (!word) continue;
    const n = Number.parseInt(f, 10) || 1;
    freq.set(word, Math.max(freq.get(word) ?? 0, n));
  }
}

const supplement = new URL("../crates/kh-lang-core/data/supplement.txt", import.meta.url);
for (const line of readFileSync(supplement, "utf8").split("\n")) {
  const word = line.trim();
  if (!word || word.startsWith("#")) continue;
  if (!isEntry(word)) throw new Error(`invalid supplement entry: ${JSON.stringify(line)}`);
  // Keep SIL frequencies. Supplement words have no measured frequency.
  if (!freq.has(word)) freq.set(word, 1);
}

const kept = [];
for (const [word, n] of freq) {
  if (!isEntry(word)) continue;
  kept.push([word, n]);
}
kept.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));

writeFileSync(out, kept.map(([w, n]) => `${w}\t${n}`).join("\n") + "\n", "utf8");
console.log(`${kept.length} entries -> ${out}`);
