// A player's body as drawn: in the game (view.js), on the start screen and in the sticker dialog (stage.js).
// Drawn round the physics capsule (P_HALF + P_RADIUS = 0.88 m from its centre to each end): a short tube torso
// in a lumberjack plaid shirt over work jeans (three palette colours: shirt, plaid stripe, pants), a round head, the white helmet with its headlamp, and a face of two flat eyes. A name
// tag on the chest, the name again across the back of the helmet, and the player's stickers on the helmet.
// The group's origin is the capsule's centre; the player faces -z. The head and all on it (helmet, lamp, eyes,
// stickers, the name on the back) hang in this.head, which nods with where the player looks (setPitch).
// G.O.E., the groundbot (sim/goe.js), is built of gray boxes instead, with a box head under the same hard hat
// and two square yellow eyes that never blink.

import * as THREE from 'three';
import { CFG } from '../config.js';
import { stickerTexture } from './stickers.js';

export const HEAD_R = 0.19, HEAD_Y = 0.56;   // m: the head on the player capsule (centre above the body centre)
export const NECK_Y = HEAD_Y - 0.15;   // m: the head nods about this point (the top of the neck) to look up and down (setPitch)
export const HELMET_R = 0.205, HELMET_Y = HEAD_Y + 0.025, HELMET_PHI = 1.3;   // the helmet: a cap of a sphere, HELMET_PHI rad down from the top
export const PLAYER_COLORS = [0xe8a23a, 0x3a9be8, 0xd94f6a, 0x62c462, 0xb07be0, 0xe0d24a];   // shirts for players who picked none
export const PLAID_COLORS = [0x1d1d22, 0x1d1d22, 0x22382a, 0x23273d];   // plaid stripes: mostly black (buffalo check)
export const PANTS_COLORS = [0x3b5a86, 0x2c3a55, 0x8a6d45, 0x4b5038];   // denim, dark denim, tan duck, olive work pants
export const PLAID_DEFAULT = PLAID_COLORS[0], PANTS_DEFAULT = PANTS_COLORS[0];
// the body's tube (radius BODY_R) round the capsule, split at the waist: shirt above, pants below
const BODY_R = 0.26, BODY_TOP = 0.36, BODY_FEET = -0.86, WAIST = -0.33, PLAID_TILE = 0.2;   // m
let shirtGeo = null, pantsGeo = null;
const _v = new THREE.Vector3();

let helmetGeo = null, probe = null;
const ray = new THREE.Raycaster();

