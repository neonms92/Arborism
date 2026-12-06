// Sticker art (D105): proof-of-concept vector drawings, one SVG per kind and tier, each with a white die-cut
// border like a real vinyl sticker. Used as an <img> in the HUD and the sticker dialog, and as a texture on
// helmets (avatar.js). Words for each sticker are here too.

import * as THREE from 'three';
import { CFG } from '../config.js';
import { KINDS, SORRY } from '../model/stickers.js';

const share = () => `${Math.round(CFG.STICKER_SHARE * 100)}%`;

const TREE = ['#9a6532', '#e8c23a', '#3fae4a'];          // brown, yellow, green
const METAL = [                                          // bronze, silver, gold: [light, mid, dark]
  ['#f0b27a', '#b8733a', '#6e3d17'],
  ['#ffffff', '#c3c9d2', '#6f7782'],
  ['#fff3a8', '#f2c230', '#9a6a08'],
];
// the die-cut edge: the drawing again, fattened in white under itself
const cut = (body, w = 9) => `<g stroke="#fff" stroke-width="${w}" stroke-linejoin="round" fill="#fff">${body}</g><g>${body}</g>`;
const wrap = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="256" height="256">${inner}</svg>`;

function tree(t) {
  const c = TREE[t], dark = ['#6b431d', '#b88f1c', '#257a30'][t];
  const crown = `<circle cx="50" cy="40" r="25" fill="${c}"/><circle cx="31" cy="51" r="17" fill="${c}"/><circle cx="69" cy="51" r="17" fill="${c}"/>`;
  const trunk = '<path d="M44 60 L42 88 L58 88 L56 60 Z" fill="#5a3a1c"/>';
  return wrap(cut(trunk + crown) +
    `<path d="M50 62 L50 74 M50 66 L42 59 M50 68 L58 60" stroke="#5a3a1c" stroke-width="4" stroke-linecap="round" fill="none"/>` +
    `<circle cx="40" cy="33" r="6" fill="#fff" opacity=".25"/><path d="M28 60 Q50 72 72 60" stroke="${dark}" stroke-width="3" fill="none" opacity=".5"/>`);
}

function chip(t) {
  const [hi, mid, lo] = METAL[t], id = `m${t}`;
  const medal = `<circle cx="50" cy="50" r="42" fill="url(#${id})" stroke="${lo}" stroke-width="3"/>`;
  // a little chipper: hopper on the left, drum box, chute curving up and over to the right, one wheel
  const machine = `<g fill="${lo}" stroke="${lo}" stroke-linejoin="round">
    <path d="M18 44 L34 50 L34 62 L18 66 Z"/>
    <rect x="33" y="44" width="26" height="22" rx="3"/>
    <path d="M50 44 L52 28 Q54 20 64 20 L76 22 L74 29 L64 28 Q60 28 59 32 L58 44 Z"/>
    <rect x="58" y="58" width="22" height="5" rx="2"/>
    <circle cx="46" cy="70" r="8" fill="${hi}" stroke-width="4"/></g>`;
  const chips = `<g fill="${lo}"><rect x="78" y="25" width="5" height="3" transform="rotate(25 80 26)"/><rect x="82" y="32" width="4" height="3" transform="rotate(-20 84 33)"/><rect x="76" y="35" width="4" height="2.5"/></g>`;
  return wrap(`<defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${hi}"/><stop offset=".55" stop-color="${mid}"/><stop offset="1" stop-color="${lo}"/></linearGradient></defs>` +
    cut(medal, 8) + `<circle cx="50" cy="50" r="34" fill="none" stroke="${hi}" stroke-width="2" opacity=".7"/>` + machine + chips);
}

function bin(t = 0) {
  const [hi, mid, lo] = t ? ['#fff3a8', '#f2c230', '#b8860b'] : ['#5aa0f0', '#2f7fe0', '#1c5fb5'];
  const burst = [];
  for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2, r = i % 2 ? 36 : 46; burst.push(`${(50 + Math.cos(a) * r).toFixed(1)},${(50 + Math.sin(a) * r).toFixed(1)}`); }
  return wrap(cut(`<polygon points="${burst.join(' ')}" fill="${mid}"/>`) +
    `<circle cx="50" cy="50" r="31" fill="${lo}"/><circle cx="50" cy="50" r="31" fill="none" stroke="${hi}" stroke-width="2" opacity=".7"/>` +
    `<text x="50" y="59" text-anchor="middle" font-family="system-ui, Arial, sans-serif" font-weight="900" font-size="27" fill="${t ? '#4a2e00' : '#fff'}" letter-spacing="-1">100%</text>`);
}

function skull() {
  const head = '<path d="M50 16 C30 16 20 30 20 46 C20 57 26 63 32 66 L32 78 L68 78 L68 66 C74 63 80 57 80 46 C80 30 70 16 50 16 Z" fill="#f4f1e6"/>';
  return wrap(cut('<circle cx="50" cy="50" r="44" fill="#1d1d1d"/>', 8) + '<circle cx="50" cy="50" r="40" fill="none" stroke="#c4302b" stroke-width="5"/>' + head +
    '<ellipse cx="38" cy="47" rx="8" ry="9" fill="#1d1d1d"/><ellipse cx="62" cy="47" rx="8" ry="9" fill="#1d1d1d"/>' +
    '<path d="M50 56 L45 64 L55 64 Z" fill="#1d1d1d"/>' +
    '<path d="M38 70 V78 M44 70 V78 M50 70 V78 M56 70 V78 M62 70 V78" stroke="#1d1d1d" stroke-width="2.5"/>');
}

