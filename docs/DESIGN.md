# Arborism — Design

Co-op tree-service game. Browser, GitHub Pages, peer-to-peer, host-simulated
physics. This document is the contract for everyone who works on the code
after the foundation. Where it says "must", later work should not redesign it
without recording why in `docs/DECISIONS.md`.

Section 9 is the build plan. Read sections 1–3 before touching anything.

---

## 1. Architecture

### 1.1 Three layers, one direction of data flow

```
            input (local)            input (remote, over net)
                 \                        /
                  v                      v
   +------------------------------------------------+
   |  SIM  (host only)            src/sim/          |
   |  Rapier world, structure analysis, players,    |
   |  saw, rope. Decides everything.                |
   +-----------------+------------------------------+
                     | emits EVENTS (discrete, reliable)
                     | exposes TRANSFORMS + AUX (continuous)
                     v
   +------------------------------------------------+
   |  MODEL (everyone)            src/model/        |
   |  Pure data: segments, their fibre bundles,     |
   |  rope layout. Mutated ONLY by apply(event).    |
   +-----------------+------------------------------+
                     | change notifications
                     v
   +------------------------------------------------+
   |  VIEW (everyone)             src/view/         |
   |  Three.js meshes built from the model, posed   |
   |  from transforms. HUD. No game rules.          |
   +------------------------------------------------+
```

- **Model** (`src/model/`) is plain data plus deterministic mutation
  functions. It has no physics and no rendering. The host and every client
  hold an identical copy. The *only* way it changes is `world.apply(event)`.
- **Sim** (`src/sim/`) exists only in the host's browser (and in solo play,
  which is just hosting with no clients). It owns the Rapier world. When it
  decides something structural happened (a kerf deepened, fibres tore, a
  limb separated, a rope was tied) it calls `emit(event)`, which applies the
  event to the host's model *and* queues it for the network. The sim never
  mutates the model directly.
- **View** (`src/view/`) listens for model changes and rebuilds the affected
  meshes. Each frame it asks a *transform source* where each piece and player
  is. On the host the source is the sim; on a client it is the snapshot
  interpolator. The view contains no game rules, so host and client rendering
  is one code path.

This split is the main thing that keeps networking tractable: anything that
"happens" is an event, anything that "moves" is a transform, and the two are
synced by different mechanisms (section 2).

### 1.2 Modules

| File | Role | Runs on |
|---|---|---|
| `index.html` | Canvas, HUD DOM, import map, lobby | all |
| `src/main.js` | Boot, lobby, main loop, wires everything | all |
| `src/config.js` | Every tunable number (material strengths, speeds, thresholds) | all |
| `src/input.js` | Gamepad + keyboard/mouse → one `InputState` | all |
| `src/model/world.js` | `World`: segments (each with its fibre bundle), pieces, rope; `apply(event)`; `serialize()` | all |
| `src/model/flex.js` | Elastic bending: per-segment frames from the bundles' stress planes | all |
| `src/model/treegen.js` | Seeded tree generator → segment list | host |
| `src/model/terrain.js` | The ground: seeded height field from a spec (hills, ledges, level pads); `heightAt`, `normalAt`, `slopeAt`, `range` | all |
| `src/model/walls.js` | Retaining walls along the ledges: `planWalls` fits sections to the finished ground, clear of the yards' builds (D204) | host |
| `src/model/fibres.js` | Fibre bundles: layout, severing, static load sharing (pure functions) | all (analysis host only) |
| `src/sim/sim.js` | Host simulation: Rapier world, fixed step, orchestration, `emit` | host |
| `src/sim/structure.js` | Beam pass, stiff bundles (static solve), live bundles (per-fibre springs, implicit solve) | host |
| `src/sim/players.js` | Player bodies, walking, climbing, lanyard, injury thresholds | host |
| `src/sim/saw.js` | The bar as a rod in the world: what it rests against, severing fibres, cutting ropes | host |
| `src/sim/rope.js` | Rigging line: tension path, block, friction device | host |
| `src/model/ropepath.js` | Rope over wood: a span routed round segments as a taut string (D125) | all |
| `src/sim/loader.js` | The grapple loader, a skid steer (tyres, arms and claw animation, driver on its platform) and the log truck that hauls wood away (D129, D130) | host |
| `src/sim/goe.js` | G.O.E. the groundbots, racked on the log truck until grabbed (D134): writes a player's input to work the rope tail and untie (D117), and first aid with a tube salad; his power button is `players.setPower` (D118); carries what anyone hands him to the chipper (D178); radio boxes on the printer wall show and change his owner (D180) | host |
| `src/net/net.js` | PeerJS transport: host/join, reliable + unreliable channels | all |
| `src/net/snapshot.js` | Binary snapshot encode/decode, client interpolation | all |
| `src/view/view.js` | Three.js scene, bark and per-fibre meshes, players, rope and lanyard tubes, saw, first-person camera | all |
| `src/view/hud.js` | DOM HUD; turns `{tokens}` in prompts into key or button names for the device last used | all |
| `src/view/chat.js` | The chat box (D172): game messages (toasts) and players' chat, fading lines, history and a text field when open | all |
| `vendor/` | three, rapier3d-compat, peerjs — committed, no CDN | all |

Dependency rule: `model` imports nothing from `sim`, `net` or `view`.
`view` and `net` import `model`. `sim` imports `model`. Only `main.js`
imports everything.

### 1.3 Main loop (`src/main.js`)

```
frame(now):
  input.poll()                                  # gamepad + kbm → InputState
  if host:
     sim.setInput(localPlayerId, input)
     acc += dt;  while acc >= 1/60 (max 4): sim.step()      # fixed 60 Hz
     every 3rd tick: net.broadcastSnapshot(sim)             # 20 Hz
     flush queued events to clients (reliable)
     transforms = sim
  else (client):
     net.sendInput(input)                       # 30 Hz, unreliable
     interp.advance(dt); transforms = interp
  view.update(world, transforms, localPlayer, dt)
  hud.update(...)
  renderer.render()
```

One sim tick (`sim.step`), in this order (order matters; do not shuffle):

1. `rope.step` — rope tension; forces on dynamic bodies, loads on the
   rooted tree.
2. `players.pre` — apply inputs: walking, climbing, lanyard, tools. Runs the
   saw (`saw.js`), which emits `cut` / `divide` events.
3. `structure.step` — live bundles first (their pull on the standing tree is
   a load), then the beam pass, then every stiff bundle. Emits `split`.
4. `rapier.step(eventQueue, hooks)` — integrate; drain contact-force events
   into the load list for the next tick.
5. `players.post` — landing/impact detection → injury thresholds.

### 1.4 Stack

Three.js r187 + Rapier 0.21 (`rapier3d-compat`, WASM inlined) + PeerJS 1.5.5.
All vendored under `vendor/` and loaded through an import map — no build
step, no CDN at runtime. I looked for a reason to switch and found none:
Rapier is the only free browser engine with good joints, contact-force
events and a small deterministic WASM core; Jolt's JS port is heavier and
buys nothing here because (section 3) the tree is *not* a jointed
multi-body.

---

## 2. Networking

### 2.1 Topology and transport

- Star: every client connects only to the host. The host's browser is the
  server. No client-to-client links.
- PeerJS over WebRTC data channels. The host registers the peer ID
  `arborism-<ROOM>` (ROOM = 5 letters) on the signaling server; a client
  connects to that ID. Signaling is only used to set up the connection.
- Each client opens **two** data connections to the host:
  - `rel` — reliable, ordered. JSON strings. Events, welcome, chat/toasts.
    A message over `NET_ZIP_MIN` characters goes deflated, as binary parts
    (D208): the welcome shrinks about five times.
  - `fast` — unreliable, unordered. Snapshots (binary), aux state (JSON),
    client input (JSON).
- Both use PeerJS `serialization: 'raw'` so we control the bytes.
- Signaling server defaults to the public PeerJS cloud (`0.peerjs.com`).
  `?signal=host:port` overrides it (used for local testing with
  `npx peerjs --port 9000`, and as an escape hatch if the public server is
  down). `?ice=<json>` overrides the ICE server list (to add a TURN relay).

### 2.2 What is synced, and how

| Kind | Examples | Channel | Rate |
|---|---|---|---|
| **Events** (structure) | fibres severed (`cut`), segment divided, wood parted (`split`), rope tied/untied/cut, piece removed | `rel` | when they happen |
| **Snapshot** (transforms) | position + rotation of every awake dynamic piece and every player | `fast`, binary | 20 Hz |
| **Aux** (small continuous state) | per-player mode/tool/injury/lanyard position/saw bar endpoints; rope rest-length, tension, wraps; per-bundle stress plane and per-fibre forces of live bundles (for fibre colours) | `fast`, JSON | 10 Hz |
| **Input** (client → host) | sticks, triggers, look angles, saw swing angles, button press counters | `fast`, JSON | 30 Hz |
| **Welcome** (host → joining client) | `world.serialize()` + assigned player id + current tick | `rel` | once |

Aux's wood stress (`fs`, four numbers a standing segment, most of the packet)
goes as changes (D208, `net/auxpack.js`): a key packet with every segment
once a second, on join, and whenever the set of segments changes; between
keys only the segments more than `NET_STRAIN_STEP` off the last key. Each
packet is measured against the key, so a lost one costs nothing.

**The host's own page (D221)** runs the sim in a Web Worker (`sim/worker.js`) when `SIM_WORKER` is on and draws
from it like a client, with no network between.

**Clients never simulate.** They have no Rapier world. A client's own avatar
is moved by the host from the client's input and comes back in snapshots like
every other body. The one exception is the camera: look angles are applied
locally, immediately, and *sent to* the host, so aiming never feels laggy.
(Decision D3; client-side prediction for walking is a later, optional task.)
The one exception (D103): a client predicts **its own climbing**, with the
host's rule from `model/climb.js`, and corrects to the host's state in aux.

### 2.3 Breaking branches, and why this is easy

A tree is a set of **segments** grouped into **pieces** (section 3). All
segment geometry is stored in *piece-local* coordinates. When a limb breaks
or is cut off, the host emits one event:

```
{ t:'split', seg, at, newSeg, newPiece }
```

`apply` on every machine does the same deterministic thing: optionally split
segment `seg` at fraction `at` into two segments (trimming each fibre to
where the saw left it), then move the whole distal subtree into a new piece
`newPiece`. Whether that piece is still held by fibres is the host's
business; clients only see it move. **The new piece is created with the
parent piece's transform, so no segment's local coordinates change.** The
client's view just re-buckets meshes; from then on snapshots carry the new
piece's transform.

Consequences:

- A break costs one small reliable message no matter how big the limb is.
- Snapshots and events can race (different channels). The rule: a snapshot
  entry for an unknown piece id is ignored; a new piece with no snapshot yet
  is drawn at its parent's transform. Both heal within one snapshot.
- Sleeping bodies are not sent. Every 60th tick the snapshot is "full" (all
  dynamic bodies) to heal anything lost on the unreliable channel.
- Late join = `welcome` carries the serialized model, which already has every
  split and kerf baked in. There is no event replay.

Client interpolation: each body keeps a short buffer of `(hostTime, pos,
quat)`; the client renders at `hostTime − 100 ms`. If two consecutive samples
are more than 200 ms apart (the body was asleep), the older one is treated as
held until 50 ms before the newer one, so a waking body does not creep.

### 2.4 Ropes over the network

