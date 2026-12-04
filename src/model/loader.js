// The grapple loader and the log truck: their shapes (shared by the sim's colliders and the view's meshes).
// Plain data, part of the world model.
//
// The loader is a small skid steer the driver stands on the back of. Its own frame: +x forward (the arms and claw),
// +y up, z across (+z to the driver's right). The body origin sits BODY_Y above the ground at rest. It has four
// wheels that do not steer: each side is driven on its own, and it turns by driving one side faster (skidding).
// Two short arms hinged on towers at the back reach forward past the front wheels; on their ends is an over-and-
// under claw, kept level: a fork underneath, and a clamp that closes down on the wood from above (sim/loader.js).
// The arms and the claw are drawn only: they have no colliders.
//
// The log truck is parked in the street in front of the job's lot. It does not move (a fixed body). Its own
// frame: +x toward the cab, +y up, z across; the origin is on the ground under the middle. Loose wood that comes
// to rest in its bed is taken away (a 'haul' event): it never fills up.
//
// world.loader = null, or {p:[3], q:[4] where the loader was parked, truck: {p, q}, kg: wood hauled away this job,
//                n: loads}. Parked fresh ('loader' event) with every new tree (not in the engine tests).

export const LOADER_BODY_ID = 59800;       // the loader's body in transform snapshots
// The G.O.E.s printed on the truck (D167; racked, D134): the one in slot i is player id GOE_ID0 - i (people are
// 1, 2, 3...). A slot is free while that player does not exist, so the printer needs no state in the model.
// CFG.GOE_MAX of them at once, never more than GOE_SLOTS.
export const GOE_ID0 = 99;
export const GOE_SLOTS = 16;
export const GOE_NAME = 'G.O.E.';
export const GOE_COLOR = 0x8a8d90;         // gray
// G.O.E.'s parts as a chipper takes them, one at a time as each reaches the drum (D175): k (the view hides it), y
// (the body-local height of its middle: his middle at 0, his feet at -0.86), f (its share of his chips). His hard
// hat is not chipped: it comes out of the chute with his head.
export const GOE_PARTS = [{ k: 'legs', y: -0.58, f: 0.3 }, { k: 'torso', y: -0.12, f: 0.4 }, { k: 'arms', y: 0.14, f: 0.15 }, { k: 'head', y: 0.5, f: 0.15 }];

export const LOADER = {
  BODY_Y: 0.7,
  CHASSIS: { c: [0, 0, 0], h: [1.0, 0.35, 0.6] },
  // the counterweight over the back axle: most of the mass
  WEIGHT: { c: [-0.72, 0.17, 0], h: [0.3, 0.22, 0.62] },   // (stands proud of the chassis: no faces shared)
  // the platform the driver stands on, behind the chassis, and the control post in front of them
  PLATFORM: { c: [-1.3, -0.33, 0], h: [0.3, 0.04, 0.5] },
  POST: { c: [-0.95, 0.45, 0.0], h: [0.05, 0.1, 0.25] },
  STAND: [-1.3, 0.59, 0],                  // the driver's body centre (feet on the platform)
  WHEELS: [[0.72, -0.3, 0.8], [0.72, -0.3, -0.8], [-0.72, -0.3, 0.8], [-0.72, -0.3, -0.8]],
  WHEEL_R: 0.4, WHEEL_W: 0.3,
  // the arms: hinged at PIVOT (on towers at the back), ARM_L long, one each side at ARM_Z; angle from level, up
  // positive. Down, the claw's fork is on the ground; up, the claw is overhead, above a truck's side.
  PIVOT: [-0.7, 0.85, 0], ARM_L: 2.1, ARM_Z: 0.72,
  ARM_MIN: -0.45, ARM_MAX: 0.62,
  // the claw, in its own frame: origin at the arms' ends, axes the loader's (it is kept level). A plate on the
  // arms, a fork of tines underneath (the under), and a clamp hinged on top of the plate that closes down (the over)
  PLATE: { c: [0.0, -0.22, 0], h: [0.04, 0.32, 0.62] },
  TINES: [-0.45, -0.15, 0.15, 0.45],       // z of each tine of the fork
  FORK: { c: [0.42, -0.55, 0], h: [0.4, 0.03, 0.05] },
  CLAMP_HINGE: [0.05, 0.1, 0], CLAMP_Z: 0.42, CLAMP_L: 0.6,
  JAW: [0.38, -0.33, 0],                   // the middle of the jaws: what it holds is held with its middle here
  JAW_W: 0.6,                              // the jaws reach this far either side of the middle (z)
  JAW_R: 0.65,                             // the thickest wood the claw closes on (radius, m): a trunk round
  // The roll cage (D160, as the chipper's, D91): a dome of steel bars over the whole loader. Its collider is the solid
  // hull of the dome. Every way round, its outline is a gentle spiral about the centre of mass (o: its loader-local
  // [x, y]; z = 0): RF (forward), RB (back) or RZ (across) from it at its feet (a squared oval round, so it also
  // clears the wheels at the corners), TF off straight up, and farther by e^(K * angle) toward the top. The weight
  // is then always a few cm outboard of where it touches the ground, toward the wheels: rolled onto its side, roof,
  // nose or back it rolls on until it is back on its wheels. Its feet stand out past the wheels, so it hands the
  // loader back to them while the weight is still inside them (on the wheels alone it would go on over past 68° to
  // the side, 73° onto its nose, 50° onto its back). Keep o matched to the mass shares in sim/loader.js build.
  CAGE_BAR: 0.035,                         // m, radius of the roll cage's tubes (cageBars)
  CAGE: { o: [-0.34, 0.02], RF: 1.6, RB: 1.43, RZ: 1.4, TF: 104, K: 0.05, STEP: 4, AROUND: 24 },
};

