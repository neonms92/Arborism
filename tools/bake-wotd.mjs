#!/usr/bin/env node
// Bake a word list into src/model/wotd.js, shuffled over the days of the year (D214).
//
//   node tools/bake-wotd.mjs tools/wotd-2025.txt
//
// One word or phrase per line, 365 of them (Wiktionary's Words of the Day for 2025, from
// Category:Word_of_the_day_archive/2025, pasted by the owner). They are shuffled with a fixed seed,
// so the same list always bakes the same calendar, and laid over every day but Feb 29, which gets
// LEAP below. Words the seed filter rejects (model/seed.js isCleanWord) are reported and left out.
// To use each word on its real day instead, see tools/fetch-wotd.mjs (needs en.wiktionary.org).

import { readFileSync, writeFileSync } from 'node:fs';
import { isCleanWord } from '../src/model/seed.js';

const LEAP = 'leapling';         // the 366th: someone born on Feb 29 (our pick, not a Word of the Day)
const SHUFFLE_SEED = 2025;

const file = process.argv[2] || 'tools/wotd-2025.txt';
const all = readFileSync(file, 'utf8').split('\n').map((s) => s.trim()).filter(Boolean);
const bad = all.filter((w) => !isCleanWord(w));
const words = all.filter((w) => isCleanWord(w));
if (bad.length) console.error('left out by the seed filter: ' + bad.join(', '));

let s = SHUFFLE_SEED >>> 0;     // mulberry32
const rnd = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
for (let i = words.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [words[i], words[j]] = [words[j], words[i]]; }

const keys = [];
for (let m = 1; m <= 12; m++) {
  const n = new Date(Date.UTC(2024, m, 0)).getUTCDate();      // 2024 is a leap year: Feb has 29
  for (let d = 1; d <= n; d++) keys.push(`${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
}
const days = keys.filter((k) => k !== '02-29');
if (words.length < days.length) { console.error(`only ${words.length} words for ${days.length} days`); process.exit(1); }
const out = {}; days.forEach((k, i) => { out[k] = words[i]; }); out['02-29'] = LEAP;
if (words.length > days.length) console.error(`${words.length - days.length} words left over`);

writeFileSync('src/model/wotd.js', `// One world seed per month-day (366, Feb 29 included): the default seed for that local date (D214).
// Baked by tools/bake-wotd.mjs from ${file}, shuffled; do not edit by hand, bake again.
// Feb 29 is "${LEAP}", our own pick; the rest are Wiktionary's Words of the Day for 2025, not on their own days.
//
// Words from Wiktionary, the free dictionary, https://en.wiktionary.org/wiki/Wiktionary:Word_of_the_day
// (Wiktionary contributors), under the Creative Commons Attribution-ShareAlike 4.0 licence,
// https://creativecommons.org/licenses/by-sa/4.0/ . This list is shared under the same licence.

export const WOTD = {
${keys.map((k) => `  '${k}': ${JSON.stringify(out[k])},`).join('\n')}
};
`);
console.error(`wrote src/model/wotd.js: ${keys.length} days from ${all.length} words`);