export class Avatar {
  /** bot: G.O.E.'s boxes and eyes. */
  constructor(bot = false) {
    const group = this.group = new THREE.Group();
    this.bot = bot;
    const shirt = this.shirt = new THREE.MeshLambertMaterial({ color: 0xe8a23a, flatShading: true });
    let body, head;
    if (bot) {
      // boxes: legs from the feet (-0.86) up, a torso to the shoulders, arms at its sides, a neck and a box head
      // small enough for its corners to stay under the hard hat
      body = new THREE.Group();
      const box = (w, h, d, x, y, z, m = shirt) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = true; body.add(b); return b; };
      const dark = new THREE.MeshLambertMaterial({ color: 0x5d6064, flatShading: true });
      // his parts as a chipper takes them one by one (D175, model/loader.js GOE_PARTS; setGone hides them)
      const P = this.botParts = { legs: [], torso: [], arms: [], head: [] };
      P.legs.push(box(0.17, 0.56, 0.2, 0.11, -0.58, 0, dark), box(0.17, 0.56, 0.2, -0.11, -0.58, 0, dark));
      P.torso.push(box(0.48, 0.62, 0.3, 0, -0.0, 0));
      // his owner's band (D134): a vertical loop round the torso (front, over the top, down the back, under), off to
      // his right as far as the name tag is to his left, in the shirt colour of whoever took him off the truck
      this.bandMat = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true });
      this.band = box(0.075, 0.632, 0.312, 0.12, 0, 0, this.bandMat); this.band.visible = false;
      P.arms.push(box(0.12, 0.56, 0.14, 0.31, 0.02, 0, dark), box(0.12, 0.56, 0.14, -0.31, 0.02, 0, dark));
      P.head.push(box(0.1, 0.1, 0.1, 0, 0.35, 0, dark));
      // the power button (D118): a red one on top of his right shoulder (+x: he faces -z), in a dark collar
      const btn = box(0.11, 0.025, 0.11, CFG.GOE_BUTTON[0], 0.3125 + 0.0125, 0, dark);
      P.torso.push(btn);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.03, 12), new THREE.MeshLambertMaterial({ color: 0xd61f1f }));
      cap.position.y = 0.025; btn.add(cap);
      head = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.26, 0.26), new THREE.MeshLambertMaterial({ color: 0xa4a7aa, flatShading: true }));
      head.position.y = HEAD_Y - 0.03;
    } else {
      // a lathed tube in two parts (feet at -0.86, shoulders at 0.36): the shirt hangs a hair over the jeans' waist
      if (!shirtGeo) { shirtGeo = bodyPart(WAIST - 0.02, true, BODY_R + 0.003, 8, PLAID_TILE); pantsGeo = bodyPart(WAIST, false, BODY_R, 1, 0); }
      const shirtCv = this.shirtCv = document.createElement('canvas'); shirtCv.width = shirtCv.height = 128;
      const shirtTex = this.shirtTex = new THREE.CanvasTexture(shirtCv);
      shirtTex.colorSpace = THREE.SRGBColorSpace; shirtTex.wrapS = shirtTex.wrapT = THREE.RepeatWrapping; shirtTex.anisotropy = 4;
      const pantsCv = this.pantsCv = document.createElement('canvas'); pantsCv.width = 512; pantsCv.height = 128;
      const pantsTex = this.pantsTex = new THREE.CanvasTexture(pantsCv); pantsTex.colorSpace = THREE.SRGBColorSpace; pantsTex.anisotropy = 4;
      body = new THREE.Group();
      const top = new THREE.Mesh(shirtGeo, new THREE.MeshLambertMaterial({ map: shirtTex, flatShading: true }));
      const legs = new THREE.Mesh(pantsGeo, new THREE.MeshLambertMaterial({ map: pantsTex, flatShading: true }));
      top.castShadow = legs.castShadow = true;
      body.add(top, legs);
      const btnMat = new THREE.MeshLambertMaterial({ color: 0xece4d2 }), btnGeo = new THREE.SphereGeometry(0.011, 6, 4);
      for (const y of [-0.24, -0.12, 0.0]) { const b = new THREE.Mesh(btnGeo, btnMat); b.position.set(0, y, -BODY_R + 0.004); body.add(b); }   // down the front
      head = new THREE.Mesh(new THREE.SphereGeometry(HEAD_R, 12, 9), new THREE.MeshLambertMaterial({ color: 0xe9c29a, flatShading: true }));
      head.position.y = HEAD_Y;
    }
    const helmetMat = new THREE.MeshLambertMaterial({ color: 0xf4f4f4, flatShading: true });
    const helmet = this.helmet = new THREE.Mesh(helmetGeo || (helmetGeo = new THREE.SphereGeometry(HELMET_R, 10, 5, 0, 2 * Math.PI, 0, HELMET_PHI)), helmetMat);
    helmet.position.y = HELMET_Y;
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.235, 0.235, 0.012, 12), helmetMat);
    brim.position.y = HELMET_Y + HELMET_R * Math.cos(HELMET_PHI) + 0.004;
    body.castShadow = head.castShadow = helmet.castShadow = true;
    this.lampMat = new THREE.MeshBasicMaterial({ color: 0x555555 });
    const lampBox = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.06, 0.05), this.lampMat);
    lampBox.position.set(0, HEAD_Y + 0.13, -0.175); this.lampBox = lampBox;
    // the head's parts keep their coordinates in the body's frame: headG sits at the origin when the neck is straight
    const neck = this.neck = new THREE.Group(), headG = this.head = new THREE.Group();
    neck.position.y = NECK_Y; headG.position.y = -NECK_Y; neck.add(headG);
    group.add(body, neck); headG.add(head, helmet, brim, lampBox);
    // eyes: one drawing of the viewer's-left eye; the other eye shows it mirrored (its UVs flipped)
    const eyeCv = this.eyeCv = document.createElement('canvas'); eyeCv.width = eyeCv.height = 64;
    const eyeTex = this.eyeTex = new THREE.CanvasTexture(eyeCv); eyeTex.colorSpace = THREE.SRGBColorSpace;
    const eyeMat = new THREE.MeshLambertMaterial({ map: eyeTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    const eyeGeo = new THREE.PlaneGeometry(0.085, 0.085), eyeGeoM = eyeGeo.clone(), uv = eyeGeoM.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
    if (bot) {                                      // square, yellow, lit from inside; dark gray while he is switched off (setPower)
      const m = this.botEyes = new THREE.MeshBasicMaterial({ color: 0xffd21a });
      for (const x of [0.06, -0.06]) {
        const eye = new THREE.Mesh(new THREE.PlaneGeometry(0.06, 0.06), m);
        eye.position.set(x, HEAD_Y - 0.01, -0.133); eye.rotation.y = Math.PI;
        headG.add(eye);
      }
    }
    for (const side of bot ? [] : [1, -1]) {                   // +x is the viewer's left when the player faces you (-z is their front)
      const az = 0.36 * side, el = 0.1, d = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
      const eye = new THREE.Mesh(side > 0 ? eyeGeo : eyeGeoM, eyeMat);
      eye.position.set(0, HEAD_Y, 0).addScaledVector(d, HEAD_R + 0.004);
      eye.lookAt(_v.set(0, HEAD_Y, 0).addScaledVector(d, 2));   // the group is still at the origin here
      headG.add(eye);
    }
    // name tag on the chest (a strip of the torso's own tube) and the name across the back of the helmet
    const tagCv = this.tagCv = document.createElement('canvas'); tagCv.width = 256; tagCv.height = 80;
    const tagTex = this.tagTex = new THREE.CanvasTexture(tagCv); tagTex.colorSpace = THREE.SRGBColorSpace; tagTex.anisotropy = 4;
    // over the left breast pocket: upper chest, off to the wearer's left (-x; they face -z)
    const tagW = 0.15, tagAt = Math.PI + 0.5, tagMat = new THREE.MeshLambertMaterial({ map: tagTex, polygonOffset: true, polygonOffsetFactor: -2 });
    const tag = bot ? new THREE.Mesh(new THREE.PlaneGeometry(tagW, 0.047), tagMat)
      : new THREE.Mesh(new THREE.CylinderGeometry(0.263, 0.263, 0.047, 4, 1, true, tagAt - tagW / 0.263 / 2, tagW / 0.263), tagMat);
    tag.position.y = 0.02 + 1.25 * 0.047;            // raised 1.25 tag heights (owner)
    if (bot) { tag.position.set(-0.12, 0.16, -0.152); tag.rotation.y = Math.PI; }   // flat on the box chest, the wearer's left
    const backCv = this.backCv = document.createElement('canvas'); backCv.width = 256; backCv.height = 64;
    const backTex = this.backTex = new THREE.CanvasTexture(backCv); backTex.colorSpace = THREE.SRGBColorSpace; backTex.anisotropy = 4;
    const back = new THREE.Mesh(new THREE.SphereGeometry(0.207, 10, 3, Math.PI / 2 - 0.75, 1.5, 0.72, 0.5),
      new THREE.MeshLambertMaterial({ map: backTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    back.position.y = HELMET_Y;
    group.add(tag); headG.add(back);
    this.tag = tag; this.tagAt = bot ? Math.PI : tagAt;   // the stage (stage.js) zooms in on it
    if (bot) { this.botParts.torso.push(tag, this.band); this.botParts.head.push(neck); }
    this.stickers = new THREE.Group(); headG.add(this.stickers);
    if (!bot) { this.remote = remoteMesh(this.shirtTex); group.add(this.remote); }   // the camera drone's remote (setRemote)
    if (!bot) { this.phone = phoneMesh(this.shirtTex); group.add(this.phone); }      // a phone, for typing in the chat (setPhone)
    this.eyeState = ''; this.blinkT = 1 + Math.random() * CFG.BLINK_GAP; this.lookKey = ''; this.stKey = '';
  }

  /** Flying the camera drone: arms out, the remote in both hands in front of the chest, its screen lit. */
  setRemote(on) { if (this.remote) this.remote.visible = !!on; }

  /** Typing in the chat box (D172): a phone held upright in both hands at the chest, both thumbs tapping (t: seconds). */
  setPhone(on, t = 0) {
    const ph = this.phone; if (!ph) return;
    ph.visible = !!on;
    if (!on) return;
    const [l, r] = ph.userData.thumbs;
    l.position.z = 0.012 + 0.006 * Math.max(0, Math.sin(t * 13));
    r.position.z = 0.012 + 0.006 * Math.max(0, Math.sin(t * 13 + 2.4));
  }

  /** Nod the head to look up (+) or down (-) by pitch rad, kept within CFG.HEAD_PITCH so it stays on the shoulders. */
  setPitch(pitch) {
    const m = CFG.HEAD_PITCH;
    this.neck.rotation.x = Math.max(-m, Math.min(m, pitch || 0));
  }

  /** Outfit colours (shirt c; wear: [plaid stripe, pants], -1 for the default) and name, redrawn only when they change. */
  setLook(name, c, wear) {
    const stripe = wear && wear[0] >= 0 ? wear[0] : PLAID_DEFAULT, pants = wear && wear[1] >= 0 ? wear[1] : PANTS_DEFAULT;
    const key = name + '|' + c + '|' + stripe + '|' + pants;
    if (key === this.lookKey) return false;
    this.lookKey = key;
    this.shirt.color.setHex(c);
    if (this.shirtCv) { drawPlaid(this.shirtCv, c, stripe); this.shirtTex.needsUpdate = true; drawJeans(this.pantsCv, pants); this.pantsTex.needsUpdate = true; }
    const fit = (g, text, max, wMax) => { let f = max; do { g.font = `700 ${f}px system-ui, sans-serif`; f -= 2; } while (f > 10 && g.measureText(text).width > wMax); };
    let g = this.tagCv.getContext('2d');
    g.fillStyle = '#f7f7f2'; g.fillRect(0, 0, 256, 80);
    g.fillStyle = '#c33'; g.fillRect(0, 0, 256, 14);                    // "HELLO my name is" stripe
    g.fillStyle = '#1b1b1b'; g.textAlign = 'center'; g.textBaseline = 'middle';
    fit(g, name, 44, 236); g.fillText(name, 128, 48);
    this.tagTex.needsUpdate = true;
    g = this.backCv.getContext('2d'); g.clearRect(0, 0, 256, 64);
    g.fillStyle = '#222'; g.textAlign = 'center'; g.textBaseline = 'middle';
    fit(g, name, 40, 240); g.fillText(name, 128, 34);
    this.backTex.needsUpdate = true;
    return true;
  }

  /** G.O.E.'s parts a chipper has taken (D175): hidden. (After setBand, which shows the band again.) */
  setGone(gone) {
    if (!this.botParts) return;
    for (const k in this.botParts) if (gone && gone.includes(k)) for (const m of this.botParts[k]) m.visible = false;
  }
  /** G.O.E. on or switched off: his eyes lit yellow or dark gray. */
  /** G.O.E.'s owner band: the owner's shirt colour, or none (-1: still on the truck, or nobody's). */
  setBand(c) { if (this.band) { this.band.visible = c >= 0; if (c >= 0) this.bandMat.color.setHex(c); } }
  /** ...and down (D152): switched on, his eyes flash red (t: seconds, for the flash), GOE_DOWN_FLASH times a second. */
  setPower(on, down = false, t = 0) {
    if (!this.botEyes) return;
    const lit = (t * CFG.GOE_DOWN_FLASH) % 1 < 0.5;
    this.botEyes.color.setHex(!on ? 0x3a3c3e : !down ? 0xffd21a : lit ? 0xff2a1a : 0x4a1210);
  }

  /** The eyes: 'open', 'blink', 'wince', 'worry' or 'x'. tick(dt) says whether a blink is due. */
  blinking(dt) {
    this.blinkT -= dt;
    if (this.blinkT < -0.13) this.blinkT = CFG.BLINK_GAP * (0.4 + 1.2 * Math.random());
    return this.blinkT < 0;
  }
  blinkNow() { this.blinkT = 0; }
  setEyes(st) {
    if (this.bot || st === this.eyeState) return;
    this.eyeState = st;
    const g = this.eyeCv.getContext('2d');
    g.clearRect(0, 0, 64, 64);
    g.strokeStyle = g.fillStyle = '#1a1410'; g.lineWidth = 7; g.lineCap = g.lineJoin = 'round';
    const line = (...xy) => { g.beginPath(); g.moveTo(xy[0], xy[1]); for (let i = 2; i < xy.length; i += 2) g.lineTo(xy[i], xy[i + 1]); g.stroke(); };
    if (st === 'x') { line(16, 18, 48, 50); line(48, 18, 16, 50); }
    else if (st === 'blink') { g.beginPath(); g.arc(32, 26, 16, 0.25 * Math.PI, 0.75 * Math.PI); g.stroke(); }
    else if (st === 'wince') line(18, 18, 46, 34, 18, 50);                // ">" squeezed shut toward the nose (the other eye mirrors it)
    else {
      const worry = st === 'worry', r = worry ? 9 : 11;
      g.beginPath(); g.ellipse(32, worry ? 38 : 34, r, r * 1.35, 0, 0, 2 * Math.PI); g.fill();
      g.fillStyle = '#fff'; g.beginPath(); g.arc(28, worry ? 32 : 28, 3.5, 0, 2 * Math.PI); g.fill();
      if (worry) { g.lineWidth = 5; line(12, 16, 50, 6); }                 // brow raised toward the nose
    }
    this.eyeTex.needsUpdate = true;
  }

  /** The stickers on the helmet: [[kind, tier, a, e, r], ...] (model/stickers.js), rebuilt only when they change. */
  setStickers(list) {
    const key = JSON.stringify(list || []);
    if (key === this.stKey) return;
    this.stKey = key;
    for (const m of this.stickers.children) m.geometry.dispose();
    this.stickers.clear();
    (list || []).forEach((s, i) => this.stickers.add(stickerMesh(s[0], s[1], s[2], s[3], s[4], i)));
  }
}

/**
 * The drone's remote held in both hands at the chest (body frame: the player faces -z), screen tipped up toward
 * the eyes, with two sleeved forearms reaching it from the sides of the torso. Hidden until setRemote.
 */
function remoteMesh(shirtTex) {
  const g = new THREE.Group(); g.visible = false;
  const dark = new THREE.MeshLambertMaterial({ color: 0x26282c, flatShading: true }), skin = new THREE.MeshLambertMaterial({ color: 0xe9c29a, flatShading: true });
  const r = new THREE.Group(); r.position.set(0, 0.02, -0.42); r.rotation.x = 0.66; g.add(r);
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.03, 0.1), dark); r.add(body);
  for (const x of [-0.085, 0.085]) {                                   // the grips, and a stick on top of each
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.04, 0.12), dark); grip.position.set(x, -0.005, 0.01); r.add(grip);
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.025, 5), dark); stick.position.set(x, 0.03, 0.02); r.add(stick);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), skin); hand.scale.set(1, 0.8, 1.2); hand.position.set(x * 1.12, -0.01, 0.03); r.add(hand);
  }
  // the screen on a hinge along the back edge, tipped up a little more toward the face; lit blue-white
  const scr = new THREE.Group(); scr.position.set(0, 0.015, -0.05); scr.rotation.x = 0.45; r.add(scr);
  const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.01, 0.1), dark); bezel.position.z = 0.05; scr.add(bezel);
  const cv = document.createElement('canvas'); cv.width = 64; cv.height = 40;
  const c = cv.getContext('2d'), gr = c.createLinearGradient(0, 0, 0, 40);
  gr.addColorStop(0, '#9fd0ff'); gr.addColorStop(0.55, '#cfe8ff'); gr.addColorStop(0.56, '#5f9a4c'); gr.addColorStop(1, '#3f6e34');   // sky over grass: a picture from the drone
  c.fillStyle = gr; c.fillRect(0, 0, 64, 40);
  c.strokeStyle = 'rgba(255,255,255,.8)'; c.lineWidth = 1; c.strokeRect(27, 15, 10, 10);              // its framing marks
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.13, 0.082), new THREE.MeshBasicMaterial({ map: tex }));
  glass.rotation.x = -Math.PI / 2; glass.position.set(0, 0.0055, 0.05); scr.add(glass);
  const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.09, 4), dark); ant.position.set(0.09, 0.05, -0.04); ant.rotation.x = -0.5; r.add(ant);
  // the forearms: from the sides of the torso to the grips, in the shirt
  r.updateMatrix();
  const sleeve = new THREE.MeshLambertMaterial({ map: shirtTex, flatShading: true });
  for (const sx of [-1, 1]) {
    const a = new THREE.Vector3(sx * 0.24, 0.12, -0.12), b = new THREE.Vector3(sx * 0.095, -0.01, 0.03).applyMatrix4(r.matrix);
    const L = a.distanceTo(b), arm = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, L, 8), sleeve);
    arm.position.copy(a).add(b).multiplyScalar(0.5);
    arm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    arm.castShadow = true; g.add(arm);
  }
  g.traverse((o) => { if (o.isMesh && o !== glass) o.castShadow = true; });
  return g;
}