Ropes are **not** particle chains (section 5). A rope is an ordered list of
nodes, each attached to a point on a segment (or to a player's hands), plus
scalars. So:

- Rope *layout* (which nodes, attached where) changes rarely → `rope` event.
- Rope *state* (rest length, tension, wraps, who is holding) → aux, 10 Hz.
- Rope *shape* is derived on each client from piece transforms it already
  has: straight spans when taut, a sagging curve when slack. Nothing else is
  sent.

### 2.5 Input robustness

Inputs go over the unreliable channel. Held values (sticks, triggers) are
"latest wins". Button *presses* are sent as **counters** (`interact: 17`
means "interact has been pressed 17 times since join"); the host acts on the
difference from the last value it saw. A lost packet therefore never loses a
press and never duplicates one.

### 2.5a Host handover (D104)

The host is still the only simulation, but when it goes a player can take
over: `sim/resume.js` rebuilds a Sim from that player's world, last
transforms and last aux, and the room code moves with it (or to
`CODE-2`). Returning players reclaim their player by number. Speeds and a
few in-flight states are lost; see DECISIONS D104.

### 2.6 Network statistics (D86)

A joined client shows a box top right (Tab menu → View: "Network box when
joined") and a short `ping / loss` on the status line; the host's status
line lists each player's ping and loss. All of it is in `net/stats.js`:

- **Ping**: `{t:'pi', s}` on `fast` every `PING_EVERY` (0.5 s), answered at
  once with `{t:'po', s, up, fps}`. The host answers between its frames, so
  a slow host frame shows up in ping (the box says so below 40 fps).
- **Loss down**: snapshot ticks are multiples of `SNAP_EVERY`, so gaps in
  the last 5 s are lost snapshots. **Loss up**: inputs carry a sequence
  number `n`; the host counts the gaps and returns the figure in `po`. An
  input older than one already used is dropped (the channel is unordered).
- **Host speed**: host ticks per wall second; below 95% the host machine
  cannot keep up and everything runs in slow motion.
- **Snapshots late**: each snapshot carries the host's clock when sent;
  arrival minus that, against the quickest since joining, is how late data
  is (queues anywhere: the link, a relay, a busy main thread). Host speed
  is judged on the send clock too.
- **Route**: the WebRTC candidate pair (`getStats`): direct on the LAN,
  direct over the internet, or through a TURN relay. PeerJS's defaults
  include its free public TURN servers, so a LAN game can end up relayed
  over the internet without anyone noticing.
- **Send queue** (D89): snapshots, aux and inputs are latest-wins, so the
  sender skips one while the link is behind: more than `NET_QUEUE_MAX` kB
  waiting, or more than `NET_LAG_MAX` (0.25 s) at the pace the link has
  been draining. Without this PeerJS buffers up to 8 MB and the lag grows
  without limit. Pings and events are never skipped.
- **"Your moves show after"**: an estimate, ping + half the input period +
  half a host frame + `INTERP_DELAY`. On a LAN the render delay (100 ms)
  is most of it; it is in the Tab menu.

---

## 3. Physics: the tree

### 3.1 Representation — wood is fibres

- A tree is **grown** year by year (D161, `model/treegen.js`): stems with a
  radius history per node (one ring a year), limbs shed below the crown leave
  knots, and the leader may fork into a codominant V. The stems are then cut
  into segments.
- A **segment** is a tapered length of stem: `{id, parent, piece, a, b, r0,
  r1, leaf, f, g, kn}` — endpoints `a→b` in piece-local metres, base and tip
  radius, foliage mass, its **fibre bundle** `f`, rings at each end `g`, and
  buried knots `kn`. Children attach at the parent's tip. Segments are 0.4–1 m
  long.
- A **bundle** is fibres laid out in **rings** from the pith to the bark
  (D176, `fibres.layout(N, G)`): about one fibre per 3 cm, `N` across (odd,
  3 on twigs to 17 on the trunk), at most `(N + 1) / 2` rings. A segment's
  growth rings (`ringsOf(seg)`, the mean of `g`) set the ring edges: with more
  growth rings than fibre rings several share one, grouped so every fibre
  ring's edges are growth-ring edges (fibre ring k holds growth rings
  `round(kG/M) .. round((k+1)G/M) - 1`). Each ring holds as many fibres as
  its area takes, evenly spaced, alternate rings half a step round. The demo
  tree is ≈ 2000 fibres. Fibres run the length of their segment. Each is
  `INTACT` or `CUT`, and a cut fibre remembers the axial span the saw
  removed (`zmin..zmax`). This exists from the first tick, on every segment.
- **Bonds** (`fibres.ringGraph`): each fibre is bonded to the fibres either
  side of it round its ring, and across each ring boundary to the nearest
  fibre of the next ring in and out. A bond across a ring boundary holds
  `RING_BOND` (0.5) of what one along a ring does.
- A **piece** is a rigid body: one connected subtree of segments. Piece 0 is
  the rooted tree, a *fixed* Rapier body; every other piece is *dynamic*, one
  cylinder collider per segment, mass set from the wood so Rapier and the
  fibre model agree on weight.

There are no "states" for wood (attached / hinged / free). There is only
what its fibres are doing. Two regimes compute that; they are the same model
at two stiffnesses.

### 3.2 Stiff regime — static load sharing

While every fibre in a bundle is inside its elastic range, the wood either
side of it moves as one body, and the fibres share the load the way parallel
springs between two rigid faces must: the stress varies as a plane across the
section. Each tick, for every rooted piece:

1. **Load list** — point forces (and moments) on segments: self-weight and
   foliage; each climber's weight at their spurs (× `CLIMB_BOUNCE` while
   moving); rope tension at each node (a block carries both legs); filtered
   contact forces from Rapier (a falling piece, a player landing); and the
   pull of any *live* bundle further out (3.3).
2. **Beam pass** — one reverse sweep over the segments accumulates the total
   force and moment carried past each segment's base. O(segments).
3. **Bundle solve** (`fibres.analyse`) — at each bundle's weakest plane
   (`f.at`: the base joint, or wherever it has been sawn). Every fibre
   changes length in proportion to the force on it: it has stretched by
   `TENS_STRAIN` of its length when it reaches `MOR`, and shortened by
   `COMP_STRAIN` of its length when it reaches `COMP`. Those two numbers are
   the wood's stiffness in tension and in compression (they need not be
   equal). The faces the fibres run between stay flat, so the fibres' strains
   lie on a plane, `ε(x, y) = e0 + e1·x + e2·y`, found from the three
   equilibrium equations over the *intact fibres only* — each weighted by
   its own stiffness, which depends on whether it turns out stretched or
   squeezed (a short iteration). Severed fibres carry nothing and have no
   say in the plane.
   A saw kerf is an 8 mm gap. Its faces carry load only once the bending
   has actually shut it (`ε·L + gap < 0`, D51), and then only compression,
   from zero as the gap closes (D157: an open kerf never carries anything,
   however hard the wood beside it is squeezed). That is what clamps a saw
   bar.

Loads are worked out **on the bent shape** (3.2a): weights act where the
wood actually is. A lean therefore adds to the moment that caused it.

Every fibre therefore has a stress every tick, and the debug view draws it
(3.5). Numbers on the demo tree: the 19 cm limb carries itself at a few MPa;
an 85 kg climber far out on 6 cm wood brings the top fibres to roughly half
of `MOR`; a 55 kg limb snatched on 1.5 m of slack rope puts ≈ 5 kN into the
rigging point.

`MOR` is 30 MPa (clear green hardwood is ≈ 50; the difference stands in for
knots and unions).

### 3.2a Fibres change length; discs tilt

The fibres of a segment run from the disc at its base to the disc at its tip.
With strain plane `ε = e0 + e1·x + e2·y` and segment length `L`, each fibre is
`ε·L` longer or shorter than it grew, and the tip disc sits wherever those
lengths put it (`model/flex.js`):

```
moved along the stem by     e0 · L                      (the fibres' mean change)
tilted by                   phi = (e2·u − e1·v) · L     (their differences)
```

Child segments grow from the tip disc, so tilts add up along the stem. Because
a severed fibre is not in the plane, cutting fibres on one side shifts load
onto the rest, lengthening or shortening them more, and the disc tilts
further. And because loads are taken on the tilted shape (3.2), the tilt
raises the moment, which raises the strains, which raises the tilt. With
enough fibres left that settles after a small lean; with too few it runs
until a fibre passes `MOR` and the bundle goes live. (Measured: back-cutting
80 % of the demo trunk's fibres with no notch took the worst fibre from 8 MPa
to 30 MPa as the top swung 1.2 m, with no further cutting.)

Each segment has a frame for its base disc and one for its tip disc;
`flex.at(seg, t)` gives the frame of the cross-section a fraction `t` along
it (the stem curves evenly between its discs). Everything that touches
standing wood goes through those frames: the drawing — every fibre is redrawn
between its own two ends, so fibres visibly lean, stretch and shorten
individually, and bark and foliage follow — the Rapier colliders (moved every
other tick, only if they have shifted), the climber, rope nodes, the lanyard,
the saw's probe and planting, and the parent side of a live bundle.
`sim.segToWorld / segToLocal / segDirToWorld` are the only way sim code should
place a point on a segment.

Those tilts are the rod's static answer (a tree is statically determinate, so
this is exact). How fast the wood gets there is the rod's own (D162): every
stem, with all it carries, swings at its first natural frequency (Rayleigh's
quotient from each segment's EI / L and the mass beyond each joint: the trunk
slowest, about 0.5 Hz, limbs 1.5–5 Hz, twigs up to `ROD_W_MAX`), and each tilt
follows its target as a damped oscillator at that frequency (`FLEX_DAMP`),
stepped implicitly. The stretch follows at `FLEX_FREQ`. That lag is also what
gives the cascade above its pace.

When a bundle goes live, the new body starts in the pose those fibre lengths
describe (`flex.joint`), and its fibres there have the same stiffness
(3.3) and start from the bend the wood actually has (`structure.carryNow`,
D162), so they are already carrying what they carried a tick earlier. Wood
beyond that bundle keeps its shape relative to the new body and relaxes
straight over ~0.3 s (dynamic pieces are not analysed, so they have no strain
to hold a bend).

Clients compute the same frames from the strain planes in aux.

On the demo tree at the defaults (0.6 % / 0.9 %): the big limb's tip sits
≈ 3 cm low under its own weight and ≈ 11 cm low with an 85 kg climber far
out; with both deformations at 3 % that is ≈ 60 cm.

### 3.3 Live regime — fibre zones, every fibre a spring

Once any fibre of a bundle reaches `ZONE_AT` (0.5, D159) of its limit, stretched
(`MOR`) or squeezed (`COMP`), or a saw cut has severed `ZONE_SAW` (half) of its
fibres, that bundle becomes a **fibre zone** (it goes
live, D157): the wood beyond it becomes its own dynamic body (a `split`
event), joined to its parent by nothing except the bundle's fibres. A
climber overloading a limb and a chainsaw cut take the same path. The zone
sits at the bundle's weak plane: the cut, or the joint at the segment's base.
At a branch union the limit is scaled by the union's own strength (3.3c).
Each fibre is then an individual element between the two bodies:

```
force along the grain   f = k · (elongation − permanent set)      k = MOR·A / (TENS_STRAIN·L) stretched,
                                                                    COMP·A / (COMP_STRAIN·L) squeezed  (L = fibre length)
                        capped at  +MOR·A  (it stretches, taking a set)
                        capped at  −COMP·A (it crushes, taking a set)
it snaps when           elongation (incl. bending over its own width) > FIBRE_STRETCH,
                        or sideways slip > FIBRE_SLIP, or the joint folds past BEND_MAX
sideways                a shear spring, 0.4·k
bending                 each fibre resists being bent over its own thickness (k·h²/12,
                        capped at MOR·A·h/4) — this is all a one-fibre-thick strip has
severed fibres          bear compression once their gap (kerf, or notch opening) has
                        closed; wood pushed into wood crushes to fit and never springs back
snapped fibres          the same, with no gap
```

Nothing else is decided anywhere. What used to be rules are now outcomes:

| What you see | Why the fibres do it |
|---|---|
| A limb cracks and sags but holds | top fibres stretched past yield took a set; the rest still carry it |
| Green-wood break: tears from the top, hangs by the bottom, rips off | fibres snap in order of elongation; the last row only bends |
| A hinge steers a falling trunk | a strip of fibres is stiff across its length and floppy across its thickness |
| The hinge lets go as the notch closes | closed notch faces become the pivot; the strip is now far from it and stretches |
| A thick hinge breaks early, a thin one folds far | elongation = angle × distance from the pivot |
| Side lean tears a hinge from one end | the fibres at that end reach their stretch limit first |
| A top-cut limb swings down on a strap | the uncut bottom fibres are a hinge that nothing closes on |
| A "hanger" | fibres that have not been stretched or folded enough to snap. Cut them. |

Stiff fibres between light bodies cannot be integrated explicitly at 60 Hz,
so a live bundle is solved **implicitly, per bundle, each tick** in the
6-DOF space of the two bodies' relative motion: assume every fibre is inside
its limits, solve the 6×6 system for the impulse, clamp the fibres that end
up outside their limits, repeat until none change (≤ 6 passes). Derivation
is in `structure.js`. The reaction on a rooted parent goes into its load
list (smoothed), so a swinging hanger loads the limb it hangs from.

While two pieces are joined by a live bundle their colliders overlap at the
joint (colliders know nothing about notches), so contact between the distal
piece's root segment and the parent piece, and between the distal piece and
the stub, is filtered out (`PhysicsHooks`). The filter stays until the last
fibre has gone *and* the two have moved apart.

A bundle that has gone live stays live (a zone never turns back into stiff
wood, so it cannot flicker between the two). Fully severed bundles skip all
this: the wood is simply free.

### 3.3a The handoff must not snap (D157)

Switching before the limit keeps the elastic energy stored in the bend
small (the note asked for about half; the default is 0.9 for now, D157). The
rest is carrying state over:

- **Pose.** The new body starts at the cut face's bent frame, turned about
  the face so that its centre of mass is where the bent wood's was. Its
  weight then has the lever on the zone that the static solve balanced.
- **Forces.** Every fibre starts carrying what `fibres.analyse` gave it a
  tick earlier (`j.carry`): an intact fibre through its permanent set, a
  closed kerf through its gap. The fibres' own bending starts with the bend
  the zone has as its rest fold.
- **Same stiffness.** Both regimes use `MOR / TENS_STRAIN` and
  `COMP / COMP_STRAIN`. A live fibre's length (its gauge) is the narrowest
  width of the wood still joined at the zone, between `GAUGE_MIN` and the
  stem's diameter (D163): a thin hinge strip is stiff across its length and
  stretches only over its own width, as real wood does. When the gauge
  changes (a cut narrows the hinge) each fibre keeps the force it had.