function salad() {
  // a tube salad (the green tubes off the chipper's rack), tipped over, leaves out of the top
  const tube = '<g transform="rotate(-30 50 52)"><rect x="34" y="30" width="32" height="56" rx="7" fill="#3fae3a"/>' +
    '<rect x="34" y="50" width="32" height="18" fill="#f5f2e4"/><ellipse cx="50" cy="31" rx="16" ry="5" fill="#2c8a2a"/></g>';
  const leaves = '<path d="M30 30 Q24 14 36 10 Q38 20 42 24 Z" fill="#7cd35a"/><path d="M38 24 Q40 6 52 8 Q48 18 48 26 Z" fill="#59c13c"/><path d="M46 28 Q58 14 66 22 Q56 26 52 32 Z" fill="#9be36f"/>';
  return wrap(cut(tube + leaves) +
    '<g transform="rotate(-30 50 52)"><text x="50" y="63" text-anchor="middle" font-family="system-ui, Arial, sans-serif" font-weight="800" font-size="9" fill="#2c8a2a">SALAD</text>' +
    '<rect x="37" y="34" width="5" height="44" rx="2" fill="#fff" opacity=".3"/></g>');
}

// broken things: the ghost of the thing, pale and floating, with a wispy tail and a little smiling face (D107, D108, D112)
const GHOST = {
  house: '<path d="M24 50 L50 26 L76 50 Z"/><rect x="30" y="48" width="40" height="22"/>',
  shed: '<path d="M26 44 L74 36 L74 42 L26 50 Z"/><rect x="30" y="45" width="40" height="25"/>',
  fence: '<path d="M26 70 V40 L31 33 L36 40 V70 Z M41 70 V37 L46 30 L51 37 V70 Z M56 70 V37 L61 30 L66 37 V70 Z"/><rect x="22" y="44" width="52" height="6"/><rect x="22" y="58" width="52" height="6"/>',
  wrongtree: '<rect x="42" y="44" width="16" height="26"/><circle cx="50" cy="36" r="15"/><circle cx="37" cy="44" r="11"/><circle cx="63" cy="44" r="11"/>',
  power: '<path d="M60 14 L22 54 L45 54 L42.7 60 L55.9 60 L80 37 L57 37 L67 14 Z"/>',   // the bolt's lower tip becomes the tail
  // a fire hydrant: cap nut, bonnet, its rim, barrel and two side outlets
  hydrant: '<rect x="45" y="22" width="10" height="7" rx="1.5"/><path d="M36 42 Q36 29 50 29 Q64 29 64 42 Z"/><rect x="33" y="40" width="34" height="5" rx="2"/><rect x="38" y="44" width="24" height="26"/><rect x="26" y="50" width="13" height="9" rx="2"/><rect x="61" y="50" width="13" height="9" rx="2"/>',
  // a mailbox: the box with its rounded top and its door to the left, the flag up just left of the face, on a square post with a brace
  mailbox: '<path d="M22 50 L22 36 Q22 26 32 26 L62 26 Q72 26 72 36 L72 50 Z"/><rect x="18" y="31" width="5" height="18" rx="1"/><path d="M32 44 L35 44 L35 12 L21 12 L21 22 L32 22 Z" fill="#ff7b7b"/><rect x="58" y="50" width="12" height="20"/><path d="M58 50 L44 50 L58 64 Z"/>',
  car: '<path d="M18 70 L18 58 Q18 54 24 53 L33 51 L40 40 Q42 37 46 37 L60 37 Q64 37 66 40 L73 51 L78 52 Q82 53 82 58 L82 70 Z"/>',
  drone: '<rect x="36" y="44" width="28" height="22" rx="8"/><rect x="18" y="46" width="64" height="6" rx="3"/><rect x="20" y="37" width="6" height="12" rx="2"/><rect x="74" y="37" width="6" height="12" rx="2"/><ellipse cx="23" cy="36" rx="14" ry="3.5"/><ellipse cx="77" cy="36" rx="14" ry="3.5"/>',
  // a slab of pavers seen from above and in front, one cracked
  ground: '<path d="M22 52 L36 38 L86 38 L72 52 Z"/><path d="M72 52 L86 38 L86 56 L72 70 Z"/><rect x="22" y="52" width="50" height="18"/><path d="M34.5 52 L48.5 38 M59.5 52 L73.5 38 M29 45 L79 45" fill="none"/><path d="M50 38 L54 41 L50 45 L55 48 L51 52" fill="none" stroke="#6f7fbf" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>',
  // a broken water line: a pipe cracked through, a drop of water rising out of it (D218)
  waterline: '<rect x="18" y="46" width="64" height="24" rx="4"/><rect x="28" y="42" width="7" height="32" rx="1.5"/><rect x="65" y="42" width="7" height="32" rx="1.5"/><path d="M50 8 Q61 25 61 32 Q61 42 50 42 Q39 42 39 32 Q39 25 50 8 Z" fill="#a8d4ff"/><path d="M50 46 L46 52 L53 57 L47 63 L51 70" fill="none" stroke="#6f7fbf" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>',
  // a broken gas line: the same pipe, a flame out of the crack
  gasline: '<rect x="18" y="46" width="64" height="24" rx="4"/><rect x="28" y="42" width="7" height="32" rx="1.5"/><rect x="65" y="42" width="7" height="32" rx="1.5"/><path d="M50 8 Q63 22 61 32 Q59 42 50 42 Q41 42 39 32 Q38 24 45 18 Q45 27 50 29 Q47 19 50 8 Z" fill="#ffc27a"/><path d="M50 46 L46 52 L53 57 L47 63 L51 70" fill="none" stroke="#6f7fbf" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>',
  wreck: '<path d="M20 46 L34 51 L34 63 L20 66 Z"/><rect x="33" y="45" width="34" height="25" rx="3"/><path d="M50 45 L52 31 Q54 24 63 24 L73 26 L71 32 L63 31 Q60 31 59 35 L58 45 Z"/>',
};
const FACE = { waterline: 2, gasline: 2, power: -13, wrongtree: -16, drone: -3, hydrant: 1, mailbox: -20 };
// bodies drawn as one shape: outlined, then filled again without outline so no line shows inside (the tree's leaves, the bolt's tip)
const UNION = new Set(['wrongtree', 'power', 'drone']);   // the face higher up, where the thing is widest
// where the tail hangs from: the body's bottom edge [left x, right x, y, how far the tail's top tucks up into the
// body (default 3; the fence's covers the gaps between its pickets)], so the tail joins the body it belongs to
const TAIL = { waterline: [30, 70, 70], gasline: [30, 70, 70], mailbox: [58, 70, 70, 4], house: [30, 70, 70], shed: [30, 70, 70], fence: [26, 66, 70, 6], wrongtree: [42, 58, 70], power: [42.7, 55.9, 60], wreck: [33, 67, 70], car: [26, 74, 70], hydrant: [38, 62, 70], drone: [38, 62, 66], ground: [22, 72, 70] };
function ghostTail([x0, x1, y, tuck = 3]) {
  // the wavy tail drawn for a 40-wide body ending at y 67, stretched to this body's width and down to y 92 (inside
  // the sticker's rim); its top tucks up into the body so the join is hidden under the fill pass
  const X = (x) => (x0 + (x - 30) / 40 * (x1 - x0)).toFixed(1), Y = (v) => (v < 67 ? y - tuck : y + (v - 67) * (92 - y) / 27).toFixed(1);
  const pts = [[30, 0], 'C', [30, 80], [42, 76], [46, 84], 'C', [50, 92], [62, 86], [62, 94], 'C', [70, 86], [58, 80], [64, 74], 'C', [68, 70], [70, 69], [70, 0]];
  const d = pts.map((q) => (typeof q === 'string' ? q : `${X(q[0])} ${Y(q[1])}`)).join(' ');
  const w = x1 - x0, wisps = w < 20 ? '' :
    `<path d="M${X(36)} ${Y(74)} Q${x0 - 6 * w / 40} ${Y(82)} ${X(38)} ${Y(88)} M${X(66)} ${Y(70)} Q${x1 + 6 * w / 40} ${Y(76)} ${X(70)} ${Y(86)}" stroke="#c8d6ff" stroke-width="2" fill="none" stroke-linecap="round" opacity=".8"/>`;
  return { shape: `<path d="M${d} Z"/>`, wisps };
}
function ghost(kind) {
  const fy = FACE[kind] || 0, { shape, wisps } = ghostTail(TAIL[kind]);
  return wrap(cut('<circle cx="50" cy="50" r="44" fill="#3a3f72"/>', 8) +
    '<circle cx="24" cy="26" r="1.6" fill="#fff" opacity=".7"/><circle cx="78" cy="22" r="1.2" fill="#fff" opacity=".6"/><circle cx="82" cy="70" r="1.4" fill="#fff" opacity=".5"/>' +
    // tail outlined first so the body covers its top edge, then the tail's fill again without outline over the
    // body's bottom edge: one seamless ghost with the body's own inner lines kept. What is filled over twice is
    // outlined twice as thick, since the fill hides the inner half of the line.
    `<g opacity=".9" fill="#eef4ff"><g stroke="#c8d6ff" stroke-width="1.5" stroke-linejoin="round"><g stroke-width="3">${shape}${UNION.has(kind) ? GHOST[kind] : ''}</g>${UNION.has(kind) ? '' : GHOST[kind]}</g>${shape}${UNION.has(kind) ? GHOST[kind] : ''}</g>` +
    wisps +
    `<g transform="translate(0 ${fy})"><ellipse cx="43" cy="58" rx="3.2" ry="4.2" fill="#2a2d55"/><ellipse cx="57" cy="58" rx="3.2" ry="4.2" fill="#2a2d55"/><path d="M45 63.5 Q50 68.5 55 63.5" stroke="#2a2d55" stroke-width="2" fill="none" stroke-linecap="round"/><ellipse cx="38.5" cy="64" rx="2.6" ry="1.5" fill="#ff9fb8" opacity=".7"/><ellipse cx="61.5" cy="64" rx="2.6" ry="1.5" fill="#ff9fb8" opacity=".7"/></g>`);
}
// rigging: a block hanging from the stem, the rope down to a sawn-off log, a dashed kerf
function rigcut() {
  return wrap(cut('<circle cx="50" cy="50" r="44" fill="#2f8f6a"/>', 8) +
    '<rect x="16" y="14" width="14" height="74" rx="3" fill="#8a5a2e"/>' +
    '<path d="M30 22 H44" stroke="#ccc" stroke-width="4"/><circle cx="50" cy="24" r="8" fill="#d8d8d8" stroke="#555" stroke-width="2.5"/><circle cx="50" cy="24" r="2.5" fill="#555"/>' +
    '<path d="M58 24 V54 M42 24 V82" stroke="#ff9a1f" stroke-width="3.5"/>' +
    '<rect x="44" y="52" width="38" height="12" rx="5" fill="#a06a36" transform="rotate(-12 63 58)"/><ellipse cx="44" cy="62" rx="3" ry="6" fill="#e6c08a" transform="rotate(-12 63 58)"/>' +
    '<path d="M30 60 L44 60" stroke="#fff" stroke-width="2.5" stroke-dasharray="3 2"/>');
}
// a heavy log set down softly on the rope: the log on the ground, the rope up out of view, a feather
function lower() {
  return wrap(cut('<circle cx="50" cy="50" r="44" fill="#3a7fb5"/>', 8) +
    '<defs><clipPath id="lowc"><circle cx="50" cy="50" r="44"/></clipPath></defs><path clip-path="url(#lowc)" d="M4 74 Q50 68 96 74 L96 100 L4 100 Z" fill="#5c8a3a"/>' +
    '<path d="M62 12 V58" stroke="#ff9a1f" stroke-width="3.5"/>' +
    '<rect x="22" y="56" width="58" height="16" rx="7" fill="#9a6532"/><ellipse cx="22" cy="64" rx="4" ry="8" fill="#e6c08a"/><path d="M30 60 H70 M34 67 H74" stroke="#6b431d" stroke-width="1.5"/>' +
    '<path d="M28 34 C34 20 46 16 50 18 C46 26 38 34 28 34 Z" fill="#fff"/><path d="M28 34 L48 19" stroke="#bbb" stroke-width="1.2"/>' +
    '<text x="50" y="49" text-anchor="middle" font-family="system-ui, Arial, sans-serif" font-weight="900" font-size="12" fill="#fff">600 kg</text>');
}
// the wood you are lanyarded to going down: a stem piece with an orange loop on it, tipping off a sawn stump
function perch(bg, word) {
  return wrap(cut(`<circle cx="50" cy="50" r="44" fill="${bg}"/>`, 8) +
    '<rect x="40" y="62" width="18" height="26" fill="#8a5a2e"/><ellipse cx="49" cy="62" rx="9" ry="3" fill="#e6c08a"/>' +
    '<g transform="rotate(28 52 56)"><rect x="42" y="12" width="18" height="42" rx="3" fill="#a06a36"/><ellipse cx="51" cy="35" rx="14" ry="5" fill="none" stroke="#ff9a1f" stroke-width="3.5"/></g>' +
    '<path d="M70 20 q6 4 4 10 M76 34 q6 3 5 9" stroke="#fff" stroke-width="2.5" fill="none" stroke-linecap="round"/>' +
    `<rect x="12" y="70" width="76" height="18" rx="5" fill="#fff" stroke="#222" stroke-width="2.5" transform="rotate(-5 50 79)"/>` +
    `<text x="50" y="84" text-anchor="middle" font-family="system-ui, Arial, sans-serif" font-weight="900" font-size="${word.length > 10 ? 10 : 12.5}" fill="#222" transform="rotate(-5 50 79)">${word}</text>`);
}
// a lanyard: an orange rope loop round a bit of trunk, cut through with sparks at the cut, and a word on a banner
function lanyard(word, bg) {
  return wrap(cut(`<circle cx="50" cy="50" r="44" fill="${bg}"/>`, 8) +
    '<rect x="42" y="12" width="16" height="64" rx="4" fill="#8a5a2e"/><path d="M45 14 V74 M53 14 V74" stroke="#6b431d" stroke-width="1.5"/>' +
    '<path d="M60 40 C80 40 86 50 80 56 M66 60 C50 64 26 62 20 54 C14 46 26 38 40 38" fill="none" stroke="#ff9a1f" stroke-width="6" stroke-linecap="round"/>' +
    '<path d="M80 56 l4 3 M80 56 l5 -1 M66 60 l-3 4 M66 60 l-4 -2" stroke="#ff9a1f" stroke-width="2.5" stroke-linecap="round"/>' +
    '<g fill="#ffe14a"><path d="M73 55 l3 -7 l1 6 l6 -3 l-4 6 z"/></g>' +
    `<rect x="14" y="66" width="72" height="20" rx="5" fill="#fff" stroke="#222" stroke-width="2.5" transform="rotate(-6 50 76)"/>` +
    `<text x="50" y="82" text-anchor="middle" font-family="system-ui, Arial, sans-serif" font-weight="900" font-size="15" fill="#222" transform="rotate(-6 50 76)">${word}</text>`);
}