/**
 * A phone in portrait held in both hands in front of the chest (body frame: the player faces -z), its lit screen
 * tipped up toward the eyes, a hand round each side of its lower half with the thumbs over the screen, and two
 * sleeved forearms reaching it from the sides of the torso. Hidden until setPhone.
 */
function phoneMesh(shirtTex) {
  const g = new THREE.Group(); g.visible = false;
  const dark = new THREE.MeshLambertMaterial({ color: 0x1c1e22, flatShading: true }), skin = new THREE.MeshLambertMaterial({ color: 0xe9c29a, flatShading: true });
  // the phone's own frame: x across, y along its length (top away from the player), +z out of the screen
  const ph = new THREE.Group(); ph.position.set(0, -0.03, -0.38); ph.rotation.x = -1.15; g.add(ph);
  ph.add(new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.15, 0.01), dark));
  const cv = document.createElement('canvas'); cv.width = 32; cv.height = 64;
  const c = cv.getContext('2d');
  c.fillStyle = '#eef2f6'; c.fillRect(0, 0, 32, 64);
  const bubble = (x, y, w, col) => { c.fillStyle = col; c.beginPath(); c.roundRect ? c.roundRect(x, y, w, 7, 3) : c.rect(x, y, w, 7); c.fill(); };
  bubble(3, 5, 18, '#c9d0d8'); bubble(11, 15, 18, '#5aa9f0'); bubble(3, 25, 14, '#c9d0d8'); bubble(9, 35, 20, '#5aa9f0');   // a conversation
  c.fillStyle = '#ffffff'; c.fillRect(2, 49, 28, 13); c.strokeStyle = '#9aa4ae'; c.lineWidth = 1; c.strokeRect(2.5, 49.5, 27, 12);   // the keyboard's box
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.066, 0.135), new THREE.MeshBasicMaterial({ map: tex }));
  glass.position.z = 0.0052; ph.add(glass);
  const thumbs = [];
  for (const sx of [-1, 1]) {
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.036, 8, 6), skin); hand.scale.set(0.8, 1.25, 1); hand.position.set(sx * 0.046, -0.035, -0.006); ph.add(hand);
    const th = new THREE.Mesh(new THREE.SphereGeometry(0.012, 6, 4), skin); th.scale.set(1, 1.7, 0.8); th.position.set(sx * 0.017, -0.03, 0.012); th.rotation.z = sx * 0.5; ph.add(th);
    thumbs.push(th);
  }
  g.userData.thumbs = thumbs;
  // the forearms: from the sides of the torso to the hands, in the shirt
  ph.updateMatrix();
  const sleeve = new THREE.MeshLambertMaterial({ map: shirtTex, flatShading: true });
  for (const sx of [-1, 1]) {
    const a = new THREE.Vector3(sx * 0.23, 0.08, -0.1), b = new THREE.Vector3(sx * 0.05, -0.045, -0.01).applyMatrix4(ph.matrix);
    const L = a.distanceTo(b), arm = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, L, 8), sleeve);
    arm.position.copy(a).add(b).multiplyScalar(0.5);
    arm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    g.add(arm);
  }
  g.traverse((o) => { if (o.isMesh && o !== glass) o.castShadow = true; });
  return g;
}