/** The roll cage's dome, loader-local: the point at angle `ang` (rad) off straight up, `phi` round from +x. */
export function cageAt(ang, phi) {
  const C = LOADER.CAGE, tf = C.TF * Math.PI / 180, c = Math.cos(phi), s = Math.sin(phi);
  const r = (Math.abs(c / (c > 0 ? C.RF : C.RB)) ** 4 + Math.abs(s / C.RZ) ** 4) ** -0.25 * Math.exp(C.K * (tf - ang));
  return [C.o[0] + r * Math.sin(ang) * c, C.o[1] + r * Math.cos(ang), r * Math.sin(ang) * s];
}
/** The points whose hull is the roll cage's collider. */
export function cagePoints() {
  const C = LOADER.CAGE, tf = C.TF * Math.PI / 180, n = Math.round(C.TF / C.STEP), out = [cageAt(0, 0)];
  for (let i = 1; i <= n; i++) for (let j = 0; j < C.AROUND; j++) out.push(cageAt(tf * i / n, j * 2 * Math.PI / C.AROUND));
  return out;
}

/** The roll cage's steel as drawn, loader-local (D165): polylines [[x, y, z], ...] with `closed` set on the ring
 *  round its feet. A hoop across and four corner bars (clear of the driver and the arms), all down from the one top
 *  point so they meet there, and the ring joining their feet. Bar radius LOADER.CAGE_BAR. The view draws these; a drone
 *  touches these and not the solid hull (sim/loader.js frameHit), so it can fly through the gaps between them. */
export function cageBars() {
  const tf = LOADER.CAGE.TF * Math.PI / 180, N = 16;
  const bar = (phi) => { const pts = []; for (let i = 0; i <= N; i++) pts.push(cageAt(tf * i / N, phi)); return pts; };
  const hoop = (phi) => [...bar(phi + Math.PI).reverse(), ...bar(phi).slice(1)];
  const out = [hoop(Math.PI / 2)];
  for (const phi of [Math.PI / 4, 3 * Math.PI / 4, 5 * Math.PI / 4, 7 * Math.PI / 4]) out.push(bar(phi));
  const ring = []; for (let k = 0; k < 48; k++) ring.push(cageAt(tf, k * Math.PI / 24));
  ring.closed = true; out.push(ring);
  return out;
}