// a G.O.E. fresh off the printer: his head and shoulders under the white hard hat, the print head over him, his
// body still coming out in layers
function print() {
  return wrap(cut('<circle cx="50" cy="50" r="44" fill="#e8731c"/>', 8) +
    '<defs><clipPath id="prc"><circle cx="50" cy="50" r="44"/></clipPath></defs>' +
    '<g clip-path="url(#prc)"><rect x="26" y="66" width="48" height="40" fill="#8a8d90"/>' +
    '<path d="M26 72 H74 M26 78 H74 M26 84 H74 M26 90 H74" stroke="#6b6e72" stroke-width="1.6"/></g>' +
    '<rect x="34" y="34" width="32" height="30" rx="2" fill="#a4a7aa"/>' +
    '<rect x="40" y="44" width="7" height="7" fill="#ffd21a"/><rect x="53" y="44" width="7" height="7" fill="#ffd21a"/>' +
    '<path d="M29 35 Q30 18 50 17 Q70 18 71 35 Z" fill="#f4f4f4"/><rect x="25" y="33" width="50" height="5" rx="2.5" fill="#f4f4f4" stroke="#d0d0d0" stroke-width="1"/>' +
    '<path d="M66 10 H86" stroke="#262626" stroke-width="5" stroke-linecap="round"/><rect x="76" y="10" width="10" height="9" fill="#262626"/>' +
    '<path d="M78 19 L84 19 L81 24 Z" fill="#5d6166"/><circle cx="81" cy="26" r="2.6" fill="#ffd27a"/>' +
    '<path d="M81 28 Q78 52 74 70" stroke="#ffb347" stroke-width="1.6" fill="none" stroke-dasharray="2 2.5"/>');
}