/**
 * Half the body tube, lathed round y (12 sides, flat shaded like the rest): the shirt from just below the waist
 * up over the shoulders to the top, or the pants from the waist down round the feet. UVs: u once round (0.5 is
 * the front, -z; 0.25 / 0.75 the sides), v along the profile by arc length, 0 at the bottom. repU / tile: the
 * shirt's plaid repeats repU times round and every `tile` m up; the pants' texture is one wrap, v 0..1.
 */
function bodyPart(waist, isTop, r, repU, tile) {
  const cap = isTop ? BODY_TOP - r : BODY_FEET + r, pts = [], CAP = 4;
  if (isTop) { pts.push(new THREE.Vector2(r, waist)); for (let k = 0; k <= CAP; k++) { const a = k / CAP * Math.PI / 2; pts.push(new THREE.Vector2(r * Math.cos(a), cap + r * Math.sin(a))); } }
  else { for (let k = CAP; k >= 0; k--) { const a = k / CAP * Math.PI / 2; pts.push(new THREE.Vector2(r * Math.cos(a), cap - r * Math.sin(a))); } pts.push(new THREE.Vector2(r, waist)); }
  pts[isTop ? pts.length - 1 : 0].x = 1e-4;            // the pole
  const SEG = 12, geo = new THREE.LatheGeometry(pts, SEG), uv = geo.attributes.uv;
  const arc = [0]; for (let j = 1; j < pts.length; j++) arc.push(arc[j - 1] + pts[j].distanceTo(pts[j - 1]));
  const L = arc[arc.length - 1];
  for (let i = 0; i <= SEG; i++) for (let j = 0; j < pts.length; j++) uv.setXY(i * pts.length + j, i / SEG * repU, tile ? arc[j] / tile : arc[j] / L);
  return geo;
}
const css = (c) => '#' + (c & 0xffffff).toString(16).padStart(6, '0');
/** c mixed toward m by f (0..1), as 0xRRGGBB. */
function mix(c, m, f) {
  let o = 0;
  for (const sh of [16, 8, 0]) o |= Math.round(((c >> sh) & 255) * (1 - f) + ((m >> sh) & 255) * f) << sh;
  return o;
}
/** One repeat of lumberjack plaid: the shirt colour crossed by wide bands of the stripe colour (darkest where they
 *  cross), thin light and dark lines through the squares, and a fine weave. */