- **Kerf faces are wood.** A closed kerf face gives elastically up to the
  crushing strain and crushes to fit past it (it never springs back by more
  than a fibre could).

- **Patch window (D163).** A zone takes in the stem `PATCH_REACH` × D
  either side of its face, across segment ends: a saw cut or a second
  kerf in that window acts on the zone's own fibres (matched by their place
  in the cross-section), not on a separate bundle in a rod that is already
  moving.
- **Through every substep.** The zone's pull is applied as a force for the
  whole tick (and removed the next), not as one impulse, so Rapier's
  substeps see the same pull the 6×6 solve assumed.
- **Pull-out.** A fibre that has yielded in tension softens as its set
  grows: stiffness and cap scale by `1 − PULL_OUT · set / gauge`. A hinge
  fibre that has stretched a long way is mostly pulled out and lets go.
- **Cracks share load.** A snapping fibre hands its pull to its bonded
  neighbours; a neighbour snaps only if its own load plus that share passes
  its limit. The old one-tick surge (`SURGE_RATIO`) is off.

**Creep.** A squeezed fibre in a zone keeps shortening under the load it
holds, towards `CREEP_X` times its elastic shortening at `COMP`, scaled by
how close the load is to `COMP`, over `CREEP_TAU`; unloaded, it recovers.
With crushing (fibres capped at `COMP` take a set), that is what lets a
heavily loaded hinge settle and a deep cut sag shut over seconds.

**Splitting inside a zone.** The along-the-grain shear check of D50 also
runs on zones (`Structure.liveRip`, every 4 ticks): the forces the zone's
fibres carry now, against the same load spread over the section. The side
severed right across splits off the moving wood's root segment, and the
crack front then moves up the stem one segment per check, so a barber chair
can run up a trunk that is already going over.

**What splits along the grain (D176).** The pieces of the section the check
tries are the ones wood actually splits off: round a growth ring (the bond
between rings, at `RING_BOND`) and straight out from the pith (between the
fibres of a ring). In `SPLIT_BINS` (16) steps round the stem: every run of
the section from some ring out to the bark (a wedge from the pith, an arc of
the outer rings, the outer rings all the way round). The boundary length
counts arcs at `RING_BOND`, so a split prefers to run round a ring, and
crosses rings only straight out from the pith.

### 3.3b Seeing zones, and zones that end (D159)

A zone forming toasts what set it off (stretched, squeezed, saw) and where,
and a ring shows on the wood. Tab → `KERF_DEBUG` labels every saw cut with
the load across it, its gap and the lean of the stem above. A zone with
nothing cut or broken in it, held to the standing tree, nearly straight and
carrying under `ZONE_BACK` of its trigger for `ZONE_BACK_TIME` is rigid wood
again (`rejoin`): a limb a climber left stops swinging loose. Zones with any
cut or broken fibre stay zones.

### 3.3c Branch unions (D157, D159)

- **One owner.** A branch starts on its parent stem's surface (D159). The
  part of it that would lie inside the stem is a knot in the stem's wood
  (`s.k`): grain running across, so that segment splits along the grain at
  `KNOT_SHEAR` of `SHEAR`. The view draws a collar flare at every branch base
  and a dark seam inside an included fork.
- **Grain through the union (D199, `model/grain.js`).** Each fibre of a
  branch's first segment runs on past where it leaves the parent's bark as
  a tail, curving down the parent in its outer wood and fanning round it:
  `TAIL_LEN` (1.5) branch diameters long on the underside, shorter round the
  sides, almost nothing on top. The union is as strong as the section of the
  anchored fibres, each placed where its tail holds it, against the branch's
  own round, for bending in the plane the branch hangs in: 1.1-1.8 times the
  branch (median 1.3 on grown trees), so a limb usually breaks a little way
  out, not flush. The saw cuts tails it passes through (`tail` event,
  `seg.tc`): a cut tail keeps only the length above the cut, and holds by
  shear along it; past that the fibre holds as its knot does, where it is, so
  a flush cut into the collar takes the union back to the branch's own
  strength. With bark
  hidden the tails are drawn, and the parent's fibres part round the knot.
- **Included bark.** A fork tighter than `INCLUDED_ANGLE` between stems
  whose radii are within `INCLUDED_RATIO` of each other traps bark: the
  fibres on the facing sides meet bark, not wood, and do not bond, so the
  union is about 0.4 as strong and splits apart. A hidden hazard read from
  the shape of the fork.

Not built yet from the design note: wood with no fibres until it is
damaged (every segment still has its bundle: bark and drawing come from
it), zones laid out off the segment grid, zones growing ahead of a crack in
standing wood, merging zones that sit close together, tear-out of trunk wood
under a failing limb.

Dynamic (already-fallen) pieces are not analysed in the stiff regime yet:
their bundles carry no load until fully severed, so bucking a log is a plain
cut-through (task P2-3).

Debris: pieces under 2 kg are removed 10 s after creation.

### 3.4 Segment bookkeeping

- `tree` — a new rooted piece; each segment carries `N`, the fibres across
  its bundle, so clients build the same bundles whatever their own settings.
- `reset` — all wood gone (the host is about to send a new `tree`).
- `cut` — fibres `i[]` of a segment severed at axial positions `z[]`. The
  first cut on a pristine bundle also fixes its weak plane `f.at`.
- `divide` — a second cut plane more than a stem diameter from the first
  gets its own bundle: the segment becomes two (same piece), and each severed
  fibre stays severed on the side its cut is on.
- `split` — the wood parts at the weak plane: the segment is divided there,
  every fibre is trimmed to where it was sawn (so the stump shows the notch
  and the back cut as cut), and the distal subtree becomes a new piece at the
  parent's transform. Both halves get fresh, intact bundles.

### 3.5 Drawing wood: fibres and bark

Both are built from the bundles, so neither can disagree with the physics.

**Fibres** — every fibre is its own box, lit like the bark (dark at night, D84), converging with the stem's
taper exactly as the physics has it, split in two where sawn.
With `STRESS_COLORS`:

| Colour | Meaning |
|---|---|
| woody yellow | no load |
| → red | compression, 0 → `COMP` (crushing) |
| → blue | tension, 0 → `MOR` (breaking) |
| → green | being bent over in a live bundle |
| dark brown | snapped |

Stiff bundles are coloured from their stress plane (three numbers per
segment in aux); live bundles fibre by fibre. `COLOR_GAMMA` lifts small
loads into view.

**Bark** (D161) — one skin per piece. Each stem (a chain of segments carrying
on from each other) is one tube at 1.075 R, which clears the outermost fibre
box for any grid; at every bend the two segments share a ring in the plane
halfway between them, so the tube has no gap or overlap. A branch's tube
starts at its parent's axis (its knot); round the union both tubes are moved
out onto the smooth union of the two stems (a fillet of 0.8 branch radii,
gone by 2.6), so the collar flares into the parent. An included fork stays a
crease with a dark seam. Ridges along the grain come from per-vertex grain
coordinates in the bark shader. Each quad of the skin is owned by the
outermost fibre behind it and is drawn only where that fibre still exists,
cut to the fibre's span. A kerf is therefore a slot in the bark, a notch is a
missing wedge with pale wood inside, and a stump's bark ends where its fibres
end. Uncut tips are closed with a short cone. The skin's shape is cached per
piece and reused while only its cuts change.

**Cut faces** (D164) — wherever fibres end (a kerf, a notch, the top of a
stump, the butt of a felled log) the end grain is drawn across the stem over
the cells of the fibres that end there, out to the bark at the rim. The
shader draws the stem's growth rings (`seg.g` at each end, from the pith out,
early and late wood) and any buried knot the plane passes through (`seg.kn`):
an ellipse where the plane meets the branch's cone, with the knot's own rings
and a dark rim. The faces bend with the wood like the bark. A segment that is
divided passes its rings and knots on with the wood they are in.

`BARK_OPACITY` (0 = fibres only, 1 = solid bark; 1 in the game, 0 in the test viewer) blends the two; it and the
other view switches are in the Tab menu (section 7).

---

## 4. The chainsaw

### 4.1 Plant, pivot, press

There is no "cut" object and no cutting mode with its own coordinates. The
saw is a bar with a planted point `A` at the middle of its leading edge, a
bar direction `b` and a feed direction `f`. Its length is set when it is
planted: `BAR_FIT` times the diameter of the wood there, never shorter than
`BAR_LEN` (0.4 m, also the length on a rope) (D128).

- **Plant** (hold right mouse / LT while looking at wood within
  `SAW_REACH`): `A` goes on the bark where the player is looking, the bar
  lies across the stem and square to it, and the feed points at the heart of
  the stem. So the default, from any stance, is a square cut. (Looking at a
  rope or a lanyard plants the bar across that instead.)
- **Pivot** (the look controls, while planted; the view holds still):
  left/right swings the bar about `A` in the plane of the cut; up/down tilts
  that plane about the bar — the slope of a notch's top cut. `SAW_SENS` is
  the angle per screen-width of mouse travel.
- **Press** (left mouse / RT): the bar moves forward along `f` from wherever
  it is, and `A` goes with it. The chain runs while this is held.

Releasing plant lifts the saw off; the next plant starts fresh. The planted
point stays in the wood, not in the player's hands, so walking or climbing a
little does not disturb the cut; walking away lifts it off.

### 4.2 Wood stops it; the chain works through what it rests on

Each tick the bar tries to pivot and to advance. `probe()` finds every fibre
it would touch at the new position. If there are none, it moves. If there
are, it stays where it is, resting on them, and — while pressed — the chain
clears wood at `CUT_RATE` (cross-section per second), shared between the
fibres it is on. A fibre is severed at the point of contact (`cut` event)
when its share is done; then the bar can move into the kerf it just made. A
single twig fibre goes at once; a full row across the trunk takes a while.
A fibre that is already severed there does not stop the bar; nor does the
empty space inside a notch.

So a cut is whatever surface the bar was pressed and pivoted through, fibre
by fibre. Pivoting into wood without pressing does nothing: the bar just
rests there.

### 4.3 Why placement and angle matter

Nothing special is coded for any kind of cut. Because each severed fibre
remembers *where* it was cut:

- two cuts that meet (a flat one and a sloping one) leave fibres with a wide
  removed span — an open notch that a hinging trunk can rotate into;
- a single kerf is an 8 mm gap that closes almost at once;
- which side is cut decides whether the remaining fibres are the ones in
  tension (they fail early and the limb tears) or compression (they crush
  and the kerf grabs the bar);
- how many fibres are left, and in what shape, is the hinge.

### 4.4 Pinch

In a stiff bundle whose kerf has closed (3.2 step 3), the compression carried
by the severed fibres the bar is lying between clamps it: above
`PINCH_STUCK` the bar will not cut. It can still be lifted off. (A bar that
stays trapped in the tree is task P2-2.)

The bar fills the kerf it lies in (D164): while it is there, those fibres'
faces close on the bar after only `KERF_CLEAR` (1 mm), not the full 8 mm
kerf, in a stiff bundle and in a fibre zone alike. Kerf closing by a
millimetre is what grips a real bar; closing 8 mm needs the wood to crush.
The bar is marked in the kerf each tick the saw lies in it (and, in the test
harness, across the whole of a cut while it is being made).

### 4.5 Ropes and lanyards

A running chain parts any rope it touches for `ROPE_CUT_TIME`: the rigging
line, or a climber's lanyard — including your own, in which case you fall.

---

## 5. Ropes and friction devices

### 5.1 Tension path, not particles

A rope is an ordered **path of nodes**:

```
anchor (knot on the limb) → block (redirect on the tree) → device (friction, at the base) → tail (hands)
```

Each node is a point on a segment (so it moves with its piece). State:
`L0` = rest length between anchor and device, `wraps`, `holder`.
Each tick:

```
s        = Σ |span lengths| anchor→device          (geometric length)
stretch  = s − L0
k        = min(EA / L0, K_CAP · m_load / dt²)      (stiffness; clamp keeps explicit integration stable)
T        = max(0, k·stretch + c·d(stretch)/dt)     (tension)
```

`T` is applied along each span: on a dynamic piece as an impulse at the node;
on a rooted piece as an entry in the load list (so rigging loads break
rigging points). `T > ROPE_BREAK` snaps the rope.

Why not a particle rope: pulleys and friction wraps are exactly the things
particle ropes do badly, and exactly the things this game is about. A
tension path is cheap, unconditionally controllable, and trivially synced.
Rope over wood (D125): each run between nodes is laid over the wood as a
taut string (`model/ropepath.js`): contact points on segment surfaces that
slide the way that shortens the rope, let go when the rope pulls off, pass to
the next segment at a crotch, and get added where a run passes through wood.
The geometric length `s` is over those points, and each point is pulled by
`T` toward both neighbours (on the tree: rigging loads; on loose wood other
than the tied piece: capped at `ROPE_PUSH_G` g). Contacts are frictionless;
friction over a natural crotch is still task P2-5. The host's contact points
go out in aux (piece-local); clients relax them each frame and route the
tail themselves. The block hangs `BLOCK_DROP` off the bark on a sling (below
a limb, beside a stem); the knot sits on the bark; the device on the bark of
the trunk under the block. No end of the rope is drawn inside wood.

