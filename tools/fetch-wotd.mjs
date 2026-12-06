#!/usr/bin/env node
// Fetch a year of Wiktionary's Word of the Day into src/model/wotd.js (D214).
//
//   node tools/fetch-wotd.mjs            # this year, gaps filled from earlier years
//   node tools/fetch-wotd.mjs 2025       # a given year
//
// Node 18+, no packages. Run from the repo root. It reads Wiktionary's day pages
// ("Wiktionary:Word of the day/2025/March 6") through the MediaWiki API, takes
// the headword (first argument of their {{WOTD}} template), and writes one word
// per month-day, 366 of them. For each day it takes the given year; a day that
// has no page yet, or is still in the future, comes from the year before, and
// so on back. Feb 29 comes from the latest leap year that has one. A word that
// the seed filter (model/seed.js isCleanWord: a whole word that is on its rude list) rejects is swapped for that day's word
// from an earlier year; the swaps are printed.
//
// Wiktionary's text is CC BY-SA 4.0; the generated file carries the credit.

import { writeFileSync } from 'node:fs';
import { isCleanWord as isClean } from '../src/model/seed.js';

const API = 'https://en.wiktionary.org/w/api.php';
const UA = 'wotd-fetch/1.0 (node; one-off list fetch)';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October',
  'November', 'December'];
const BACK = 6;            // years to look back for a missing or filtered day

const today = new Date();
const year = Number(process.argv[2]) || today.getFullYear();

async function api(params) {
  const u = new URL(API);
  for (const [k, v] of Object.entries({ format: 'json', formatversion: '2', maxlag: '5', ...params })) u.searchParams.set(k, v);
  for (let tries = 0; ; tries++) {
    const r = await fetch(u, { headers: { 'User-Agent': UA, 'Api-User-Agent': UA } });
    if (r.ok) { const j = await r.json(); if (!j.error) return j; if (tries > 3) throw new Error(JSON.stringify(j.error)); }
    else if (tries > 3) throw new Error(`${r.status} ${r.statusText} for ${u}`);
    await new Promise((res) => setTimeout(res, 2000 * (tries + 1)));
  }
}

/** Every day page of one year: Map 'MM-DD' -> title. */
async function dayPages(y) {
  const out = new Map();
  let cont = {};
  for (;;) {
    const j = await api({ action: 'query', list: 'allpages', apnamespace: '4', apprefix: `Word of the day/${y}/`,
      aplimit: 'max', ...cont });
    for (const p of j.query.allpages) {
      const m = /\/(\w+) (\d{1,2})$/.exec(p.title);
      const mi = m ? MONTHS.indexOf(m[1]) : -1;
      if (mi < 0) continue;
      out.set(`${String(mi + 1).padStart(2, '0')}-${m[2].padStart(2, '0')}`, p.title);
    }
    if (!j.continue) return out;
    cont = j.continue;
  }
}

/** The headword of a day page's wikitext, or null. */
function headword(text) {
  let m = /\{\{\s*WOTD\s*\|\s*([^|}]+?)\s*[|}]/i.exec(text);
  if (!m) m = /'''\s*\[\[\s*([^\]|#]+?)\s*(?:[|#][^\]]*)?\]\]\s*'''/.exec(text);   // older pages: '''[[word]]'''
  return m ? m[1].replace(/\[\[|\]\]/g, '').trim() : null;
}

/** Wikitext of many titles: Map title -> text. */
async function texts(titles) {
  const out = new Map();
  for (let i = 0; i < titles.length; i += 50) {
    const j = await api({ action: 'query', prop: 'revisions', rvprop: 'content', rvslots: 'main',
      titles: titles.slice(i, i + 50).join('|') });
    for (const p of j.query.pages) if (p.revisions) out.set(p.title, p.revisions[0].slots.main.content);
  }
  return out;
}

const keys = [];
for (let m = 1; m <= 12; m++) {
  const n = new Date(Date.UTC(2024, m, 0)).getUTCDate();      // 2024 is a leap year: Feb has 29
  for (let d = 1; d <= n; d++) keys.push(`${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
}
const past = (y, key) => new Date(`${y}-${key}T00:00:00`) <= today;
const leap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

const words = {}, from = {}, swapped = [], unparsed = [];
const pending = new Set(keys);
for (let y = year; y >= year - BACK && pending.size; y--) {
  const pages = await dayPages(y);
  const want = [...pending].filter((k) => pages.has(k) && past(y, k) && (k !== '02-29' || leap(y)));
  const t = await texts(want.map((k) => pages.get(k)));
  for (const k of want) {
    const w = headword(t.get(pages.get(k)) || '');
    if (!w) { unparsed.push(pages.get(k)); continue; }
    if (!isClean(w)) { swapped.push(`${k}: ${y} "${w}" failed the seed filter`); continue; }
    words[k] = w; from[k] = y; pending.delete(k);
  }
  console.error(`${y}: ${pages.size} day pages, ${want.length} wanted, ${pending.size} days still open`);
}
// Feb 29 may need a leap year further back
for (let y = year - BACK - 1; pending.has('02-29') && y >= 2006; y--) {
  if (!leap(y)) continue;
  const pages = await dayPages(y);
  if (!pages.has('02-29')) continue;
  const w = headword((await texts([pages.get('02-29')])).get(pages.get('02-29')) || '');
  if (w && isClean(w)) { words['02-29'] = w; from['02-29'] = y; pending.delete('02-29'); }
}

for (const s of swapped) console.error('swapped ' + s);
for (const s of unparsed) console.error('could not read a headword on ' + s);
if (pending.size) { console.error('missing days: ' + [...pending].join(' ')); process.exit(1); }

const years = {};
for (const k of keys) years[from[k]] = (years[from[k]] || 0) + 1;
const lines = keys.map((k) => `  '${k}': ${JSON.stringify(words[k])},${from[k] !== year ? ` // ${from[k]}` : ''}`);
writeFileSync('src/model/wotd.js', `// Wiktionary's Word of the Day, one per month-day (366, Feb 29 included), the default world seed (D214).
// Generated by tools/fetch-wotd.mjs on ${today.toISOString().slice(0, 10)}; do not edit by hand, run it again.
// Year ${year}, except the days marked with the year they came from (not yet shown, or swapped past the seed filter).
//
// Words from Wiktionary, the free dictionary, https://en.wiktionary.org/wiki/Wiktionary:Word_of_the_day
// (Wiktionary contributors), under the Creative Commons Attribution-ShareAlike 4.0 licence,
// https://creativecommons.org/licenses/by-sa/4.0/ . This list is shared under the same licence.

export const WOTD = {
${lines.join('\n')}
};
`);
console.error(`wrote src/model/wotd.js: ${keys.length} days; ` +
  Object.entries(years).map(([y, n]) => `${n} from ${y}`).join(', ') + `; ${swapped.length} swapped past the filter`);