// a G.O.E. laid to rest in the truck's bed: his box head on a pillow, eyes shut, a nightcap over the hard hat, a
// moon and stars, and a banner (D169)
function prince() {
  return wrap(cut('<circle cx="50" cy="50" r="44" fill="#232a5c"/>', 8) +
    '<circle cx="74" cy="24" r="9" fill="#f6e7a8"/><circle cx="78" cy="21" r="8" fill="#232a5c"/>' +
    '<g fill="#fff"><circle cx="24" cy="22" r="1.4"/><circle cx="36" cy="14" r="1"/><circle cx="60" cy="16" r="1.2"/><circle cx="84" cy="40" r="1"/></g>' +
    '<rect x="18" y="52" width="64" height="12" rx="3" fill="#b8322a"/>' +
    '<ellipse cx="38" cy="48" rx="16" ry="6" fill="#eef0f6"/>' +
    '<rect x="30" y="30" width="26" height="20" rx="2" fill="#a4a7aa" transform="rotate(-12 43 40)"/>' +
    '<path d="M35 40 h6 M47 38 h6" stroke="#3a3c3e" stroke-width="2" stroke-linecap="round" transform="rotate(-12 43 40)"/>' +
    '<path d="M28 31 Q34 18 52 22 Q60 26 58 30 Z" fill="#4a6fd6" transform="rotate(-12 43 40)"/><circle cx="62" cy="29" r="3" fill="#fff"/>' +
    '<text x="66" y="48" font-family="system-ui, Arial, sans-serif" font-weight="800" font-size="8" fill="#c8d6ff">z</text><text x="72" y="40" font-family="system-ui, Arial, sans-serif" font-weight="800" font-size="10" fill="#c8d6ff">Z</text>' +
    '<rect x="10" y="68" width="80" height="20" rx="5" fill="#fff" stroke="#222" stroke-width="2.5" transform="rotate(-4 50 78)"/>' +
    '<text x="50" y="76" text-anchor="middle" font-family="Georgia, serif" font-style="italic" font-weight="700" font-size="7.5" fill="#222" transform="rotate(-4 50 78)">Good night,</text>' +
    '<text x="50" y="85" text-anchor="middle" font-family="Georgia, serif" font-style="italic" font-weight="700" font-size="7.5" fill="#222" transform="rotate(-4 50 78)">sweet prince</text>');
}
// Purpose Fulfilled (D169): a G.O.E. through the chipper. A heap of gray flakes with his two yellow square eyes
// peering out of it, and his scuffed white hard hat leaning on its side against the heap
// every line marked: lawn, a dashed pipe under it, yard flags standing along it (D218)
function dug() {
  const flag = (x, c, h = 0) => `<path d="M${x} ${70 + h} V${36 + h}" stroke="#333" stroke-width="1.6"/><path d="M${x} ${36 + h} h13 v9 h-13 Z" fill="${c}" stroke="#333" stroke-width="0.8"/>`;
  return wrap(cut('<circle cx="50" cy="50" r="44" fill="#3a8f4a"/>', 8) +
    '<defs><clipPath id="dugc"><circle cx="50" cy="50" r="44"/></clipPath></defs><path clip-path="url(#dugc)" d="M4 68 Q50 62 96 68 L96 100 L4 100 Z" fill="#6b4a2c"/>' +
    '<path d="M10 82 H90" stroke="#f0d020" stroke-width="5" stroke-dasharray="7 4"/>' +
    flag(22, '#f0d020', 2) + flag(44, '#f0d020') + flag(66, '#2a6fe0', -1) +
    '<path d="M30 20 L36 26 L48 12" stroke="#fff" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>');
}
function fulfilled() {
  const fl = [];
  for (let i = 0; i < 52; i++) {
    const a = (i * 2.399) % (Math.PI * 2), r = Math.sqrt((i + 0.5) / 52), x = 54 + Math.cos(a) * r * 30, y = 68 - Math.abs(Math.sin(a)) * r * 22 + r * 4;
    fl.push(`<rect x="${(x - 3).toFixed(1)}" y="${(y - 1.5).toFixed(1)}" width="6" height="3" rx="0.8" fill="${['#8a8d90', '#a4a7aa', '#6b6e72', '#bfc2c5'][i % 4]}" transform="rotate(${(i * 37) % 180} ${x.toFixed(1)} ${y.toFixed(1)})"/>`);
  }
  return wrap(cut('<circle cx="50" cy="50" r="44" fill="#e0b020"/>', 8) +
    '<defs><clipPath id="ffc"><circle cx="50" cy="50" r="44"/></clipPath></defs><path clip-path="url(#ffc)" d="M4 80 Q50 74 96 80 L96 100 L4 100 Z" fill="#9a7a18"/>' +
    '<path d="M22 80 Q26 48 54 42 Q82 48 86 80 Z" fill="#7d8084"/>' + fl.join('') +
    '<rect x="45" y="58" width="7" height="7" fill="#ffd21a" stroke="#3a3c3e" stroke-width="1"/><rect x="59" y="58" width="7" height="7" fill="#ffd21a" stroke="#3a3c3e" stroke-width="1"/>' +
    // the hard hat, on its side, its brim on the ground and its crown against the heap
    '<g transform="translate(2 4) rotate(28 24 70)"><path d="M10 70 Q11 52 24 51 Q37 52 38 70 Z" fill="#f4f4f4" stroke="#9a9a9a" stroke-width="1"/>' +
    '<rect x="6" y="69" width="36" height="4" rx="2" fill="#f4f4f4" stroke="#9a9a9a" stroke-width="1"/>' +
    '<path d="M16 58 l6 3 M27 55 l-3 6 M30 63 l5 -2 M18 65 l3 -1" stroke="#8a8a8a" stroke-width="0.9" stroke-linecap="round"/>' +
    '<path d="M24 51 Q28 56 26 61" stroke="#c8c8c8" stroke-width="1.2" fill="none"/></g>');
}