### 5.2 The friction device (port-a-wrap)

Capstan equation: the device holds `T_cap = T_hand · e^(μ·2π·wraps)`.
`T_hand` is the ground worker's grip (max ≈ 250 N), eased by their trigger.
If `T > T_cap` the rope slips: `L0 += v0·(T/T_cap − 1)·dt` (friction rises
with speed, so there is a terminal lowering speed the player controls).
Hauling shortens `L0` while tension is below what a person can pull.
With nobody on the tail the device is tied off (holds anything up to rope
strength).

This gives the real trade-off for free: too few wraps and the load runs
away; too many and the rope cannot run, so a dropped piece stops dead and
the shock goes into the rigging point — which section 3 may then break.
"Letting it run" is a skill, and it belongs to the ground player.

### 5.3 The lanyard

The lanyard is logical, not simulated: being on spurs and being lanyarded are
the same state (section 6.2). It is *drawn* as a loop round the stem
(`world.lanyardLoop`) and that same loop is what a saw can cut. A climbing
line / belay (later) reuses the tension path with a player body as the end
node.

---

## 6. Players

### 6.1 Body and modes

Each player is one Rapier capsule with rotation locked.

- **ground** — dynamic body; horizontal velocity set from the stick; jump.
- **climb** — kinematic body; position is *derived* from `(segment, t along
  it, side direction)` in that segment's piece frame, standing off the bark.
  Stick Y moves along the stem, stick X moves around it. At a segment end the
  player continues onto the child most aligned with where they are looking.
  The player's weight is a force on whatever wood the spurs are in.
- **rope** — on the friction device tail. Taken with {rig} near the device once a block is hung (D117); the holder walks and jumps as on the ground, as far as they like (the tail is not a tether). Also on a tied-off tether's tail (`p.tet`, D222).

A player who is not climbing is always a plain dynamic body, so "falling" is
not a mode: it is the ground mode with nothing underfoot.

The view is first person: the camera is `EYE` above the body centre.

### 6.2 Spurs and lanyard rules

- **Spurring in** (interact at a stem with hands) puts the lanyard round the
  stem. Climbing *is* being lanyarded; there is no unclipped climbing.
- **Letting go** (B / C) drops the lanyard. The player falls from wherever
  they are.
- The lanyard slides only along one stem: onto the child segment that turns
  least from the one it is on, and only if that turn is under `STEM_BEND`
  (20°). It never slides from a stem onto a branch by itself.
- The lanyard cannot slide past a union (a joint where another branch that
  juts out at least `STUB_LEN` past the bark still attaches). How far a
  branch juts out is measured at right angles to the stem: the farthest its
  wood gets from the stem's axis line, less the stem's radius, so a branch of
  length L leaving at angle θ juts out about L sin θ.
- Climbing on past the end of the wood (a cut top, the tip of a stump, the
  bottom of a hanging piece) takes the lanyard off it: the climber falls. To get past, look at the stem you want —
  the trunk above, or the limb — and **interact with hands: the lanyard is
  thrown round that stem** and the player moves to it. (A real climber throws
  a second lanyard, clips it, and unclips the first; this is that, in one
  press.) Cutting a limb flush also removes the obstruction.
- Spurs need a stem of radius ≥ 3 cm (`SPUR_MIN_R`).
- If the wood the lanyard is on cracks but is still held by fibres, the
  climber stays on it and can keep moving, across the crack too. Cracked wood
  still held can be spurred into and lanyarded onto like the standing tree
  (D127). If it comes free, they ride it
  down and take whatever it hits — unless they let go first.
- A saw cuts lanyards (4.5).

### 6.3 No HP — thresholds and consequences

One measure: **Δv**, the velocity change a body undergoes in an impact (for a
kinematic climber: contact force × dt / body mass).

| Δv | State | Consequence |
|---|---|---|
| < 4 m/s | ok | — |
| 4–7 | `shaken` | 2 s stagger |
| 7–11 | `hurt` | limps, cannot climb, for the rest of the job |
| > 11 | `down` | incapacitated until someone gives them a tube salad (D95); the Tab menu's "Respawn player" also brings them back |

Tool misuse feeds the same states (later tasks): rope running through
gripping hands, saw pinch release, cutting your own lanyard.

### 6.4 Concrete pavers

Pavers (`model/pavers.js`) are a basket weave of `PAVER_SIZE` ×
`PAVER_SIZE`/2 slabs, whole slabs only. The yard plan (6.8) decides where:
often paving round the tree (a circle or a square, up to `PAVER_RADIUS` ×
`TREE_HEIGHT` across its radius and no bigger than its lot allows, with a
square pit of open soil at least `PAVER_PIT` wider than the trunk), patios,
porches and sidewalks. Flat ground (the engine tests) has no yards and gets
the old full circle round the tree. Paving is a list of **areas** (a circle
or a turned rectangle, either with an optional pit), each laid in its own basket
weave, whole slabs only, an area laid later leaving out slabs an earlier one
already covers. A lookup grid finds the paver under a point. The layout is
generated from the cell size and the areas in the `pavers` event, so a
client never depends on its own settings. They are laid fresh with every new
tree, and each slab lies on the ground under its middle, tilted with it: the
tree's circle is not levelled, so on a ledge it steps with the ground.

The slabs are flush with the ground, so physics is unchanged: wood,
players and the chipper (whole or wrecked) land on the ground collider, and the host (`sim/pavers.js`) works out
which paver is under each contact point. An impact's energy is
½·m_eff·v_n², with v_n the closing speed at the contact before the step and
m_eff the mass the body presents there (a log landing on its end hits with
less than its whole mass). It is shared out between the pavers under the
contact by impulse (on the heightfield ground Rapier gives no per-point
impulses, so then the nearest contact points share it equally). A paver whose share is at least `PAVER_CRACK_E` gains
share / `PAVER_CRACK_E` damage (`crack` event). Damage has no cap. Resting or
rolling wood closes at ≈ 0 and does nothing.

The view grows cracks from each hit point with a seeded generator, so every
machine draws the same cracks and more damage only lengthens and adds to
them: radial cracks, then branches and a crushed spot, then loose chips;
from `PAVER_GRAVEL` the slab is drawn as a low heap of gravel (finer the
further past it). Gravel is still flat ground to the physics.

**Driveways and streets (D138)** are paving too, in other materials (an
area's `mat`): `slab` (a driveway: concrete panels about `DRIVE_CELL` long,
one across the driveway's `DRIVE_WIDTH`, with wide joints) and `asphalt`
(every street, cut into `STREET_CELL` squares the whole width of the
ground; the squares are not drawn, the street is the ground's own asphalt).
Both are a plain grid of panels stretched to fill their rectangle, not a
basket weave. They crack by the same rule as pavers, each against its own
material's energy (`DRIVE_CRACK_E`, `STREET_CRACK_E`), turn to rubble (a
driveway) or a pothole (a street) at `DRIVE_GRAVEL` / `STREET_GRAVEL`, and
cost `DRIVE_COST` / `STREET_COST` the first time each panel cracks.

### 6.5 The wood chipper

A towable chipper (`model/chipper.js` shape and chip piles, `sim/chipper.js`,
`view/chipper.js`) is parked in the street in front of the job's lot (D140):
along the kerb on the lot's side, behind the grapple loader (6.5b) clear of
the way it drives out, its chute toward the lot, else past the log truck's
cab; its chip bin stands by it. On flat ground (the engine tests) it is
parked by the old paved circle. The yard plan (6.8) still keeps its old
spot in the lot clear. "Respawn chipper" uses the street spot. It is an
ordinary heavy dynamic body (`CHIP_MASS`) on two frictionless wheel balls and
a jockey wheel; the sim models the tyres: under the axle they grip sideways
(`CHIP_GRIP` × the weight on them) and roll with `CHIP_ROLL`, or with
`CHIP_BRAKE` (axle and jockey wheel) whenever nobody holds the grip. So it
can be towed by hand and turned about its axle, and rope, wood or a falling
log can still drag, tip or hoist it.
A steel roll cage arches over the chassis (`SHAPE.CAGE`, D91); its collider is
a dome as wide as the wheels whose outline, seen end on, is a gentle spiral
about the centre of mass, so the weight is always outboard of where it touches
the ground: rolled onto its roof or side, the chipper rolls on until it is
back on its wheels. Most of its mass sits low in the chassis (`BALLAST`). It
never sleeps (Rapier would stop it rolling slowly off its roof).

- **Grip.** The ring at the end of the drawbar is grabbed like wood
  ({interact}); the hold is the same short rope from the hands. Dragging
  anything that can move, the feet go no faster away from it than it follows
  (the legs push with at most `LEG_FORCE`, D81), so the player
  leans into the load instead of walking out of the hold.
- **Feeding (D87).** Holding loose wood, {interact} while looking at the
  chipper moves the grab rope from the player's hands onto a winch drum just
  inside the top lip of the hopper's mouth, still tied where the wood was
  held. The winch reels in at `CHIP_FEED_V`, pulling only toward the drum (a
  rope), with the same impulse-plus-motor law as the rollers below, capped at
  `CHIP_WINCH_F`; half the wood's weight rides on the hopper tray meanwhile.
  As soon as any of the wood is past the hopper's front (its mouth) and
  inside it, the rollers take the point furthest in; the winch keeps reeling
  until its knot is at the drum, then the rope comes off. Sawing the wood
  through outside: the rope stays with the side it is tied to. The rollers
  drive their point centred down the throat to the drum at `CHIP_FEED_V`.
  (Before D87 they took the end of the wood nearest the mouth and dragged it
  there themselves.) Each tick they give that point the impulse that takes
  it halfway to the roller speed through the mass the wood presents there,
  plus a motor term for a load that holds it back, which rises while the
  wood lags and is capped at ten times the wood's weight plus the tension of
  a rope tied to it; the total never exceeds `CHIP_PULL`. Half the wood's
  weight is carried on the way and all of it in the throat, and in the
  throat the far end of the held segment is drawn onto the axis, so the wood
  goes in straight. The reaction goes into the chipper. Fed wood passes
  through the hopper all along (a funnel: side branches fold in) and through
  the rest of the chipper once its end, radius included, is in the mouth.
  A segment of it is chipped (`chip` event) once its front end has passed
  the drum, within the chipper's length and about its width; its wood (plus
  leaves) × `CHIP_SWELL` lands as chips at the discharge point. Bits that
  chipping leaves unconnected become pieces of their own; the rollers keep
  the bit nearest the drum. Standing wood cannot be fed.
- **Seizing.** When wood would be chipped, the rollers weigh the
  contiguous piece: the fed piece plus anything still joined to it by live
  fibres (wood still part of the standing tree counts as too heavy). Above
  `CHIP_CAPACITY` they seize: no chipping, the motor stops and the rollers
  clamp the wood where it is, and a seized chipper stops reeling a fed rope
  too. Sawing the piece smaller is the fix: once it weighs no more than
  `CHIP_CAPACITY` (or has left the chipper) they run again. A piece sawn off
  outside the chipper (no wood left inside it) is let go.
- **Chip piles** are cones at a fixed angle of repose whose volume is the
  chips' volume, one pile per landing spot (a new pile when the chipper has
  moved a metre); each is a fixed cone collider. The view adds loose chips
  and a stream from the chute while chipping.
- **Rope feed.** When the knot of the rigging line on a fed piece reaches the
  drum, the rope goes into the rollers (`world.rope.anchor = {chip: 1}`). From
  then on they reel it in at `CHIP_FEED_V` and slip past `CHIP_PULL`; the
  tension acts on the block and device as usual and on the chipper's
  infeed, so the tree is pulled down or the chipper is dragged to the tree
  and hoisted toward the block. It goes on until the rope comes free: cut by
  the saw, snapped, the block taken down ({rig} on it), the block's wood torn
  free, or a reset. Then whatever rope is left is pulled in and chipped (the
  rope is gone; the rollers are not harmed).
- **Carrying chips.** {interact} at a pile picks up chips, up to `CHIP_CARRY`
  (an armful, 40 L by default). With chips in hand, {interact} takes more
  while there is room, or else puts them all down where the player looks
  (within reach) or at their feet. They land on a pile there, or start a new
  one (`chips` event). An emptied pile stays in the list at zero volume, so
  pile indices never shift.
- **Crumpling (D63).** Like a shed module (6.6): when the summed contact force
  on it in one step, from wood or from a structure's parts or modules, reaches
  `CHIP_BREAK_F` (120 kN), it gives way. The body goes and each `WRECK` part
  (chassis panels, engine, hopper plates, wheels, drawbar, grip, chute) is a
  loose body where it was, moving as the chipper was. Whatever hit it keeps
  its velocity from before the step (`chipwreck` event). A rope in the rollers
  comes free. Players, the ground and chips do not count toward the hit. A
  chipper that has just been put down cannot crumple for its first second,
  while it is pushed out of anything it was placed in.