function drawPlaid(cv, base, stripe) {
  const g = cv.getContext('2d'), S = cv.width, half = S / 2;
  g.globalAlpha = 1; g.fillStyle = css(base); g.fillRect(0, 0, S, S);
  g.fillStyle = css(stripe);
  g.globalAlpha = 0.62; g.fillRect(0, 0, S, half); g.fillRect(0, 0, half, S);         // the bands, overlapping in one square
  g.globalAlpha = 0.9; g.fillStyle = css(mix(base, 0xffffff, 0.45));                    // a light line through the plain square
  g.fillRect(half + S / 4 - 2, 0, 4, S); g.fillRect(0, half + S / 4 - 2, S, 4);
  g.globalAlpha = 0.55; g.fillStyle = css(mix(stripe, 0x000000, 0.4));                  // thin dark pairs inside the bands
  for (const o of [S / 4 - 9, S / 4 + 7]) { g.fillRect(o, 0, 2, S); g.fillRect(0, o, S, 2); }
  g.globalAlpha = 0.07; g.fillStyle = '#000';                                           // the weave: a fine twill
  for (let k = -S; k < S; k += 4) { g.beginPath(); g.moveTo(k, S); g.lineTo(k + S, 0); g.lineTo(k + S + 1.5, 0); g.lineTo(k + 1.5, S); g.fill(); }
  g.globalAlpha = 1;
}
/** Work jeans, one wrap round the legs (u 0.5 the front): twill, a darker seam between the legs, orange stitching
 *  down the outside seams, back pockets, the fly, and a dark belt with a buckle at the waist (the top). */