// bankrupt: an empty wallet, open, a moth flying out
function broke() {
  return wrap(cut('<circle cx="50" cy="50" r="44" fill="#c4302b"/>', 8) +
    '<rect x="22" y="44" width="56" height="34" rx="6" fill="#6b431d"/><path d="M22 50 Q50 36 78 50" fill="#8a5a2e"/><rect x="60" y="56" width="18" height="12" rx="3" fill="#8a5a2e"/><circle cx="66" cy="62" r="2.5" fill="#e6c08a"/>' +
    '<g fill="#e8dcc0" stroke="#8a7a5a" stroke-width="1"><path d="M50 32 C42 20 34 22 38 30 C34 34 42 38 50 32 Z"/><path d="M50 32 C58 20 66 22 62 30 C66 34 58 38 50 32 Z"/></g><path d="M50 26 V36" stroke="#5a4a30" stroke-width="2"/>' +
    '<path d="M42 40 q4 -3 8 0 M50 40 q4 -3 8 0" stroke="#fff" stroke-width="1.5" fill="none" opacity=".7"/>' +
    '<text x="50" y="91" text-anchor="middle" font-family="system-ui, Arial, sans-serif" font-weight="900" font-size="11" fill="#fff">$0</text>');
}

// the loader's claw (D130): the green arm coming down from the top left, the plate, the fork below and the curved
// jaw closing over what it holds (inner, drawn between them), an optional word on a banner below
function claw(bg, inner, word = '', under = '') {
  const arm = '<path d="M4 10 L30 36" stroke="#2f7d32" stroke-width="10" stroke-linecap="round"/><circle cx="30" cy="38" r="4" fill="#1f5a22"/>';
  const plate = '<rect x="24" y="32" width="8" height="40" rx="2" fill="#3b3f44"/>';
  const fork = '<path d="M30 66 H80 L84 70 H30 Z" fill="#3b3f44"/>';
  const jaw = '<path d="M30 34 Q56 12 79 28 L75 36 Q56 22 32 42 Z" fill="#3b3f44"/>';
  const banner = word ? `<rect x="14" y="74" width="72" height="17" rx="5" fill="#fff" stroke="#222" stroke-width="2.5" transform="rotate(-5 50 82)"/>` +
    `<text x="50" y="87" text-anchor="middle" font-family="system-ui, Arial, sans-serif" font-weight="900" font-size="${word.length > 8 ? 11 : 13}" fill="#222" transform="rotate(-5 50 82)">${word}</text>` : '';
  return wrap(cut(`<circle cx="50" cy="50" r="44" fill="${bg}"/>`, 8) +
    `<defs><clipPath id="clw"><circle cx="50" cy="50" r="44"/></clipPath></defs><g clip-path="url(#clw)">${under}${arm}</g>` + plate + inner + fork + jaw + banner);
}
// a log in the claw, end grain toward us
const grablog = () => claw('#e8a23a',
  '<rect x="30" y="47" width="48" height="19" rx="8" fill="#9a6532"/><path d="M38 52 H72 M42 60 H74" stroke="#6b431d" stroke-width="1.5"/>' +
  '<ellipse cx="74" cy="56.5" rx="6" ry="9.5" fill="#e6c08a"/><circle cx="74" cy="56.5" r="4" fill="none" stroke="#b88a4a" stroke-width="1"/>', 'LOGGED!');