/** The arms' ends (the claw's origin) in loader-local coordinates for arm angle a (rad). */
export function armTip(a) {
  const P = LOADER.PIVOT, L = LOADER.ARM_L;
  return [P[0] + L * Math.cos(a), P[1] + L * Math.sin(a), 0];
}
/** The middle of the jaws in loader-local coordinates for arm angle a. */
export function jawAt(a) {
  const t = armTip(a), J = LOADER.JAW;
  return [t[0] + J[0], t[1] + J[1], t[2] + J[2]];
}

export const TRUCK = {
  // a flatbed dump truck: cab at +x, an open steel bed behind it, and between them the G.O.E. printer. Boxes in the truck's frame.
  FRAME: { c: [0, 0.72, 0], h: [4.15, 0.34, 0.62] },
  CAB: { c: [3.35, 1.65, 0], h: [0.8, 0.95, 1.2] },
  HOOD: { c: [4.2, 1.15, 0], h: [0.25, 0.45, 1.1] },
  FLOOR: { c: [-1.75, 1.18, 0], h: [2.4, 0.08, 1.25] },
  SIDE: { c: [-1.75, 1.6, 1.2], h: [2.4, 0.34, 0.05] },  // (and mirrored to -z)
  HEADBOARD: { c: [0.6, 1.75, 0], h: [0.05, 0.5, 1.25] },
  // the tailgate is down: hinged at the back edge of the floor and hanging below it, so the wood in the bed shows from behind
  TAILGATE: { c: [-4.2, 0.86, 0], h: [0.04, 0.32, 1.25] },
  WHEELS: [[3.3, 0.5, 1.05], [3.3, 0.5, -1.05], [-1.9, 0.5, 1.05], [-1.9, 0.5, -1.05], [-3.1, 0.5, 1.05], [-3.1, 0.5, -1.05]],
  WHEEL_R: 0.5,
  // inside the bed: wood whose centre of mass rests in here is hauled away
  BED: { lo: [-4.05, 1.2, -1.15], hi: [0.55, 4.5, 1.15] },
  HW: 1.3,                                 // half its width, for parking it
  HL: 4.5,                                 // half its length
  // The bay between the headboard and the cab (D167, laid out again in D170). +z is the passenger side (the cab's
  // right). A dividing wall runs down the middle of the bay.
  // Passenger side: the G.O.E. printer. A build plate on the deck, hinged along its outer edge (a kinematic body:
  // it tips up to PRINT_TIP to put a finished G.O.E. off the side of the truck), a robot arm on a pedestal at the
  // cab end with the red print button on the pedestal's outer face, its arm folded low over the deck by the wall
  // when it is not printing. Driver's side: a pedestal stool facing a control panel at the cab end (the panel does
  // nothing yet; owner, 2026-12-02).
  DECK_P: { c: [1.6, 1.1, 0.6], h: [0.93, 0.04, 0.6] },    // the deck, passenger half
  DECK_D: { c: [1.6, 1.1, -0.6], h: [0.93, 0.04, 0.6] },   // ...and driver's half
  WALL: { c: [1.6, 1.74, 0], h: [0.93, 0.6, 0.03] },
  PRINT_PLATE: { c: [1.2, 1.16, 0.77], h: [0.42, 0.02, 0.38] },
  PRINT_HINGE: [1.18, 1.15],               // [y, z] of the plate's hinge along its outer edge (its axis along x)
  PRINT_TIP: Math.PI / 2,                  // how far it tips
  PRINT_BASE: { c: [2.25, 1.26, 0.7], h: [0.2, 0.12, 0.2] },
  PRINT_AT: [1.2, 2.06, 0.77],             // a printed G.O.E.'s body centre (the plate's top, 1.18, plus half his height)
  PRINT_SHOULDER: [2.25, 1.45, 0.7],       // the arm's shoulder joint, on top of the pedestal (it turns about y here)
  PRINT_ARM: [1.15, 1.1],                  // upper arm and forearm lengths
  PRINT_HEAD: 0.16,                        // the print head hangs this far below the wrist
  // folded: [turret yaw (as atan2(-dz, dx)), upper arm up from level, forearm from the upper arm]: the upper arm
  // lies along the wall toward the headboard, the forearm folded back on top of it
  PRINT_FOLD: [Math.atan2(0.58, -0.95), 0.02, Math.PI - 0.2],
  STOOL: { c: [1.3, 1.42, -0.6], r: 0.05, seat: 0.2, top: 1.72 },   // post (c, r up from the deck), seat (radius, its top)
  PANEL: { c: [2.3, 1.62, -0.6], h: [0.14, 0.48, 0.4] },
  SEAT_AT: [1.3, 2.05, -0.6],              // a seated player's body centre
  // Four radio boxes on the wall's printer face, high up, clear of the folded arm (D180). Each G.O.E. made gets the
  // first one free: its status light comes on and its screen shows his owner's colour. {interact} on one, from the
  // deck or the ground beside the truck, makes his owner whoever pressed. x of each box's middle; y; half sizes.
  RADIO: { x: [0.95, 1.35, 1.75, 2.15], y: 2.0, h: [0.09, 0.11, 0.05], ANT: 0.32 },
  // The fire hoses' drawer (D202): wide and shallow, under the driver's side of the bed, between the rear wheels and
  // the cab end of the bed, its front flush with the bed's side. {interact} at its front takes a hose or puts one back.
  DRAWER: { c: [-0.35, 0.84, -0.93], h: [0.85, 0.24, 0.32] },
};
/** The middle of the hose drawer's front (truck frame). */
export const DRAWER_FRONT = [TRUCK.DRAWER.c[0], TRUCK.DRAWER.c[1], TRUCK.DRAWER.c[2] - TRUCK.DRAWER.h[2]];