function drawJeans(cv, c) {
  const g = cv.getContext('2d'), W = cv.width, H = cv.height, dark = css(mix(c, 0x000000, 0.45)), stitch = '#d99a3c';
  g.globalAlpha = 1; g.fillStyle = css(c); g.fillRect(0, 0, W, H);
  g.globalAlpha = 0.12; g.fillStyle = '#fff';                                         // denim twill
  for (let k = -H; k < W; k += 5) { g.beginPath(); g.moveTo(k, H); g.lineTo(k + H, 0); g.lineTo(k + H + 1.5, 0); g.lineTo(k + 1.5, H); g.fill(); }
  g.globalAlpha = 0.18; g.fillStyle = '#000';
  for (let y = 0; y < H; y += 3) g.fillRect(0, y, W, 1);
  g.globalAlpha = 1;
  const crotch = H * 0.42;                                                            // where the legs part, front and back
  g.fillStyle = dark;
  for (const u of [0, 0.5, 1]) g.fillRect(u * W - 3, crotch, 6, H - crotch);
  g.strokeStyle = stitch; g.lineWidth = 1.5; g.setLineDash([4, 3]);
  const vline = (x, y0, y1) => { g.beginPath(); g.moveTo(x, y0); g.lineTo(x, y1); g.stroke(); };
  for (const u of [0.25, 0.75]) { g.fillStyle = dark; g.fillRect(u * W - 1, 0, 2, H); vline(u * W - 4, 0, H); vline(u * W + 4, 0, H); }   // outside seams
  for (const u of [0, 0.5, 1]) { vline(u * W - 6, crotch, H); vline(u * W + 6, crotch, H); }
  for (const u of [0.07, 0.93]) g.strokeRect(u * W - 18, 22, 36, 34);                // back pockets
  g.beginPath(); g.moveTo(W / 2 + 12, 16); g.lineTo(W / 2 + 12, crotch - 8); g.quadraticCurveTo(W / 2 + 12, crotch, W / 2, crotch); g.stroke();   // the fly
  g.setLineDash([]);
  g.fillStyle = '#3a2a1c'; g.fillRect(0, 0, W, 14);                                    // the belt
  g.fillStyle = '#c9b27a'; g.fillRect(W / 2 - 11, 1, 22, 12); g.fillStyle = '#3a2a1c'; g.fillRect(W / 2 - 7, 4, 14, 6);
}