// a crew member in the claw: orange helmet, plaid shirt, legs kicking over the fork's tip
const grabman = () => claw('#3a7fb5',
  '<path d="M60 64 L76 72 M58 64 L70 76" stroke="#2c4a7a" stroke-width="5" stroke-linecap="round"/>' +
  '<rect x="44" y="48" width="18" height="17" rx="4" fill="#c4302b"/><path d="M47 48 V65 M53 48 V65 M59 48 V65 M44 54 H62 M44 60 H62" stroke="#7a1a17" stroke-width="1.2"/>' +
  '<path d="M46 51 L36 44 M60 51 L68 42" stroke="#c4302b" stroke-width="4.5" stroke-linecap="round"/>' +
  '<circle cx="53" cy="42" r="6.5" fill="#f1c9a0"/><path d="M46 41 Q53 30 60 41 Z" fill="#ff8a1f"/><rect x="45" y="39.5" width="16" height="2.5" rx="1" fill="#ff8a1f"/>' +
  '<circle cx="51" cy="44" r="0.9" fill="#222"/><circle cx="55" cy="44" r="0.9" fill="#222"/><ellipse cx="53" cy="47" rx="1.6" ry="1.2" fill="#222"/>' +
  '<path d="M69 34 q4 -3 3 -8 M74 38 q5 -1 7 -6" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round"/>', 'GOTCHA!');
// a stump pulled out, roots and all, dirt falling from them
const stump = () => claw('#5aa0d8',
  '<path d="M44 66 C42 74 36 78 30 84 M50 66 C50 76 48 82 46 92 M56 66 C58 74 64 80 72 82 M62 64 C68 68 76 70 82 76" stroke="#8a5a2e" stroke-width="3.5" fill="none" stroke-linecap="round"/>' +
  '<rect x="40" y="44" width="26" height="22" rx="3" fill="#9a6532"/><path d="M44 48 V64 M52 48 V64 M60 48 V64" stroke="#6b431d" stroke-width="1.2"/>' +
  '<ellipse cx="53" cy="44" rx="13" ry="4" fill="#e6c08a"/><ellipse cx="53" cy="44" rx="7" ry="2" fill="none" stroke="#b88a4a" stroke-width="1"/>' +
  '<g fill="#4a3018"><circle cx="34" cy="88" r="2"/><circle cx="48" cy="86" r="1.6"/><circle cx="66" cy="88" r="2.2"/><circle cx="78" cy="84" r="1.5"/></g>',
  '', '<path d="M6 90 Q50 82 94 90 L94 100 L6 100 Z" fill="#5c3a1c"/>');
// timber: a chainsaw through the trunk, the top tipping away along the cut
function timber() {
  return wrap(cut('<circle cx="50" cy="50" r="44" fill="#2f8f6a"/>', 8) +
    '<defs><clipPath id="tmb"><circle cx="50" cy="50" r="44"/></clipPath></defs>' +
    '<path clip-path="url(#tmb)" d="M4 80 Q50 74 96 80 L96 100 L4 100 Z" fill="#5c8a3a"/>' +
    '<rect x="40" y="58" width="18" height="22" fill="#8a5a2e"/><ellipse cx="49" cy="58" rx="9" ry="3" fill="#e6c08a"/>' +
    '<g transform="rotate(16 58 56)"><rect x="40" y="26" width="18" height="30" fill="#a06a36"/><path d="M44 28 V54 M52 28 V54" stroke="#6b431d" stroke-width="1.3"/>' +
    '<circle cx="49" cy="24" r="11" fill="#3fae4a"/><circle cx="40" cy="29" r="8" fill="#3fae4a"/><circle cx="58" cy="29" r="8" fill="#3fae4a"/></g>' +
    '<g transform="rotate(-6 30 57)"><rect x="28" y="54" width="44" height="6" rx="3" fill="#cfd4da" stroke="#555" stroke-width="1"/>' +
    '<rect x="12" y="49" width="20" height="15" rx="3" fill="#ff8a1f"/><path d="M14 49 Q18 42 26 44" stroke="#222" stroke-width="2.5" fill="none"/></g>' +
    '<g fill="#e6c08a"><rect x="74" y="60" width="4" height="2" transform="rotate(20 76 61)"/><rect x="78" y="66" width="3" height="2"/><rect x="72" y="68" width="3" height="2" transform="rotate(-30 73 69)"/></g>' +
    '<rect x="14" y="70" width="72" height="18" rx="5" fill="#fff" stroke="#222" stroke-width="2.5" transform="rotate(-5 50 79)"/>' +
    '<text x="50" y="84" text-anchor="middle" font-family="system-ui, Arial, sans-serif" font-weight="900" font-size="13" fill="#222" transform="rotate(-5 50 79)">TIMBER!</text>');
}