/** Radio box k on the wall (D180): {c, h} in the truck's frame. */
export function radioBox(k) {
  const R = TRUCK.RADIO, W = TRUCK.WALL;
  return { c: [R.x[k], R.y, W.c[2] + W.h[2] + R.h[2]], h: R.h };
}

/** The print plate tipped up by angle a about its hinge: its centre (truck frame) and its rotation about x. */
export function platePose(a) {
  const P = TRUCK.PRINT_PLATE, [hy, hz] = TRUCK.PRINT_HINGE, dy = P.c[1] - hy, dz = P.c[2] - hz, c = Math.cos(a), sn = Math.sin(a);
  return { c: [P.c[0], hy + dy * c - dz * sn, hz + dy * sn + dz * c], q: [Math.sin(a / 2), 0, 0, Math.cos(a / 2)] };
}
/** How far the plate is tipped t s into a print that ejects at T: up over [T - 1, T - 0.2], down over [T, T + 0.8]. */
export function plateAngle(t, T) {
  const k = t < T - 1 ? 0 : t < T - 0.2 ? (t - (T - 1)) / 0.8 : t < T ? 1 : t < T + 0.8 ? 1 - (t - T) / 0.8 : 0;
  return TRUCK.PRINT_TIP * k * k * (3 - 2 * k);
}
/** When in a print (s) the G.O.E. becomes real, standing on the plate (the arm has finished with him). */
export const printMade = (T) => T - 1.6;

/** A frame-local point to world, given position p:[3] and quaternion q:[4] (as chipToWorld). */
export function frameToWorld(p, q, l) {
  const [x, y, z, w] = q, [vx, vy, vz] = l;
  const tx = 2 * (y * vz - z * vy), ty = 2 * (z * vx - x * vz), tz = 2 * (x * vy - y * vx);
  return [p[0] + vx + w * tx + (y * tz - z * ty), p[1] + vy + w * ty + (z * tx - x * tz), p[2] + vz + w * tz + (x * ty - y * tx)];
}
/** A world point into the frame at p, q. */
export function worldToFrame(p, q, wp) {
  return frameToWorld([0, 0, 0], [-q[0], -q[1], -q[2], q[3]], [wp[0] - p[0], wp[1] - p[1], wp[2] - p[2]]);
}
/** Is truck-local point l inside the bed? */
export function inBed(l) {
  const B = TRUCK.BED;
  return l[0] > B.lo[0] && l[0] < B.hi[0] && l[1] > B.lo[1] && l[1] < B.hi[1] && l[2] > B.lo[2] && l[2] < B.hi[2];
}