/** Unit direction from the helmet's centre for azimuth a, elevation e (helmet-local; a = 0 is the front, -z). */
export function stickerDir(a, e) { return new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)); }
/** The sticker's upright at d before its roll: toward the top of the helmet (at the very top, toward the front). */
export function northAt(d) {
  const n = new THREE.Vector3(0, 1, 0).addScaledVector(d, -d.y);
  return n.lengthSq() < 1e-6 ? new THREE.Vector3(0, 0, -1) : n.normalize();
}
/** The roll that turns northAt(d) to the tangent direction nearest `up`. */
export function rollFor(d, up) {
  const n = northAt(d), e = new THREE.Vector3().crossVectors(n, d);
  return Math.atan2(up.dot(e), up.dot(n));
}

/**
 * A sticker's mesh, helmet-local (in the avatar group): a patch of STICKER_SIZE pressed onto the faceted
 * helmet (each point found by a ray toward the helmet's centre), lifted a hair, the i-th a little higher so
 * later stickers lie over earlier ones. shadow: its black silhouette, for the dialog's preview.
 */
export function stickerMesh(k, t, a, e, r, i = 0, shadow = false) {
  const geo = stickerGeometry(a, e, r, shadow ? 0.006 : 0.0012 + Math.min(i, 40) * 0.0001);
  const mat = new THREE.MeshLambertMaterial({ map: stickerTexture(k, t, shadow), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  if (shadow) mat.opacity = 0.45;
  const m = new THREE.Mesh(geo, mat);
  m.renderOrder = shadow ? 100 : 2 + i;
  return m;
}

const N = 8;
export function stickerGeometry(a, e, r, lift) {
  if (!probe) { probe = new THREE.Mesh(helmetGeo || (helmetGeo = new THREE.SphereGeometry(HELMET_R, 10, 5, 0, 2 * Math.PI, 0, HELMET_PHI)), new THREE.MeshBasicMaterial()); probe.updateMatrixWorld(); }
  const d = stickerDir(a, e), n = northAt(d), east = new THREE.Vector3().crossVectors(n, d);
  const up = n.clone().multiplyScalar(Math.cos(r)).addScaledVector(east, Math.sin(r));
  const right = new THREE.Vector3().crossVectors(up, d);
  const S = CFG.STICKER_SIZE, pos = [], uvs = [], idx = [];
  const p = new THREE.Vector3(), dir = new THREE.Vector3(), o = new THREE.Vector3();
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const u = i / N, v = j / N;
    p.copy(d).multiplyScalar(HELMET_R).addScaledVector(right, (u - 0.5) * S).addScaledVector(up, (v - 0.5) * S);
    dir.copy(p).normalize();
    o.copy(dir).multiplyScalar(0.5);
    ray.set(o, dir.clone().negate());
    const hit = ray.intersectObject(probe, false)[0];
    const q = hit ? hit.point : dir.clone().multiplyScalar(HELMET_R);   // off the bottom edge: on the helmet's sphere (over the brim)
    q.addScaledVector(dir, lift);
    pos.push(q.x, q.y + HELMET_Y, q.z); uvs.push(u, v);
  }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const k = j * (N + 1) + i;
    idx.push(k, k + 1, k + N + 2, k, k + N + 2, k + N + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