// Sorry, Not Sorry! (D213): a test paper handed back, a big red A+ circled on it, a gold star in the corner
function notsorry() {
  return wrap(cut('<circle cx="50" cy="50" r="44" fill="#2f7fe0"/>', 8) +
    '<g transform="rotate(-8 50 52)"><rect x="24" y="16" width="52" height="68" rx="3" fill="#fdfbf3" stroke="#c9c2a8" stroke-width="1.2"/>' +
    '<path d="M24 26 H76" stroke="#e86a6a" stroke-width="1" opacity=".7"/><path d="M31 16 V84" stroke="#e86a6a" stroke-width="0.8" opacity=".5"/>' +
    '<path d="M34 64 H70 M34 70 H70 M34 76 H62" stroke="#a9c4ea" stroke-width="1.4"/>' +
    '<ellipse cx="50" cy="44" rx="20" ry="15" fill="none" stroke="#d62a2a" stroke-width="2.6" transform="rotate(-6 50 44)"/>' +
    '<text x="49" y="54" text-anchor="middle" font-family="Georgia, \'Times New Roman\', serif" font-style="italic" font-weight="900" font-size="27" fill="#d62a2a">A+</text></g>' +
    '<path d="M76 12 l3.5 7.5 l8 1 l-6 5.5 l1.6 8 l-7.1 -4 l-7.1 4 l1.6 -8 l-6 -5.5 l8 -1 Z" fill="#ffd21a" stroke="#b8860b" stroke-width="1.2" stroke-linejoin="round"/>');
}
// Honest Mistake (D213): a plain sheet ghost, arms up, wavy hem, slanted eyes and a wide wicked grin
function honest() {
  const body = '<path d="M28 82 L28 44 Q28 18 50 18 Q72 18 72 44 L72 82 Q67 76 62 82 Q57 88 52 82 Q47 76 42 82 Q37 88 33 82 Q30 79 28 82 Z"/>' +
    '<path d="M29 50 Q18 44 17 34 Q22 38 30 40 Z"/><path d="M71 50 Q82 44 83 34 Q78 38 70 40 Z"/>';
  return wrap(cut('<circle cx="50" cy="50" r="44" fill="#3a3f72"/>', 8) +
    '<circle cx="22" cy="24" r="1.6" fill="#fff" opacity=".7"/><circle cx="80" cy="20" r="1.2" fill="#fff" opacity=".6"/><circle cx="82" cy="72" r="1.4" fill="#fff" opacity=".5"/>' +
    `<g opacity=".95" fill="#eef4ff"><g stroke="#c8d6ff" stroke-width="3" stroke-linejoin="round">${body}</g>${body}</g>` +
    // eyes narrowed under brows that slant down to the middle, and a grin wider than the face should allow
    '<path d="M36 36 L46 41 M64 36 L54 41" stroke="#2a2d55" stroke-width="2.6" stroke-linecap="round"/>' +
    '<path d="M37 41 Q41 47 46 43 Z" fill="#2a2d55"/><path d="M63 41 Q59 47 54 43 Z" fill="#2a2d55"/>' +
    '<path d="M34 52 Q50 60 66 52 Q62 68 50 68 Q38 68 34 52 Z" fill="#2a2d55"/>' +
    '<path d="M38 55.5 L41 60 L44 57.3 L47 61.5 L50 58 L53 61.5 L56 57.3 L59 60 L62 55.5" fill="#fff" stroke="none"/>' +
    '<path d="M31 50 Q33 51 34 52 M69 50 Q67 51 66 52" stroke="#2a2d55" stroke-width="2" stroke-linecap="round" fill="none"/>');
}

const ART = { tree, chip, bin, skull, salad, wrongtree: () => ghost('wrongtree'), broke, house: () => ghost('house'), shed: () => ghost('shed'), fence: () => ghost('fence'), wreck: () => ghost('wreck'), power: () => ghost('power'), car: () => ghost('car'), hydrant: () => ghost('hydrant'), mailbox: () => ghost('mailbox'), drone: () => ghost('drone'), ground: () => ghost('ground'), waterline: () => ghost('waterline'), gasline: () => ghost('gasline'), dug, print, prince, fulfilled,
  cutself: () => lanyard('OOPS!', '#f2c230'), cutother: () => lanyard('SORRY!', '#8e5bd0'), rigcut, lower,
  perch: () => perch('#e0663a', 'GOING DOWN!'), perchother: () => perch('#8e5bd0', 'LOOK OUT!'),
  stump, grabman, grablog, timber, notsorry, honest };

/** The SVG text of sticker kind k at tier t. */
export function stickerSVG(k, t = 0) { return (ART[k] || bin)(t); }
/** A data: URL of it, for an <img>. */
export function stickerURL(k, t = 0) { return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(stickerSVG(k, t)); }