- **Buy a new chipper (D95).** The Tab menu's "Buy a new chipper" (any player:
  it is an input counter, `buyChip`) parks one more chipper at the nearest
  clear spot around where the first was parked (a grid 6 m along x 3.2 m
  across, tested with a box the size of the chassis and cage), and charges
  `CHIPPER_PRICE` (a `buy` event into `world.spent`). The ones already there,
  whole or wrecked, stay. At most `CHIP_MAX`. `world.chipper` is
  `{piles, units: [{p, q, wreck}]}`; `sim.chipper` is a `Chippers` holding a
  `Chipper` per unit (body id `CHIPPER_BODY_ID + k`, `aux.chip[k]`, rope anchor
  `{chip: 1, k}`, a grip held as `grab {chip: 1, k}`, aux `gk`).
- **Salad rack (D95).** `SHAPE.RACK` on the side away from the chute (-z),
  inside the cage, with three tube salads (`SHAPE.SALADS`). No collider: the
  look ray is tested against its box. {interact} at it puts a salad in the
  player's hand (`p.held = 'salad'`, aux `hd`); the rack never runs out.
  {eat} (the {throttle} press, saw not planted) eats it; {interact} on another
  player within reach gives it to them. Either way the eater is set to `ok`
  with no shaken pause, even from `down`. A downed player cannot eat their own.
  The rack is one of the wreck's parts when the chipper crumples.
- **Axle (D120).** The wheels sit under the drum, 1 m behind the chassis
  centre and just ahead of the hopper (`SHAPE.WHEELS`, `AXLE`), so the weight
  of wood on the hopper lip or winch has a short lever about the axle and the
  chipper's own weight a long one: it holds about 280 kg on the winch before
  the jockey wheel lifts (with the axle at -0.3 m it tipped at about 60 kg).
  The tyre model splits the weight between axle and jockey from where the
  body's centre of mass is (about a third on the jockey now).
- **Floodlights (D120).** Two work lamps on the back hoop of the roll cage,
  one each side (`SHAPE.FLOOD_AT`), aimed at the ground beside the hopper
  (`FLOOD_AIM`). View only: they come on with the dark (`Sky.dark`, the same
  dusk ramp as the headlamps) at `FLOOD` candela. While the chipper is chipping
  (aux `on`) the engine bogs: they sag to `FLOOD_DIM` of their light and
  flicker below it by up to `FLOOD_FLICKER`, with a deeper dip now and then.
  A wrecked chipper's lamps are out.
- **Reset.** A new tree re-lays the pavers fresh and re-parks the chipper
  (`chipper` event): default pose, brakes on, nothing feeding, no chips.

### 6.5a Chip bins and job progress (D93)

`model/bin.js` (shape), `sim/bin.js` (host), `view/bin.js`. `world.bins` is the
list of bins as put down ('bins' with a new tree: one by the chipper; 'bin':
one more, bought from the Tab menu through the `buyBin` input counter, so any
player can buy). Each is two dynamic bodies, the bin (snapshot id
`59500 + 2k`) and its lid on a hinge (`59501 + 2k`). The lid has no state of
its own: open means swung more than 1.2 rad up, read from the bodies on the
host. Chips that land in an open, upright bin's mouth go in and are gone: the
'chip' event carries `bin: k`, a player's carried chips go in as
'chips' `{dump: V}`. `world.prog` = {M: kg of the job tree as grown, chipped,
lost (swept debris), hauled (on the log truck), made and gone (m³ of chips),
cut (kg still here in chipper- or loader-sized pieces, set by the host's
'chopped' event)}, kept by `world.apply` so every machine agrees. The HUD
shows "Chopped: x%, Chipped: y%, Chucked: z%" from `jobShares` (D141),
coloured by `pctColour` (hud.js); the tree, chipper and 100% stickers go by
the same three shares.

### 6.5b Grapple loader and log truck (D129, D130, D137, D139, D140, D142, D160)

`model/loader.js` (shapes), `sim/loader.js` (host), `view/loader.js`. For wood
too heavy for the chipper (a round of the trunk, a big log). With every new
tree (not on flat ground: the engine tests) the host parks a **log truck**
along the kerb of the street in front of the job's lot, on the lot's side, and
a **grapple loader** in the middle of the street behind it facing the lot, at
the first spot along the street where both fit (`'loader'` event; `world.loader`
= {p, q, truck: {p, q}, kg, n}).

- **The loader** is a stand-on skid steer: one heavy dynamic body
  (`LOADER_MASS`, most of it a counterweight over the back axle; snapshot id
  59800) on four frictionless wheel balls that do not steer. The tyres are
  modelled as the chipper's: each wheel touching the ground drives along the
  loader toward its side's speed (throttle ∓ turn × `LOADER_TURN`, ×
  `LOADER_SPEED`; with no input, toward standing still: the brakes,
  `LOADER_BRAKE`), up to `LOADER_GRIP` × its share of the weight and
  `LOADER_DRIVE_F` shared, and grips sideways only up to `LOADER_SKID` × that
  weight, so turning skids it round (in place, with no throttle). Only the
  loader is physical: what the claw holds puts no weight on it. Like the
  chipper it breaks fences and cracks pavers it hits hard enough.
- **The driver** ({interact} anywhere on it, `MODE.DRIVE`) stands on the
  platform at the back: a kinematic body moved with it that does not push it.
  {move} drives and turns, {interact} is the claw's one button, {jump} gets
  off (put down behind it). The view turns with the loader. A jolt on the
  platform over `DV_SHAKEN` is an impact like any other; hurt, or with the
  loader past 66° on its side, the driver comes off. One driver at a time;
  too hurt to drive at `HURT`.
- **Arms and claw (D130: animation, not physics).** Two short arms hinged on
  towers at the back carry an over-and-under claw (a fork underneath, a clamp
  from above) at their ends, kept level. They have no colliders. The one
  button toggles two motions: *grab and lift* (arms down: the clamp closes in
  `LOADER_CLOSE_T`, drawing the wood between the jaws square across them, its
  centre of mass in their middle, then the arms lift it overhead in
  `LOADER_LIFT_T`), and *let go and lower* (arms up: the clamp opens, the wood
  drops, the arms come down). Held wood is a kinematic body carried at the
  jaws; it and wood falling out of the claw do not meet the loader (collision
  groups) until clear. The claw takes the wood whose bark comes within
  `LOADER_JAW_REACH` of the jaws' line (across the claw, `JAW_W` either side
  of its middle, just ahead of the front wheels), no thicker than `JAW_R`
  (0.65 m: a trunk round). While the arms are down the prompt says what
  closing would take ("grab and lift" with its weight, "nothing in the
  claw", "too thick"); with nothing it can hold there it does the motion
  empty. Pressing mid-motion turns it round at once (D137): going up, the
  claw opens and lets go and the arms come down; going down, it closes on
  what is in its jaws there and goes up. Three cases do not go up:
  - lighter than `LOADER_LIGHT` × `CHIP_CAPACITY` (chipper wood): it slips
    through the claw halfway up and falls;
  - longer than `LOADER_MAX_LEN` (8 ft), or the standing tree: too heavy. The
    wood is held still where it is and the claw pinned to it (a ball joint
    whose anchor follows the arms), so lifting tips the loader forward on its
    front wheels; at `LOADER_TIP` (or arms up) it holds `LOADER_TIP_HOLD`,
    lets go and lowers, and the loader drops back under its own weight;
  - still joined to the tree by fibres: the claw does not close.
  Sawn through while held, the claw lets go of all of it.
- **Utility poles (D142).** A pole in the jaws (a dormant one, or a yard
  tree, is woken into wood by the press) has a length `LOADER_POLE_LEN`
  (1.5 m) torn out of it at the jaws' height, never lower than 0.3 m off the
  ground: two clean breaks (`'split'`), so the pole above comes free (its
  lines hold it or let it down) and the grounded stub stays. The claw
  carries the length whatever it weighs. Not enough pole above the jaws:
  it pins, as on the standing tree. A neighbour's pole is charged as any
  wood off it (6.9), and the short stub can then be ripped out as a stump.
- **Things (D140).** With no wood between its jaws the claw takes the
  nearest chipper (not a wreck), chip bin, player or G.O.E. standing there
  (on the ground, not the driver), whatever it weighs: "pick up the chipper"
  in the prompt. It is carried as wood is (a kinematic body, standing on the
  fork as it stood, a player kept upright, in `MODE.CLAW` with no say until
  put down) and let go the same way, falling out of the claw. Nothing about
  it hurts it: a chipper held, or for `LOADER_SOFT_T` after, does not
  crumple; a player or G.O.E. feels no impact from the ride or the fall
  for that long. Whoever held its grip, handle or the G.O.E. lets go.
- **Stumps (D139, D160).** A rooted stump whose top is no higher than
  `LOADER_STUMP_H` (2 m: any cut made standing on the ground) above the ground at its base is ripped out,
  roots and all: the press grows its roots (`'roots'` event: five roots
  splayed out and down and a tap root, ordinary wood segments with bundles
  on the base, their mass added to the job), leaves a dirt patch where it
  stood (`world.loader.dirt`, [x, y, z, r], r = 2.4 × base radius + 0.5 m;
  drawn as brown earth on the ground with clods), frees the stump as a
  dynamic piece (`'split'` at its base) and the claw takes it upright, as it
  stood. The 8 ft and too-light rules do not apply to it. Refused, with a
  word, while felled wood still hangs from it by fibres. Taller standing wood
  is the standing tree: it tips the loader. A neighbour's yard stump comes
  out the same way and is charged as damaging their tree.
- **Nothing in the claw shoves anything (D160).** Wood or a thing in the
  claw (or pinned by it) is in collision groups that meet nothing: it is
  moved by animation, as a kinematic body, and anything it met would be
  shoved with unlimited force (a log wedged between it and the loader or
  the ground flings both). Let go, it falls through the claw meeting
  everything but the loader until clear of the jaws, as before.
- **Roll cage (D160).** A dome of steel bars over the whole loader (one hoop
  across, four corner bars, a ring round its feet; model/loader.js
  `LOADER.CAGE`, `cageAt`). Its collider is the solid hull of the dome. As
  the chipper's (D91), its outline is a spiral about the centre of mass every
  way round (squared at the corners), so on its side, roof, nose or back the
  weight is always outboard of the contact, toward the wheels, and it rolls
  back onto them. Its feet stand out past the wheels so the hand-over to the
  wheels happens while the weight is still inside them.
- **The truck** is a fixed body (cab, frame, a steel bed with sides, its tailgate down so the load shows from behind). Loose
  wood not in the claw and not joined to the tree whose centre of mass lies
  still (under `TRUCK_REST_V`) in the bed for `TRUCK_TAKE_T` is hauled away
  (`'haul'` event: removed like swept debris, but its job-tree mass goes into
  `world.prog.hauled`, and `world.loader.kg` / `n` count it). The bed never
  fills; the view stacks a log per 250 kg hauled, up to the brim. The HUD's
  tree share counts hauled wood with chipped wood ("Tree cleared" once any is
  hauled), and so do the tree sticker's chopped share and the 100 % sticker.

### 6.5c Tether ropes, water bags, hydrants and fire hoses (D187, D202, D203)

A flying camera drone's {tether} puts a rope on the wood at its camera's reticle (the first thing the aim meets
within `TETHER_REACH`; wood thinner than `TETHER_MIN_R` is passed by; D189): the knot sits on the underside of the
bark at that spot (a segment and a piece-local point, as rope nodes are), and the rope hangs straight down to its tie point,
`TETHER_END` over the ground when it is made. It does not route over wood or collide; it only needs where its knot
is (`segToWorld` on the host, `nodeWorld` in the view), so it does not depend on how wood collides.

Its end can be taken and carried (D222): {interact} on the tie point of a tether with no bags puts the end in the
right hand (`e: {h}`), and the rope pays out from the knot as far as the carrier goes (no cap). While the end is out,
the rope is a taut string from the knot to the end over the wood and the dormant trees' trunks
(`model/ropepath.js routeSpan`, as the rigging line; dormant trunks from `model/water.js standObstacles`), drawn in a
shallow arc (`TETHER_SAG` of its length) that is never let onto the ground. {interact} on standing wood (another
tree, a pole, a mailbox post; a dormant one wakes on the press) ties it off through a friction device on the bark
there (`e: {seg, p}`); on the loader's claw (`TETHER_CLAW_R` round the jaws) it is tied straight on (`e: {claw}`).
Tied, `L` is the rope's length knot to anchor (path + `TETHER_SLACK`) and the rope is a spring like the rigging line
(`ROPE_EA`, `ROPE_KCAP`, `ROPE_DAMP`, `ROPE_BREAK`): every point of its path is pulled toward its neighbours, so the
knot's wood is pulled toward the anchor and the anchor (or the loader's body) back. {interact} on the device takes
its tail (mode rope, `p.tet`): {raise} hauls it in at `TETHER_HAUL_V` while the tension is under `TETHER_HAUL_MAX`,
{throttle} eases it out, {rig} unties it into the hand, {interact} ties off (the device holds `L`). {interact} on a
claw's knot unties it into the hand; with an end in hand and nothing to tie to, {interact} lets it hang again.