/** Name and the line the dialog shows. */
export function stickerInfo(k, t = 0) {
  switch (k) {
    case 'tree': return {
      name: ['Brown tree', 'Yellow tree', 'Green tree'][t],
      desc: [`60% of the job tree is chopped into pieces the chipper or the loader can take (the stump too), and you did at least ${share()} of the sawing. It turns yellow at 90% and green at 99% this job.`,
        `90% of the job tree is chopped into pieces the chipper or the loader can take (the stump too), and you did at least ${share()} of the sawing. Green at 99%.`,
        `99% of the job tree is chopped into pieces the chipper or the loader can take (the stump too), and you did at least ${share()} of the sawing.`][t],
    };
    case 'chip': return {
      name: ['Bronze chipper', 'Silver chipper', 'Gold chipper'][t],
      desc: [`The crew has chipped (or loaded) 60% of the job tree, and you fed or loaded at least ${share()} of it. Silver at 90%, gold at 99% this job.`,
        `The crew has chipped (or loaded) 90% of the job tree, and you fed or loaded at least ${share()} of it. Gold at 99%.`,
        `The crew has chipped (or loaded) 99% of the job tree, and you fed or loaded at least ${share()} of it.`][t],
    };
    case 'wrongtree': return { name: 'Sorry, Tree!', desc: 'You sawed down a neighbour\'s tree. Wrong tree!' };
    case 'broke': return { name: 'Bankrupt', desc: 'The job\'s cash went below zero.' };
    case 'bin': return { name: t ? 'Gold 100%' : '100%', desc: `99% of the job tree is chucked: chipped into the bins or loaded on the log truck, and you put at least ${share()} of it there.` + (t ? ' And the job still had money left.' : '') };
    case 'house': return { name: 'Sorry, House!', desc: 'Wood you sent, or a chipper running away from you, broke part of a house this job.' };
    case 'shed': return { name: 'Sorry, Shed!', desc: 'Wood you sent, or a chipper running away from you, broke a shed this job.' };
    case 'fence': return { name: 'Sorry, Fence!', desc: 'Wood you sent, or a chipper running away from you, broke a fence this job.' };
    case 'power': return { name: 'Sorry, Electricity!', desc: 'You sawed through a power line, or your wood brought one down, this job.' };
    case 'car': return { name: 'Sorry, Car!', desc: 'Wood you sent, or a chipper or loader running away from you, smashed part of a parked car this job.' };
    case 'hydrant': return { name: 'Sorry, Hydrant!', desc: 'Wood you sent, or a chipper or loader running away from you, broke a fire hydrant off this job. The water threw it into the sky.' };
    case 'mailbox': return { name: 'Sorry, Mailbox!', desc: 'Wood you sent, or a chipper or loader running away from you, smashed a mailbox this job, or you sawed its post down. The mail went everywhere.' };
    case 'drone': return { name: 'Sorry, Drone!', desc: 'Your camera drone flew into something and broke this job.' };
    case 'ground': return { name: 'Sorry, Ground!', desc: `You cracked $${CFG.STICKER_GROUND} or more of pavers, driveway or street this job, landing hard on it or with wood, a chipper or a loader you sent.` };
    case 'prince': return { name: 'Good night, sweet prince', desc: 'You put a switched-off G.O.E. on the log truck, and he was taken away.' };
    case 'waterline': return { name: 'Sorry, Water!', desc: 'Wood you sent, or a stump you ripped out, broke a water line under the ground. Up it came.' };
    case 'gasline': return { name: 'Sorry, Gas!', desc: 'Wood you sent, or a stump you ripped out, broke a gas line under the ground, and it caught fire.' };
    case 'dug': return { name: 'Called Before You Dug', desc: `With the metal detector, ${CFG.DUG_FLAGS} blue water flags and ${CFG.DUG_FLAGS} yellow gas flags were planted this job, each at least ${CFG.DUG_APART} m from the others of its colour.` };
    case 'fulfilled': return { name: 'Purpose Fulfilled', desc: 'You fed a G.O.E. into the chipper. His hard hat came out.' };
    case 'print': return { name: 'Fresh print', desc: 'You printed a G.O.E. on the log truck\'s printer this job.' };
    case 'wreck': return { name: 'Sorry, Chipper!', desc: 'Wood you sent wrecked a chipper this job.' };
    case 'rigcut': return { name: 'Rigged', desc: 'On your spurs, you sawed free wood that was tied to the rigging rope.' };
    case 'lower': return { name: 'Soft landing', desc: `On the rope, you let a piece of ${CFG.STICKER_LOWER_KG} kg or more down onto the ground, and nothing broke for ${CFG.STICKER_LOWER_T} seconds after.` };
    case 'perch': return { name: 'Going down!', desc: 'You sawed free the wood you were lanyarded to.' };
    case 'perchother': return { name: 'Look out!', desc: 'You sawed free wood someone else was lanyarded to. Only the first time ever counts.' };
    case 'cutself': return { name: 'Oops!', desc: 'You sawed through your own lanyard this job.' };
    case 'cutother': return { name: 'Sorry!', desc: 'You sawed through someone else\'s lanyard. Only the first time ever counts.' };
    case 'stump': return { name: 'Stump puller', desc: 'Driving the loader, you ripped a stump out of the ground with the claw, roots and all, this job.' };
    case 'grabman': return { name: 'Gotcha!', desc: 'Driving the loader, you picked up another player in the claw this job.' };
    case 'grablog': return { name: 'Logged!', desc: 'Driving the loader, you took hold of a log in the claw to carry it this job.' };
    case 'timber': return { name: 'Timber!', desc: 'Your chainsaw went through the job tree\'s trunk this job, and the wood above came away.' };
    case 'notsorry': return { name: 'Sorry, Not Sorry!', desc: 'You earned the 100% this job without earning a single Sorry sticker.' };
    case 'honest': return { name: 'Honest Mistake', desc: 'You earned every Sorry sticker this yard had to offer, all in one job.' };
    case 'skull': return { name: 'Skull', desc: 'You went down this job.' };
    case 'salad': return { name: 'Salad', desc: `You ate ${CFG.STICKER_SALADS} tube salads this job.` };
  }
  return { name: k, desc: '' };
}
// every sticker named "Sorry..." must be in model/stickers.js SORRY, or Honest Mistake and Sorry, Not Sorry! miss it (D213)
for (const k of Object.keys(KINDS)) if (/^Sorry\b/.test(stickerInfo(k).name) && k !== 'notsorry' && !SORRY.has(k)) console.error(`sticker ${k} is a Sorry but not in SORRY (model/stickers.js)`);
export const tierWord = (k, t) => (k === 'tree' ? ['brown', 'yellow', 'green'][t] : k === 'chip' ? ['bronze', 'silver', 'gold'][t] : '');

// ---- textures: drawn once per sticker, shared by every helmet ----
const tex = new Map();
/** The sticker as a texture (filled in when the SVG has been drawn). shadow: its silhouette in black. */
export function stickerTexture(k, t = 0, shadow = false) {
  const key = `${k}|${t}|${shadow ? 1 : 0}`;
  let x = tex.get(key);
  if (x) return x;
  const cv = document.createElement('canvas'); cv.width = cv.height = 256;
  x = new THREE.CanvasTexture(cv); x.colorSpace = THREE.SRGBColorSpace; x.anisotropy = 4;
  tex.set(key, x);
  const img = new Image();
  img.onload = () => {
    const g = cv.getContext('2d');
    g.drawImage(img, 0, 0, 256, 256);
    if (shadow) { g.globalCompositeOperation = 'source-in'; g.fillStyle = '#000'; g.fillRect(0, 0, 256, 256); }
    x.needsUpdate = true;
  };
  img.src = stickerURL(k, t);
  return x;
}