The rope also goes round the intact modules of builds (as boxes: `ropepath.js` takes `{box}` obstacles) and the
standing hydrants (D223), and can be tied round a hydrant (`e: {hyd}`). What it presses on takes the vector sum of
its pull there each tick as a contact force: a module breaks at its `*_BREAK_F`, a hydrant at `HYDRANT_BREAK_F`, a
dormant trunk wakes. Rooted wood it pulls comes out of the ground (`loader.uproot`): a mailbox post at
`MAIL_BREAK_F`, a tree when the rope's turning moment about its base reaches `TREE_UPROOT_K` x its wood's mass. A hydrant pushed with `HYDRANT_LEAK_F` in a tick springs a leak (a jet from a crack on the side away from the push) and pops (breaks off) once that force is held `HYDRANT_LEAK_T` (D224). Handed to a G.O.E. ({interact} on him with the end in hand), the end is gripped (`e: {h, g: 1}`): he walks onto the level line from the trunk out through the knot, grips, and pulls out along it with his legs' `LEG_FORCE` (D225).

Water bags are latex balloons holding their water (a litre is a kilogram): a ball up to `BAG_TEAR_W0` (100 L),
stretching into a teardrop, narrow at the neck, by `BAG_TEAR_W1` (1000 L) (`model/water.js bagShape`, D190: one
outline `x = sin t · sin(t/2)^m, y = e cos t` scaled to hold the water), hung on a short neck under the tie point. The
tie point is `min(L, knot height − neck − height − BAG_CLEAR)` under the knot, so a growing balloon is never let
down to the ground (the rope's end "moves up"). Everyone works that out from the model (`model/water.js
hangLayout`); only structural changes are events (`tether`, `bag`, `hose`, `hydrants`, `hydrant`), and running water goes out as
`bagw` at 5 Hz with aux `wa` naming what drains. Hanging bags pull straight down on the wood at the knot through
`sim.applyForce`, like any other load.

Balloons burst (D190): at `BAG_MAX`; when a drone flies into one or into its tether rope; when the branch the rope
is on breaks off (no longer rooted nor held by a live joint) and its knot has dropped `BAG_CLEAR` (a bag down as low
as it hangs) or `BAG_FALL`; when the bag's own speed changes by `BAG_POP_DV` in a tick; when a moving body first
touches it at `BAG_HIT_V` relative (an upright capsule round it, as bags are not bodies); and when a parted rope
drops it fast enough. A burst is the `bag` event deleting it with `pop: {c, w, col}`; the view splashes from that
(the water in the balloon's shape for a blink, drops, latex scraps, a wet patch drying in `BAG_PUDDLE_T`).

Fire hydrants (D202, replacing D187's spigot and garden hose) stand on the verge just off the +z side of every
street, `HYDRANT_SPACING` apart, one about 7 m along from the job tree. Fire hoses (`HOSE_COUNT`) are rolled up in a
wide drawer under the driver's side of the log truck's bed (`TRUCK.DRAWER`). {interact} at the drawer takes one or
puts the one in hand back; on a hydrant it couples the hose in hand to it (again uncouples). A coupled hose is drawn
from a brass coupling on an outlet along the ground the way its holder walked (each machine keeps that trail). With
it coupled, holding {spray} ({throttle}, the saw not out) sprays: a jet of `HOSE_FLOW` at `HOSE_V` from the nozzle
along the eyes' aim, falling under gravity (`sim/water.js jet`, ray cast along the arc). The first thing it meets is
pushed `HOSE_PUSH` of the water's real push (density × flow × its speed there past the thing, D217): wood through `sim.applyForce`, a person or
loose body as an impulse; it goes through water bags (D203). The shooter is pushed back by the same share of the push at the
nozzle. With the nozzle in hand {interact} on a bag puts it in its neck (`hose: {b}`), where it fills it (`BAG_FILL`)
while its hydrant stands, until someone takes it out or the bag bursts; anywhere else {interact} puts the hose down.
Without a hose, {interact} on a bag with water lets the water out (`BAG_DRAIN`), and on an empty one unties or picks
it up. With the saw out, {raise} on a bag looked at plants the bar against it (D203), and running the chain
({throttle}) bursts it.

A hydrant is a fixed body. Anything moving except a person that pushes on it with `HYDRANT_BREAK_F` in a tick breaks
it off (what hit it gets back the velocity it had before the step, so it ploughs on): the `hydrant` event marks it
broken and puts its top in `world.droneBits` (k `hyd`), a loose body of `HYDRANT_MASS` thrown up at
`HYDRANT_LAUNCH_V`; the standpipe is left, and out of it a fountain, a jet straight up to `FOUNTAIN_H` carrying
`FOUNTAIN_FLOW`, pushing what is over it by the same rule with its own share `FOUNTAIN_PUSH` (D203: a chipper rises
10 ft in 4 s), until the water company comes after `FOUNTAIN_T` and closes the valve over `FOUNTAIN_SHUT`, the jet's
speed and flow falling with it so the fountain sinks to nothing. The fountain draws in what touches its column
(`FOUNTAIN_PULL_R` round the axis, up to where the water reaches now; D217), like a ball held in a jet of air: a
sideways pull of `FOUNTAIN_PULL` per m off the axis less `FOUNTAIN_PULL_DAMP` times its sideways speed, as an
acceleration (any mass alike), times how far open the valve is; over the top `FOUNTAIN_FREE` of its height it fades
to nothing, so what gets up there can fall off. Because the push goes with the water's speed past what it meets, a
rider settles where the push holds its weight (a person about half a metre under the top) instead of being flung past.
It costs `HYDRANT_COST` (damage) and gives the culprit the "Sorry, Hydrant!" sticker. Hydrant water is billed at
`WATER_PRICE_GAL`, the fountain at `FOUNTAIN_PRICE_S` dollars a second (times how far open the valve is). Aux `wa.s` / `wa.f`
give each jet's and fountain's time of flight to what it met (and `wa.f` how far open the valve is), so every machine draws it ending there.

A drone that flies into a tether or the rigging line
breaks, and the rope parts: a tether comes down and its bags burst.

### 6.6 Breakable structures: sheds, fences and houses

Structures (`model/builds.js`, `sim/builds.js`, `view/builds.js`) are built
from **modules** glued together. A module is one unit, made of parts
(boards: boxes in the module's frame, from the module's `shape`). A shed
is one module, put up by the yard plan (6.8) in a lot's back corner. A fence (`fence:<style>`, n sections) is one module
per section, each with its first post (the last also has the closing post;
a run that starts or ends on a post another run already put up leaves that
one out), each glued to the next and standing on the ground. Styles: `rail2`
(two-rail: square posts, two boards on edge, 2.44 m sections), `split` (split
rail: rough posts, three split logs, 3 m), `privacy` (6 ft: three rails,
pickets on the good face, 2.44 m). A run on a lot line has as many whole
sections as come closest to the style's span, stretched to fit (`span`).

A **house** (`kind: 'house'`, spec `h`) is a grid of rooms, `nx` × `nz`, one
or two storeys, sometimes with a front corner left out (an L), with a gable
roof whose ridge runs along its length. Each room is a module: a floor, walls
of panels on its outside edges with a window (the front room in the door's
column has the door and a window), an inside wall with a doorway on its +x
and +z edges where it has a neighbour, and on the top storey the walls go up
to the roof (stepped strips under a gable) and it carries its own roof
boards. Rooms are glued to their neighbours on the storey and to the room
below; the ground floor is glued to the **foundation**, a module of concrete
slabs that stands on the ground and never breaks (`breakForce` ∞). So a room
only comes loose when every glued path from it to the foundation is gone.
Siding and roof colours are picked per house in the view.

- **Intact** modules have no physics of their own: their parts are colliders
  on the body the module is in, so things bump into them and nothing else.
  Parts turned alike that line up face to face are merged into one collider
  (`modProxies`: wall panels into a wall, pickets into a panel, a window's
  sill, glass and lintel into a column), because Rapier's step grows with the
  number of colliders even when they never move: a neighbourhood is about
  4 000 boards but 1 800 colliders. The parts come back when it breaks.
  Modules joined to a module that stands on the ground (`ground`), directly
  or through intact glue, are in the build's fixed body.
- **Breaking.** Each tick the contact forces on an intact module from wood,
  or from loose parts and bodies of a build, or from the chipper or its
  wrecked parts, are added up; players do not count. At `SHED_BREAK_F` (shed), `FENCE_BREAK_F` (one
  fence section) or `HOUSE_BREAK_F` (one room) the module breaks (`smash` event) and each part becomes a
  loose body where it was, moving as the module was. It gives way rather than
  stopping what hit it: that body gets back its velocity from before the step,
  so it ploughs on into the boards. Everything after is ordinary physics: the
  boards start a few millimetres apart, so with nothing pushing they would
  stand; hit, they slump and are knocked about by what hit them.
- **Glue.** After a break, intact modules no longer held by the ground
  through intact glue move together as one loose body (new id), with the
  velocity of the body they were in. A loose body also breaks on the ground,
  so a storey whose lower storey was smashed falls and comes apart where it
  lands. Kind `stack` (two sheds, one glued on the other) exercises this; it
  is not put up by default.
- **Sync.** Loose bodies and parts are ordinary snapshot transforms; the
  `smash` event carries their ids and the pose the module's body had, so a
  client draws the parts where they were until their first transform.
- **Freezing (D94).** `DEBRIS_FREEZE` s (60) after a loose part or loose
  group is made, once it moves slower than `DEBRIS_FREEZE_V` (or at twice
  that age regardless), the host emits `freeze` `{b, list: [{id, p, q}]}`
  (one per build, checked twice a second): its body and colliders are
  removed and `b.still[id]` keeps the pose it rests in. It is scenery from
  then on: drawn where it lies, nothing collides with it (wood, players,
  the chipper all pass through), it is never in a snapshot again, and a
  late joiner draws it from `b.still`.
- **Reset.** A new tree puts the builds up again, intact (`builds` event).
- **Welcome.** Parts are left out of the welcome's builds; every machine makes
  them again from the module's shape (`packBuilds` / `unpackBuilds`).
- **On the ground.** A shed or house gets a level pad (6.7) and stands at
  the highest ground under its footprint, a house `HOUSE_RAISE` above it on
  its foundation, which reaches 0.3 m below the lowest ground under it. A fence follows the ground in steps: each
  section is level at the lower of its two posts (`ys` in the `builds` list),
  so its posts sink deeper on the uphill side.

**Mailboxes (D212).** Each house may get one (`YARD_MAIL`, its own random
stream per lot) where its driveway meets the street, 0.55 m beside the
driveway (else beside its path, else in front of its door), clear of
everything, its box's door about 0.15 m in from the street; a front fence
leaves a gap for it. A mailbox is two things:

- **The post is wood**: a stand of kind 2 (`MAIL` and `mailSegs` in
  `model/stands.js`): a 4x4 post (`POST` 0.09 m) set `SINK` 0.3 m into the
  ground and standing `H` 1.2 m, an arm out toward the street at `ARM_Y`
  1.0 m, `ARM` 0.46 m long, and a 45° brace under it. Dormant like a yard
  tree or a pole until someone saws, climbs or grabs it; then ordinary wood.
  It is **square lumber**: its segments carry `sq` (the angle its first face
  looks, from the bundle's u toward v). The fibres are those of round wood
  of the same cross-section (`squareR`), and the view draws the section as
  the square of that area: skin rings follow the square (sharp edges, each
  face its own normal), and cut faces put every fibre's cell on the square by
  the concentric (Shirley-Chiu) map, which keeps area, so no wood is drawn
  that the fibres do not account for. Colliders stay round. The house number
  (`lb` on the post's segments: text, top of its first digit, the side faces'
  normal) is painted in silver 3x5 dot digits down both faces square to the
  arm, and goes where the bark goes.
- **The box is a build** (`kind: 'mailbox'`, one module `mbox`, `MBOX` in
  `model/builds.js`): black steel sides, floor, a rounded top in four slats,
  back, door with a latch, a red flag up, and the mail inside (letters, a
  magazine, a parcel). It breaks at `MAIL_BREAK_F` like a fence section.
  Smashed, it bursts: its mail is thrown away from where it was hit at
  `MAIL_SCATTER` of the closing speed (its sheets at half that), every which
  way, and paper falls against `MAIL_DRAG` air drag. It sits on the post's
  arm: while the post is dormant, or awake with standing wood under the box,
  it stays put; once the wood under it is gone or loose it comes loose as one
  body (`loosen` event) and rides or falls off whatever is left.
- **Money and stickers.** `MAIL_COST` once a mailbox, when its box is
  smashed or its post felled (half its wood off), whichever comes first;
  sawing into the post costs like a yard tree's wood. "Sorry, Mailbox!" to
  whoever's wood, chipper or loader smashed the box, or who sawed the post
  down.

**Parked cars (D138)** are builds too (`kind: 'car'`, `CAR` in
`model/builds.js`): four modules, the body (floor, doors, seats and the
four wheels; it stands on the ground) with the cabin (roof, pillars and
glass), the bonnet (engine, wings, grille, bumper, headlamps) and the boot
glued to it and to each other. Each breaks at `CAR_BREAK_F` and costs
`CAR_COST`; loose parts weigh `CAR_DENSITY`. A wheel is a box to the physics
and drawn round. Paint is picked per car in the view. A car is set on its
four wheels, tilted to the ground under them. Whoever's wood (or chipper, or
loader) broke one gets the "Sorry, Car!" sticker.

### 6.7 The ground: hills and ledges

The ground (`model/terrain.js`) is a square height field, `TERRAIN_SIZE`
across with a height every `TERRAIN_CELL`, centred on the tree. It is made
from a **spec** (seed, the `TERRAIN_*` settings and a list of pads), sent in
a `terrain` event and in the welcome; every machine builds the same grid from
it. `world.terrain` null is flat ground at y = 0 (the slab the engine tests
use: the harness keeps it, `Sim` option `terrain: true` turns it on).

- **Hills**: three octaves of seeded gradient noise added together (noise, not
  sine waves, so they never repeat): big swells `TERRAIN_HILL_H` from their
  lowest troughs to their highest crests and `TERRAIN_HILL_W` from top to top,
  smaller hills (`TERRAIN_HILL2_H/W`) and bumps (`TERRAIN_HILL3_H/W`) on them
  (D204). A spec with only `hillH, hillW` (before D204) still builds the old
  ground.
- **Grade**: the whole ground falls `TERRAIN_GRADE` (m per m) toward the
  compass bearing `TERRAIN_GRADE_DIR` (0 north = −z, 90 east = +x; 135 is
  northwest to southeast); negative rises that way (D204).
- **Retaining walls** (D204): `TERRAIN_WALLS` of the ledges (chosen per
  stretch of sharp ledge face, seeded) get a wall of concrete blocks along
  the face, a build of kind `wall` (6.6) with one module per ~1.6 m section.
  `model/terrain.js ledgeLines` traces the faces (marching squares over the
  ledge field); `model/walls.js planWalls` fits each section to the finished
  ground (blocks on the lower ground in front of the face, soil backfill over
  the face, top just above the upper ground) and leaves it out where a pad or
  street has levelled the step or anything else stands there. A section
  breaks at `WALL_BREAK_F`; whatever of it starts inside the ground (the
  backfill, the footing) stays put, the blocks above fall.
- **Ledges**: a stair over a second noise field, `TERRAIN_LEDGES` levels of
  `TERRAIN_LEDGE_H`: flat treads, and a riser (`TERRAIN_LEDGE_SHARP` of the
  gap between ledges, so about a cell wide) wherever the field crosses a
  level; they wind about `TERRAIN_LEDGE_W` apart. A third field eases about
  `TERRAIN_LEDGE_GAPS` of each ledge's length into a slope you can walk up,
  so no hollow is walled in.
- **Pads**: level ground `{x, z, r, blend, y, yAt}`, flat within r and
  blending into the natural ground over `blend`, at y, or the natural height
  at `yAt`, or at its own middle. Houses (out to their porch), sheds and
  patios get one (a patio at its house's height), from the yard plan (6.8).
  The tree, its paving and the chipper do not: the work area is the natural
  ground, ledges and all (the owner: "complexity creates intrigue").
- **Queries**: `heightAt(x, z)`, `normalAt`, `slopeAt` and `range(points)`
  (lowest and highest ground over a footprint) on the model, and
  `sim.groundY` / `sim.groundN`, which also work on flat ground. Heights
  between grid points follow the collider's own triangles (each cell split
  along its (x1, z0)–(x0, z1) diagonal), so `heightAt` is exactly the surface
  things rest on.
- **Physics**: a Rapier heightfield collider. A heightfield is a surface
  with nothing under it, unlike the 1 m slab of the flat ground, so every
  dynamic body looks `TERRAIN_CCD` ahead for contacts (soft CCD) on terrain.
  Without it, sticks dropped at 12 m/s went through.
- **What sits on it**: pavers lie on the ground under their middle (the
  physics surface is the ground itself, as before); the chipper is parked
  with its wheels on the ground and its tyre model works in the ground's
  tangent plane (a braked tyre sticks to the spot where it stopped until its
  grip is exceeded, so it does not creep down a slope); chip piles sit on the ground; players spawn 1.2 m
  above it, and a new ground lifts anyone it would bury.
- **Reset.** A new tree makes the ground again from the current settings
  (and `TERRAIN_SEED`, which the world seed word sets; see 6.9), before the pavers, chipper and builds.
- **Divots** (D209, D218, `sim/divots.js`): all or nothing. A blow's force,
  effective mass x closing speed over `DIVOT_T`, over the area that strikes (its
  end face plus a 2r strip along it within `SOIL_GIVE` of the ground) at
  `DIVOT_P` or more on bare ground is a `divot` event: a dulled teardrop pointing
  the way the strike went, one flat dirt colour, and `DIVOT_CLODS` dirt clods
  (droneBits k 'dirt') that freeze like debris. The ground does not change shape.
  Paving cracks instead (sim/pavers.js). A divot breaks every buried line under
  it (6.7a).

### 6.7a Buried lines (D218)

`model/pipes.js` holds world.pipes: water and gas mains under each street,
hydrant laterals, a water and a gas service to each house (meter lids, gas
meters), the metal detector's holder and the yard flags. `sim/pipes.js` lays
them out once (a 'pipes' event), breaks them where something digs (a divot, a
stump ripped out: 'pipe' events), runs the gas flames (aux `pp.j`) and burns
players in them (`players.burn`, like a shock), and handles the detector case on
the truck and the flags. Broken water lines are fountains in `sim/water.js`.
`view/pipes.js` draws lids, meters, flags, flames and the held detector; the
pipes themselves are never drawn.

### 6.8 Yards

`model/yards.js` plans a neighbourhood round the tree from a seed
(`YARD_SEED`) and the `YARD_*` settings, as a pure function: the host plans
it before the ground is made (the plan's pads go into the terrain spec), then
puts it up through the ordinary `builds` and `pavers` events. Flat ground
(the engine tests) gets no yards.

### 6.9 World seed

One word drives every procedural part of a new world (`model/seed.js`,
D82). The game starts with a random eight-letter word of alternating
consonants and vowels (ph, ch, th, sh and wh count as consonants), rerolled
if a rough word filter finds something rude in a normalised spelling (ph is
f, c and ck are k, and so on). The lobby and the Tab menu show it and let
the player type their own or reroll. Just before a tree grows, the host
hashes the word into `TREE_SEED`, `TERRAIN_SEED` and `YARD_SEED`; the yard
trees already take their seeds from the yard plan. The word travels on the
`terrain` event, so every machine's Tab menu shows the seed of the world in
play. An empty word leaves the three numeric seeds as they are, which is
what the engine tests use. The word is not remembered between visits.

- **Lots**: blocks of lots along x, separated by `YARD_STREET` streets; a
  block is two rows back to back, each facing its own street, sharing their
  lot lines. Lot width goes from `YARD_LOT_MAX` at density 0 to
  `YARD_LOT_MIN` at density 1 (±15 %), depth about 1.4 × width. Lots reach
  `YARD_EXTENT` from the tree (0: only the tree's lot).
- **Streets** (D92) run along x across the whole ground, one in front of
  each row of lots. They are flat asphalt: level across, a gentle grade along
  (the ground averaged over `STREET_SMOOTH` either way), blended into the
  hills over `STREET_BLEND`, drawn dark grey with a dashed centre line.
- **The tree's lot** is a lot like the others, the same size for the
  density, placed so the tree stands anywhere in it (D113): its trunk, as
  it leans, up to `POLE_HEIGHT`, only has to be `YARD_TREE_EDGE` inside the
  lot's lines, so it can be right by a fence, the street or the house. It
  starts with that trunk taken (plus `YARD_TREE_CLEAR`), then gets its
  house, then usually paving round the trunk (6.4, as big as there is room
  for, at least three cells beyond the pit) and the chipper (6.5); then it
  is filled like any lot, other trees included. A house takes only itself,
  its porch and its sidewalk, so trees can stand in front yards; a
  sidewalk that would run into something is left out. A drop (6.10) comes
  from the nearest pole whose line to the house passes no trunk.
- **Pruning at planting** (D113, `model/prune.js`): when the trees are
  planted, any branch (never a trunk) that would grow into a build module,
  a power line, another tree's trunk or a pole, or the ground, is cut off
  with everything beyond it. The job tree's segments are cut on the host
  before its `tree` event; the other trees' cuts go out in a `prune` event
  (`stand.cut`, indices in the generator's order) so every machine draws
  them alike.
- **Fitting**: everything on a lot goes only where it fits, inside the lot
  and clear of what is already there (rectangles in the lot's frame): a
  house tries smaller sizes and other positions, a shed the other corner,
  and what fits nowhere is left out.
- **Each lot**, with chances that rise with `YARD_DENSITY`: a house facing
  the street (usually on the tree's lot), set back 3–6 m, with a paver porch
  at the door, a paver sidewalk to the street, or both; a patio behind it; a
  shed in a back corner, door toward the house; and, with chance
  `YARD_FENCE`, a fence of one style round its sides and back, sometimes
  along the front too with a gap at the path (and at the driveway). A lot line is fenced once.
- **Driveways (D138)**: a lot with a house gets one with chance
  `YARD_DRIVE`, where it fits: `DRIVE_WIDTH` of concrete slabs from the
  street, beside the house back to its middle, else in front of it clear
  of the path and porch, long enough for a car. With chance `YARD_CARS` a
  car is parked on it near the house end, usually nose in. Driveways and
  cars come from their own random numbers (seeded by the lot), and are
  planned after the house, porch and path, before the patio, shed, fence
  and trees, which then fit round them.
- **Other trees** (`model/stands.js`, D74): about `YARD_TREES` per lot,
  wherever there is room after everything else. Until a player saws,
  climbs, grabs or rigs one it has no wood: every machine draws it from its
  shape numbers and the host gives it only trunk colliders. Then the host
  grows its wood for real with wider fibres (`YARD_TREES_PITCH`) and it is
  an ordinary rooted tree.
- **The job tree** carries an orange spray-painted X, `MARK_HEIGHT` up on
  the side facing its street (`world.mark`), drawn as paint on its bark.

---

### 6.10 Power lines (D110)

Wooden utility poles (`POLE_HEIGHT` 10 m, `POLE_DIAMETER` 0.3 m) stand
`POLE_SPACING` (35 m) apart along every street, 0.7 m inside the asphalt
edge (`model/yards.js planPoles`; a pole within 5 m of the chipper is left
out). They are yard trees of kind 1 (`model/stands.js`): dormant until
someone saws or climbs one, then fibre wood like any other, segments marked
`pl` (drawn as creosoted pole wood). Players can spur in and lanyard onto a
pole like any trunk (D115; D110 had them unclimbable). North American style (D114): a
wooden crossarm (8 ft) across the street 0.3 m under the top, held by two
45° braces, all wood, with three phase conductors on pin insulators (two
on the street side) and a neutral on a spool 2.4 m under the arm, running
pole to pole. A pole that feeds houses (the nearest within `DROP_MAX` of
each house's front) carries a transformer can on the side of its first
house, tapped from the nearest phase; a service drop runs from the can to
each house. The neutral is grounded: it never shocks, sparks or flashes.
Hardware (insulators, spool, can) is drawn only, from `world.lines.hw`,
and rides on the wood it is fixed to (`POLE` in `model/stands.js`).

The model (`model/lines.js`) holds only the ends and which links have
snapped; the host (`sim/lines.js`) simulates each line as a chain of points
`LINE_LINK` apart (XPBD, links pull but never push, `LINE_EA` stiffness,
`LINE_KG_M` mass, `LINE_SLACK` extra length). Points collide with the
ground and with wood as cylinders; the line pushes back on loose wood, so
a sawn pole hangs on its lines. The pull at an end on loose wood is taken
implicitly, a spring and half-critical damper on the wood's effective mass
at that point (so a crossarm tip cannot ring up a pole twisting about its
length). A link whose tension passes `LINE_BREAK_F` (30 kN; a service drop
`DROP_BREAK_F` 8 kN) snaps; an end on a house comes away
when its room breaks or moves; sawing through a line cuts it. Points travel
in aux `ln` (cm) while they move, so clients and a new host after handover
have them; a machine with none draws a line hanging at rest.

Every line but the neutral is live, downed or not. `LINE_DEAD_T` (30 s)
after a line first comes down the host sends a `dead` event and its ends
stop sparking, but it still shocks (D122; the tick it came down is in the
model, so a new host keeps the count). Touching a live one hurts a player and throws them back
(`SHOCK_KNOCK`, `SHOCK_LIFT`); a player already hurt goes down; a climber
comes off the tree. A snap makes a big white flash with a light and a halo
that keeps its size on screen; a touch makes a smaller one; downed ends on
the ground spark. Damage: `LINE_COST` per line the first time it breaks,
`POLE_FELL_COST` for a felled pole.

**Lights at night (D119).** Every pole carries a streetlight (hardware
`LAMP`, fed from its middle phase), every house a porch light by its front
door, and a house's windows glow; each comes on at its own point of dusk
and goes off at dawn, while the grid feeds it. The grid: each line but the
neutral joins two nodes (`g`), power comes in at the first pole of each
street (`lines.src`) and flows along whole lines (`powerState`); a house is
fed while its drop is whole and its can has power. A snapped span darkens
every light past it. Drawing is cheap on purpose (view/lamps.js): flat
lenses, glows and additive ground pools for all of them, real lights only on
the `LAMP_LIGHTS` nearest the eye.

## 7. Controls

Vertical look is **inverted** (`INVERT_Y`): pushing the mouse or stick
forward looks down. The same applies to tilting the saw.

The HUD and lobby name controls for whichever device was touched last
(`Input.device`); host-side prompts use `{tokens}` (`hud.js`).

| Action | Keyboard / mouse | Gamepad (standard mapping) |
|---|---|---|
| Move; climb along / around the stem | ESDF (E forward, S left, D back, F right) | left stick |
| Look | mouse (click to capture) | right stick |
| Lanyard (hold `LANYARD_TIME`, 2 s): spur in on the wood looked at, or move the lanyard there | R | X |
| On the ground (press): grab the wood looked at / let go of it (a short rope from the hands to that point; pulled harder than `GRAB_MAX`, it tears out of the hands). On the rope tail: tie off (let go of it). At the chipper: with wood in hand, feed it in; at its grip, take hold of it to tow it | R | X |
| Rigging (press): hang the block on the wood looked at; with a block hung, tie the rope to the wood looked at, or take the block down when looking at it; looking at the knot, untie. Near the lowering device, looking at no wood with a rigging action: take the rope tail (D117) | W | Y |
| Punch the wood looked at (press; presses faster than `PUNCH_DECAY` stack up to `PUNCH_MAX`) | G | RB |
| Let go of the tree (hold `LETGO_TIME`, 4 s) | C | B |
| Jump | Space | A |
| Plant the saw on the wood looked at (hold); the look controls then pivot the bar | right mouse | LT |
| Press the bar forward (chain runs) | left mouse | RT |
| On the rope tail: ease grip / haul in / wraps | left mouse / right mouse / ↑ ↓ | RT / LT / D-pad ↑ ↓ |
| Settings menu | Tab | Back |
| Take a tube salad (at a chipper's rack) / give it (looking at a player) | R | X |
| Water bags and fire hoses (D187, D202): take a bag (chipper's bag rack), tie it on (a tether's end), put it down; take a fire hose (drawer under the truck bed, driver's side) or put it back, couple / uncouple it (a hydrant), put its nozzle in the bag looked at, put it down; with no hose, let a bag's water out, or untie / pick up an empty one | R | X |
| Spray the coupled fire hose in hand (D202) | left mouse | RT |
| Flying the drone: hang a tether rope over the branch below | T | D-pad ↓ |
| A tether's end (D222): take it (its tie point, no bags on it), tie it off on standing wood or the loader's claw, let it hang again; take a tied-off tether's tail at its device; untie it from the claw | R | X |
| On a tether's tail: haul / ease / untie and take the end / tie off | right mouse / left mouse / W / R | LT / RT / Y / X |
| Eat the tube salad in hand | left mouse | RT |
| Respawn player | Tab menu button | Tab menu button |
| Get on the grapple loader (looking at it) | R | X |
| On the loader: drive and turn / grab and lift, or let go and lower / get off | ESDF / R / Space | left stick / X / A |
| Chat box (D172): open / send / close / scroll; while open the player stands texting and the game takes no input | Enter / Enter / Esc / wheel | Start / Start / B / right stick; D-pad ← → quick lines; Steam Deck keyboard: STEAM + X |

**Touch** (`src/touch.js`, D61): a floating stick under the left thumb;
drag on the right to look (or pivot the planted bar); one big context
button for interact, labelled with what it will do now (hold it to spur in
or move the lanyard); Rig, Punch, Let go (hold) and Saw appear only while
the prompt offers them; Saw is a toggle, and Cut (hold) appears on the left
while it is on; on the rope tail a spring-centred slider hauls (up) and
eases (down), with Wrap + / − beside it; ⚙ top right (Respawn player is in its menu), the drone button under it and the chat button under that; Eat salad while holding one. On by default
on touch-first screens; `?touch` / `?touch=0` force it.

There are no tools to switch between: the chainsaw, the rigging and the
lanyard are all to hand, and what a button does depends on what is looked
at. A held action shows a ring filling round the reticle (`ch` in the
player's aux); letting go of the button or looking away cancels it, and the
button has to be released before it can start again. LB, Q and A are free.

**The Tab menu** (`src/view/menu.js`) has a slider and a number box for
every variable worth iterating on: chainsaw and look sensitivity, inverted
look, bark and foliage visibility, fibre drawing and colouring, fibre
strengths, tension and compression deformation, stretch limits, cutting
rate, climber mass, the shortest branch that stops a lanyard, rope friction.
A **New tree** section holds height, trunk diameter, branch density, branch
length, fibre density (fibre width, and the most fibres across a stem),
fibre segment length and a shape seed, with a button that clears all wood
and grows a tree from them (host only; it reaches clients as `reset` +
`tree`).
Each row edits one key of `CFG` in place and is remembered in localStorage.
Wood, saw, climber and rope values only act on the host. Adding a variable
is one line in `ROWS`.

Rigging: *rig* on a stem hangs the block first, then *rig* on another stem
ties the end; *rig* on the knot unties.

---

## 8. Known risks

1. **Players who cannot connect directly.** WebRTC needs a relay (TURN) when
   both sides are behind symmetric NAT / CGNAT (mobile hotspots, some ISPs,
   offices, campuses). PeerJS's default config includes its own free TURN
   servers, but they are best-effort and unguaranteed. Mitigations in order:
   `?ice=` lets a group paste in a free TURN service's credentials (e.g.
   Cloudflare's or Metered's free tier) without code changes; a VPN overlay
   (Tailscale/ZeroTier) always works; same-LAN play always works. The lobby
   must show connection state and a plain-language failure message, never
   hang silently.
2. **The public PeerJS signaling server** is a free community service: it can
   be down or rate-limited, and room IDs are guessable. `?signal=` is the
   escape hatch. It could not be reached from the development sandbox, so
   its availability is **unverified** — first real test is on the Deck.
3. **Host tab in the background.** Browsers stop `requestAnimationFrame` and
   throttle timers in hidden tabs; the host's sim would freeze for everyone.
   Prototype: the HUD warns. Fix (task P2-8): drive `sim.step` from a Web
   Worker timer when hidden.
4. **Steam Deck performance.** Budget at 60 Hz: sim ≤ 4 ms, render ≤ 8 ms.
   - Sim: the stiff solve touches every fibre of the rooted tree each tick
     (≈ 2000) and costs ≈ 0.1 ms on the dev machine; a live bundle is one
     6×6 solve over ≤ 225 fibres. The saw probe is per-fibre only near the
     bar. Rapier cost is dominated by dynamic pieces with many cylinder
     colliders in contact. Mitigations: debris removal, sleeping.
   - Render: per piece, one merged bark geometry and one instanced mesh of
     fibre boxes (debug view); one 1024² shadow map; pixel ratio capped at 1.
   - WASM is single-threaded; that is fine at this scale.
5. **Steam Deck input.** In Desktop Mode the Deck's controls are mapped to
   mouse/keyboard and the Gamepad API sees nothing. The browser must be added
   to Steam as a non-Steam game and launched from Game Mode (or have a
   gamepad layout applied). This goes in the README, not the code.
6. **Latency on the client's own avatar.** No prediction, so a client feels
   their ping in movement (not in looking). Fine on good links for a slow
   game; if it is not, add prediction for ground walking only (task P2-9).
7. **Live-bundle solver.** Each live bundle is solved on its own; a chain
   of several live bundles in a row (a hanger hanging from a cracked limb)
   is only loosely coupled and could chatter. Loads fed back to the tree are
   smoothed for that reason. If it misbehaves, raise the deformation settings (softer
   fibres) before touching the solver.
8. **Explicit rope spring stability.** Light loads on short stiff ropes can
   oscillate; stiffness is clamped by load mass. If rope jitter shows up,
   lower `K_CAP` before changing the model.
9. **Joint overlap.** Pieces joined by a live bundle do not collide at the
   joint, and do not start to until they have moved apart, so a butt can
   pass through its own stump.
10. **Fibre count.** ≈ 2000 fibre instances for one tree is nothing; a site
    with ten trees needs the debug view limited to nearby trees.
11. **Cheating/trust.** None. The host is trusted. Friends-only game.

---

## 9. Build plan

Phase 2 (the risky core) was built in the foundation session; its state is in
`docs/STATUS.md`. Everything below is sized for one sitting by a model that
should **not** need to redesign anything. Rules for every task:

- Read `CLAUDE.md` first. Tunables go in `config.js`. Structural changes are
  events. The view contains no rules.
- Finish = the page loads with no console errors, solo host works, and a
  second tab can join and see the change. Update `docs/STATUS.md`.
- If a task seems to need a change to sections 1–5, stop and write the
  problem in `docs/DECISIONS.md` instead of improvising.

### Phase 3 — make the core solid

| ID | Task | Where | Done when |
|---|---|---|---|
| P2-1 | **Tune on a real Deck.** Play each prototype step; adjust with the Tab menu, then copy the values into `config.js` (`MOR`, `COMP`, `FIBRE_*`, `CUT_RATE`, thresholds, rope μ). Record changes. | `config.js` | A top-cut swings, a snap cut drops, a notched trunk falls on line. |
| P2-2 | **Stuck saw.** A pinched bar stays in the kerf as a prop until the load changes, instead of backing out freely. Pinch for live bundles (contact force on the fibres the bar lies between). (Cutting ropes and lanyards is done.) | `saw.js` | Demonstrable. |
| P2-3 | **Loads on fallen pieces.** For dynamic pieces, build the load list from gravity + contact-force events and run the same beam pass and bundle solve, so logs pinch when bucked and limbs snap on landing. | `structure.js` | Bucking a log supported at both ends pinches a top cut. |
| P2-4 | **Climbing line.** A second tension path: anchor in the tree, end node on the player body. Lets a climber hang, descend, and be caught. Reuses `rope.js`; player gets a `hang` mode. | `rope.js`, `players.js` | Unclipped fall is arrested; shock feeds Δv. |
| P2-5 | **Multiple ropes; natural-crotch node.** Generalise the single rigging line to a list. Add a node type with fixed μ and wrap angle from span geometry. | `rope.js`, `world.js` | Two lines at once; crotch-rigged load is harder to lower. |
| P2-6 | **Pull line.** A rope whose tail node is a walking player: tension pulls the player and the tree. Used to commit a back-leaning fell. | `rope.js`, `players.js` | Ground player pulls a hinged trunk over. |
| P2-7 | **Injury consequences.** `hurt` limp, `down` state with carry/rescue stub, job-failed banner. Rope-burn and struck-by wired to Δv. | `players.js`, `hud.js` | Each state reachable and visible to both players. |
| P2-8 | **Hidden-tab host.** Worker-timer fallback for `sim.step`. | `main.js` | Host tab hidden, client keeps moving. |
| P2-9 | **(Only if needed) predict ground walking** on clients; host stays authoritative, client blends to snapshots. | `main.js`, `snapshot.js` | — |
| P2-10 | **Lobby polish.** Connection state, readable errors, copy-link, TURN field. | `index.html`, `net.js` | A failed join says why. |

### Phase 4 — the job loop (vision items; design room already left)

| ID | Task | Hook that already exists |
|---|---|---|
| P3-1 | Site props: house, fence, car, lines as fixed bodies with damage thresholds on contact force | contact-force events → thresholds, same as players |
| P3-2 | Second and third tree species: generator presets, per-species `MOR`/density | `treegen.js` params, `config.js` materials |
| P3-3 | Dead/defective wood: per-fibre strength (rot pockets, included bark) | a strength array on the bundle, used in `analyse` and `liveStep` |
| P3-4 | Job clock: daylight, fuel, saw wear, wages | new `src/sim/job.js`; state in aux |
| P3-5 | Procedural sites, slopes | `World` already takes any segment list; ground becomes a heightfield collider |
| P3-6 | Bidding, economy, hiring, vehicles, skid steer, neighbours, weather (wind = distributed load on foliage in the load list) | out of prototype scope |

### Not planned, on purpose

Automated tests outside the browser (in-game tests are proposed in
`docs/TESTS.md`); a build step; a server; soft-body ropes; a tree that is
live (per-fibre springs) everywhere all the time; client-side simulation.
