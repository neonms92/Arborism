# Decisions

Calls that could have gone either way. Newest at the bottom. Add to this file
instead of silently changing direction.

**D1 — Keep Three.js + Rapier.** No clearly better free option. Babylon
bundles a heavier engine for no gain; Jolt's WASM port is larger and its
strength (many-body joints) is something we deliberately avoid (D2).

**D2 — The tree is one rigid body with analytic stress, not jointed bodies.**
Jointed segments would give visible flex for free, but cost hundreds of
bodies, solver jitter, and Rapier's JS API gives no reliable joint reaction
forces to break on. Analytic beam bending gives real numbers (MPa) per
section, is O(n), and is trivially explainable to the player through the
stress overlay. Cost: no physical flex. Cosmetic sway can be added in the
view from the utilisation value later.

**D3 — Clients do not simulate or predict.** The host moves everyone. Only
camera look is local. Cuts the netcode to "events + transforms" and removes
every desync class. Cost: a client's own movement lags by their ping.
Acceptable for a slow, deliberate game between friends; revisit (P2-9) only
if Deck testing says otherwise.

**D4 — Overload breaks and saw cuts share one section model.** A fibre-cell
grid per cross-section with tear / hinge / free rules. More work up front
than "if stress > limit, detach", but it is what makes notches, hinges,
pinching, peel-outs and green-wood breaks fall out of one mechanism instead
of seven scripted ones.

**D5 — Ropes are tension paths, not particle chains.** Pulleys and capstan
friction are exact and cheap in a path model and miserable in a particle
model. Cost: spans are straight and pass through branches. Accepted for the
demo.

**D6 — The lanyard is rules, not physics.** A flag plus "cannot pass a
union, needed for the saw, you ride what you are tied to". A simulated
flip-line around a trunk would be a large effort for little added drama.

**D7 — Libraries are vendored in the repo (≈6 MB).** No CDN dependency at
runtime, works offline/LAN, versions pinned by construction. Cost: repo
size. Update by re-copying from npm (see CLAUDE.md).

**D8 — Button presses travel as counters on the unreliable channel** rather
than as reliable commands. One channel for all input, no ordering questions,
loss-proof.

**D9 — Snapshots are hand-rolled binary; everything else is JSON.**
Transforms are the only high-rate data. JSON elsewhere keeps the protocol
readable for the next model.

**D10 — GitHub Pages serves the repo root from a branch, no Actions
workflow.** There is no build, so "deploy" is "push". `.nojekyll` stops
Jekyll from touching files. Pages has to be switched on once in repo
settings (see CLAUDE.md) — that cannot be done from code.

**D11 — PeerJS public signaling is assumed, not verified.** The development
sandbox blocks `0.peerjs.com`, so it could not be checked. Networking was
tested against a local `peerjs` server through the same code path
(`?signal=`). If the public server proves unreliable, the cheapest free
replacement is a Cloudflare Worker running PeerServer-compatible signaling;
that would need the owner's account, so it is not done here.

**D12 — The vendored PeerJS has a one-line patch.** PeerJS maps
`reliable:false` to `{ordered:false}`, which still retransmits; it offers no
way to request a lossy channel. `vendor/peerjs/peerjs.min.js` is patched so
`reliable:false` creates the channel with `{ordered:false, maxRetransmits:0}`.
Stale snapshots must be dropped, not queued. Re-apply the patch if PeerJS is
ever updated (the `sed` line is in CLAUDE.md).

**D13 — Kerfs close only when the wood beside them crushes.** (Extended by D51.) First version
let every closed kerf share compression elastically; that pinched every cut
on a big trunk just from the tree's weight. A real kerf is an 8 mm gap and
elastic strain is microns. Now the intact wood carries everything until it
passes `COMP`; only then do kerfs carry load and clamp the bar. Matches what
sawyers see (undercuts pinch past a third; back-leaners sit back late).

**D14 — Hinge resistance is tied to the moment that formed the hinge.**
A cap based only on strip dimensions could equal the driving moment and
leave a tree frozen on its hinge. Capping at half the driving moment means
a hinge always commits, slowly at first.

**D15 — Game `MOR` is 30 MPa, not clear-wood 50.** With real strength a
climber cannot break anything they can stand on, which is true to life but
leaves the climbing with no teeth. 30 MPa plus a bounce factor while moving
(`CLIMB_BOUNCE`) makes the last metre of a limb genuinely risky without
making big wood fragile.

**D16 — The demo tree leans 6–8°.** A balanced tree cannot be felled without
wedges or a pull line, neither of which exists yet. The lean gives felling a
right and a wrong direction today.

## Rework requested by the owner (fibres, saw, lanyard, first person)

**D17 — Wood is fibres from the first tick; D2 and D4 are superseded.**
The owner asked for fibre-based loading everywhere instead of discrete
attached / hinged / free states. Every segment now carries a fibre bundle.
The Rapier revolute "hinge" and its closing-angle and tear rules are gone.

**D18 — Stiff until a fibre yields, then live.** A tree that is per-fibre
springs everywhere, all the time, would need ~60 coupled stiff bodies; that
is the jitter D2 was avoiding. But parallel elastic fibres between rigid
faces have an exact static answer (the stress plane), so an intact bundle is
solved statically, and only a bundle with a fibre past its elastic limit
becomes a pair of bodies joined by individual fibre springs. Same fibres,
same numbers, two solvers. The switch happens once per bundle and is not a
behaviour change the player can see.

**D19 — Live bundles are solved implicitly with an active set.** First
attempt applied capped (plastic) fibre forces for a whole tick and kicked
pieces away; second let pre-existing penetration at kerf faces spring back
and launched a felled trunk. Fixes that are now load-bearing: (a) solve the
6-DOF system assuming fibres are in range, clamp, re-solve; (b) a fibre found
beyond its elastic range takes a permanent set *before* the solve; (c) wood
pushed into wood crushes to fit and only resists further closing. Do not
remove these without re-running a notch-and-back-cut fell.

**D20 — Fibres are elastic-plastic, not brittle.** Brittle fibres (snap at
MOR) make every hinge fail after ~2° because the real mechanism — fibres
bending and pulling out over a long length — is below the model's scale. A
plastic plateau with a stretch limit (`FIBRE_STRETCH`) reproduces it: thin
strips fold far, thick ones break early.

**D21 — The saw is a free rod; a cut has no parameters.** The owner asked
for mouse-swung, moveable cutting and per-fibre severing. The old kerf
(`phi, tilt, z0, depth`) is gone; fibres record where they were cut. The bar
is a rod, not a plate: it cuts in whatever direction it is pushed. A real
bar only cuts in its own plane; enforcing that would need a roll control and
was judged not worth a button yet.

**D22 — Raised saw is level and straight ahead by default,** regardless of
where the player is looking; looking up/down before raising sets its height.
Level cuts are the common case and should need no adjustment. The swing
angles reset when the saw is lowered.

**D23 — One grid of fibres per ~3 cm, capped at 17 across.** Fine enough
that a hinge on the trunk is 1–3 fibres thick; coarse enough that a limb is
5–7 across. `FIBRE_PITCH` / `GRID_MAX` trade resolution for cost.

**D24 — Cuts more than a diameter apart divide the segment.** One bundle
per segment means all its cuts would otherwise act in one plane. `divide`
gives each cut plane its own bundle.

**D25 — Lanyard: always on while climbing; interact re-throws it.** As
specified by the owner. Union blocking is kept (it is what makes re-throwing
necessary). The lanyard may only be thrown to rooted wood.

**D26 — The cross-section HUD diagram was removed.** The 3-D fibre view
shows the same information in place. Colours follow the owner's spec: red
compression, blue tension, green bending (the old diagram had red/blue the
other way round).

**D27 — Inverted vertical look is the default** (`INVERT_Y`), and applies to
swinging the saw too. There is no settings screen yet; it is a config flag.

**D28 — Prompts carry `{tokens}`, not key names.** The host does not know
what device each client is holding. Each client's HUD substitutes the name
for the device it last saw input from.

**D29 — Kickoff branch was renamed to `main` on GitHub.** Later pushes to
the session branch `ccr-7d8cc9c2-99719w` recreated it as a separate branch.
It needs merging into `main` (or Pages pointing at it) to go live.

## Second round of owner feedback (saw handling, menu, bark)

**D30 — The saw plants, pivots and presses; D21's free rod and D22 are
superseded.** As specified by the owner. Choices made inside that:
the bar plants *across* the stem with the feed pointing at its heart (a
square cut is the default from any stance); the planted point is the middle
of the bar's leading edge; left/right pivots in the plane of the cut and
up/down tilts that plane (so a notch's sloping cut is "plant higher, tilt
down, press"); the chain runs only while pressing. The bar is still a rod
for collision purposes: it severs whatever fibres it is pushed against.

**D31 — Cutting speed is an area rate (`CUT_RATE`), not a time per fibre.**
A fixed time per fibre made oblique cuts (one fibre touched at a time)
crawl and square cuts (a whole row at once) fly. Sharing a fixed
cross-section per second between the fibres under the bar makes cutting
time proportional to wood removed, whatever the angle.

**D32 — Bark is generated from the fibres.** Asked how bark could show cut
damage: any bark mesh that is authored separately will drift from the
fibres. So each bark panel is owned by the outermost fibre behind it and is
drawn only where that fibre still exists. Options not taken: decals (do not
show depth or missing wood), boolean-cutting a cylinder (expensive and still
a second source of truth).

**D33 — Fibre boxes were mirrored, not rotated.** The fibre instances were
built from the basis (u, axis, v), which is left-handed, so the "rotation"
extracted from it was wrong for every stem that was not near-vertical; the
physics was right and the picture was not. Now (v, axis, u). Lesson recorded
in the code: check handedness before `setFromRotationMatrix`.

**D34 — Tab is the settings menu; the fibre/bark toggle became a slider.**
Menu rows write straight into `CFG` and persist in localStorage, so there is
one place for tunables (config.js) and one line per exposed variable.

## Third round: bending

**D35 — Standing wood bends elastically; D2's "no physical flex" is over.**
The owner found fibres "too stiff, or no bending at all" — correct: until a
fibre yielded, the tree was one rigid body. Rather than make the whole tree
live (D18's reasons still hold), the stress plane each stiff bundle already
has is turned into a tilt across that bundle and accumulated along the stem
(`model/flex.js`). The stiffness is the live regime's own (`FIBRE_YIELD`),
so the two regimes agree and going live is continuous.
Costs accepted: loads are computed on the unbent shape; the bounce is a
damped spring on each joint's angle, not real inertia; a piece that has just
parted relaxes its inner bend by a fade, not by physics.

**D36 — Default `FIBRE_YIELD` raised from 1.5 mm to 4 mm.** At 1.5 mm a limb
at breaking load had moved a few centimetres. 4 mm gives a visible droop
under a climber. It also softens live bundles, which the solver likes.

## Fourth round: fibres that change length, tree settings

**D37 — Bending is now fibre strain, with separate tension and compression
deformation; D35's single springiness is superseded.** The owner asked for
each fibre to stretch or shorten against its natural length, with the disc
at a bundle's end tilting from those lengths, severed fibres having no say,
and the tilt able to cascade. Implemented as: strain plane per bundle with
each fibre's stiffness chosen by the sign of its own strain (`TENS_STRAIN`,
`COMP_STRAIN`); fibre length = segment length, so a fibre's change of length
is strain × L; tip disc placed from those lengths; loads taken on the bent
shape so tilt feeds moment. `FIBRE_YIELD` is gone; live fibres use the same
two numbers and the fibre's length, so the regimes still agree.
What was *not* done: fibres do not individually buckle or curve between
their ends; they are straight between two flat discs, and a segment's
curvature is even along it. Getting fibres to curve within a segment means
shorter segments (the "fibre segment length" slider), not a different model.

**D38 — A severed fibre is out for its whole segment.** That is the owner's
model and it is what makes "fibre segment length" meaningful: it is the
length over which a cut weakens the stem. Shorter segments localise damage
(and cost more).

**D39 — Tree settings apply on "Grow", not live.** They change the model
(segments, bundles), which only changes by events; growing is `reset` +
`tree`. Segment data carries its bundle's fibre count so clients never
depend on their own density setting. Generation is capped at `SEG_CAP`
segments, and long twigs are thickened so a tree does not break under its
own weight at extreme slider values.

## Testing

**D40 — Automated tests, in the browser, after all.** The owner asked for a
Testing menu that runs engine tests in parallel with trackable results; this
supersedes "no automated tests" for the fibre model. The tests run the real
sim headless in Web Workers (one per run, because `CFG` is a shared module
object), are defined as data in a manifest (`docs/TESTS.md`), and judge
outcomes over parameter ranges rather than single values, so they also map
where the model stops behaving. Still no build step and no Node test runner.

**D41 — Code that runs in a worker imports by relative path.** Import maps do
not apply inside Web Workers, so `src/sim/*.js` now import
`../../vendor/three/three.module.js` and `../../vendor/rapier/rapier.mjs`
directly (the same URLs the map resolves to, so the main thread still gets one
instance of each). The view keeps the bare `three` specifier.

**D42 — The engine gained three small hooks for the tests, nothing else.**
`Sim.create(world, { tree: false })` starts with no wood; `sim.onLoads(dt)` is
called each tick where point loads go in (after players, before the
structure); `fibres.analyse` keeps what it solved for in `b.load` (INV-6
checks equilibrium against it); `saw.sever` is exported so scripted cuts take
the saw's path; `config.js` exports `CFG_DEFAULTS`. Tests never write to the
model: wood comes from `tree` events, cuts from `sever()` / `cutLive()`.

**D43 — A failing test is a finding, not a reason to bend the test.** The
first runs fail in places (see STATUS.md); the manifest's criteria were
implemented as written, and where it was silent the choice is in TESTS.md
section 8. Tuning the tolerances, or the engine, is the owner's call.

**D44 — A fibre that will not settle sits on the neutral axis.** The stiff
solve in `fibres.analyse` could oscillate for ever (INV-6, 438 runs in the
first must-pass run): a fibre whose strain is ≈ 0 flips between tension and
compression stiffness, and the flip moves the section's centroid enough to
flip it back. After two changes in one solve a fibre takes the mean of the two
stiffnesses (`b.sgn = 0`) and stays there; a closed kerf fibre that keeps
toggling stays in contact. The physics is unchanged, the iteration converges.

**D45 — The live active set cannot cycle.** `structure.liveStep` could also
fail to converge: two fibres traded between their tension and compression
caps every iteration, and after the last one the impulse it applied was from
a set that was never consistent, launching an 8 kg piece at 83 m/s (INV-3).
Now a fibre goes from one cap to the other only through linear, and one that
has changed three times in a step is held in the conservative state (elastic
fibres linear, since a stiff implicit spring only dissipates; broken faces
let go); up to 12 iterations. D19's rules (a, b, c) are untouched.

**D46 — Loose wood on the ground has rolling resistance.** Rapier contacts are
points on a rigid plane, so a round felled log rolled for as long as the test
watched (FM-10 "settled" failed in most runs). Real ground gives under a log.
Each tick every awake dynamic piece touching the ground gets a torque
`ROLL_RESIST` (m) times the ground's normal force against its spin, never
more than stops it. 2 cm is a soft forest floor; 0 restores the old
behaviour. In the Tab menu.

## Fifth round: controls

**D47 — ESDF, no tools, context-aware buttons, held actions for anything that
can kill.** Owner's scheme. Movement moved to ESDF; R is interact, W is
rigging (block / tie / untie), G is punch, C is let go. Tool switching is
gone: the saw is always on the mouse buttons, and the rest is decided by what
is looked at. Spurring in / moving the lanyard and letting go of the tree are
channelled for `LANYARD_TIME` / `LETGO_TIME` (4 s each, both in the Tab menu)
so a stray press cannot drop a climber. The owner asked for C to use "the
same time" as the lanyard; it is a separate number with the same default so
either can be tuned. Grabbing or letting go of the rope tail stays an
instant R press (it cannot hurt anyone). Taking the block down stays on C on
the ground. Gamepad: Y rigging, RB punch (picked here, not by the owner).
Punch: each press adds `PUNCH_FORCE` along the look direction at the point
hit, fading with time constant `PUNCH_DECAY`; a new press adds to what is
left, capped at `PUNCH_MAX`. It goes through `sim.applyForce` like the
climber's weight, so it loads standing wood's fibres and shoves loose pieces.

**D48 — Block removal on W; R on the ground grabs wood.** Owner's answers to
D47's open points. W while looking at the hung block (within reach, 0.7 m of
it) takes it down; C no longer does anything on the ground. A press of R on
the ground grabs the wood looked at and a second press lets go. The hold is
a tension-only rope from the hands to the grabbed point (`GRAB_K`, damped
like the rigging line, stiffness capped on light pieces); past `GRAB_MAX`
the wood tears out of the hands rather than the hold acting as an anchor.
The force goes into the wood through `sim.applyForce`, and back into the
player as an impulse (which walking mostly overrides: feet win). A press
that grabs standing wood and is held on goes on into the 4 s lanyard throw,
so spurring in is still "hold R"; the press that lets go locks the throw
until R is released.

## Concrete pavers

**D49 — Pavers crack by impact energy, are flush with the ground, and are
re-laid with each tree.** The owner asked for a "tunable
threshold" on impacts from wood or a player; energy (½·m_eff·v_n² at the
contact) was picked over Δv or force because it separates a twig from a log
at the same speed and ignores wood that is only resting, and m_eff makes an
end-first landing count for less than a flat one. Above the threshold a hit
adds energy / threshold, so one unit of damage is one cracking impact.
Defaults: 800 J (a jump or a half-metre drop does nothing, 1 m is right at
the threshold, a fall from about
3 m does about 3 units), gravel at 30 units. The slabs are drawn on top of the
existing ground collider instead of being colliders of their own, so nothing
about how wood rolls or slides changes (the engine branch's rolling
resistance works on the ground collider) and there are no internal edges
between slabs to snag on. The owner picked basket weave and a
paved circle of radius half the tree height (`PAVER_RADIUS`, whole pavers
only), so a felled tree's crown lands past the paving; damage is lost when a
new tree is grown.

**D47 — Owner's calls on two test criteria.** FM-02 checks root stress
against the bimodular section, not `M·c/I`: green wood is softer in
compression, so the symmetric formula overstates compression stress (77 / 81
pass; the rest fail "rises monotonically"). FM-16 pushes a stem that sits
balanced on its stump after the cut, as a feller would: the least push that
tips it (25 / 25 pass).

**D48 — The tests hang real weights and time alone.** FM-04 / FM-05 load
the limb with a point mass on a ball joint once it is live (a capped force
faded as the limb moved and never tore it off). Honest loading makes FM-05
fail: a limb loaded just past first yield tears off instead of holding, a
finding for the fibre law. FM-22 runs after every other test, alone.

**D49 — Live fibres are bonded to their neighbours.** The owner's call after
hinges and straps would not tune. Fibres joined by an unbroken bond fold as
one strip: a fibre's fold strain is the fold angle times (half its own
thickness + its distance past the middle of its strip), so a thick strip
tears sooner than a thin one. A fibre that snaps unloads into its bonded
neighbours: if what it carried exceeds `SHEAR × pitch × BOND_LEN` the bond
splits and the crack turns along the grain; otherwise a neighbour in tension
snaps too. Stiffness is unchanged: the fibre springs between two rigid
bodies already keep plane sections plane. Measured (must-pass): FM-04
23 / 49 (with D48's weight), FM-11 68 / 81, others unchanged. What it showed:
the 3 – 4 row hinges of FM-13 never go live at all — the hinge is strong
enough to hold the stem (a 12 cm hinge on FM-10's stem has ≈ 4× the moment
the lean puts on it), which is a scenario question, not a fibre-law one.

**D50 — Wood splits along the grain, by one general rule.** The owner asked
for barber chairs without a barber-chair rule. Where some fibres of a bundle
are severed, the rest carry their share; a little way along the grain the
load has spread over the whole section again. So across any lengthwise plane
the difference has to pass as shear. Each tick, for every stiff bundle with
severed fibres, `Structure.ripCheck` compares each fibre's force with the
same load on the same section uncut. It does this over chords in 8
directions between every pair of fibre rows: τ = |Σ one side (F − F_uncut)| /
(chord length × `BOND_LEN`). Past `SHEAR`, the wood splits on the worst
chord, if one side of it is severed right across (wood held at both ends
by intact fibres can crack, but nothing moves; and in the tree a segment
has one parent). Of those chords, the crack is the one that frees the most
load. The severed side leaves the segment as a new segment that
hangs from the top end (new `rip` event). Its parent is the segment the stem
carries on into. That segment's fibres over the split-off part now end at its
base, so the next segment up can split in turn, and the crack runs up the
stem until the shear falls below strength. A fibre that left is stored as
severed over the whole length (`GONE_Z`): it carries nothing, is not drawn
and does not stop a saw. A half weighs its share, and its collider is a
thinner rod through the middle of the wood that is left. `BOND_LEN` (5 cm)
is the length the shear acts over. That is short next to the stem's
diameter, which is how the stress concentrating at a kerf's end shows up.
With `SHEAR` it decides how readily wood splits; both are in the menu.
Measured (must-pass): FM-19's default (20° lean, 0.1 D notch) splits
1.7 m up the stem with the back cut 38 % in, and FM-10's default fell
never splits. FM-19 passes 16 / 33: thin stems (D 0.4) at the lighter leans
never split, and in most other misses the crack stops under 1 m. FM-10
42 / 113, FM-11 68 / 81 and FM-18 25 / 25 are unchanged, and none of their
runs split.

The owner wants a passing barber chair to leave a lean-side slab standing on
the stump. It does not yet: the front strip left beside the split carries
the whole trunk, and it is the same section from the cut to the top of the
split, so it gives way at the cut, where the bending is largest. The trunk
then falls with the slab attached. What decides it in a real tree is how
the crack runs while the trunk is already moving; here only standing wood
can split. This is an open question for the owner.
Limits: the split runs whole segments at a time (0.8 m on the test stems), a
segment that has split is not joined again, and a half that hangs from a
live (moving) piece is not checked again because live bundles have no shear
check yet.

**D51 — A kerf also closes when the stem rotates its gap shut.** The owner
asked for cuts into the lean to pinch the bar (FM-12). Under D13 that never
happened: the wood beside the kerf has to crush first, and at FM-12's leans
it sits under a tenth of `COMP`. Now `fibres.analyse` is given the
segment's length, the same length `flex.js` bends over, and a severed fibre
touches across its kerf when the plane strain at its place shortens it by
more than its gap (`eps · L + gap < 0`). Such a face (`act` 2) pushes only
with what is left once the gap has closed (`kerfStrain`: `eps + gap / L`),
so contact starts from zero instead of jumping. The crushing rule of D13
stays as it was (`act` 1). The saw's pinch probe, the FM-12 hook and the
INV-6 equilibrium check all go through `kerfStrain`.
Measured on FM-12's stem (H 11 m, D 0.5 m): the bar now pinches when the
back cut reaches about 0.68 D at 4–10° leans (0.62 D at 15–20°, 0.74 D at
2°), before the stem goes live at about 0.79 D. Before this it never pinched.
At 0.4 D and 6° the kerf closes only 0.9 mm of its 8 mm, so FM-12's bound
of 0.5 D still fails; that bound is the owner's call. The engine's wood is
already about six times softer than real wood (`COMP / COMP_STRAIN`
≈ 1.3 GPa), so a real stem would close even less by bending alone: what
makes real kerfs close early (creep, crushing right at the notch tip) is not
modelled. FM-10 must-pass went from 41 to 39 / 113 (three softer-wood fells
at 8° lean now hold on their closed kerfs, one other now passes).

**D52 — A folded fibre bends like thin plies, and keeps its fold.** The
owner found FM-14's strap rigid. Measured on its default limb: the whole
120 N·m the limb hangs by was carried by the three strap fibres' own
bending, each treated as a solid 2.2 cm block (no axial force at all), and
that fold sprang back elastically, so the limb bounced back to 9°. Now:
(a) a fibre's own fold is as stiff and as strong as layers `FIBRE_PLY`
thick (real fibres slide on each other when a bundle folds), and its outer
fold strain is taken over the ply too; (b) the fold's plastic moment uses
tension on the outside and crushing (`COMP`) on the inside; (c) a fold past
that moment takes a permanent set, like a fibre's stretch (D20).
`FIBRE_PLY` 10 mm (menu). Must-pass, solid → 10 mm → 5 mm: FM-10
39 → 50 → 53, FM-11 69 → 61 → 56, FM-14 2 → 1 → 1, FM-15 81 → 81 → 80.
FM-14's limb now folds to about 92° (it stopped at 14° before), where
`BEND_MAX` snaps every fibre at once, so it holds ~0.3 s instead of 1 s.
The FM-11 losses are trunks left hanging on a folded hinge.

**D53 — Fibres can fold right over, and folding is damped.** The owner:
with no bottom cut the bottom fibres are free to fold completely over
(important for trunks), and folded fibres should still damp the motion.
`BEND_MAX` is now 3.14 rad (180°, was 1.6). Folding fibres now feel a drag
on their fold rate, as their plies rub: `FOLD_DAMP` (0.1 s, menu) times a
solid fibre's bending stiffness, solved implicitly with the rest of the
joint. FM-14's default limb now folds to 73° in 2.5 s and hangs there (no
damping: it swings to 99°). Must-pass: FM-14 1 → 20 / 81, FM-10 50 → 49,
FM-11 61 → 60, FM-15 80 / 81; smoke FM-04 now passes. Peeling (a strap
tearing back along the stem) is not modelled.

**D54 — Owner's FM-10 experiment: rigid compression, long stretch, jerk
breaks.** The owner watched FM-10's hinge give out by plain crushing and
stretching once thin, and asked for: wood 1000× more resistant to
compression, fibres that stretch to 1.4× their length before breaking, and
a second break when a fibre's pull doubles within 0.2 s. All tunable, in
the menu and the viewer's Tune panel:
`LIVE_COMP_X` 1000 (live fibres only: the standing strain plane is
unchanged, so kerf closing and pinch are as before), `BREAK_STRAIN` 0.4 of
the fibre's length (0 = back to `FIBRE_STRETCH`), `SURGE_RATIO` 2 within
`SURGE_TIME` 0.2 s, counted only from a pull of at least `SURGE_MIN` 0.1 of
the fibre's strength (my addition, so a fibre going from almost nothing to
a little does not count as doubling).
Must-pass with all three, and with each one left out:

| | all three | no 1000× | no 1.4× | no surge | before |
|---|---|---|---|---|---|
| FM-10 | 49 | 52 | 52 | 46 | 49 |
| FM-11 | 46 | 45 | 55 | 41 | 60 |
| FM-14 | 13 | 27 | 11 | 11 | 20 |
| FM-15 | 74 | | | | 80 |

On FM-10's default fell every hinge fibre that broke did so by the surge
rule (15, then 5 by their neighbours); none reached 40 % stretch (30 cm on
a 0.75 m fibre). 19 of 39 hinge fibres survive, so the trunk lies on the
ground still joined to its stump. Smoke: FM-10, FM-11 and FM-14 now fail,
and FM-23 skips (its trunk never comes free).

**D55 — The test viewer has a Tune panel.** The owner tunes from a phone.
Every simulation row of the Tab menu (wood first, controls left out) is a
slider plus a number box; a change restarts the run. Tunings are kept in
the browser and go into every run started from the Testing menu, viewer and
batches, as `job.cfg` (applied after the defaults, before the test's own
parameters, which win; those rows are greyed). Records keep them as
`tuned`.

**D56 — D54 retuned: old stretch, 1× compression, surge kept.** Owner
approved. Must-pass (FM-10 / FM-11 / FM-14) with `BREAK_STRAIN` 0 (back to
`FIBRE_STRETCH`) and surge 2× in 0.2 s: `LIVE_COMP_X` 1 → 52 / 64 / 20,
10 → 51 / 62 / 13, 30 → 50 / 63 / 10, so compression stays 1× (slider
kept). Surge variants at 1×: ratio 1.5 → 52 / 64 / 20, window 0.5 s →
53 / 63 / 21, both → 50 / 64 / 21, `SURGE_MIN` 0.03 → 54 / 66 / 20 (chosen).
FM-10's default fell passes again: half its hinge surviving was the 1.4×
stretch, not the surge rule. The surge rule costs FM-15 (80 → 74 at
`SURGE_MIN` 0.03, 77 at 0.1). FM-14 snaps by stretch (47 fibres over 81
runs, against 17 surge and 16 slip): the heavy limbs on thin straps tear
by stretch within a second of folding, which is where a too-small
`FIBRE_STRETCH` would show.

## Wood chipper

**D57 — The chipper is an ordinary body with modelled tyres; feeding and
the rope feed are forces, chipping is removal past the drum.** The owner
asked for a chipper that eats a grabbed limb on {interact}, takes in a rope
tied to it and then never stops reeling it ("it climbs the tree or weighs it
down; only a reset fixes it"), leaves a reasonable pile of chips, has a grip
at the non-chipping end to move it by hand, and is put back with the pavers
on a reset. Following the owner's preference for general physics: the rollers
are a capped force (`CHIP_PULL`, 15 kN, under `ROPE_BREAK`) with an equal
reaction on the chipper, so whether the tree bends or the chipper is dragged
and hoisted is decided by the bodies, not by a rule. In the first test a
600 kg chipper with the rope over a block at 4.7 m was dragged 9 m to the
trunk and lifted 2.2 m. The rope is "taken" when its knot reaches the drum,
not when its segment is chipped, because a tied-off rope would otherwise stall
the rollers before the wood it is tied to could pass the drum. The only rules
that are not physics: a fed rope cannot be cut, untied or snapped (the
owner's "only a reset"), only loose wood can be fed, and the brake is on
whenever nobody holds the grip (without it the rollers' reaction rolled the
chipper about while feeding). The tyres are modelled in `sim/chipper.js`
because Rapier's balls would slide, not roll, and friction is isotropic. Chips
are a volume per landing spot drawn as a cone; they are not particles.

2026-11-25, owner: a fed rope can be cut by the saw, and taking the block
down or the block's wood tearing free ends the feed too; whatever rope is
left is pulled in and chipped (`Rope.swallow`). It also snaps past
`ROPE_BREAK` like any rope. Damage to the chipper from this is ignored for
now.

2026-11-25, owner: feeding looked wrong (wood chipped 2 m beside the truck,
pulled straight at a point inside it). The rollers now pull the wood to the
hopper mouth first, round behind it if needed, then down the throat; only
then does it pass through the chipper's colliders, and a segment is chipped
only with all of it inside the hopper and body. Checked with a limb started
2.2 m beside the truck: every chipped segment ended within the chassis width.

**D58 — Feet lean into a moving load.** Towing a 600 kg chipper with the
existing grab tore the hold in one tick (walking speed against a 20 kN/m hold
with damping). Rather than a special rule for the chipper, holding anything
that can move (loose wood too) now limits how fast the feet go away from it
to how fast it follows, plus 0.15 m/s while the pull is under half of
`GRAB_MAX`. Standing wood is unchanged: walking away still tears it out of
the hands. Dragging a heavy log is now slow instead of an instant tear-out.

## Shed

**D59 — Breakable structures are glued rigid modules that turn into loose
boards past a force.** The owner asked for a shed near the tree, about the
chipper's distance from it, with no physics but simple collision until wood
hits it hard enough, then loose pieces that "scatter terrifically"; bigger
structures will be sheds glued together that break apart separately. So an
intact module is just colliders on a fixed body (or on a loose body, once
cut off from the ground), and the test is the summed contact force on it in
one tick from wood (or other structure bodies), against `SHED_BREAK_F`. Force
rather than energy because the owner said force; Rapier reports it as the
impulse of the step / dt, so it is about m·v·60 for a hard hit: 25 kN (the
default) is a 42 kg limb at ≈ 10 m/s or a 127 kg log dropped ≈ 0.5 m. A
127 kg log dropped 0.3 m measured 20 kN, and a 42 kg one dropped 1 m 12.5 kN.
Players and the chipper do not count (a walking player shoving a wall would
otherwise break it).

What is not plain physics, all for the "terrific" scatter: the body that hit
it keeps its velocity from before the step (the module gave way), the boards
get a velocity kick out from the hit point (`SHED_SCATTER` × closing speed,
plus half that upward), and the boards of a module that has just broken do
not collide with each other for `SHED_APART` (0.3 s). Without the last, the
boards, which start touching, lost two thirds of their speed to each other
within four ticks and the shed just slumped. Loose boards are not wood: they
cannot be cut, grabbed or chipped, and do not crack pavers.

**D60 — No scatter kick: a broken module slumps; fences are glued sections.**
Owner, after trying D59: "go with slumping … I'd expect the force of the wood
to produce sufficient breakage", and ideally a structure switched to physics
holds together. So `SHED_SCATTER`, `SHED_REACH` and `SHED_APART` are gone:
the parts start where they were, with the module's velocity, a few mm apart
(nothing overlaps, so nothing is pushed out), and only the impactor keeping
its pre-step velocity remains. The same 127 kg log from 3 m now leaves the
shed in a heap within 2.6 m of its centre. Fences (two-rail, split rail,
6 ft privacy) use the same model, one module per section between posts, so
a log takes out the section it hits and the rest of the run stands. Their
own threshold, `FENCE_BREAK_F` 10 kN: a 127 kg log from 3–4 m (50 kN) broke
one section of the privacy and of the two-rail fence; a 42 kg log from 1.6 m
(8.5 kN) did not break the two-rail.

**D61 — Touch is a third input device; the saw by finger is a viewer prototype.**
Owner asked for true phone controls and approved: "build idea 1 first, since
it's cheap and makes everything playable. At the same time, try the
draw-to-cut saw from idea 2 in the test viewer." Idea 1 is `src/touch.js`:
it fills the same InputState as the keyboard and the pad, so `sim/` has no
idea a finger was used (the only sim change is `Sim.ray`, split out of
`aim` for the viewer). Judgment calls, none reviewed by the owner yet:
the left 42 % of the screen is the floating stick and the rest drags to
look; one big context button is `{interact}` and is labelled with the words
after `{interact}` in the host's prompt; Rig, Punch, Let go and Saw show
only while the prompt names their token, Jump only on the ground; Saw is a
**toggle** on touch (a thumb cannot hold it and pivot and cut at once) and
Cut sits on the left, above the stick; on the rope tail a spring-centred
slider replaces the saw's buttons (up = `lt` haul, down = `rt` ease). Touch
look uses `INVERT_Y` like the mouse. Prompt, rope line and toasts move to the
top of the screen while touch controls are shown. On by default when the
primary pointer is coarse and there is no fine pointer; `?touch` forces it on,
`?touch=0` off, and a finger on the canvas turns it on on other touch screens.
The Tab menu gained a Close button (phones have no Tab key).
Follow-up (owner: "no button for tying a branch to a block which has been
set"): the Rig button is labelled with what it will do (hang / tie / untie /
take the block down), since looking within 0.7 m of the block turns the tie
into a take-down; with a block hung and no wood in reach it stays up, dimmed,
reading "Tie: get closer", and the host prompt now says "within reach".
Idea 2 lives only in the test viewer (`Saw` button): a stand-in climber with
no body, its eyes 1 m back along the finger's ray, drives the real
`sawStep`, so bar, pivot limits, cutting rate and pinch are the game's own.
With Saw on, the viewer keeps simulating after the test ends, at the test's
settings.

## Ground

**D62 — Terrain is one seeded height field with level pads; things are seated on it, not the other way round.**
The owner asked for hills and ledges before procedural yards. A Rapier
heightfield, generated from a small spec, so only the spec crosses the
network and late joiners rebuild it. Ledges are a stair over a noise field
rather than placed features, so they wind and nest like natural benches;
part of each ledge eases into a walkable slope (`TERRAIN_LEDGE_GAPS`) because
with 0.8 m ledges and a 0.59 m jump a pure stair walls players into hollows.
The default ledge is 0.8 m because stepping off one lands at about 4 m/s,
the `DV_SHAKEN` threshold; a 1 m ledge shook a walker.
Anything that needs level ground asks for a **pad** in the spec rather than
the ground being flattened by special cases: the tree's yard, the shed and
the parked chipper today, houses later. Fences do not get pads (a flat strip
through a hill looks wrong): each section is level at its lower post, so a
run steps.

Two physics notes. Rapier's `FIX_INTERNAL_EDGES` flag on the heightfield let
5 cm sticks slide through the crease at the foot of a ledge even when dropped
from rest, so it is off. And a heightfield has no thickness, so a stick at
12 m/s could pass through in one step where the old 1 m slab stopped it:
every dynamic body gets soft CCD (`TERRAIN_CCD`, 0.5 m) on terrain; Rapier's
hard CCD did not stop it. The engine tests keep the flat slab so their
results stay comparable; the smoke run is unchanged (18 / 22, the same four
failing as before).

**D63 — The chipper crumples like a shed; chips can be carried.** The owner
asked for the chipper to "crumple like sheds do if it takes a strong hit",
for a "Respawn chipper" button that removes the old one, broken or not, and
for players to pick up and drop a limited amount of chips with {interact}.
The crumple uses the shed's model (D59 and D60: a summed contact force in one
step, from wood or structures; the parts slump with no scatter kick; the
impactor keeps its pre-step velocity). The threshold is 120 kN rather than
the shed's 25 kN. At 40 kN, the chipper was wrecked just by being dragged into
the trunk at about 1 m/s by the rope feed (66 kN, because force is impulse
per step on a 600 kg body). A 1 t log dropped from 4 m measured 256 kN and
crumpled it. For its first second after being put down, it cannot crumple,
because a new chipper placed under a log measured a large spurious push.
Carrying is a volume, `CHIP_CARRY` (40 L), shown on the status line. The
chips are not drawn in the hands. Respawning keeps the chip piles. A new tree
still clears them.

## Bark

**D64 — Bark is circumscribed about the fibre boxes as drawn; it is on by default except in the test viewer.**
Fibres showed through the bark on thin upper segments. Two causes, both in
how the bark ring was fitted, both worst where a bundle has few fibres:
the ring's corners were placed at how far the fibre outline reaches in
their own direction, so each flat panel between two corners cut across the
outline (a 3 × 3 bundle got only 7 panels, and its square corners poked
out by up to 38 % of the radius); and the reach was scaled with the radius
along the segment while the fibre boxes keep one width all along, so on a
strongly tapering twig the boxes stood out at the thin end. The bark was
not "too tight" by a constant: a bigger margin would only have hidden it
on some segments. Now each panel lies on the line that just touches the
boxes in its own direction, at their real width, and its corners are where
neighbouring panels' lines meet, so no box can stick out whatever the
number of sides; both terms are linear along the segment, so straight
panels contain them end to end. Every fibre box in a segment now has one
width (from the middle radius), so the bark and the fibres agree.
Checked on the demo tree: no box corner outside the bark on any of 83
segments (54 / 54 thin ones poked before). The cost is that 3-fibre twigs
read a little blockier: their bark corners reach up to 1.7 × the radius.

Defaults (owner, 2026-11-25): `BARK_OPACITY` 1, `LEAF_OPACITY` 0.7. The
test runner and viewer start from `TEST_DEFAULTS`, which is the same with
`BARK_OPACITY` 0, so tests are still watched by their fibres; the viewer's
Tune panel can change it.

## Yards

**D65 — Yards are a pure, seeded plan put up through the existing events; houses are rooms glued on a foundation.**
The owner asked for procedurally generated obstacles: pavers, sheds, houses
and fences made into yards, including the tree's, sometimes fenced, houses
with paver sidewalks or porches, density tunable, and yards smaller as
density rises. Then, after trying the terrain: "don't feel the need to make
the work area flat. Complexity creates intrigue." So:

- The plan (`model/yards.js`) is a pure function of a seed and the `YARD_*`
  settings. It is made before the ground, because the ground carries the
  pads the plan asks for; then the builds and pavers go out as the usual
  `builds` and `pavers` events, so nothing new crosses the network.
- The tree's paving, the chipper and the tree itself no longer get a pad
  (`TERRAIN_YARD` is gone). Houses (out to the porch), sheds and patios
  still do, a patio at its house's height (pad `yAt`), because a house on a
  raw ledge would need a foundation taller than a person. Fences and
  sidewalks follow the ground.
- Lots come in blocks of two back-to-back rows sharing lot lines, so a lot
  line is one fence; a run is a whole number of sections stretched to fit
  the line, and a corner post two runs share is put up once.
- A house is one module per room, so a falling tree takes out the rooms it
  hits. Upper rooms are glued to the room below and their neighbours, and
  the ground floor to a concrete foundation that never breaks; this is the
  same glue rule as the `stack` of sheds (D59), so a room comes loose only
  when it has no glued path to the ground. `HOUSE_BREAK_F` 40 kN, between a
  shed (25 kN) and the felled-tree forces seen on fences (50 kN), a guess.
- Intact modules collide as their parts merged where they line up face to
  face (`modProxies`). 4 000 fixed cuboids cost Rapier ≈ 0.45 ms a step even
  with nothing touching them; merged, 1 800 cost ≈ 0.15 ms. The drawn boards
  and the loose parts after a break are unchanged.
- The view merges each intact body's boards into one mesh per material, and
  redraws only the build that changed on a `smash`.
- Flat ground (the engine tests) gets no yards and no shed, so the tests do
  not depend on the yard settings.

Not plain physics, found on the way: on a slope the parked chipper crept
(0.04 m/s on 6.5°) because its tyre grips cancel velocity before the step
and the step's contact forces leave a little drift every time. A braked tyre
now sticks: it is pulled back toward the spot where it stopped, up to the
same friction cap, and that spot moves with it when it slips. The grips are
also solved together over a few passes. Towed, the tyres roll as before.

**D66 — The chipper's rollers seize on heavy pieces.** The owner asked that
when wood would be chipped, the rollers check the weight of the contiguous
piece and seize above a tunable capacity, so the player has to saw it smaller
before chipping resumes on its own. The check runs when a segment reaches
the drum; "contiguous" is the fed piece plus every piece joined to it by live
fibres, so a half-sawn cut does not count as free until the fibres part, and
wood still part of the standing tree counts as too heavy. Seized, the rollers
hold the wood still (the same servo with zero speed) and stay seized until
the piece is light enough or out of the chipper; without that latch the wood
rocked across the drum line and the toast repeated every few ticks. Seized
rollers stop reeling a fed rope as well. When a fed piece is split, a side
with no wood inside the chipper is dropped from the rollers, so a sawn-off
outer end falls instead of being dragged in. `CHIP_CAPACITY` defaults to
150 kg. On the default tree, the branches that hang from a single segment
weigh 25 kg or less except for about a dozen, and those dozen range from
136 kg up to the whole 1.2 t tree, so small limbs go straight in and big
leaders and logs need sawing first.

**D67 — The chipper cracks pavers and breaks structures; paver cracking works again on hilly ground.** The
owner asked for pavers and structures to react to a falling chipper, and said
that structures flattened by the rope feed (66 kN of drag, above every
module's break force) are a feature, so no separate threshold. The chipper's
colliders and its wreck parts now count in `builds.hurts` and in
`pavers.impact`, with the same rules as wood: summed contact force against
the module's break force, and impact energy against `PAVER_CRACK_E`. A parked,
respawned or rolling chipper closes on the ground at about 0 m/s and cracks
nothing; dropped 0.3 m it cracked one paver, dropped 1.5 m two. While testing,
it turned out no paver had cracked since the heightfield ground (D62): on a
heightfield Rapier's `contactImpulse` is always 0, though the contact force
event fires, so `impact` found no points. Without impulses, the contact points
within 1 cm of the nearest now share the impact equally (with soft CCD the
push can come before they touch). A 1 t log dropped 3 m cracks pavers again.
`rollResist` in `sim.js` reads the same impulses, so loose wood has had no
rolling resistance on hilly ground since D62 either; it is not fixed here
because that changes how logs roll.

**D68 — A jump pushes off steep ground you are sliding on.** Owner: the jump
was "frustratingly close" to clearing a 0.8 m ledge; allow another jump while
sliding on the ledge. Rather than a ledge rule, jumping now needs only
footing: any contact under the player whose normal is within `JUMP_SLOPE`
(70°) of straight up. Standing (the ray down) jumps as before. Off steeper
footing the jump is the walking velocity plus `JUMP` up, less any part going
into the face, so the feet push off it, not through it. Walls (shed, house,
fences, the trunk) are steeper than 70°, so they cannot be climbed by
jumping: jumping at a shed wall for 5 s got no higher than one jump. Scripted
runs at 30 ledges, jumping every 0.4 s while walking at them: 23 got up
(0 before). About a third of attempts left the player briefly shaken (3 of 30
before, with no climbing): landing at a little over `DV_SHAKEN` (4 m/s) after
slamming into the face or falling back off it. The threshold was left alone.


**D69 — The tree's lot is an ordinary lot; its paving, shed and chipper come from the same rules.**
Owner: "Lot width doesn't seem to be applying to the tree's own lot, as it
should. The paver circle and prototype shed are not meant to be hard-coded
features and should instead be part of the generative system." So the tree's
lot now has the width and depth every lot has at that density, with the tree
somewhere in its back half. Everything on any lot is placed only where it
fits, clear of what is already there, so on a small lot things shrink or are
left out instead of the lot growing. The tree's lot reserves the trunk's
clear ground (`YARD_TREE_CLEAR`, 4 m by default, so the 4 m player spawn
stays clear), then usually gets paving round the trunk: a circle or a
square, up to `PAVER_RADIUS` × `TREE_HEIGHT` and only as big as the lot
allows. Its shed and house follow the ordinary rules. Judgment calls, not
reviewed: the chipper still belongs to the tree's lot, parked after the house
(so the house gets the front yard first) in whichever direction around the
tree it fits, and in the street in front of the lot when it fits nowhere in
it, which happens on the small lots of high density. Flat ground (the engine
tests) keeps the old circle and parking so the tests do not change.
`SHED_GAP` is gone.

**D70 — The chipper's rollers: a speed drive with a capped motor, a straight throat, and no snags at the mouth.**
The owner reported that logs that are too big jam the chipper and that small
branches easily make the physics go wild, and asked whether collision should
be relaxed while chipping. Fed one at a time, a 5 kg and a 25 kg branch were
flung about at 42 to 58 m/s, and an 81 kg log and a 136 kg limb never went in.
There were four causes, and each is fixed by a general rule:
- Wood lined up with the mouth but 0.3 m short of it flipped each tick
  between "go round" and "go in", so it stayed there. Now the path round is
  followed all the way to the axis behind the mouth, and only wood off the
  axis goes round.
- A wood's end met the hopper's face while its centre line, by which entry
  was judged, was still its radius short of the mouth, so a log over about
  0.1 m in radius never counted as in. Entry now counts the radius, and fed
  wood never collides with the hopper (it is a funnel; side branches fold
  in). The truck's other parts still stop it until its end is in.
- The motor term wound up to 15 kN whenever the wood lagged, and flung small
  branches when what held them let go. The drive now takes the point halfway
  to roller speed each tick through its effective mass. The motor term
  only builds while the smoothed speed is short, drops to nothing when the
  wood keeps up or a segment is chipped, and is capped at ten times the
  wood's weight plus the tension of a rope tied to it. A rope still goes into
  the rollers as before.
- Wood that passed through the chipper pivoted on the one point held and
  folded out through the sides and floor into the ground, where segments
  were never "inside" and were never chipped. Now the throat carries the
  weight and draws the far end of the held segment onto its axis, a segment
  is chipped once its front end is past the drum (side branches go with the
  stem), and bits left unconnected after chipping become separate pieces
  (until now they stayed rigidly fixed out beside the truck).

The rollers take the wood's end nearest the mouth, not the point the player
held. After the change, the same branches peaked at 1 to 4 m/s (mostly while
falling into place), and the 81 kg log and the 136 kg limb were chipped
completely. A 307 kg log went in and seized (D66), as it should. The rope
feed, the seize-and-saw test and the smoke run are unchanged. One case
remains: a thin twig tip that has already sunk below the ground holds a
branch short of the mouth. That is the heightfield letting small tips through
(D62), not the chipper.

**D71 — Polish round (owner list of 2026-11-25).** Defaults: mouse look 8,
new tree 22 m by 1.2 m, cutting rate 200 cm²/s, `STUB_LEN` 0.8 m. The
bigger default tree has about five times the fibres of the old one (≈ 350
segments, ≈ 13 700 fibres): FM-22, which grows the default tree, now
reports an idle step p95 of 2 to 6 ms against its 1 ms limit (0.9 ms on
main before). Left as a finding, not loosened. Other choices:
- *Lanyard stays on its stem.* It used to slide onto whichever child pointed
  most where the player looked, which could be a short branch. Now it only
  slides onto the child that turns least from the segment it is on, and only
  if that turn is under `STEM_BEND` (20°; branches leave the trunk at 25° or
  more off its axis). Going down, it stops where the segment below does not
  continue the same stem. A general geometric rule, not a "trunk" flag.
- *Jut is trigonometric.* A branch blocks the lanyard when the farthest
  point of its wood from the parent stem's axis line, less the stem radius,
  is at least `STUB_LEN`. The old test was one segment's length, or any
  branch with more than one segment. On the default tree 62 of 69 branches
  block.
- *Off the end releases.* Climbing up past a segment with no children, or
  down past the bottom of a piece that is not on the ground, drops the
  climber (with the piece's velocity if it moves) and says so.
- *Pull force.* Walking away from held wood stopped pulling harder at half of
  `GRAB_MAX` (300 N). That is now its own setting, `PULL_FORCE`, at 600 N
  (twice), and `GRAB_MAX` doubles to 1200 N so the margin before wood tears
  out of the hands is unchanged.
- *Diagonals.* Two movement keys move at the speed of one: the host scales
  (mx, my) down to length 1. This also applies to climbing.
- *Paver slope.* No paver is laid where the ground under its middle is
  steeper than `PAVER_MAX_SLOPE` (30°). The host sends the limit in the
  `pavers` event so every machine lays the same set. Default yards: 17 of
  482 pavers were steeper than 30° on main (up to 66°).
- Injury thresholds `DV_SHAKEN`, `DV_HURT`, `DV_DOWN` and `SHAKEN_TIME` are
  in the Tab menu.

**D72 — Polish round, part two: shaken view, down view, imperial HUD, damage
costs, settings search.**
- *Every injury shakes first.* A hurt or down impact now also sets
  `SHAKEN_TIME` of no control, as a shaken one does. While it lasts the
  view swims: roll, pitch and yaw sines of `WOBBLE` (0.08 rad) at about
  `WOBBLE_HZ`, easing in and out over 0.4 s. The host sends `sk` (shaken
  now) in each player's aux, and the view does the rest.
- *Down.* The eyes are `DOWN_EYE` (6 in) above the ground under the player
  and the view is rolled 90°. The look still turns it.
- *Imperial.* `IMPERIAL` (on) changes only HUD text: the status line, the
  rope panel and toasts. Host text writes quantities as `{speed:4.2}`,
  `{len:…}`, `{mass:…}`, `{force:…}`, `{vol:…}`, `{money:…}` in SI, and
  `hud.describe` formats them for each client, like the control tokens.
  The settings menu stays in SI.
- *Damage.* `sim/damage.js` charges `PAVER_COST` per paver the first time it
  cracks, and `FENCE_COST`, `SHED_COST`, `HOUSE_COST` per module of that
  kind broken apart (a fence section, the shed, one room). It charges
  `CHIPPER_COST` for a wrecked chipper. Each charge is a `damage` event (the
  running total `world.damage` is in snapshots for late joiners, cleared
  with a new tree) and one toast with the price and the total. The
  chipper's own "wrecked" toast was folded into it. Dollar figures are
  placeholders to tune.
- *Settings menu.* Sections are collapsible (closed by default, and the
  open ones are remembered), with a search box that shows only the
  settings whose label or config name contains every word typed.

**D73 — Adaptive draw distance, with fog over the edge.**
- The camera's far plane is the draw distance, `DRAW_DIST` (150 m). Each
  machine adapts its own (view only, nothing on the network): the frame
  time is smoothed over about 20 frames, and while that is under
  `DRAW_FPS` (40 fps) the distance shrinks by `DRAW_ADAPT` (25%) of itself
  per second, down to `DRAW_DIST_MIN` (50 m). Once the frame rate is 10%
  over the target it grows back five times slower. The gap and the slow
  rise stop it hunting. Frames over 250 ms (a hidden tab, a load) are not
  counted.
- Cutting the far plane saves what three.js frustum-culls (whole houses,
  sheds, fences and pieces past it) and the pixels of ground past it. It
  cannot help a slow simulation on the host, so there it rides to the
  minimum and stays: the person asked for frame rate as the signal.
- Fog is linear, in the sky's colour, from `FOG_START` (0.3) of the
  distance to 98% of it, so anything the far plane cuts has already faded
  into the sky. `AUTO_FOG` off removes the fog entirely (the distance still
  adapts, and its edge shows).
- Defaults keep the old look: the fixed fog was 40 to 140 m.

**D74 — Other trees in the yards: drawn until touched, wood once sawn or climbed; an orange X on the job tree.**
- *Dormant.* The yard plan puts `YARD_TREES` trees per lot on average
  (1.5), `YARD_TREES_HMIN` to `YARD_TREES_HMAX` tall (8 to 16 m), trunk
  `YARD_TREES_THICK` × height across, wherever they fit: clear of the lot's
  edges by 1 m and of everything else by a fifth of their height. They use
  their own random numbers seeded by the lot, so adding them moved nothing
  else in the plan. A dormant tree has no wood in the model: `world.stands`
  holds only its place and its shape numbers (one small `stands` event).
  Every machine grows the same skeleton from those numbers
  (`generateTree` now takes an explicit shape, so a client's own menu cannot
  change it) and draws bark and foliage from bundles made just for drawing.
  All dormant trees are one bark mesh and one foliage mesh. The host gives
  each only fixed colliders along its trunk, so players bump into it and can
  look at it. The crown catches nothing: a felled tree passes through
  another's branches and stops only on its trunk.
- *Waking.* A player who starts sawing one (holding the saw trigger within
  saw reach), presses {interact} on it (grab, or hold to spur in) or {rig}
  wakes it: the host grows its wood with the same numbers and
  `YARD_TREES_PITCH`-wide fibres (60 mm, against 30 mm on the job tree:
  about a quarter of the fibres), as an ordinary rooted tree (a `tree` event
  with `stand` set). It is then wood like the job tree in every way. Rapier
  finds new colliders only after a step, so the press that woke it is
  replayed on the next tick. Looking at one is not enough, so walking about
  wakes nothing.
- *Cost (headless, default yards, 15 trees).* Dormant: no step cost that
  could be measured, about 70 ms more to grow the world, 191 trunk
  colliders. All 15 awake: 816 more segments and 11 600 more fibres, step
  median 1.5 → 3.9 ms. Waking one is about 11 ms on the host.
- *The X.* The host sprays it on the job tree `MARK_HEIGHT` (1.4 m) up,
  on the trunk segment nearest that height, on the side facing the tree
  lot's street (`world.mark`, piece-local). It is paint on the bark: drawn
  in the bark mesh of the segment it is on, it bends with the bark, a kerf
  through it is a gap in it, and the part on a piece that falls goes with
  that piece. Engine tests (flat ground) get no X and no other trees.

**D75 — Tests keep the old tree size.** Owner: keep the 22 m × 1.2 m tree
for play only. `TEST_DEFAULTS` (the test runner, its viewer, and the
defaults of every test parameter in `tests.js`, which used to read
`CFG_DEFAULTS`) sets `TREE_HEIGHT` 11 and `TREE_DIAMETER` 0.54 again. Play
and "Grow a new tree" still start from `CFG_DEFAULTS` (22 m, 1.2 m). This
brings FM-22, which grows the default tree, back to the tree it was written
for (see D71).

**D76 — Day, night and the moon.** Owner asked for a simple sun and moon
cycle "similar to Minecraft", moonlight that follows how bright the moon is,
and headlamps at night.

- *Clock.* The host keeps it (`sim.days`, days since the first midnight,
  advancing `1 / DAY_LENGTH` per second) and sends `sky: [days, DAY_LENGTH]`
  in aux. A client runs its own copy between packets, eases onto the host's
  and jumps if it is more than 0.005 days off (a skip). It is a small
  continuous value, so aux, not an event. It is not reset by a new tree.
  The lobby behind the main menu keeps its own clock.
- *Default length 20 minutes* (`DAY_LENGTH` 1200 s), the same as
  Minecraft's day, starting at `DAY_START` 0.3 (mid-morning) so a game
  starts in daylight. 0 stops time. Tab menu: Day, night and moon.
- *Sky.* The sun rises in +x, leans `TILT` (0.45 rad) towards +z at noon and
  sets in −x. The moon is always opposite the sun, as in Minecraft (so it is
  up all night whatever its phase; a real new moon would rise with the sun).
  The phase changes each noon, never during a night, and runs through
  `MOON_DAYS` (8) from full to new and back. The look is our own: a soft
  glowing sun disc, a moon drawn per phase on a canvas with a soft
  terminator, faint dark side and grey seas, and 900 stars that turn with
  the sky. They sit at 0.9 of the far plane, ignore fog and are depth-tested,
  so wood and ground in front hide them.
- *Light.* lit = (1 + cos(2π k / MOON_DAYS)) / 2. Moonlight =
  `MOON_LIGHT` × lit, sky glow = `NIGHT_AMBIENT` + `MOON_AMBIENT` × lit, both
  faded in with the moon's height. The scene's one shadow-casting
  directional light is the sun by day and the moon by night (whichever is
  brighter), so moonlit wood casts faint shadows. Sky and fog share one
  colour, from night blue (lighter under a bright moon) through a warm band
  at sunrise and sunset to the old day blue, so the fog of D73 still meets
  the sky with no seam.
- *Headlamps.* Every player has one: a spot light (`HEADLAMP` 14 cd, beam
  half-width `HEADLAMP_ANGLE` 0.45 rad, no shadows) that fades in as the sun
  nears the horizon (`HEADLAMPS` off = never). Your own follows the camera;
  others' follow their yaw and pitch (pitch `pt` added to the player aux).
  The light is in the scene, not the body, because your own body is hidden.
  A small lamp on the helmet glows while it is on. Each player adds a light,
  so a player joining makes three.js recompile shaders once (a short hitch).
- *Not done.* Cloud cover (described to the owner, not built), weather,
  seasons, the moon's position following its phase.

**D77 — Frosted windows and weeds.** Owner asked for windows "frosted to
opaque" and a toggle for weeds growing next to fences, structures and trees.

- *Windows.* House glass is drawn opaque and pale (no transparency, casts a
  shadow like the walls), so nobody sees into the empty rooms. Only houses
  have glass; sheds have none.
- *Weeds* (`view/weeds.js`, drawing only, no colliders, no events). Every
  part of an intact module that stands on the ground and reaches within
  0.3 m of it gives its footprint; tufts go just outside its outline,
  `WEEDS_DENSITY` (8) per metre, skipping spots inside another footprint
  (between pickets, between a foundation's rooms). A ring of them goes round
  the base of every rooted trunk and every dormant yard tree. Where each tuft
  stands and how it looks is hashed from the model, so every machine draws
  the same weeds. A broken module's weeds go (rebuilt on the next
  `builds`/`tree`/`terrain` event, not on the smash itself, so they stay
  until then: cheap, and nobody looks at the grass under a wreck).
- *Cost.* About 10 400 tufts at the default yards (10 triangles each),
  instanced, one batch per 24 m square; squares past `WEEDS_DIST` (60 m) are
  not drawn, under the frame-rate draw distance of D73. Building them takes
  about 30 ms on a grow. In software GL the render-time difference with
  them on or off was inside the run-to-run noise. Tab menu, View: `WEEDS`
  (on by default), density, height, distance.

**D78 — Back and swipe-back ask before leaving a game.** Owner: players
lose the game to swipe-back gestures. No browser lets a page turn the
gesture off, so: (1) CSS `overscroll-behavior: none` on the page (stops
pull-to-refresh and Chrome / Edge's overscroll swipe-back, touch and
trackpad) and `touch-action: none` on the game canvas. (2) `src/leave.js`
keeps one history entry of its own on top while in a game: Back, the
Android back gesture and iOS Safari's edge swipe pop that entry instead of
leaving, and an in-game "Leave the game? Stay / Leave" box comes up. When
the last of ours is popped another goes straight back on, so a second swipe
is caught too. Entries are pushed only from a tap, click or key (Chrome
skips, on Back, entries the user never touched), so `?solo` arms at the
first tap; Stay pushes one more, never more than two of ours. Leave goes
back past them; with nothing before the game (fresh tab) it says to close
the tab. (3) `beforeunload` asks on closing the tab or anything that gets
past the trap (Chrome / Firefox / Edge only; iOS Safari has none). (4)
`apple-mobile-web-app-capable`: added to the home screen on iOS it opens
full screen without Safari's back swipe. `LEAVE_GUARD` (Tab menu,
Controls) turns all of it off for anyone reloading a lot while working on
the game. What remains: on iOS Safari in a tab the edge swipe still plays
its slide animation and then lands back in the game with the box up;
quitting through the app switcher or closing the tab on iOS is not asked
about. The test viewer's own Back handling (it closes on Back) is
unchanged; the guard is only armed in a game.

**D79 — Variable cloud cover.** Owner approved the plan given with D76,
without rain ("No rain please... Yet...").

- *Weather.* The host keeps one number, cover (0 clear, 1 overcast;
  `sim.cloud`), and sends it as the third item of `sky` in aux. With
  `CLOUDS` at -1 a new target is drawn about every `CLOUD_HOURS` (3) game
  hours: a quarter of the time clear (under 0.1), a fifth overcast (over
  0.8), otherwise broken. Cover moves towards it at full range per
  `CLOUD_CHANGE` (120 s). `CLOUDS` 0..1 in the Tab menu holds it there. A
  game starts at 0.25. Host-side randomness only touches this number, never
  physics.
- *Light.* Cover blocks up to `CLOUD_DIM` (0.85) of sunlight and moonlight,
  and the night glow from the moon by the same share, so a cloudy full moon
  is about as dark as a new moon. The sky's own glow by day drops by at
  most 30%. Shadows fade to a quarter (`shadow.intensity`). The sky and fog
  colour fades towards grey, the dusk band weakens, and the sun, moon and
  stars fade out.
- *Cloud layer.* One flat layer, a shader of fractal value noise on world
  x-z, at the lower of 80 m and 0.4 of the draw distance above the eye,
  following the eye, as wide as the view and faded out towards its rim so it
  meets the fogged horizon. Cover lowers the noise level that counts as
  cloud. Thin edges take the sun's or moon's colour (warm at dusk), thick
  parts a darker grey of the sky. It drifts at `CLOUD_WIND` (6 m/s) on each
  machine's own time, so two players see the same amount of cloud but not
  the same shapes. Cheap: one quad.
- *Not done.* Rain, real 3-D clouds, clouds casting moving shadows.

**D80 — Whole bundles under solid bark are not drawn.** Owner asked to stop
drawing fibre bundles that are fully intact and to measure it.
- *Rule* (`view.js` `sealed`). With `BARK_OPACITY` at 0.99 or more, a
  segment's fibres are skipped when it is whole (no fibre cut, none trimmed
  by a split), its base is shut (a parent in the same piece, or the ground
  under the standing trunk), its top is shut (a child in the same piece
  starting where it ends), and that parent and continuing child are whole
  too. So any kerf, notch, split end, twig tip or piece end, and the
  segments either side of it, keep their fibres. The bark is built only from
  the model, so nothing else can open it. Crossing the 0.99 line in the menu
  redraws every piece's fibres; the test viewer (bark 0) draws them all.
- *Not counted as damage:* fibres a live bundle has snapped (aux.live).
  The bark over them is still whole, so they could not be seen anyway; they
  show once the segment divides or rips.
- *Measured* (22 m × 1.2 m play tree, seed 1, headless Chromium,
  SwiftShader software GL, 1280×720, 300 frames, medians, render timed
  to a 1-pixel readback): fibre boxes 13 558 → 748; looking at the trunk
  from the ground, frame 150 → 117 ms, render 137 → 108 ms; looking up into
  the crown, frame 133 → 83 ms, render 115 → 76 ms; colouring fibres
  0.8 → 0.1 ms. A real GPU will gain far less in milliseconds (the boxes are
  one instanced draw), but the CPU work per aux tick and per bend scales with
  the boxes drawn. The fibre lines that used to poke through the bark at
  segment joints are gone too.

**D81 — Legs push and pull with one force; the arms hold both ways.** Owner:
pulling was far weaker than pushing even with 50 kN of pull force set, and
both must move the chipper truck over rough ground (its weight may come
down).
- *Why pulling was weak.* Walking set the body's velocity outright every
  tick, and the hold's pull on the player went in as an impulse after it, so
  the rope dragged the player back each step. The pull settled near
  0.15 m/s × 85 kg / tick ≈ 760 N, whatever `PULL_FORCE` said. Measured with
  50 kN set: 756 N at most. Pushing went through the same velocity
  overwrite, so it was unlimited: it shoved a 600 kg chipper with its brake
  on, and ramming it left the player shaken.
- *Legs.* Standing players get no friction of their own (friction 0,
  combine Min). Each tick the legs push the body toward the walking velocity
  with at most `LEG_FORCE` (1000 N, which replaces `PULL_FORCE`) across the
  ground. That is all their traction, so pushing with the body and pulling
  through the hands are both capped at `LEG_FORCE`, and a hold pulling on
  the player moves them only past it. Standing counts the ground under the
  middle, or anything under the body no steeper than `WALK_SLOPE` (45°, so
  the sides of a ditch). Walking reaches 3.5 m/s in about 0.2 s and stops as
  fast. Standing still on a 34° slope drifts 0.1 m in 3 s. The "lean" rule,
  which limited walking speed away from held wood, is gone: the legs give
  way first.
- *Arms.* The hold is now a spring both ways: it pulls when stretched and
  pushes when squeezed (a push goes level, not down into the ground through
  the drawbar). Squeezed past `GRAB_MAX` the arms fold. Only a pull averaged
  over `GRAB_TAU` (0.1 s) above `GRAB_MAX` (2500 N) tears the hold out, so a
  one-tick jolt does not. While walking with something that can move, the
  arms also keep it on the line of the walk (`GRAB_STEER`, 3000 N/m, at most
  `LEG_FORCE`): behind when towing, ahead when pushing. A drawbar held at one
  point otherwise jackknifes.
- *Chipper.* `CHIP_MASS` 600 → 350 kg (a small towable chipper).
- *Measured* (headless; default yards; the chipper placed on the three
  steadiest rises found; one player, 15 s, the drawbar held). Before: 9.3°
  did not move it. After: towing up 9.3° covered 53 m, 3.2° 30 m, 2.3° 12 m
  (stopped by something in the way), with the pull near `LEG_FORCE`.
  Pushing the drawbar uphill, a scripted walk toward the grip moved it 2 to
  9 m: it is faster where the player keeps behind the drawbar, which the
  script steers only crudely.

**D82 — One readable world seed; slower clouds; no running total in damage toasts.**
Owner (2026-11-25): show a seed text box for the procedural generation,
prefilled with a random eight-character word of alternating consonants and
vowels, with letter pairs (ph, ch, th...) as consonants and a rudimentary bad
word filter that rerolls (ph counting as f); show it in the settings menu.
Slow the clouds 10x. Take the running total out of the damage toasts.
- *One word for everything.* `model/seed.js` hashes the word (FNV-1a,
  salted per use, lower-cased and trimmed) into `TREE_SEED`, `TERRAIN_SEED`
  and `YARD_SEED` (1..1e6) just before a tree grows, on the host. The yard
  trees already follow `YARD_SEED`. The three numeric rows left the Tab
  menu; an empty word keeps them as configured, which the engine tests rely
  on (their `WORLD_SEED` is '').
- *Where it shows.* A box beside Host / Solo in the lobby and at the top of
  the Tab menu, each with a New button; both edit the same value. The
  menu's line "This world: ..." is the seed of the world in play, carried on
  the `terrain` event and in the welcome, so a joined client sees the
  host's seed. My choices: the word is not saved between visits (each visit
  starts with a fresh word, or `?seed=word`), and words are shown lower
  case. `?seed=` now takes a word, not a tree number.
- *Filter.* A short list of rude stems matched anywhere in a normalised
  spelling: ph → f, th → its own letter (so "bathoruk" does not read
  "hor"), ck / c / q → k, ch → tsh, wh → w, x → ks, z → s, y → i, doubled
  letters once. Rough on purpose: about 6% of random words are rerolled.
  Typed seeds are not filtered.
- *Clouds.* `CLOUD_WIND` 6 → 0.6 m/s; the slider now runs 0..4.
- *Damage toasts* say only what broke and its cost; the running total stays
  on the status line.


**D83 — Weight on the grab button and the "came free" toast; two-word captions.**
Owner (2026-11-25): show how heavy a piece is in the action button text when
grabbing; show the weight in the "it came free" toast; apart from the weight,
cut every button caption to two words at most.
- *Weight.* `sim.weightOf(piece)` (moved from the chipper's capacity check,
  same rule): the piece plus everything still joined to it by live fibres,
  Infinity if that reaches the tree. The {interact} caption carries it as
  `{mass:N}` on "grab" (loose wood looked at), "let go" (wood in hand) and
  "feed" (at the chipper); wood still on the tree shows no number. The toast
  is "It came free: 95 lb" (HUD units).
- *Captions.* The host prompts' action phrases are what the touch buttons
  and the desktop prompt line show, so they were cut: grab, let go, feed,
  plant saw, hang block, tie rope, remove block, untie, take tail, take
  chips, more chips, drop chips, grab chipper, tow, spur in, move lanyard,
  tie off, pivot, cut, lift. A held touch action shows ⏳ instead of the
  word "Hold:". Fixed touch buttons: "⏳ Let go", "Lift saw", "Wrap +",
  "Get closer". Menu buttons: Grow tree, New chipper, Skip ahead, Reset all
  (the long text is the tooltip and still searchable); Testing: Main menu,
  View default, "Click again". Hints and help text that are not on a button
  (the lobby help, "Look at wood within reach...") are unchanged.


**D84 — Fibres are lit.** Owner (2026-11-25): at night the fibres stayed
super bright. They were `MeshBasicMaterial` (unlit) so the stress colour
read the same from every side. Now `MeshLambertMaterial`, like the bark:
they follow the sun, the moon and the headlamps. By day the colours are the
same, with a little face shading that helps tell neighbouring fibres apart;
at night stress colours are read by headlamp.

**D85 — The end of the wood stops a climber once.** Owner (2026-11-25): on
a LAN a client climbing a limbless trunk kept going over the top without
noticing, because they see themselves 0.1–0.2 s late (D3). Climbing past
the free end of the wood (the top of a stem with nothing above it, or the
bottom of a hanging piece) now stops at the end with a toast; letting go of
{move} (or pushing the other way) and pushing on again climbs off as before.
Moving 0.3 m back from the end forgets the stop. This is a host rule, so it
holds whatever the network does. Unions and stem changes are unchanged.

**D86 — Network statistics on the client; inputs carry a sequence number.**
Owner (2026-11-25): show at least ping and packet loss when joined. See
DESIGN 2.6. Ping rides the unreliable channel on purpose, so it measures
what snapshots and inputs see and its own loss is a third loss figure.
Inputs now carry `n`; the host drops one older than the newest it has used,
so a reordered "still climbing" packet cannot restart a climb after a stop
(old clients without `n` are accepted as before). `INTERP_DELAY` moved into
the Tab menu (View) as the one lever a player has on a LAN.
Prediction (D3, task P2-9) is not built; the plan is in STATUS "Next".

**D87 — Hopper winch; a job budget that wages drain.**
Owner (2026-11-25): when we deposit into the chipper, transfer our grab rope
to a winch at the top of the hopper; once a piece passes the front of the
hopper the rollers can start pulling it in, with no wait for it to hit the
back of the hopper. Turn the damage counter into a cash balance: a budget at
the start of the job of $5,000 for an 18 ft tree 0.8 m across, scaling up
with tree size and with smaller lots, $30,000 at the current defaults; drain
it by the U.S. federal minimum wage, $7.50 per player per scaled hour of the
20-minute day, and show the math.
- *Winch.* `SHAPE.WINCH` (a drum on two posts just inside the hopper's top
  lip; the rope must end inside the hopper, or wood hung from a drum above
  the mouth dangled there and never went in). Pull only along the rope, half
  the gap to `CHIP_FEED_V` per tick plus the rollers' motor term, capped at
  `CHIP_WINCH_F` (6 kN, my choice) and ten times the wood's weight. The
  rollers take over at the deepest point of the wood inside the hopper
  (sampled at five points per segment), and the winch keeps pulling until
  its knot is 0.3 m from the drum. Half the wood's weight rides on the tray
  until it is in, as the rollers did (D70): without it the winch's pull swung
  long branches and drove their tips under the heightfield, where they held
  the wood short of the drum. The rollers' guide now aligns whichever end of
  the held segment is further out (their point can be mid-segment now).
  Headless: four branches (0.3, 15, 33, 57 kg) left 2 m behind or beside the
  chipper all went in and the 57 kg one was chipped to nothing in about
  9 s of sim time.
- *Budget* (`sim/damage.js job`): `BUDGET_BASE` × (height × diameter) /
  (`BUDGET_REF_H` × `BUDGET_REF_D`) × `BUDGET_LOT_REF` / lot width, to the
  nearest `BUDGET_ROUND` ($500). Height × diameter gives ×6.01 from the
  reference tree to the 22 m × 1.2 m default, which is the owner's $5,000 →
  $30,000. Lot width is the nominal width for the yard density (22 m at the
  default 0.5), not the jittered width of this seed's lot, so the default is
  always $30,000 (my choice; the actual lot varies ±15%). Reference tree at
  density 0 / 0.5 / 1: $3,500 / $5,000 / $8,000. Flat test ground counts as
  the reference lot.
- *Wages* (`Damage.step`): `WAGE` × players × dt / (`DAY_LENGTH` / 24),
  paid in whole dollars by a `wages` event. Counted on play time, not on the
  clock, so the Tab menu's skip-ahead does not charge for skipped hours (my
  choice). No wages when `DAY_LENGTH` is 0.
- *Cash* = budget − damage − wages (`world.cash()`), may go negative. The
  status line shows "cash $29,870, wages 2 × $7.50 per game hour ÷ 50 s =
  $0.30/s". The budget's own math is in the Tab menu under the seed ("Budget
  $30,000 = $5,000 (for a tree 18 ft x 2.6 ft) × 6.01 (this tree is ...) ×
  1.00 (lots ... wide against ...), to the nearest $500") and a toast says
  the budget when a job starts. Damage toasts are unchanged. Settings in the
  Tab menu under "Money: budget, wages and damage".

**D88 — The ground is solid: wood inside it is pushed back out.** Owner
(2026-11-25): parts of branches get stuck under the ground and are hard to
move. The heightfield (D62) has nothing under it, and a segment whose axis is
under the surface is pushed further down by it while the rest of the piece
is pushed up, so the piece is pinned through the ground. Headless, a 25 kg,
2.6 m branch put down with its butt 0.3 m under the surface sank to 0.9 m and
a pull of 1.5 times its weight moved it 0 to 0.12 m. The owner chose one
general rule over a minimum twig thickness or teleporting: `sim/ground.js`
checks the axis of each segment on a moving body (ends and middle) against
`groundY` before each step. If any of it is under the surface, that
collider's collision groups leave out the ground and the ground pushes back
at the deepest point along its normal as a damped spring, sharing the body's
mass between its sunk points (`GROUND_PUSH_K` 1000/s², about 1 cm under its
own weight; `GROUND_PUSH_MAX` 0.05 m; `GROUND_PUSH_DAMP` 40/s; it never
pulls). Once the whole axis is half a radius above the surface, the ordinary
contact takes over again. A first version pushed with the segment's own mass
and let a twig under an 11.6 t felled tree sink 0.3 m where the old contact
had held it, so the spring uses the body's mass. The same branch now
comes out within 3 s and drags as it does on open ground. Fells on three
seeds land as before. The check costs about 0.05 ms a step with a whole
felled tree awake (segments too high to reach the ground are skipped). Flat
ground (the engine tests) has a solid slab and skips it. Only wood is
covered: players, chips and loose shed or chipper parts are not.

**D89 — Stale updates are skipped instead of queued.** Owner (2026-11-25):
the lag seen on a LAN was 1–2 s, not the ~130 ms that ping and the render
delay explain. Nothing in the game delays data by seconds, but the
transport could: PeerJS's `send` hands messages to the data channel until
8 MB is buffered and keeps the rest in its own array, and an unreliable
channel still sends everything it was given, in turn. On any link slower
than the ~30–100 kB/s the host sends (aux alone is ~7 kB at 10 Hz), the
queue and the lag grow without limit. A likely way to get such a link on a
LAN: the direct connection fails (Wi-Fi client isolation, mDNS addresses
not resolved) and WebRTC falls back to PeerJS's free public TURN relay.
Emulated 6–10 kB/s link, headless: snapshots arrived 12 s late after 15 s
and 24 s late after 30 s with no limit; with the limit, 0.4 s, steady.
`Net.backed` skips a snapshot / aux / input while more than `NET_QUEUE_MAX`
(64 kB) waits or the wait at the link's measured drain rate passes
`NET_LAG_MAX` (0.25 s); both in the Tab menu. The network box now shows
the route, the network's own round trip (so a slow machine and a slow link
can be told apart), how late snapshots arrive and the host's queue.
Also: the client's estimate of the host clock is now the quickest packet of
the last 2 s; it used to creep down 0.5 ms a packet, so after the host ran
in slow motion bodies were drawn unblended at their last sample for minutes.
Not verified on a real LAN: the cause there is a hypothesis until the box
shows it.


**D90 — Players have heads, faces and names.** Owner (2026-11-25): shorter
tube torso with a round head, keep the helmet and headlamp, 2-D eyes that
blink / wince when shaken / worry when hurt / are crosses when down, saw in
the shirt colour, and a name and shirt colour chosen in the lobby that
replace "Player N" in toasts, sit on a name tag over the left breast
pocket (upper chest, off to one side; owner follow-up) and across the back of
the helmet. Choices: the name and colour travel as the existing `player`
event (sent again to change them); a joiner sends them in a `me` message
right after `welcome`, so the host's "joined" toast waits for it. The host
cleans names (`cleanName`: no control characters, no `< > { }` because
`hud.js` expands `{tokens}`, at most `PLAYER_NAME_MAX` = 16) and colours.
Name and colour are remembered in the browser; a first visit gets a random
shirt from the old palette, and anyone who sends none still gets the
palette colour by id and "Player N". Wince follows the shaken pause (`aux.sk`),
worry follows the HURT level; the lingering SHAKEN level shows normal eyes.
Faces and tags are canvas textures, drawn again only when they change.
The physics capsule is unchanged; only the drawing changed.


**D91 — The chipper rights itself: a spiralled roll cage and a low centre
of mass.** Owner (2026-11-26): give the chipper a dome-shaped top so it
rolls back onto its wheels after flipping. Rule used (no righting torque, only
shape and mass): a body on flat ground rests only where its centre of mass is
over the contact, so the chipper's outline seen end on must have no resting
place but its wheels. A round dome does that only if it is smooth, and its
centre is above the centre of mass; Rapier has no curved half-cylinder, and a
round arc laid out in flat steps (a convex hull) rests on any step it lands
on, which the first try showed. So the dome is a spiral about the centre of
mass instead: every 2° step toward the top lies a little farther out
(`SHAPE.CAGE.k`, 5% per radian), and the weight is then always a few cm
outboard of the contact, toward the wheels. With the wheels' collider balls
reaching 1.1 m out, the dome has to be as wide as them (1.24 m half width)
and its top is 1.15 m over the chassis centre (0.7 m over the chassis top);
lowering the centre of mass from 0.06 to 0.19 m under the chassis centre (a
`BALLAST` share of the mass: drum, flywheel and engine block low in the
chassis; chassis share 0.8 → 0.45 + 0.34) keeps it from having to be taller.
The collider is the hull of two hoops at x = ±1.25 (the chassis length,
clear of the hopper); it is drawn as a steel roll cage (two hoops, five rails,
struts to the chassis), so nothing invisible stands out. It is one of the
chipper's colliders like the rest: it pushes, cracks pavers and flattens
structures like the body. Choices the owner hasn't reviewed: the cage's look
and size, the mass shift, and the yard plan now keeping room for the cage's
width (`hz` 1.1 → 1.24 m), which can move where the chipper is parked on a
given seed. Rapier put the slowly rolling chipper to sleep (below 0.5 rad/s
for 2 s) mid-roll, so it now never sleeps (`setCanSleep(false)`; one body; its
tyre model holds it parked). Checked headless: dropped onto its roof (0°, 20°,
40° either way) and sides (90°, 120° either way) on open flat ground and
across a 6° slope, 18 of 18 ended back on its wheels, in 2.5–11.5 s. Next to
a fence or house it can come to rest leaning on it. Its chute still pokes
into the ground while it is on its roof (the chute is drawn, not a collider).
Not changed: stood on its hopper end (nose down) it still stays
there, as before; a cage over the hopper would block feeding.

**D92 — Streets are flat asphalt.** Owner (2026-11-26): the street between
blocks was grass and followed the hills; make it road coloured and flat. The
yard plan now lists its streets (`plan.streets`, strips along x the whole
width of the ground, one per street a row of lots faces) and they travel in
the terrain spec. The terrain makes each street level across, and along it
the natural ground averaged over `STREET_SMOOTH` (30 m) either way, two
passes, so hills and ledges become grades of about 2 % at most rather than a
dead-level road with deep cuts. Streets blend into the ground over
`STREET_BLEND` (3 m) and are applied after the pads, so a street stays
smooth where a house pad's blend reaches it. The view draws the street as
speckled asphalt with a dashed yellow centre line (vertex colours on the
ground grid, so the line is one 0.5 m grid row). Unreviewed: the 30 m and
3 m, the colours, the centre line, no kerbs or sidewalks along it, and the
street being as grippy as grass.

**D93 — Chip bins, and how far the job has got.** Owner (2026-11-26): a 96
gallon bin by the chipper; chips landing on it go in, players can tip chips
in by hand; no capacity, a bottomless disposal; indestructible; "Buy a new
chip bin" in the settings menu; a floppy lid that collects nothing while shut,
opened and shut by interacting with it; the handles move it. Track how much of
the target tree has been chipped and how much of the chips have been disposed
of, coloured red under 60 %, amber from 60, green from 90, blue from 99.
Built as physics: the bin is a 15 kg box with two frictionless wheel balls at
the bottom of its back and a handle bar; the lid is its own 2 kg body on a
hinge joint (Rapier's revolute limits and motor only work within ±180°, so the
hinge has none: shut, the lid lies on the rim; swung back it rests on the
handle bar, at about 198°). A press on the lid drives the hinge toward the
other end for up to 1.5 s (`BIN_LID_K`, an acceleration spring), then lets it
swing on its own with a little friction (`BIN_HINGE_DAMP`); the lid flops when
the bin is knocked, tipped or bumped by a player. The handle is held like the
chipper's grip; pulled back, the bin tips onto its wheels and rolls (a scripted
tow: 9 m in 6 s). Chips go into a bin when the point they land on (the
chipper's discharge point, or where a player puts down what they carry) is
within its mouth plus `BIN_CATCH` (0.15 m; 1 m from 2026-11-26, owner), with the bin upright and its lid
more than 1.2 rad open. They are gone (`world.prog.gone`). Progress lives in
the model (`world.prog`), counted by `world.apply` on every machine: the job
tree's mass when it grows (wood and leaves); every chipped segment that is not
a yard tree's (segments of woken yard trees carry `yd`); chips made and chips
gone into bins. Twigs swept away as debris (under `DEBRIS_MASS`) cannot be
chipped, so the tree's share is chipped / (grown − swept); the HUD shows both
shares to a tenth of a percent, rounded down. Choices the owner hasn't
reviewed: where the bin is parked (chipper-local x 1.6, z 1.7: by the drawbar
on the chute side, 1.5 m from where chips land, so it has to be wheeled under
the chute), a bought bin is put down 1.5 m in front of the buyer, its price
($100, `BIN_PRICE`), the swept-debris rule, colours (red #ff5a4e, amber
#ffb326, green #52d468, blue #5ab4ff), and "Chips in bins: none yet" before any
are made. A player standing behind an open bin pushes the lid shut (it sticks
out 0.7 m behind).

**D94 — Broken structure pieces freeze into scenery after a minute.** Owner
(2026-11-26): smashed structure pieces become permanently frozen in place and
intangible one minute after destruction, for performance. Built: every loose
body a `smash` makes (each part, and each loose group of intact modules) is
timed from that tick; at `DEBRIS_FREEZE` (60 s, Tab menu "Houses, sheds and
fences") the host emits a `freeze` event with its pose, removes the body and
its colliders, and the model keeps the pose in `b.still`, so clients and late
joiners draw it there without snapshots. A piece still moving faster than
`DEBRIS_FREEZE_V` (0.3 m/s) waits until it slows, so boards are not frozen
mid-fall or while riding a log; at twice the delay it freezes regardless. A
frozen loose group's intact modules cannot break again. Choices the owner
hasn't reviewed: frozen debris is fully intangible, so wood, players and the
chipper pass through it (the chipper still flattens standing structures and
fresh debris as before); debris resting on a log that is later dragged away
stays floating where it was; the timer runs from the smash, not from when a
piece came to rest. Checked headless: a smashed shed (40 boards) dropped from
77 to 37 Rapier bodies after the delay with every board drawn where it lay;
host, client and a late joiner agree on all 40 frozen poses (local PeerJS
server). Smoke 18 / 22 (FM-05, 12, 13, 20 fail as on main; engine tests have
no builds).

**D95 — Tube salads, buying chippers, respawn only in the menu.** Owner
(2026-11-26): the chipper reset button becomes "Buy a new chipper" and keeps
the ones there; a small rack of three green "tube salads" on the non-chute
side; interact takes one into the hand (endless supply); left mouse eats it,
interact gives it to another player; either restores full health, even DOWN;
no "job failed" with DOWN; no key or phone button for respawn, a Respawn
player button in the Tab menu. How: several chippers (`world.chipper.units`,
`sim.chipper` a manager, each with its own feed and tyres); the menu buttons
are input counters (`buyChip`, `respawn`, as D93's `buyBin`) so joined players
can press them; the salad is `{eat}` in prompts so touch shows an "Eat salad"
button (keyboard and pad: left mouse / RT). Healing sets `ok` and clears the
shaken pause; it is not physics, there is nothing to derive it from. Choices
the owner hasn't reviewed: price $5,000 (`CHIPPER_PRICE`; the wreck still costs
`CHIPPER_COST` $45,000), at most 6 (`CHIP_MAX`), where a bought one parks
(nearest clear spot round the first one's spot, rack side first; dropped in
from 2.5 m beside it if nowhere is clear), a downed player cannot eat a salad
they hold (someone else has to), the rack sits inside the roll cage and has no
collider, one salad in hand at a time, the salad drawn low right in first
person.

**D96 — Wood in the ground is lifted at a fixed speed, not sprung out.**
Owner (2026-11-26): the push out of the ground (D88) is too aggressive.
Instead, wood found inside the ground should get a fixed upward velocity for
a set time, starting at the chipper rollers' speed for 0.2 s at a time, as
needed. So the spring and its three tunables are gone. When a body has a
segment inside the ground, its upward velocity is raised to at least
`GROUND_LIFT_V` (0.6 m/s, `CHIP_FEED_V`) for `GROUND_LIFT_TIME` (0.2 s). If it
is still in when that time ends, another lift starts. Its spin and sideways
velocity are left alone. A first try raised only the sunk point to 0.6 m/s,
correcting for the body's spin. On a pivoting branch that drove the body up at
2.9 m/s and spun it at 18 rad/s, so the whole body is lifted instead. The
sunk segment still stops colliding with the ground until its axis is back
above it (D88).

Headless, with a 25 kg branch put down with its butt 0.3 m under:
- It is out within 3 s and drags as on open ground.
- Its upward speed peaked at 0.44 to 0.86 m/s; the spring gave 0.57 to 0.6.
- Its overall speed peaked at 1.4 to 1.7 m/s as it fell flat; the spring
  gave about 0.6.

Felling whole trees on two seeds, the 11.6 t tree got two lifts in 40 s and
came to rest.

**D97 — Damaging the neighbours' trees costs money.** Owner (2026-11-26):
enact a monetary penalty for damage to non-target trees. Built in
sim/damage.js, through the same `damage` event and toasts as the structures.
Only a yard tree that has woken into wood (D74) can be damaged; a dormant one
has nothing to hurt. Three charges, all placeholders the owner has not
reviewed: sawing costs `YARD_CUT_COST` ($3,000) per m² of cross-section sawn
through, each fibre counted the first time it is severed (a second kerf
through the same fibre is free), added up and charged once the saw has been
out of that tree for `YARD_CUT_QUIET` (1.5 s); wood that comes off the tree for
good (a piece no longer held to the rooted tree by any live bundle, checked
four times a second) costs `YARD_LOSS_COST` ($3/kg, wood and leaves), with any
sawing not yet charged folded into the same toast; and the first time half
the tree's wood has come off it counts as felled, `YARD_FELL_COST` ($5,000)
once. So a tree is not charged twice for one fell, and cutting up a fallen
yard log costs nothing more. Damage from any cause counts (a job tree landing
on an awake yard tree and breaking a limb is charged too). Toast wording
says "a neighbour's tree". At defaults a 12 m yard tree felled costs about
$12,000 of a $30,000 budget. Not done: twigs swept away as debris within the
same quarter second they broke off are not charged.

D93 follow-up (owner, 2026-11-26): the bin's mouth z-fought (the black rim band's
top shared a plane with the body's top face): the body mesh now has no top face
and the rim sits 5 mm lower. Let go of (by hand or pulled out of the hands),
the bin stands itself back up for `BIN_RIGHT_T` (3 s): a damped spring on its
lean (`BIN_RIGHT_K` 30 /s², at most `BIN_RIGHT_MAX` 300 N m) about the axis it
leans over, pivoting on whatever it rests on. Headless: released tipped well
back after a tow, it was upright (up·y 0.99) in about 4 s. Unreviewed: only
after a release, not when knocked over by wood (it lies where it lands until
someone grabs and lets go of it).

**D98 — A far tree line round the horizon.** Owner asked for darkness low in
the sky, about as high as trees grow, so the yard reads as a forest valley
rather than a mountaintop. It is drawing only (`view/sky.js`): a ring round
the eye just inside the far plane, carrying a silhouette of overlapping crowns
(pointed and round, about one per 7 m) `FOREST_HEIGHT` (25 m) tall at
`FOREST_DIST` (300 m), over a hazier, taller ridge of hillside wood behind.
Its colour is the sky's colour darkened by `FOREST_DARK` (0.65), plus a touch
of green by day, so it follows dusk, cloud and night and can never glow. The
lowest `FOREST_MIST` (0.45) of it fades back into the sky's colour, which is
also the fog's, so the fogged ground meets it without a seam and the valley
floor reads as haze. It is placed by the eye's height above y = 0, so climbing
lowers it. Sun, moon, stars and tree line are backdrop: sorted with the opaque
things by `renderOrder`, ahead of them, with no depth test and custom alpha
blending, so everything in the scene draws over them however far out it
stands (first cut sorted them as transparent, after the scene, and the band
covered houses beyond 0.85 of the draw distance; the owner spotted it). Unreviewed choices: all four
numbers, the crown spacing, the ridge shape (fixed sines, the same for every
seed), and that it is a picture at a fixed distance rather than geometry.

**D99 — A quieter HUD that stacks on phones.** Owner (2026-11-26, phone
screenshot): hide network debug info unless switched on, and stop the HUD
lines overlapping on mobile. `NET_STATS` (Tab menu, View: "Network and debug
info on the HUD") now defaults off and covers more than the network box: fps,
the draw-distance note, the wage math after the cash, and ping / loss on a
joined client's status line all hide with it (the wage math stays in the Tab
menu's job section). The room code and who joined stay, since players need
them. Layout: the status and progress lines live in one top-left flex column
(`#top`), so a line that wraps pushes the next down instead of drawing over
it. With the touch controls up, `hud.stack` moves the prompt, rope line,
network box and toasts into that column too, in that order, and the column
stops 62 px short of the right edge to stay clear of the gear. Unreviewed
choices: which figures count as debug, and keeping "on the ground | ok" on the
status line.
D100 (owner, 2026-11-26): a climber who came down to the ground glitched into
it and was often hurt or downed. Cause: a climber is a kinematic body placed
beside the stem, and on uneven ground (or at the stem's foot) that place can be
inside the terrain or pressed against the trunk; switching it to a dynamic body
let Rapier push it out at speed, which `post` read as an impact. Now reaching
the ground lands the climber instead (`players.land`): the lanyard comes off
and they are put down standing `LAND_DIST` (4 m then, 1 m beyond the hang point since D131; the spawn ring's radius) from
the stem on the side they were climbing, at `SPAWN_HEIGHT` (1.2 m, the old
respawn height) over the ground, with zero velocity, so no impact. Reaching the
ground means either stepping off the bottom of the wood (as before) or, while
moving on the spurs, the feet coming within 5 cm of the ground under them and
getting closer. The spot is the nearest one clear of anything but the ground
(a capsule query), swinging round the stem in steps and then further out; the
Respawn button and falling out of the world use the same search round the
player's own spawn point. Unreviewed: the 4 m, landing while riding a falling
piece is unchanged (that is still an impact), a toast says the lanyard is off.

**D101 — Grab assist.** Owner asked (2026-11-26): grabbing tiny sticks was fiddly, so a
miss falls back to the nearest loose wood in a cone round the reticle
(`GRAB_CONE`, 5°, in the Tab menu as degrees; 0 turns it off). Choices: the
exact look ray still wins; only loose wood is assisted (the standing tree is
big and climbing/spurring keep exact aim); the angle is measured to the
segment's surface, not its axis, so thick pieces are easier than thin ones at
the same offset; candidates are scored by angle plus `GRAB_CONE_DIST` (0.02
rad per m) times distance, and the first of the best four that a ray from the
eyes reaches without something else in the way wins. Punch, saw and rigging
still use the exact ray. A faint pulsing sleeve on the segment shows the
target to its own player (aux `tg`), for exact hits and cone hits alike.
Unreviewed: whether touch should get a wider cone than mouse (same 5° now),
and whether the sleeve is too faint at a distance.

**D102 — Standing players hold still on slopes up to `WALK_SLOPE`; the legs work along the ground.**
A player standing on a 9–44° slope slid downhill (about 0.3 m in 4 s at 44°):
the body has no friction, and the legs only pushed across the map (x, z), so
nothing resisted the part of gravity along the slope. The legs now work in
the plane of what is stood on (the normal from the ray under the middle, or
from the footing contact): the walk keeps its speed across the map and
follows the slope, and the legs also push against gravity along the slope
(at 45° about 590 N of `LEG_FORCE`'s 1000 N). That hold is a force, not an
impulse: cancelling the step's gravity with an impulse up front left the
body creeping 2–5 cm/s uphill, because the solver spreads gravity over the
step. The hold comes first; walking, pushing and pulling get what is left of
`LEG_FORCE` (on flat ground, all of it, as before). Above `WALK_SLOPE` (45°)
nothing changes: not stood on, so the player slides. Measured on fixed
ramps: 30°, 40°, 44° drift 0.000 m in 4 s; walking across a 40° ramp drifts
nothing downhill; 50° still slides. A downed or shaken player (no control)
still slides as before. Same change: saw defaults `CUT_RATE` 0.065 m²/s
(650 cm²/s) and `BAR_LEN` 0.6 m, the owner's values.

**D103 — A joined client predicts its own climbing.** Owner (2026-11-26)
chose this over rollback netcode (every machine simulating and rewinding:
the physics is not bit-identical across browsers, a rewind would re-step
the whole Rapier world and the fibres, and every future rule would have to
be rollback-safe) and before a "Continue as host" button. The rule that
moves a climber along and round the wood (ends, unions, too thin, the
end-of-wood stop) moved from `players.climb` into `model/climb.js`; the
host runs it as before. A client keeps each frame's stick tagged with the
input packet that carries it; aux now carries the climber's
`[seg, t, side, end, armed, riding]` and the newest input number the host
used (`n`). The client draws itself (and its camera, and its lanyard) at
the host's state with the newer frames replayed through the same rule; a
correction fades in (`PREDICT_BLEND`, 12/s) instead of jumping, more than
1 m snaps. Not predicted: walking, the rope, riding a falling piece,
lanyard moves (they appear when the host says), landing or climbing off
the end (the prediction stops there and waits for the host). Tab menu:
"Climbing answers at once when joined" to switch it off. Headless, 150 ms
added each way: climbing started on the next frame (6 frames before) and
stopped 7 cm past where the stick was let go (33 cm before); holding up at
the top of a limbless stem the drawn climber never passed the host's.

**D104 — "Continue as host" when the host has gone.** Owner (2026-11-26),
after climb prediction (D103). A client that hears nothing from the host for
`HOST_TIMEOUT` (6 s; a hidden host tab still answers pings, so a paused game
is not "gone") or whose connection closes gets a screen: "Continue as host".
Meanwhile it keeps trying to rejoin the room (15 tries), so whoever takes
over first is found by everyone else. Taking over builds a Sim from this
player's copy of the world (`sim/resume.js`): the job tree, loose pieces at
the last transforms seen (at rest), chippers (wrecks too) and chip piles,
bins, intact structure modules, dormant yard trees, every player (climbers
back on their spurs, end stop kept), rope rest length and wraps, the clock.
A piece still hanging by fibres gets its joint back from the model and the
last aux (`structure.restoreJoint`): broken fibres from aux, cut ones from
the bundle; the pose it is in on the first step is taken as its rest
(`j.settle`: plastic set = current stretch), since the old host's set and
fold are not known. This is the only change inside the live solver, and it
runs once per restored joint. Not restored: speeds, a chipper mid-feed,
loose debris of broken structures (still drawn, no longer solid), anyone
holding the rope or wood (they let go). `world.nextId` is set past every
id the world mentions.
The new host registers the same room code; if the signaling server still
holds it (the old host's network died rather than its tab closing) it
registers `<code>-2`, and joining by code tries both. Returning players
send their old player number with the connection (`metadata.pid`) and get
their own player back; players who do not come back within a minute are
removed. If two players press the button, the second finds the room taken
and joins the first. Checked headless with 3 tabs and a local PeerJS
server: host tab closed, A took over in the same room, B came back as
itself, A kept climbing, a limb on a live hinge still hung (3 mm sag),
damage and pieces unchanged.

**D105 — Stickers (achievements).** Owner (2026-11-26): stickers awarded for
events, to everyone in the game at once; a glowing button (Q / tap) opens a
dialog with the sticker on the right and you behind it on the left, Discard
(de-emphasised) and "Stick!", a shadow and guide lines where it will go, the
head turned to some spot on the helmet and rotate arrows to change it; stuck
stickers visible to others, kept on the device, and shown on a new
start-screen model that blinks and follows name and shirt. Built:
- `sim/awards.js` checks every 0.5 s and emits `{t:'award', k, tier, job}`;
  `{t:'job', id}` starts a job (in `grow()`, not on flat ground: the random
  id would break FM-21), `{t:'ate'}` counts salads. What was handed out is in
  `world.awards` (serialized), so a player taking over as host (D104)
  continues without repeats.
- Measures (my reading): "chop" = share of the job tree's mass no longer on
  its rooted piece; "chip" = the HUD's chipped share; "binning 99 % of the
  tree" = chipped share × share of chips in bins; "dying" = going DOWN (there
  is no death); salads = eaten or handed over and eaten, by anyone.
- Stuck stickers travel as `[kind, tier, a, e, r]` in the `'player'` event
  (cleaned by `model/stickers.js`, at most `STICKER_MAX` 40), alongside name
  and colour. Position: azimuth / elevation round the helmet's centre and a
  roll; each is a 10 cm patch pressed onto the faceted helmet by rays.
- The player body moved out of `view.js` into `view/avatar.js` so the game,
  the start screen and the dialog draw the same one (`view/stage.js` is a
  second small WebGL canvas).
- A tree / chipper upgrade changes a sticker of the same job in place, stuck
  or waiting; a discarded one comes back at the next tier.

**D106 — Stickers are earned, not shared.** Owner (2026-11-26), after D105:
"chopped" means the tree divided into sections the chipper can take, since a
fell-happy root cutter otherwise wins in a minute; a salad handed over counts
for whoever eats it; salad and skull are earned by each player; tree and
chipper stickers go only to players who did at least 10 % of that work.
- Chopped = (chipped + swept away + every loose job piece whose contiguous
  weight, `sim.weightOf`, is at most `CHIP_CAPACITY`) / tree mass. The stump
  is never chippable, so 99 % needs it cut low too, as the chip HUD does.
- Work: sawing is the cross-section of job wood a player's chain cut through
  (`b.A` per fibre in `saw.js`, live bundles included); chipping is the mass
  of job wood chipped from a feed that player started (`feed(..., by)`; the
  split halves of a fed piece keep its feeder). Wood that reaches the rollers
  with nobody's feed credits nobody. The host sums it and emits `{t:'work'}`
  every 0.5 s into `world.awards.work`, so it survives a handover.
- `{t:'award'}` now carries `to: [player ids]`; `got` is per player, so
  someone who passes 10 % later gets the tier reached so far. The 100 %
  sticker still goes to everyone present. `STICKER_SHARE` = 0.1.

**D107 — Breaking and lanyard stickers; 100% is earned.** Owner (2026-11-26):
once per player per job, a sticker with a red circle-slash for breaking a
house, shed, fence or chipper "by way of wood or runaway chipper", and one
each for sawing through your own lanyard and someone else's. The 100%
sticker goes only to players who put at least `STICKER_SHARE` of the chips
in bins (chips from feeds they started that land in a bin, or tipped in by
hand).
- Blame (my choice): a loose piece belongs to the player who last sawed it
  free (the segment where it parted, else whoever had the piece it came off,
  else whoever sawed job wood last), or who last grabbed, punched or fed it.
  A chipper belongs to whoever last towed it or started a feed into it (a
  feed's winch and rope are what drag it off). A module broken by debris or
  the ground, or by wood nobody touched, gives nobody a sticker.
- House = any room or foundation module; one sticker for the first module
  broken. This blame lives on the host only, so a player who takes over
  starts it afresh (stickers already given stay given: `world.awards.got`).

**D108 — Climbing and rigging stickers; ghosts instead of circle-slashes.**
Owner (2026-11-26). Once per player per job: "Rigged" (on spurs, saw free
wood the rigging rope is tied to), "Soft landing" (holding the rope tail,
let a piece of 600 kg or more touch the ground, with no damage cost for 10 s
after), "Going down!" (saw free the wood you are lanyarded to). Once per
player ever: "Look out!" (saw free wood someone else is lanyarded to) and
"Sorry!" (cut someone else's lanyard): the host still sends them once per
job, marked `once`, and the browser keeps a list (`ever` in `arb-stickers`)
and takes each only the first time. The breaking stickers are now ghosts of
the thing with a wispy tail, named "Sorry, House!" and so on.
- "Saw free" (my reading): a split whose parting segment this player sawed,
  or, failing that, the last player to saw job wood in the previous 3 s; the
  wood is the new piece (the moved segments). "Touch down" = a collider of
  the rope's anchor piece in contact with the ground heightfield; one try per
  piece. "Damaging anything" = `world.damage` rising (the money bill: yards,
  structures, pavers, neighbour trees). Tunables `STICKER_LOWER_KG`,
  `STICKER_LOWER_T`.

**D109 — Wrong tree, bankrupt, gold 100%.** Owner (2026-11-26). "Sorry,
Tree!" (a ghost tree), once per player per job, for the player who last
sawed a neighbour's tree when `sim/damage.js` counts it felled (half its
wood off). "Bankrupt" once per job to everyone in the game when the cash
first goes below zero (nobody who joins later gets it). The 100% sticker is
tier 1, gold, if the cash is above zero at the moment it is handed out; it
is not taken back.

**D110 — Power lines.** Owner (2026-11-26): lines down the street and to
the houses, a set strength, poles chainsawable but not climbable, strong
enough to hold one dangling pole, touching a downed line shocks, knocks
back and injures (down if already hurt), a bright white flash visible from
far off when one breaks. Judgment calls: every line is live, not only a
downed one (a line is a line); `LINE_BREAK_F` 30 kN because a whole 425 kg
pole hanging free pulls about 18 kN and a sawn pole leaning on its lines
3–10 kN, while a tonne of log dropped on one snaps it; lines are point
chains on the host with points in aux, not rigid bodies; dormant poles do
not feel line loads (only woken ones); houses and players do not collide
with lines (a player touching one is shocked instead); the flash shows only
within the draw distance; `LINE_COST` 4000 and `POLE_FELL_COST` 6000 are
placeholders.

**D111 — Sorry, Electricity! and two rotate arrows.** Owner (2026-11-26):
a Sorry, Electricity! sticker with a ghostly lightning bolt on power lines,
and the sticker dialog's rotate hints cut to two smaller arrows. Done:
`power`, once per player per job, in the ghost style (face moved up to the
bolt's wide part). It goes to the player who saws through a line, or, when
a line snaps by itself (pulled past `LINE_BREAK_F`, or an end's wood gone),
to the player whose wood was last on the line or holding a loose end within
`STICKER_LINE_T` (10 s); blame is `awards.by` as for the other ghosts. The
dialog keeps only the left / right turn arrows under the head (thinner,
shorter); tipping is by drag or the up / down keys. Unreviewed: the 10 s
window, and that a pole sawn down with its lines on counts (the pole is the
sawyer's wood).

**D112 — Downed lines go dead after 30 s.** Owner (2026-11-26): "Have the
power lines stop sparking 30 seconds after they are downed." My reading:
the line goes dead, so it also stops shocking (a breaker trips), and the
whole line goes dead, both pieces. Counted from the first time it comes
down (a link snaps or an end comes away), not from each later break. A
dead line that is sawn or snaps again makes no flash and no shock. Lines
still up stay live. `LINE_DEAD_T` 30 s, in the Tab menu.

**D113 — The job tree anywhere on its lot; pruning at planting.** Owner
(2026-11-26): "The target tree should be able to grow just about anywhere on
the lot, whether adjacent to fences or houses or the street. Delete branches
that intersect with obstacles. Are other trees able to grow in the same lot
as the target? They should." They already could (113 of 200 plans had one),
but the 4 m clear square round the trunk, its paving and the house's whole
front yard left little room; now 183 of 200 do. Judgment calls: the trunk's
footprint is its leaning axis up to `POLE_HEIGHT` (so a leaning trunk never
reaches over its fence, into the street's lines or into a house; a trunk
cannot be pruned), `YARD_TREE_EDGE` 0.3 m to the lot lines and
`YARD_TREE_CLEAR` 0.6 m (was 4 m) to houses, sheds and the chipper (players
still spawn clear: `safeSpot`); houses no longer take their whole front yard
on any lot, so yard trees may stand in front yards everywhere; paving round
the trunk only when there is room for three cells beyond the pit; drops skip
poles whose line would cross a trunk. Pruning is one general rule for every
tree: a branch segment whose axis comes within its radius of a build
module's collision box, a power line at rest, another trunk or pole, or
dips under the ground, is cut with everything beyond it. Crowns may overlap
other crowns (dormant crowns have no colliders). At the default job tree
(22 m, crown from 7.5 m) it seldom fires: houses stand under the crown;
yard trees are cut now and then (about one in seven worlds at density 1).


**D114 — North American poles.** Owner (2026-11-26, a power engineer in
the house): three phase lines on a crossarm with 45° braces, and
transformer cans the house lines come from. Choices: an 8 ft (2.44 m)
crossarm 0.3 m under the top, across the street; phases at -1.07, +0.36
and +1.07 m along it (two on the street side) on 0.2 m pin insulators; a
neutral on a spool 2.4 m under the arm; a can (0.5 m across, 0.8 m tall)
only on a pole that feeds houses, on the side of its first house, tapped
from the nearest phase; the crossarm and braces are fibre wood (they can
be sawn, and lines on a sawn-off arm come away), insulators and cans are
drawn only (no mass, no collision). The neutral is grounded: no shock,
spark or flash. Service drops break at 8 kN (`DROP_BREAK_F`, about a 1/0
messenger), conductors at 30 kN. With four lines a span, `LINE_COST`
went from 4000 to 1500. Physics: line ends off a pole's axis twisted the
loose pole about its length (tiny inertia) and the explicit end force rang
up and flung it, so the end pull is now implicit on the effective mass at
the end (found by a unit test impulse): a general rule, not a pole case.
No secondary rack, cutouts, guy wires or streetlights yet.

**D112 — Smiling ghosts and confetti.** Owner (2026-11-26): turn the ghost
stickers' frowns upside down, and throw confetti when a sticker is stuck.
Done: every ghost smiles, with pink cheeks. Stick! bursts about 60 paper
bits (DOM, Web Animations, gone in 1.6 s) from the sticker's spot on the
helmet; 12 slower ones when the browser asks for reduced motion. Only the
player sticking sees it.

**D115 — Menu action buttons at the top, and they close the menu.** Owner
(2026-11-26): "Move the respawn buttons to the top of the settings list, and
close the settings menu when any are pressed." Read as all four action
buttons (Buy a new chipper, Buy a new chip bin, Grow tree, Respawn player):
they now sit in a row under Close, above the search box, and any press closes
the menu before acting. Reset all stays at the bottom. The time-skip button
stays in its section and leaves the menu open.

**D115 — Poles can be climbed.** Owner (2026-11-26): "Let the player
lanyard into a utility pole after all." Poles now take spurs, a grab and
the lanyard like any trunk, by the same rules (`SPUR_MIN_R` decides the
crossarm and braces too). The `pl` mark stays, for the pole colour only.
A climber who touches a live line is shocked off the pole as before.

**D116 — A line's end on standing wood stays where that wood was grown.**
Owner (2026-11-26): grabbing a pole to climb it seemed to snap it ("the
fibres are giving" and then it was loose). Grabbing wakes a dormant pole;
its bend (model/flex.js) then moved the line pins a few millimetres, which
woke its lines, and their pull went back into the bend. The bend follows
its load at the fixed `FLEX_FREQ`, but four lines are far stiffer than a
10 m pole or a 5 cm crossarm, so the loop rang up (tension 200 N to 6 kN in
a second) until a crossarm half passed MOR and went live; 4 of 6 poles
woken on one seed did. Now a line end on a rooted piece is pinned at the
grown position (`lines.endNow`), so the line still pulls on the standing
wood but the wood's bend no longer drags the line. The bend is millimetres
to centimetres while wood is stiff, so the line end on a bent pole can be
that far off the drawn wood. Once wood goes live the end follows the loose
body as before (implicit pull, D114). A general rule for any line on any
standing wood, not a pole case. Headless: 16 poles on two seeds woken, and
with every line forced awake for 7 s, no splits.

**D117 — The tail is taken with {rig}; G.O.E. the groundbot.** Owner
(2026-11-27): "Grab the tail with the rigging button, not the action
button. While the tail is held, allow player movement without limit." and
a groundbot with exactly these behaviours: stand by the target tree; when a
block is set, grab the tail; when the rope is tied off, wraps to max; after
the tied wood is released, ride the tension to lower it; once it comes to
rest, untie the knot. Solo games only.
- {rig} near the device takes the tail unless the wood looked at offers a
  rigging action of its own (tie, untie, take the block down): that wins,
  so a person looking at the trunk with a block hung still ties the rope.
  {interact} still ties off. The tail can now be taken from the moment a
  block is hung (state 1), not only once the knot is tied, since the owner's
  G.O.E. takes it then; nothing pulls on it until the knot is tied.
- On the tail the player walks and jumps exactly as on the ground
  (`players.walk`, split out of `ground`), with no distance limit. Touch
  shows Jump on the tail too.
- "Tied off" in the owner's list read as "the rope tied to the wood" (the
  knot), since G.O.E. is on the tail at that point.
- G.O.E. (`sim/goe.js`) is an ordinary player (id 99, `bot` on the player
  record) whose input the host writes each tick before the players move, so
  every action goes through the same rules as a person's. Lowering: grip is
  eased until the rope runs at `GOE_LOWER_V` (0.6 m/s) and firmed when it
  runs faster; a wrap comes off only if no grip at all still holds the
  wood's weight. At rest = slower than `GOE_REST_V` for `GOE_REST_T` with
  the rope carrying under half its weight; then he ties off (so the wood is
  not left on a held tail), walks to a spot that sees the knot within reach
  and presses {rig} there. Walking is A* on a 0.5 m grid over the ground
  (a cell is free if the slope is walkable and his capsule, lifted 0.3 m,
  meets nothing but the ground or a person), replanned every 3 s, jumping
  when stuck; with no path found he walks straight at it.
- My choices, unreviewed: gray boxes with a darker gray for legs, arms and
  neck, white hard hat (the players' one), "G.O.E." on the chest tag and
  the back of the hat; he stands on the device's side (+x) a pace from the
  bark; he works for no wage; he can be hurt and knocked down like anyone
  (a tube salad gets him up); stickers he earns go nowhere.
- Headless (seed maple): block hung → he took the tail; knot tied → wraps
  4; a 449 kg limb cut free at 8.7 m → lowered to the ground in about 20 s
  (rope running about 0.9 m/s in bursts), tied off, walked round the trunk
  and untied it, then went back for the tail. From 14–37 m away behind
  houses and fences he found a way back on three seeds (plans 1–7 ms).

**D118 — G.O.E.'s power button, first aid, and a path that goes round.**
Owner (2026-11-27): "Put a red power button on top of his right shoulder
that turns him off: his eyes turn dark gray, he becomes a rigid rectangle
with collision, and he can be grabbed and moved around." "If a player goes
down, he grabs a salad and administers it to the player. If he's turned off
when it happens, he turns himself on so he can do it, and then turns himself
off when he's done." And: he walked through the tree to get to the wood;
check for an obvious oversight only. Also: his headlamp goes off with him.
- The button: {interact} looking at G.O.E. within reach, close to the button
  (`GOE_BUTTON`, within `GOE_BUTTON_R` across his front, back or side, since
  the capsule and the box have no shoulder top to aim at), switches him off,
  and on again. Switched off (`players.setPower`): his capsule is swapped for
  a box `GOE_BOX` (arms' width × his height × the torso's depth, his own mass,
  friction `GOE_OFF_FRICTION`), free to turn, so he stands, tips and lies like
  a plank; his input does nothing; impacts do not hurt him. {interact} on him
  anywhere else grabs him like a chip bin (`holdBody`) and he can be towed.
  Switched back on, he stands up at the nearest clear spot and anyone holding
  him lets go. aux `of` tells the view: the box's own rotation, dark gray eyes,
  lamp off. aux `gb` is a grab on him (bot id + his local point).
- First aid (`goe.aidStep`): a person who is DOWN and not up the tree (he cannot
  climb) is helped before anything else. On the tail he ties off first, then
  takes a tube salad off the nearest working chipper's rack, walks to them and
  gives it ({interact} looking at them), all as a person's input. He switches
  himself on for it if he was off and back off once they are up (by his salad
  or anyone's). Someone switching him off mid-way is respected for that
  downing; he answers the next one. No chipper and no salad in hand: nothing.
- Pathing: the plan was found fine round the trunk on maple and oak. The
  oversight: when A* found no cell that met the goal (the knot seen from
  nowhere, a goal boxed in by a fallen limb, a house), he fell back to walking
  straight at the target, through the tree. Now the plan goes to the reachable
  cell nearest the target instead, round what is in the way, and replans as
  before. Checked: an unreachable goal past the trunk from 4 m behind it now
  routes round at 1 m from its axis (search 40 ms, as the failed search was
  already).
- Headless (seed maple): button switched him off, he toppled onto his back
  and was towed; a player knocked DOWN → he switched on, took a salad, healed
  them in about 9 s and switched back off. Unreviewed: the box shape and
  friction, the button aim area, he leaves the tail tied off for first aid,
  climbers down up the tree are not helped, the toasts' words.


**D119 — Streetlights, porch lights and lit windows, fed by the power lines.**
Owner (2026-11-27): street lights, lighted windows and lit porches that come
on at night and go out if the power is cut.
- The grid is in the model: every line but the neutral carries `g`, the two
  grid nodes it joins (4 × pole + phase, 4 × pole + 3 the can; a drop's
  far node is the house), and `world.lines.src` lists where power comes in:
  the three phases at the first pole of each street (the west end, at the
  edge of the ground). `powerState` (model/lines.js) floods out from there
  over whole lines; a house is fed while its drop is whole and its can is.
  Nothing new goes over the network: snaps are events already, so every
  machine works out the same power. A house with no drop (no pole within
  `DROP_MAX`) is taken as fed from underground: always on. A world without
  `src` (made before this) has every light on.
- Each pole gets a cobra-head streetlight (hardware `HW.LAMP`, drawn only,
  riding on the pole's wood like the can), fed from the middle phase, 3.3 m
  under the crossarm, reaching 1.8 m out over the street. Each house gets a
  porch light by its front door, which goes with the door's room (smashed or
  shifted: gone). Windows of a fed house glow at night; about one window in
  five stays dark and some are dimmer (a hash, the same everywhere).
- Every light comes on at its own point of dusk (a hash) and off at dawn;
  streetlights warm up over 2.5 s, everything goes out at once when the
  power does.
- Cost: lit lenses and bulbs are flat colour in instanced meshes, glows are
  one Points cloud per kind and the pools of light on the ground are one
  instanced additive disc mesh, so hundreds of lights are a handful of draw
  calls. Only the `LAMP_LIGHTS` (4; `LAMP_LIGHTS_PHONE` 1 on a phone) lit
  lamps nearest the eye shine a real SpotLight (pointing down) that lights
  wood, players and walls; a lamp's ground disc fades out while its real
  light fades in. The lights stay in the scene by day at zero intensity, so
  dawn and dusk never recompile shaders.
- Unreviewed: a light on every pole, power from the west end only (a break
  darkens everything east of it), houses with no drop always lit, the
  brightness numbers, the windows all-or-nothing per house apart from the
  hash, no flicker when the power goes.
**D120 — Chipper floodlights; the axle moves under the drum.** Owner
(2026-11-27): "Add a pair of flood lights to the chipper that illuminate the
area beside the hopper. These lights should dim and flicker while chipping,
and go out if the chipper is broken. Move the chipper wheels closer to the
hopper; heavy branches are causing it to tip."
- Tipping is a lever: the axle was 0.2 m behind the centre of mass and 1.65 m
  from the winch, so about 45 kg on the winch (60 kg measured) lifted the
  jockey wheel. The axle now sits at x = -1.0 (under the drum, its wheels just
  clear of the hopper): 0.86 m to the centre of mass and 0.95 m to the winch.
  Measured headless (seed maple, a steady downward force at the winch): holds
  280 kg, tips at 340 kg; `CHIP_CAPACITY` is 150 kg and the winch carries
  only part of a piece's weight. No special rule: it is still an ordinary
  body, so a rope or a falling log can still tip it.
- The tyre model took the axle's share of the weight from the chassis centre;
  it now uses the body's real centre of mass (a third is on the jockey wheel
  now, about 120 kg; towing needs only `CHIP_ROLL` of it).
- Floodlights are view only (no sim state): on with `Sky.dark`, dimmed and
  flickered from aux `on`, out when `ch.wreck`. They run off the chipper's own
  engine, so cutting the power lines does not touch them. Kept in the scene at
  zero intensity by day (adding and removing lights makes three.js recompile
  shaders).
- My choices, unreviewed: `FLOOD` 45 cd (headlamp 14), beam 43°, `FLOOD_DIM`
  0.55, `FLOOD_FLICKER` 0.35, the lamps on the back hoop's shoulders aimed
  1.35 m out from the centre line beside the hopper, no shadows from them,
  the lamps are not among the wreck's parts. Tunables in the Tab menu by the
  headlamps.

**D121 — Start-screen camera: tilt up to the helmet, zoom to the name tag.**
Owner asked (2026-11-27): on the start screen, drag the player "down" with
the default view as the lower limit and 80° above the horizon as the upper,
close in on the helmet near the top to see the stickers (as in the sticker
dialog), and ease in on the name tag while the name box has focus, back out
when it loses it.
- Dragging down raises the camera around the player (`Stage.elev`), clamped
  between the default view's angle and `STAGE_TILT_MAX` (80°). Past
  `STAGE_HELMET_FROM` (0.4) of that range the camera smoothly closes in on
  the helmet, ending at the sticker dialog's framing (0.3 m half-height).
- Name box focus: the body turns the tag to the camera the shorter way round
  and the camera eases in on the tag (`STAGE_ZOOM_RATE` 4 /s), from in front
  and a little above; on blur it eases back to wherever the tilt was.
- My choices, unreviewed: the tilt stays where you leave it (it does not
  drift back to the default); the tilt is kept when the sticker dialog
  closes; drag sensitivity (about 115 px of drag covers the whole range; owner halved it from 230 px);
  the tag close-up shows about 0.26 m of chest; the idle sway fades out
  during the tag zoom. Tunables in config.js, not in the Tab menu.

**D122 — Quiet downed lines still shock.** Owner (2026-11-27): "Downed
power lines that aren't sparking should still zap players." This replaces
my reading in D112: after `LINE_DEAD_T` a downed line only stops sparking;
touching it still shocks, and sawing through it still flashes and shocks.
The event keeps its name (`dead`). The neutral still never shocks.

**D123 — A new spot for each sticker; ghost tails fit their bodies.** Owner
(2026-11-27): "After applying a sticker, re-roll a random placement for the
next one. See if you can fix the alignment of the ghostly tail." After Stick!
the helmet now turns (eased, so you see it) to a new random spot for the next
sticker, at least 0.8 rad of yaw from the last; Discard does not re-roll. The
ghost tail was one fixed shape for every ghost, so it stuck out past the
chipper wreck, the tree and the fence, and hung loose under the thin tip of
the Electricity bolt; its outline also drew a line across the join. Each
ghost now names its body's bottom edge (`TAIL` in view/stickers.js) and the
tail is stretched to it, tucked up into the body and filled over the join;
the bolt's lower tip is cut at y 60 and the tail hangs from there. The tail
tip ends at y 92, inside the sticker's rim (it overlapped the rim before).
Unreviewed: re-roll after Stick! only, the 0.8 rad gap, narrow tails (the
bolt's) lose the two side wisps.

**D124 — Sorry, Tree! trunk behind the leaves; wider Sorry, Chipper! body.**
Owner (2026-11-27): put the tree ghost's trunk rectangle behind the leaf
circles, and widen the chipper ghost's body to the right so its face is
centred on it. The drum box is now 34 wide (x 33 to 67, centre 50, under the
face); the tail follows it.

**D125 — Rope lies on the wood.** Owner (2026-11-27): "realistic rope
pathing that doesn't clip into wood, and wraps around branches", and the rope
should not spawn inside the trunk.
- General rule, not special cases: every straight run of the rigging line is
  routed round every segment at least `ROPE_WRAP_R` (3 cm) thick as a taut
  string (`model/ropepath.js`). Contact points slide over the bark the way
  that shortens the rope, lift off when the rope pulls away, move to the
  neighbouring segment at a crotch, merge when bunched, and are added where a
  run cuts through wood. So the rope drapes over limbs, slides off tips and
  down into crotches, and winds round a trunk it is pulled round.
- Physics follows the path: the rope's length is measured over it and each
  contact pushes on its wood with `T` along the bisector (a rigging load on
  the standing tree). A rope pressing on loose wood other than the piece it is
  tied to pushes at most `ROPE_PUSH_G` (3) g, so an explicit impulse cannot
  fling a light stick. The saw cuts the rope where it actually runs.
- Contacts are frictionless. Friction over bark (natural-crotch rigging) is
  still P2-5: it changes how lowering plays, so it waits for the owner.
- Ends outside the wood: the block hangs on a sling `BLOCK_DROP` (0.18 m)
  off the bark, under a limb or beside a stem; the knot sits on the bark with
  a hitch drawn round the wood; the friction device sits on the trunk's bark
  (radius at its own height, not mid-segment) on the side under the block
  (it was always +x and partly inside the bark). Any end point still inside
  wood is pushed out before routing.
- Network: the host sends its contact points in aux (piece-local, mm); each
  client relaxes them every frame so they move smoothly between packets. The
  tail (device to hands) is only drawn, so each view routes it itself.
- My choices, unreviewed: 3 cm threshold (twigs do not catch the rope), 2
  solver passes a tick, sling length, device on the block's side, push cap.
  `ROPE_WRAP_R` and `BLOCK_DROP` are in the Tab menu.


**D125 — Ghost outlines go round the whole shape.** Owner (2026-11-27): union
the three leaf circles of Sorry, Tree! before outlining, so no outline shows
in the middle. Ghosts in `UNION` (view/stickers.js: the tree, and the
Electricity bolt, whose tail join showed a notch) are outlined, then filled
again on top without outline, so only the outer edge shows; the outline is
drawn twice as thick there to keep its visible width. The tail join of every
ghost uses the same trick. House, shed, fence and chipper keep their inner
lines.

**D126 — Sorry, Tree!: half-width trunk, face in the leaves.** Owner
(2026-11-27): the ghost tree's trunk was too wide; halve it and move the face
up into the leaves. Trunk 16 wide (x 42 to 58), face 16 units higher, tail
fitted to the trunk (narrow, so no side wisps, like the bolt's).

**D127 — Wood born inside other wood is let out; cracked wood stays
climbable.** Owner (2026-11-27): fed the rigging rope to the chipper, the
tree broke and could not be climbed any more. Found headless (seed oak, block
at 11 m): the rope cracked a limb at its base, and that limb (generated so it
grows back through the trunk and a sibling limb) became its own body still
inside them. The contact solver pushed it out while its fibres held it, the
contact rose to 360 kN in 7 ticks, landed on the standing wood as a load and
snapped the neighbouring limb. Rule (structure.findInside / checkInside):
when wood becomes its own body, every pair of its colliders and the parent
piece's colliders that overlap by more than PART_OVERLAP ignore each other,
as the two sides of a live joint do. While the joint holds, its fibres decide;
once the wood is free, the pair collides again as soon as it is clear or sinks
deeper than it was (checkParting's rule).
Separately, any crack in the trunk made everything above it unclimbable:
spurring in and moving the lanyard took only the rooted piece, and the
climbing rule saw the cracked piece as no longer the child of the wood below,
so a climber hit "the end of the wood" at the crack. Now wood held to the tree
by fibres (structure.isHeld) can be spurred into and lanyarded onto, and
climbMove crosses live joints both ways (link from structure.live on the host,
aux.live on a client predicting). On moving wood the climber's collider is a
sensor, as when the wood they are on starts to move. Not changed: the side
the climber is on is carried across the joint unrotated (a crack is a small
angle); a rope whose wraps change fast can still pump L0 out past CHIP_PULL
(seen once at 11 m: the feed then pulled nothing), left as an open finding.


**D128 — The chainsaw bar is sized to the wood it is planted on.** The owner
asked for the bar to grow to match the diameter of the wood it is planted
against, with a 40 cm minimum. At plant time the bar length is
`max(BAR_LEN, BAR_FIT × diameter)`, the diameter taken where the bar is
planted on that segment; `BAR_LEN` is now the shortest bar (0.4 m, was the
fixed 0.6 m) and `BAR_FIT` is 1 (both in the Tab menu). The length is fixed
for the plant: pivoting or pressing deeper does not resize it, and the next
plant sizes it again. A bar planted on a rope or lanyard uses `BAR_LEN`. Not
decided by the owner: `BAR_FIT` 1 (the bar, centred on the planted point,
just reaches across the stem) and keeping the length fixed until the saw is
lifted. A longer bar can touch neighbouring wood it would not have before;
that is the fibres' rule, not a special case.

**D129 — A grapple loader and a log truck for wood too big to chip.** Owner
(2026-11-27): a drivable grapple loader you stand in the back of, lower a claw
while driving, grab heavy logs (800 lb and more), and drop them into a truck
in the street with no capacity. Built as physics, not as states (DESIGN.md
6.5b): the loader is a dynamic body with modelled tyres like the chipper's;
the claw is its own body on a ball joint at the boom tip, so loads swing and
tip the loader by their weight; the boom's limits are a torque cap and the
wheels lifting, not a weight table. Judgment calls the owner has not seen:
- Stand-on loader with a front boom and a two-tine claw, no slewing: you aim
  by driving. Front-wheel steering. 2.8 t, 3 m/s, boom 4.4 m, 80 kN m (the
  boom would lift about 1.6 t held straight out, but the loader tips first,
  at about 950 kg that far out; closer in it holds well over a tonne). It lifted a 436 kg (960 lb) round off the street and set it in
  the bed in a scripted run.
- Parked in the street in front of the lot (truck on the lot's kerb, loader
  behind it), re-parked with every new tree, not on flat ground (tests).
- The truck is fixed (does not move, cannot be damaged or pushed). Hauling is
  free and pays nothing: like chipping, it only moves the job's progress.
  "Tree chipped" reads "Tree cleared" once anything is hauled.
- Wood is taken from the bed after 1.5 s lying still in it; the bed is drawn
  filling up to the brim and then stays full.
- The loader breaks fences, sheds and house rooms and cracks pavers like the
  chipper (it counts as heavy), so driving through a fence costs its price.
- The driver cannot saw, punch or eat while driving; G.O.E. does not drive.
- The view turns with the loader while driving (main.js adds its heading
  change to the look yaw).
Also fixed on the way: resume (D104) handed bins (59500+) to the chipper's
id range and never put them back where they were.

**D130 — The loader becomes a skid steer, and its claw is animation.** Owner
(2026-11-28): a skid steer, driver still standing at the back, short arms
with a front over-and-under claw; one button toggles grab-and-lift-overhead
and release-and-lower-to-the-ground; grabbed wood follows static animations,
not physics, and only the loader's own weight stays physical. Over 8 ft is too
heavy: the loader tips forward and the log stays put. Under 3/4 of the
chipper's limit is too light: it phases through the claw halfway up. This
breaks the owner's usual physics-first rule on purpose (asked for). Replaces
D129's boom, swinging grapple, torque cap and rotator (DESIGN.md 6.5b).
Judgment calls the owner has not seen:
- Light is checked before long: a long thin branch under the light limit
  slips through rather than tipping the loader (it is chipper wood).
- Length is the farthest apart two segment ends of the piece are.
- Too long: the arms lift against wood held still until the loader has tipped
  20° (`LOADER_TIP`), hold 0.8 s, then let go and lower by themselves; the
  driver does not press again.
- The standing tree counts as too heavy (tips); wood hanging by fibres is
  refused with a message ("saw it free first").
- Pressing mid-motion does nothing. With nothing in the jaws the motion runs
  empty (a way to raise the arms).
- The arms and claw have no colliders: they pass through things. Held wood
  pushes other loose things (it is kinematic) but passes through the loader,
  the truck and standing wood.
- Overhead puts the wood's middle about 2.5 m up and 1.7 m ahead of the
  loader's middle: drive up to the truck's side and let go, and it drops into
  the bed. The truck, hauling and progress are as D129.
- Turning: each side drives at throttle ∓ 0.6 × turn; sideways grip 0.45 of
  the weight (it skids round; in place with no throttle).

**D131 — Nobody is put down inside a house, and climbers land 1 m back.**
Owner (2026-11-28): a fresh solo game started inside a house with no way out;
and coming down off the tree put the player too far away (D100's 4 m). Cause
of the first: the starting spot (4 m round the tree) was never checked at all,
and the clearance check the respawn and landing used (`safeSpot`, a capsule
query) passes inside a room, since a room's walls leave its inside empty.
Now a spot is clear (`players.clearAt`) when the capsule touches nothing but
the ground and a ray straight up for `SPAWN_SKY` (30 m) meets nothing but
wood (the tree, a yard tree's trunk) and players: never under a roof, which
covers houses, sheds, the chipper and anything built later with a top, with
no list of kinds. A new player is checked after their first step
(`placeClear`), because Rapier's queries only see colliders made since the
last step once it has run (the yards are built just before the host's player
joins); if the spot is not clear they go to the nearest clear spot round it,
at rest. `safeSpot` now swings all the way round and out to 26 m further
before giving up. Landing puts the climber `LAND_DIST` (now 1 m) further out
than where they hung on the stem, on the same side, through the same check.
Found on main with seeds visibo and sofosa (player 1 under a house roof);
none of 42 seeds after. Unreviewed: an eave or a porch roof overhead also
counts as indoors, and so does anything loose lying on top of a spot.

**D132 — Near the friction device, {interact} keeps its own actions.** Owner
report: since D117 moved taking the tail to {rig}, being in range of the
tail still blocked {interact} (no grab, no climb, no G.O.E. button, no
loader). Now the tail only adds "{rig}: take tail" beside whatever
{interact} offers there; {rig} still prefers a rigging action on the wood
looked at, as in D117.

**D133 — Rigging gear wears its owner's shirt colour.** Owner ask: the
block, its friction device and the sling it hangs on take the shirt colour
of the player who set the block; the rope itself (the line and its tail)
stays rope-coloured. The host records the setter in the
rope state (`rope.by`, a player id), so it reaches every client through the
'rope' event and the join snapshot. Untying keeps `by`; a new block takes the
new setter's colour. A player who picked no shirt colour gets their default
one, as on their body. Follow-up (owner): the tie on the branch (knot and hitch)
takes the same colour. Unreviewed: if the setter leaves, the gear keeps the default colour
for that player number.

**D134 — G.O.E.s are racked on the log truck and follow whoever takes one.**
Owner (2026-11-28): "Create a space between the log truck's bed and the cab,
where G.O.E. robots are lined up. They're part of the truck geometry, and
deactivated. They can be grabbed, in which case a real GOE is spawned for the
grab to attach to. This will be how GOE is activated from now on, so remove
the auto-spawning GOE. When GOE is spawned, paint a vertical band around his
torso shifted to his right, mirroring the offset of his name tag. The band
should be colored to match the shirt of whoever spawned him. Instead of
seeking the target tree, GOE should follow his owner, and wait to tend any
tree his owner is climbing."
- The bed is shortened at the front (headboard from x 2.42 to 0.6) to make a
  1.9 m rack: a deck on the frame, a spine down the middle, and four
  G.O.E.s back to back against it, two facing each side of the street
  (`TRUCK.RACK_*`). Each racked one is a `GOE_BOX` collider on the truck's
  fixed body, drawn as a switched-off G.O.E.
- Slot i becomes player id `GOE_ID0 - i` (99 down to 96). A slot is empty
  while that player exists, so the rack has no state of its own; a new truck
  (new tree) does not refill it.
- {interact} on a racked one makes him a player there, switched off (the
  D118 box), held by the grabber as a switched-off G.O.E. is. He stays off
  until someone presses his power button (owner, 2026-11-28: "Don't auto
  switch on Goe after we first grab him." An earlier version woke him once
  let go of and lying still).
- Owner = the grabber, on the player record (`owner`), so every machine
  draws the band: a loop round the box torso (front, top, back, under), 7.5 cm
  wide, 12 cm to his right (the tag is 12 cm to his left), in the owner's
  shirt colour (the default colour when they picked none).
- Following: walks once his owner is over `GOE_FOLLOW_FAR` (3.5 m) away,
  stops within `GOE_FOLLOW_NEAR` (2 m), faces them. While the owner climbs,
  he stands a pace from that tree's trunk (the lowest wood of the rooted
  piece climbed, or the rooted piece nearest the climber), each G.O.E. from
  his own side, and does D117's rope work. He takes the tail only while his
  owner climbs; once on it he finishes lowering and untying even if they
  come down. First aid (D118) is unchanged and helps anyone.
- Owner left the game: he switches himself off. Switched on by hand with no
  owner, the person who did it owns him. Host handover keeps G.O.E.s as
  G.O.E.s (they were plain players before; they are not held for anyone to
  come back to).
- Now in online games too (D117 was solo only).

**D135 — No highlight on the wood {interact} would grab.** Owner asked
(2026-11-28) to remove the faint pulsing sleeve D101 drew round the targeted
segment. The grab assist itself is unchanged (exact ray first, then the
`GRAB_CONE` cone); only the drawing went, along with the player's `target`
field and the aux `tg` that carried it to the view. The prompt
("{interact}: grab, N kg") is now the only sign of what a press would take.

**D136 — The job tree sits on the finished ground.** Owner (2026-11-28): a
tree near the road spawned with about 25 cm of air under it. The job tree is
rooted at the origin (structure.js needs it there) and the natural ground was
shifted to 0 at the origin, but the house pads and the street blends are laid
after that and can reach the trunk, so the finished ground there could be
lower (a float, up to 0.84 m over 14 seeds) or higher. The terrain spec now
carries `root: {r, sink}` (the trunk's base radius, `ROOT_SINK`), and the
finished grid is shifted as a whole so its lowest point at the centre or on a
ring r out is `sink` above the origin: the same rule the yard trees and poles
already used (lowest of 8 points round the trunk, less 5 cm), which is now
`ROOT_SINK` for all of them. Pads move with the grid, and everything else is
placed from the finished ground after the terrain event, so nothing else
shifts relative to it. A spec without `root` (older saves) keeps the old
ground. On a ledge or steep slope the uphill side buries the base deeper
(about 1 m on seed "g"), as a real tree on a bank would be.

**D137 — The loader's claw finds wood the way a player brings it, says so,
and turns round on a press.** Owner (2026-11-28): they had not managed to
grab a log in play; asked for a test that shows it working, a green loader,
no flickering panel on top, and the button to reverse a motion at once.
Found: the trunk rounds people want to load are 0.4 – 0.6 m in radius, and
the claw took nothing thicker than 0.4 m, closing on nothing without a word;
and the jaws sat 0.8 m past the front wheels, so a thin log the wheels had
bumped was out of reach. Also, squaring up the wood in the claw turned it
about its body's origin, which for wood cut from the tree is at the stump,
not in the wood: the wood swung through a wide arc for half a second.
Changes: `JAW_R` 0.65 m; shorter arms (2.1 m) put the jaws' middle just
ahead of the wheels; the claw reaches along a line across its width, not a
point; the prompt names what it would take before you press; squaring up
moves the wood's centre of mass and turns it about that; the counterweight
stands proud of the chassis (its top was the chassis top: the flicker);
green paint. FM-50 (TESTS.md 5b) drives it as a player does. Judgment
calls: wood too thick still runs the motion empty (with a note), so the
button always does something; the arms overhead now hold the wood 1.4 m
ahead of the loader's middle (was 1.7), still over a truck's side once the
loader's nose is under the bed.
Also (owner, same day: "does driving through an obstacle count against the
driver?"): its price was already charged to the job like any breakage, but
the blame sticker (D107: house, shed, fence, wreck) went to no one, since
`awards.culprit` knew wood and chippers, not the loader. It now names whoever
drove the loader last (still on it, or it rolled on after they got off).
Also (owner, same day): the log truck's tailgate is down (hanging below the
back of the floor, collider and all), so the wood in the bed shows from the
street behind it. Wood can now roll out of the back; the bed's floor still
holds anything set down in it. The truck still never moves.

**D138 — Driveways, parked cars, and crackable driveways and streets.**
Owner (2026-11-28): driveways and parked cars on lots, space permitting;
driveways and streets crackable; cars smashable like structures, with a
sticker and a penalty. Built on what was there rather than new systems:
driveways and streets are paving in new materials (`slab`, `asphalt`), so
they crack, turn to rubble, are charged and sync exactly as pavers do, each
material with its own crack energy, rubble threshold and price; a street
is cut into `STREET_CELL` squares the whole width of the ground so a crack
stays local. Cars are builds of four glued modules (body on the ground;
cabin, bonnet, boot), so a log on the roof smashes the cabin and the rest
stays parked, and loose parts are ordinary debris that freezes as any
other. Judgment calls (placeholders, unreviewed): energies 3 000 J (slab)
and 2 500 J (street) against 800 J for a paver, rubble at 40, $400 a slab,
$600 a street patch, $4 000 a car module (a whole car $16 000), car break
force 20 kN; driveway 3 m wide with 2.5 m slabs, on 80 % of lots with a
house where one fits (beside the house first, else in front), a car on
60 % of them, 70 % nose in; one car shape, nine paints; cars stand on their
wheels tilted to the ground (no pad levels a driveway: it follows the
hills, slab by slab); no weeds round a car; a pothole is a dark patch with
a few chips, no hole in the physics.

**D139 — The loader rips out short stumps, roots and all.** Owner
(2026-11-28): let the loader grab a stump that's short enough and rip it
out, roots and all, leaving a dirt patch, and load it on the truck. Roots
are not in the tree's wood (it is grown from the ground up), so the press
grows them as ordinary segments with fibre bundles on the stump's base
(`'roots'` event) and then frees the stump with the existing `'split'`:
nothing about how wood fails is added, and the roots are wood like any
other (they can be sawn, chipped, hauled). Judgment calls (unreviewed):
"short enough" is the top no more than 1.2 m (4 ft, `LOADER_STUMP_H`, Tab
menu) above the ground at the base, whatever its weight (a 1.9 t oak stump
comes out); five roots 2.2 × radius + 0.3 m long splayed 30° below level,
plus a tap root 1.5 × radius + 0.2 m; the dirt patch is 2.4 × radius + 0.5 m
across with clods, a drawing only (the ground is not dug); the stump is
held upright; refused while felled wood hangs from it; a neighbour's yard
stump can be pulled too (and is charged as damage to their tree). Also
fixed: a press while driving near a dormant yard tree woke the tree instead
of working the claw.

**D140 — The loader picks up the chipper, chip bins, players and G.O.E.s;
the chipper and bin start in the street.** Owner (2026-11-28): let the
loader pick up the chipper, bin, robots and players, without damaging them;
start the chipper and bin in the street. The claw's animation (D130) is
reused as it is: the thing becomes a kinematic body carried at the jaws, and
falls out when let go. Judgment calls (unreviewed): wood in the jaws comes
first, then the nearest thing; any weight goes up (the 8 ft and too-light
rules are for wood); "no damage" covers the ride and the fall out of the
claw (`LOADER_SOFT_T`, 2 s after it lets go: no chipper crumple, no player
impact), not what the carried thing then hits (a chipper swung into a house
breaks it, and the driver is blamed as for the loader itself); a held
player has no controls and can't wriggle free (respawn still works); a
G.O.E. still on the truck's rack is not a thing (take him off first). The
chipper parks along the kerb on the lot's side 4.2 m or more behind the
loader, chute toward the lot (chips land on the verge), else past the
truck's cab; the bin stays at its old place beside it. The yard plan still
reserves the old chipper spot in the lot, so every seed's yards are as
before.

**D141 — Progress is Chopped, Chipped, Chucked.** Owner (2026-11-28): the
progress line reads "Chopped: x%, Chipped: y%, Chucked: z%", and the
completion stickers go by those three. Chucked is what went into a bin or
onto the truck; chipped is what was chipped, disposed of or loaded; chopped is
the job tree in pieces the chipper or the loader can take, stump included;
chucked 100% implies chipped and chopped 100%, chipped 100% implies chopped
100%. Built as `jobShares(prog)` in model/world.js, shared by the HUD and
sim/awards.js; each share is the larger of its own count and the one it is
implied by. Judgment calls (unreviewed): every share is weighted by kg of the
job tree (wood and leaves, as grown, plus roots once ripped out), not by a
count of pieces; "disposed" is twigs swept away as debris, which count as
chipped and chopped; chucked is (kg hauled + kg chipped × share of all chips
made that went into bins) / (M − swept), as the old 100% sticker was; a piece
is chopped when it is loose and either weighs no more than CHIP_CAPACITY or
is no longer than LOADER_MAX_LEN and not held on by live fibres (the claw's
JAW_R is not checked); the stump is chopped once its top is within
LOADER_STUMP_H of the ground and nothing hangs from it, so a stump left in
the ground keeps chipped and chucked short of 100%. The host works out the
chopped kg every half second and sends it as a 'chopped' event (when it moved
by 0.01 % of the tree) so clients show the same number. Logs loaded onto the
truck credit whoever last had them (the loader's driver, mostly) for the
chipper sticker (kg) and the 100% (as the m³ of chips they would have made).

**D142 — The loader tears a length out of a utility pole.** Owner
(2026-11-28): the loader should grab power poles, tearing a length of the
pole from the upper and grounded portions. Under the claw's animation
exception (D130) this is two `'split'` events, as the stump rip-out (D139)
is one: no new rule for how wood fails. Judgment calls (unreviewed): the
length is 1.5 m (`LOADER_POLE_LEN`, Tab menu, about one of the pole's
segments), centred on the jaws but its bottom at least 0.3 m off the
ground, so with the arms down it is the bottom 0.3 – 1.8 m; the breaks are
clean (no splinters); the length is carried whatever it weighs (about 90 kg,
under the too-light limit for other wood); the top drops 1.5 m onto the stub
and does whatever its lines let it (on the seed tried it stood on the stub,
held up by them); a dormant pole or yard tree in the jaws is woken by the
press (yard trees then tip the loader as the standing tree does); costs are
the usual ones for wood off a pole (about $7 300 on the first tear).

**D143 — Plaid shirt over work jeans, three lobby colours.** Owner
(2026-11-29): split the torso into a lumberjack plaid shirt and blue jean or
work pants, with palette colours and several pickers. The body tube is two
lathed halves split at the waist (y = -0.33 on the avatar, a third of the way
up): the shirt hangs 2 cm over the jeans. Both are canvas textures redrawn
when the colours change. The shirt is a buffalo check: the shirt colour
crossed by wide bands of the stripe colour, darkest where they cross, with
thin light and dark lines and a fine twill; it repeats 8 times round and
every 20 cm up, and has three buttons down the front. The jeans are one
wrap: twill, a dark seam between the legs, orange stitching down the outside
seams, back pockets, the fly, and a brown belt with a buckle. Lobby pickers:
Shirt, Plaid, Pants (localStorage arb-color / arb-plaid / arb-pants). The
'player' event keeps `color` (the shirt, still used by the saw, rigging gear
and G.O.E.'s band) and adds `wear: [stripe, pants]`, each -1 for the default
(black stripe, denim). New players get a random stripe (mostly black, else
dark green or navy) and random pants (denim, dark denim, tan duck, olive).
Unreviewed: stitching colour, belt, plaid scale, no arms or sleeves.

D144 (2026-11-29): other players' heads nod with where they look. Before,
the whole avatar only turned with yaw: the network already sent each
player's look pitch (`pt` in aux) but the view used it only to aim the
headlamp's beam, so a player looking straight up or down showed a level
head. Now the head, helmet, brim, lamp, eyes, stickers and the name on the
back of the helmet hang in one group that tilts about the top of the neck
(`NECK_Y`, 15 cm under the head's centre) by the look pitch, kept within
`HEAD_PITCH` (0.8 rad, about 45°) so the helmet does not sink into the
chest when someone looks at their feet; the view itself still goes to
1.5 rad. The headlamp beam starts at the lamp on the helmet, so it moves
with the nod. A DOWN player and a switched-off G.O.E. keep a straight
neck. Unreviewed: the 45° limit and the neck point; the torso does not lean.

D145 (2026-11-29): a camera drone, launched from the Tab menu, as spectator
mode and for scouting trees. The pilot's own machine flies it (src/drone.js),
as it already turns the look angles: no round trip, so it answers at once on
a joined client. It sends the drone's pose with each input (`dr: [x, y, z,
yaw, pitch]`) and the body's input held still; the host cleans the pose
(`cleanDrone`), forces the body still and its look down at the remote
(`DRONE_HOLD_PITCH`), drops the button presses while the drone is up and on
the tick it lands (so the press that lands it does nothing on the ground; the
Tab menu's buttons still act), and passes the pose on in aux so others draw
it (view/drone.js). The drone is not a physics body: it flies through roofs
and branches, kept over the ground, under `DRONE_CEIL` and inside the map.
The buttons are the existing ones, so phones and pads need nothing new:
{rig} top-down, {punch} isometric, {interact} land (it flies home to the
pilot's head first), {jump} / {drop} held climb and descend ({jump} became a
held field `hu`), {throttle} fast. Preset views are perspective with a
narrow field of view from far off rather than an orthographic camera, so the
sky, fog and lights work unchanged; the draw distance is pushed out to reach
the subject while one is up. They frame the standing tree and the street
nearest to it (at least 24 m of it along x). Top-down puts the street at the
bottom of the screen. Isometric looks down 35.26° from whichever of the four
diagonals has the fewest buildings (a yard tree counts half) between the
camera and sight points on the trunk, crown and street, preferring the
street side; buildings still in the way fade to `DRONE_GHOST` (their glass
is hidden). Fences are left out (low and thin). Moving the stick in a preset
view carries on in free flight from there. Unreviewed: the keys, the speeds,
the framing (it includes the whole lot to the street), the remote's look
(forearms only appear while flying: the body still has no arms otherwise),
no collisions, no range limit, no battery.

D146 (2026-11-30, owner's asks): the camera drone gets a case, parks, and breaks.
Owner: preset views are one-off trips, not modes (leaving one zoomed out
sharply: its narrow field of view eased back); a case in the player's colour 1 m
in front, or on the ground below a player who is off it, the drone then
starting at their head; a drone button top right with a drone icon, Q; Land
becomes Park on Q too (it hovers, the remote is put away, the player plays;
Q flies it again); stickers move to Z; any touch of a tree, house or power
line breaks it: back to the eyes, $200, Sorry, Drone! once per job per player;
the ground is safe slowly; touching its case puts both away free.
How: the host owns the case ('drone' event, world.drones, so joiners and a new
host see it) and the judging (sim/drones.js, after the physics step): a ball
DRONE_R round swept from the last pose the pilot sent to this one against
every collider but the ground and the pilot's own body, plus the power lines'
links (Lines.touches). The pilot's machine still flies it and says how fast it
was going when it last touched the ground (dr[5], held 0.3 s so a 30 Hz input
carries it); dr[6] = parked. Over DRONE_SAFE_V (1.5 m/s) is a crash. Its case
counts once the drone has been 1 m away (it takes off from it).
My calls (unreviewed): the presets use the free-flight field of view (72°), so
the isometric view is a perspective one from a diagonal; DRONE_FOV_TOP/ISO are
gone. The trips plan a route on the pilot's machine from what it can see:
straight up (or first sideways out from under the job tree's crown), across
at the view's height or higher in 6 m steps until clear, and down (or down
beside the case and in sideways); round standing wood, buildings, fences,
dormant trees, the drawn chippers / loader / truck / bins and the drawn power
lines; it keeps 1 m over the ground on the way. It can still crash on what it
cannot see (a player, a log in the air). The sticks cancel a trip at once.
{interact} (R) "back to its case" replaces Land. LB is the drone on a pad.
The case is not a physics body (nothing bumps it). Other players count as
things to crash into; your own body does not (the drone starts inside it when
launched off the ground). DRONE_LAUNCH became the rise out of the case (1.5 m);
from the head it does not rise on its own. The toast names what it hit. A
broken drone's pieces fall and lie for 6 s (view only). A launch needs the
host's answer (one round trip); park and fly again are local. On a desktop
the sticker button sits left of the drone button; on phones the drone button
sits under the gear.

D147 (2026-11-30, owner's ask): a broken drone's pieces are debris like any
other. They were a view-only puff that vanished after 6 s. Now the host makes
them loose Rapier bodies (DRONE_BITS in config.js: body, shell, four arms, two
rotor blades, with sizes and masses), in the snapshots, and they tumble and
clatter off what they land on. After DEBRIS_FREEZE (60 s), once they are slower
than DEBRIS_FREEZE_V (or at twice that age), a 'dronefreeze' event leaves them
as scenery where they lie, like a broken building's pieces (D94). Model:
world.droneBits, sent to joiners and kept through a host handover. A new host
gives pieces that were still loose new bodies where they started. My calls
(unreviewed): the burst speeds (1 to 3 m/s outward, 0.5 to 2 up, a random
spin), pieces don't break buildings, and the frozen pieces stay until the next
tree.


D148 (2026-11-30, owner's ask): a pinched saw shows a toast. When a bar goes
from free to pinched (`sw.stuck`, kerf force over PINCH_STUCK), the host toasts
"<name>'s saw is pinched: the kerf closed on the bar" to everyone, not just the
sawyer, who already has the BAR PINCHED prompt: in co-op the others are the ones
who can help (a wedge, a pull on the rope). The pinch is only measured while the
bar is pivoted or pressed, so it flickers on and off as the sawyer wiggles; a
per-player cooldown, PINCH_TOAST_GAP (10 s, Tab menu > Chainsaw), keeps it to
one toast. My calls (unreviewed): everyone hears it, the wording, and 10 s.

D149 (2026-11-30, owner's ask): Sorry, Ground! ghost sticker, once per player
per job, when that player has cracked STICKER_GROUND ($100, owner's figure) of
paving in the job: pavers, driveway slabs and street patches, each counted at
its *_COST the first time it cracks, as the job is charged (sim/damage.js). So
one driveway slab ($400) or street patch ($600) gives it at once, pavers ($25)
take four. Blame (sim/pavers.js, per paver per tick): a player whose own
capsule landed hard on it, else Awards.culprit of the collider (the wood's
last sawyer / handler, a chipper's last tower or feeder, the loader's last
driver). My calls (unreviewed): a player's own hard landing counts; the tally
is host-only like the other blame and starts again after a host handover; art
is a ghost slab of pavers with a crack across the top.

D150 (2026-11-30, owner's ask): the rope line's values sit in fixed-width
slots so a changing number no longer shifts the centred line. hud.js builds
the line once as spans (buildRope); values are tabular numerals in
inline-block slots with a min-width (tension 7.5ch, wraps 2ch, holder name
7ch, hold 8.5ch, running/slack 14ch, which stays reserved when empty). The
holder is named with playerName, so G.O.E. reads "G.O.E." instead of his
player id (P96 for the second rack slot). My calls (unreviewed): the widths;
"tied off" vs "held by" still swap widths, since that changes rarely.

D151 (2026-11-30, owner's ask): switched on while tipped over, G.O.E. gets
up smoothly instead of snapping upright. He stays the switched-off box
(players.isOn: `p.rise` set, eyes and lamp on, aux `of: 2`) and pushes his
higher end (head, or feet when he is on his head) up and round with a force
at that end (players.riseStep), as arms on the ground would: it steers his
turning speed towards GOE_RISE_W (2 rad/s, easing off over the last half
radian), adds half his weight times sin(tilt) to hold up his weight about the
low end, damps sideways and vertical-axis spin, and is capped at GOE_RISE_F
(1200 N; lying flat takes about 420 N). Within GOE_RISE_DONE (0.1 rad) of
upright and not tipping, or within GOE_RISE_REST (0.3 rad) and at rest for
0.2 s (his feet flat on a slope can hold him a few degrees off), he turns into
the standing capsule where he is (a clear spot, else the nearest one as
before). Held down for GOE_RISE_MAX (4 s,
a log on him), he stands at the nearest clear spot as before. His button
while getting up switches him off again; he cannot be grabbed while getting
up. A torque about his middle was tried first: it drives his low end into
the ground and the contact throws him. Finding on the way: prePlayer called
resetForces but not resetTorques, so any torque on a player body (a force at
a point included) piled up tick on tick; it now resets both. FM-55 (21 / 21
must points): up in 1.4 – 2.2 s from his back, side, front or head, no more
than 2.3 rad/s, under 4° at the switch, no jump. My calls (unreviewed): the speed,
the force cap, the 4 s give-up, and that a falling-through-the-world rescue
still stands him at once.

D152 (2026-11-30, owner's ask): anyone DOWN goes limp like a switched-off
G.O.E., can be grabbed and towed like him, and a tube salad has them get up
the way G.O.E. does on power-on (D151). G.O.E.'s eyes flash red while he is
down and switched on. One state for all of it: `p.box` (the box collider,
free to turn) is set by players.goLimp whenever limpNow (switched off, or
inj DOWN: from impact, a power-line shock, or a host handover); `p.off` is
now only G.O.E.'s power. Each limp tick, players.wake starts getting up
(riseStep, unchanged) once neither holds: a salad's heal, or the button.
Going DOWN, the box is given a topple of LIMP_TIP_W (1.5 rad/s) about its
feet, the way the player was moving or else backwards, so it does not stay
balanced on its feet; it is applied the tick after the swap, because Rapier
zeroes the spin of a body through the step that unlocks its rotations. A
limp person keeps the Tab menu (respawn stands them up at their spot) and can
eat a salad already in hand. {interact} on a limp person grabs them (the same
grab as G.O.E., held like a bin); a salad in hand gives it instead. The first
person view of a limp player sits at the box's head, kept off the ground,
rolled on its side while down. Aux `of`: 1 off, 2 limp but on (down or
getting up). FM-56 (19 / 19 must points): knocked DOWN walking at 0 – 3 m/s,
they lie flat within 4 s; healed, they stand in 1.4 – 1.6 s, at most 2.3
rad/s, under 4° at the switch. My calls (unreviewed): the topple speed and
direction, red flash at 2 Hz (GOE_DOWN_FLASH), people use G.O.E.'s box size
and getting-up strength, a downed driver or claw passenger leaves the loader
limp.

D153 (2026-11-30, owner's ask): drones crash into players and other drones.
Players already counted (any collider but the ground), except a climber on
moving wood, whose collider is a sensor: the drone's query now counts sensors
that are players. A limp player or G.O.E. (D152) is a box in colPlayer, so it
counts too. Its own pilot counts once the drone has been clear of their body
(it may take off from their head); before D153 the pilot never counted. Two
drones, flying or parked, whose swept paths come within 2 x DRONE_R in a tick
both break: each pilot pays DRONE_CRASH_COST and gets the sticker, and the toast
names the other pilot's drone.


D154 (2026-11-30, owner's ask): the sticker dialog turns the helmet to its
emptiest patch instead of a random spot ("clustering too much"). Best-candidate
sampling in `Stage.spot()` (view/stage.js): STICKER_TRIES (48) candidates spread
evenly by area over the helmet (elevation from just above the lowest the
dialog allows to the top), keep the one whose nearest neighbour (every stuck
sticker, plus the one just stuck) is furthest. Allowed area: anywhere above
1.2 rad elevation; lower down only the sides (0.8 to 2.0 rad either side of
the front), so the face and the name on the back stay clear. The first sticker
on an empty helmet is a random allowed spot. Also the owner's ask: on Stick!
the sticker beside the head flies onto its shadow (0.2 s, STICKER_FLY, owner; shrinking and
turning to match it), then goes on with the confetti; with reduced motion it
goes on at once. Unreviewed: the allowed area, the candidate count, and that
spot ignores sticker size (so a nearly full helmet still overlaps).

D155 (2026-11-30, owner's ask): drone lights, pitch-following flight, and a
drone fits through fences and the chipper's cage.
Lights (view/drone.js), as FAA Part 107.29 asks of a drone flown at night: a
white anti-collision strobe on top of the shell (one 0.09 s flash every
DRONE_STROBE_T = 1 s, each drone at its own phase; a frame that starts a new
period always shows it, so a slow frame rate never skips a flash), a red light
on the left (port) front arm and a green one on the right (starboard). Each has
a glow sprite the same size on screen at any distance, as bright as the sky is
dark (sky.dark), so they show at night and not by day. The two front LEDs in
the pilot's colour went (they would muddle red and green); the rear tail light
is now in the pilot's colour. Real light: for the DRONE_LIGHTS (2; phone 1)
drones nearest the eye, a SpotLight from the strobe aimed straight up with a
wide cone (none of it shines below the drone, so nothing bleeds into the
camera) at DRONE_STROBE cd while it flashes, and a red and a green PointLight
at DRONE_NAV cd, reach DRONE_NAV_REACH; all times sky.dark. Your own drone is
not drawn while you fly it, but its real lights still light what is round it.
Flight (src/drone.js): forward and back go along the camera's look, so looking
down and pushing forward descends; strafing stays level; climb / descend keys
still add straight up and down.
Hitboxes: the fences' colliders were already their posts and rails, but the
drone's host test was a ball DRONE_R = 0.2 m round, 0.4 m tall, which no gap
between rails (0.28 m on a split rail fence, 0.41 m on a two-rail) lets
through. It is now a flat disc, DRONE_R round and 2 x DRONE_HH (0.12 m) thick,
swept in steps no longer than the disc is deep along the way it moves. The
chipper's roll cage collider is a solid dome (D91, it is what rolls it back
upright), so for a drone the dome is skipped and its frame as drawn is tested
instead: the two hoops, five rails and feet as 25 mm capsules, the chute as
13 cm capsules, the engine cover and salad rack as boxes
(model/chipper.js frameParts, sim/chipper.js frameHit). The chassis, hopper,
wheels and drawbar keep their own colliders. Checked headless (maple): the disc
crosses between rails and under the low rail of two-rail and split rail fences
and through the chipper's cage over the chassis; it hits a rail, a hoop and the
engine cover. My calls (unreviewed): the disc size, strobe period and glow sizes,
light strengths, nav lights on the front arms.

D156 (2026-12-01, owner's question): the drone's camera tilts on a gimbal.
Others saw the camera as a fixed ball under the nose. It now hangs in a small
yoke and turns up and down with the pilot's pitch (aux dr[4], eased like the
rest of the pose), less the body's forward lean, so it points where the pilot
looks, from -1.6 rad (straight down) to +0.5 rad. View only. My call
(unreviewed): those limits.

**D157 (2026-12-01, the owner's "Fibre Zones Design Note") — Fibre zones: wood switches to fibres early, carries its state over, and kerfs bear only once they touch.**
The owner sawed about 90 % through a trunk and the top floated on an open kerf, held on a few fibres. The note
traced that to the two-regime design: only tension made wood go live, and D13 let an open kerf carry load once
the wood beside it crushed. Changes, each a general rule:

- *Kerfs (overturns D13).* An open kerf carries nothing. Its faces bear only once the bending has shut its gap
  (D51's rule, now the only one), and never pull. While doing this, `fibres.analyse` was found letting kerf faces
  pull: on a stem resting on its kerf, every face sits at the edge of touching, the active set flipped them each
  iteration, and toggling faces were left closed, so the plane solve held the stem by up to ~100 kN of tension in
  kerf faces (measured at FM-24's default point). Now the shut set starts from last tick's, a face that keeps
  toggling is left open, and `fibreForces` never reports a pulling face.
- *Zones form early, both ways (overturns the tension-only switch).* A stiff bundle becomes a zone (goes live) once
  a fibre reaches `ZONE_AT` of `MOR` stretched or of `COMP` squeezed. A zone never turns back into stiff wood
  (hysteresis taken to its limit). The note asked for about half the limit. At 0.5 every test that reads "went
  live" as "broke" moves: FM-41 (no limb ≥ 12 cm goes live under a climber) 1089 / 1206 → 594 / 1053, FM-02
  77 → 38 / 81, FM-04 31 → 0 / 49, FM-10 57 → 48 / 113 (ignoring step cost), and climbed limbs would stay
  separate moving bodies for good. So the default is 0.9 until the owner decides whether those tests should
  measure breaking instead (`ZONE_AT` is in the Tab menu). At 0.9: FM-41 957 / 1135, FM-02 69 / 81, FM-04
  8 / 49 (compression now also triggers), FM-10 54 / 113, FM-40 1214 / 1620 (main 1221), FM-24 33 / 33.
- *The switch does not snap.* The new body starts at the cut face's bent frame, turned so its centre of mass is
  where the bent wood's was; every fibre starts carrying what the static solve gave it (permanent set for intact
  fibres, gap for closed kerfs); the fibres' own bending takes the current bend as its rest fold; closed kerf
  faces give elastically up to the crushing strain before crushing to fit (D19's "crush to fit" kept beyond that).
  Without these the first version kicked FM-24's top over the strip at 6°/s from the first tick.
- *Creep.* Squeezed fibres in a zone creep towards `CREEP_X` (1.5) times their elastic shortening at `COMP`,
  scaled by load / `COMP`, over `CREEP_TAU` (2 s), and recover when unloaded.
- *Splits run in zones.* D50's shear check also runs on zones (`liveRip`, every 4 ticks), with the crack front
  moving up the stem one segment per check (D50's "a half that hangs from a live piece is not checked again" no
  longer holds). With early zones and no live check, FM-19's barber chair had dropped to 2 / 33.
- *Branch unions.* The saw no longer cuts the part of a branch buried in its parent stem (that wood is the stem's).
  A branch base is `COLLAR_STRENGTH` (1.3) times as strong as its wood; a fork tighter than `INCLUDED_ANGLE`
  (0.45 rad) between stems within `INCLUDED_RATIO` (0.7) of each other's radius has included bark,
  `INCLUDED_STRENGTH` (0.45). Strength and strain scale together, so a union is no stiffer.

Not done, on purpose for now: intact wood still has its bundle (bark and fibre drawing come from `seg.f`, and the
stiff solve of an intact bundle already is the cheap beam calculation; the note's open question about where bark
comes from stays open), zones are still placed at a bundle's weak plane on the segment grid, no zone merging, no
tear-out under a failing limb, no zone growth ahead of a crack in standing wood beyond D50's one-segment-a-tick.

New test FM-24 (a 85–92 % level cut on a near-straight stem): the kerf must shut, or the top commit to falling,
within 10 s. Main counted it shut at once through D13's crush shortcut; with the physical rule only, main floats
in some corners (H 16, D 0.7, 92 %: a zone at 2.8° with no kerf contact). Now 33 / 33.

My calls (unreviewed): `ZONE_AT` 0.9, `CREEP_X` 1.5, `CREEP_TAU` 2 s, the collar and included-bark numbers, the
crack front's pace, leaving FM-04 (which measures the load at which wood goes live and now sees half the analytic
load, by design) and the other tests unchanged. Test shifts are in STATUS.md.

D158 (2026-12-01, owner's bug report on D151): switched on lying on the street
(nothing near), G.O.E. lay still for 4 s and then appeared upright. The
street's camber left him at 92.7° from upright, so riseStep took him to be on
his head and pushed his feet down into the road, which moved nothing until
GOE_RISE_MAX gave up. He now swings his feet round only past GOE_RISE_HEAD
(1.75 rad, 100°); lying about flat either way he lifts his head. And stand()
checked the spot he stands on with clearAt's 5 cm fatter capsule, so any slab
under him (a street patch, a kerb) sent him to the nearest clear spot: it
checks 6 cm higher now. FM-55 gains SLOPE (-8 – 8°, a slab under him): 25 / 25
must points (5 / 25 before the fix); in game on the street by the log truck he
is up in about a second.


D159 (2026-12-01, owner's playtest of D157): fibre zones made visible, a deep cut that bears down, the power line,
branch unions. The owner's stance with it: earlier D-entries, conventions and tests are past guesses; overturn
what stands in the way and say so. Overturned here: D157's `ZONE_AT` 0.9 (now 0.5, as the note asked), D157's
"a zone never turns back into stiff wood", D157's "branches grow from the parent's axis and the saw skips the
buried part" (they now start on its surface), and the tests FM-04 and FM-12 (their judges checked D157's and
D13's behaviour, see below).

- *Seeing it.* A zone forming emits a `zone` event (`why`: stretched, squeezed or saw; where; the face's normal)
  and toasts "Fibres taking over (why): the trunk 1.2 m up" (not again for the same segment within
  `ZONE_TOAST_GAP`, 5 s); view/zones.js draws a ring round the wood there, blue stretched, orange squeezed,
  yellow saw, green when it turns rigid again, fading over 3 s. Tab → `KERF_DEBUG` labels every saw cut still
  joining wood with what the kerf faces bear (kN), what the wood across it pulls or pushes (kN), the narrowest
  gap (mm, "shut") and the lean of the stem above from vertical (°), live from aux `kz` (structure.kerfs()).
  Tab → New tree → `TREE_LEAN` (°, -1 random) and `TREE_LEAN_AZ` (° round from +x, -1 random) feed Grow tree;
  the random draws still happen so nothing else about the tree changes; yard trees keep their own lean.
- *Why a 90 % cut held.* Three causes, all fixed. (1) Creep was off: `CREEP_TAU` shipped as 0 although D157
  says 2 s. (2) A cut alone never made a zone: in the stiff solve a 0.5 m stem's 10 % strip carries its weight
  far below `ZONE_AT`, and the stiff bend is spread evenly along the segment, so the kerf could shut in the
  maths but not on screen. Now a bundle whose saw cut has severed `ZONE_SAW` (0.5) of its fibres becomes a zone
  (the note's "saw touches the wood" trigger, from half the section: below that the wood left is a sound
  section and the stiff solve is exact): the two sides are bodies and the kerf opens or sags shut as they move.
  (3) The kerf was drawn 16 mm wider than cut; it is drawn at `KERF_WIDTH` now, so a shut kerf reads shut.
  FM-24 at its default point (0.5 m, 90 %): zone at 1.5 s into the cut, kerf shut, the top 16 cm over.
- *Rigid again.* A zone with every fibre elastic, no saw cut in its root segment, held to the standing tree,
  bent less than `ZONE_BACK_ANGLE` (0.05 rad) and carrying under `ZONE_BACK` (0.5) of `ZONE_AT` for
  `ZONE_BACK_TIME` (1 s) emits `rejoin`: its wood goes back into the standing piece, its root segment hangs
  from its parent again, the body goes. A climbed limb stops swinging loose once the climber leaves.
- *The power line.* Traced on seed "oak": a street line runs through the job tree's crown (standing wood does
  not touch lines). When the tree goes loose, the crown drags the line and the tension climbs to 30 kN over
  about 3 s; the line parted at its end link at the far pole, 18 m from the tree, because the sag's weight makes
  that link a shade tighter than the rest: real, but with nothing to see. A line now parts at a link the wood
  bears on when that link is within 10 % of the tightest. `LINE_BREAK_F` unchanged. Also, wood that comes
  loose inside a line ignores it until clear (like D127 for wood in wood); in the traces it did not occur.
- *Branch unions.* A branch starts on its parent's surface (its centre on the parent's end circle, at most 1.5
  radii out for tight forks); the parent segment records the knot (`s.k`, the branch's radius), and a segment
  with a knot splits along the grain at `KNOT_SHEAR` (0.7) of `SHEAR`. view draws a collar flare round every
  branch base and a dark seam of caught bark on the inside of an included fork. The random draws are unchanged,
  so every seed grows the same tree, its branches moved out to the surface.

Tests rewritten: FM-04 judges the load at which wood goes live against `ZONE_AT` times the analytic breaking
load (it goes live at half strength by design). FM-12 no longer requires "no split" or the stiff kerf's own
closed flag (a cut this deep is a zone now); it requires the pinch, that the tree still stands and that it
settles. The settle tracker judges zone bodies by where they are, not their read-back velocity (a body resting
on its fibres reads part of a tick of gravity though it does not move). FM-24 gains `side` (where the cut comes
from round the lean) and a 0.5 m default diameter.

Not built: the note's part C (intact wood with no bundles and bark drawn from segment geometry, zones centred
on the damage instead of the segment grid, merging zones, zones growing ahead of a running split, trunk
tear-out under a failing limb). It changes what a segment is everywhere (about 60 places read `seg.f`), and
doing it in the same change as the above would have left nothing to check against. The CLAUDE.md convention
"bark and fibres are both drawn from seg.f" stays for now, with the collar and seam as the only exceptions.

Must-pass (4 workers, D157 → now): FM-24 33/33 → 49/49 (wider box), FM-41 902/1052 (new judge), FM-02 69 → 65/81,
FM-04 8 → 14/49, FM-10 54 → 37/113 (the hinge lets go before folding 10° far more often), FM-19 14 → 7/33.

Known regression: FM-19 (barber chair) at its default point splits only 0.24 m up the stem (needs 1 m). It is
`ZONE_AT` 0.5 that does it (same with the saw trigger off): the zone forms before the stiff split check fires,
and the crack front inside a zone (D157 liveRip) stops after the first segment.

My calls (unreviewed): `ZONE_SAW` 0.5, `ZONE_BACK` 0.5 / 1 s / 0.05 rad, `KNOT_SHEAR` 0.7, the collar's size
(1.5 radii at the union), the 10 % rule for where a line parts, ring colours.

**D160 — The loader: a roll cage, and nothing in its claw shoves anything;
stumps up to 2 m come out.** Owner (2026-12-01): give the loader a roll
cage like the chipper's; pulling a stump blew up the physics 2 times out of
2: the loader should be stable throughout the animation, the stump's weight
ignored once grabbed like other logs. I could not make it blow up headless
(a 0.6 m stump of the felled seed oak with the trunk lying across its roots,
a stump with a log over the roots on flat ground, a 1.5 m stump, two
seeds), so the fix goes at the two ways I found it could:
- A stump cut at hand height (over the old 1.2 m `LOADER_STUMP_H`) was "the
  standing tree": the claw pinned to it and the arms tipped the loader over
  on a joint to unmovable wood, the stump's weight in full. `LOADER_STUMP_H`
  is now 2 m, any cut made standing on the ground, so such a stump comes out
  and rides in the claw weightless as logs do. (Tall thin ones held upright
  over the truck can topple off its near side: the jaws reach only about
  10 cm past it. FM-51 judges stumps up to 1.2 m; a 1.9 m, 0.5 m thick one
  fell off.)
- Held wood was a kinematic body that still met other wood, players and
  things: whatever it swept into (a stump's roots come out spread 1.5 m
  round it) was shoved with unlimited force, and could be wedged against the
  loader or the ground and flung. Held wood and things now meet nothing
  until let go (`HELD_G`), then fall through the claw as before (`THRU_G`).
  So a carried log no longer knocks things over on its way.
The roll cage is the chipper's rule (D91) in three dimensions: a dome whose
outline is a spiral about the centre of mass every way round, its feet a
squared oval standing 15 – 20 cm out past the wheels (RF 1.6 m forward,
RB 1.43 back, RZ 1.4 across from the centre of mass, TF 104°, K 0.05).
Judgment calls (unreviewed): the dome covers the whole loader (a 2.5 m
high bubble over the driver, whose head pokes out at the back); its bars as
drawn (a hoop across, four corner bars, a foot ring); it adds 1% of the
loader's mass. FM-57: righted from 200 of 200 random drops (rolled
70 – 180°, pitched ±80°).

**D161 — Wood Model step 1: trees grown by year, one skin** (2026-12-01).
The owner's "Arborism Wood Model Spec" replaces the tree layer; the approved plan ("Arborism — Wood Model
Plan") does it in four steps: grown tree and skin, rod network, damage patches (with the hinge-steering fix and
a no-jump check), Deck pass. This is step 1. Physics still runs on segments; they are now cut from grown stems.

- *Growth* (`model/treegen.js growStems`). A tree is grown from a sapling for `TREE_AGE` (30) years. Each year
  the leader adds a shoot (fast while young, reaching `TREE_HEIGHT` in the last year) and buds on it become
  limbs, which approach their length year by year and carry twigs. Limbs whose base falls below the crown
  (`CROWN_RATIO` 0.66 of the height at the time) die and are shed; twigs die after `TWIG_LIFE` (14) years.
  The leader forks into two codominant stems with chance `TREE_FORK` (0.5), at 45–65 % of the height: the
  tight V that traps bark. Radius per node per year from the pipe model (foliage carried ^ 1/2.5) times a
  taper with distance to the tip, never shrinking: each year is a ring. Every node keeps its radius history.
  A leader's own shoot counts as 4 units of foliage and a limb's as 1.5 (apical dominance), and side shoots
  leave at least 0.55 rad from their stem: without both, most small crown forks came out as included bark.
- *Segments* are cut from the stems at about `SEG_LEN`, with a break at every living child's junction, so
  children still start at a parent segment's end (on its surface, D159). New per-segment fields: `g` (rings
  at each end) and `kn` (knots of shed branches buried in it: where, direction, radius, born, died). They
  are data for step 3 (cut faces); nothing reads them yet. Trees have about half the segments they had
  (job tree 300–500, test tree 60–150), most of the old count being twigs.
- *Skin* (`view/wood.js`). One tube per stem, rings joined at every bend by a ring in the plane halfway
  between the two segments (no gap, no overlap). A branch's tube starts at its parent's axis (its knot);
  where they meet, both tubes are moved out onto the smooth union of the two stems (a fillet 0.8 of the
  branch radius, fading out by 2.6 radii): a collar flaring into the parent. Where both land on the union,
  each keeps the part nearer its own stem and sinks the rest a hair below. An included fork stays a crease
  (fillet 0.06) with the dark seam. Bark ridges along the grain come from per-vertex grain coordinates in
  the bark shader. The skin's radius is 1.075 R, which clears the outermost fibre box for any N and is the
  same either side of a joint. The skin's shape is cached per piece; a cut only redoes which quads are
  drawn, cutting kerf slots out of the quads at the cut fibre's span (about 25 ms on the job tree; a new
  shape after a split or divide about 100 ms).
- Yard trees use a cheaper skin (fewer sides, two fillet rings).

Overturned: D64's circumscribed-polygon bark (the round skin at 1.075 R replaces it); the CLAUDE.md rule
"bark is drawn from `seg.f`" (bark shape now comes from the stems; only which parts show comes from the
fibres). FM-42 finds the trunk with `trunkOf` (segment count along it is no longer height / `SEG_LEN`).

My calls (unreviewed): `TREE_AGE` 30, `CROWN_RATIO` 0.66, `TREE_FORK` 0.5, `TWIG_LIFE` 14, bud and twig
rates (1.3 and 2.2 per m), the fillet sizes, ridge spacing 5 cm.

**D162 — Wood Model step 2: the standing tree swings as a rod** (2026-12-01).
What I found: a tree is statically determinate (the load beyond any section fixes the force on it), so the
stiff solve (beam pass + `fibres.analyse`) already is the exact static answer of a rod network, worked out on
the bent shape, with the fibre section law that a cut weakens. What it lacked was the rod's own dynamics:
every segment followed its static bend at one made-up frequency (`FLEX_FREQ` 9 rad/s), so a 22 m trunk and a
twig bounced alike. Step 2 keeps the static solve and gives the shape real dynamics (`model/flex.js`):

- Each stem (a chain of segments carrying on from each other, with all it carries) swings at its own first
  natural frequency: Rayleigh's quotient on the shape the stem's weight would push it to sideways, from the
  bending stiffness EI / L of each segment (intact fibres, mean of the two moduli) and the mass beyond each
  joint. Seed oak: trunk 0.5 Hz, the codominant stem 1.7 Hz, limbs 1.5–5 Hz, twigs about 4 Hz. Worked out
  again only when the wood changes (6 ms on the job tree); host and clients compute the same.
- Each tilt follows its target as a damped oscillator at that frequency (`FLEX_DAMP` 0.35), stepped
  implicitly. `ROD_W_MIN` 0.5 / `ROD_W_MAX` 25 rad/s bound it. The cap matters: at 60 rad/s a nearly sawn
  section followed the stiff solve's enormous bend within a tick and FM-14's strap tore at the handoff.
  `FLEX_FREQ` now drives only the stretch along a stem.
- A zone's fibres start from the bend the wood actually has (`structure.carryNow`), not the static answer it
  is swinging towards: the plan's "fibres start at the rod's strain", built now because a slower rod is still
  on its way when a cut lets go.

Plan change: the plan said step 2 would remove the segment bundles and the stiff solve. They stay: the bundle
is the rod's section law (it is what makes a cut stem sag more), and removing it from intact wood goes with
step 3, where damage patches take over the fibres.

Must-pass after → before (round 2): FM-24 49/49 = 49/49, FM-02 64/81 ← 65, FM-04 14/49 = 14, FM-10 32/113 ← 37,
FM-19 6/33 ← 7, FM-14 27/81 ← 23. Smoke: the same failures as before.
Measured: 85 kg 2 m out on a 24 cm limb sags it 1.6 cm and it springs back when lifted.
My calls (unreviewed): `ROD_W_MIN`, `ROD_W_MAX`, EI at the mean modulus, `FLEX_DAMP` kept at 0.35.

**D163 — Wood Model step 3, part 1: hinges that steer, patches that span the cut, no jump** (2026-12-01).
The plan's target: notch felling lands within about 10° of the notch's aim on at least 90% of FM-10's points,
and a patch forms with no visible jump. FM-10 must-pass went from 32/113 to 102/113 passing every check, and
112/113 land on the ground within 10° of the aim. Six causes, found by tracing single fells (the tests now also
run outside the browser, all 113 points in about 90 s):

1. **The fibres' pull was out of step with gravity.** A live joint applied its pull as one impulse per tick,
   while Rapier applies gravity in each of its 4 substeps. A steady acceleration over n substeps moves a body
   (n+1)/2n of what it adds to its speed, so a hanging trunk crept 1 mm a tick away from its stump and the
   hinge fibres were stretched until they tore, at 0.2° of tip. The pull is now a steady force over the step
   (Rapier integrates it with gravity), and the solve works in where the wood will be.
2. **Trees with no lean sit back** (their weight is behind the hinge), as real ones do. FM-10's scenario now
   drives a felling wedge when the tree is not going 2 s after the back cut: a push along the stem behind the
   kerf, 10 kN/s up to 150 kN, until the tree has tipped 15° towards the notch. A tree still hanging on its
   hinge 8 s later has its hinge cut at the saw's rate (what a feller does). Both are in `fell()`.
3. **A notch across a segment end was two half-notches.** The part of the notch in the next segment did nothing
   once the zone formed. A patch now takes in the stem a diameter either side of its face (`PATCH_REACH`),
   across segment ends: fibres cut there are cut in the patch, their gap the whole opening; the saw and the
   harness cut the patch's fibres anywhere in that reach (`structure.patchWindow`, `windowFibre`).
4. **The surge rule** (D54: a fibre whose pull doubles within 0.2 s snaps) snapped hinge fibres at a few per
   cent of their strength as the back cut moved load onto them. `SURGE_RATIO` is now 0 (off). And a snapping
   fibre no longer breaks every bonded neighbour in tension: each takes a share of its pull and snaps only if
   that is more than it can hold.
5. **Hinge fibres strained over most of a metre of grain** (the rest of the segment past the cut), so a hinge
   was a long soft spring that held a light tree up against the wedge and sprang it back. Fibres now strain over
   the narrowest width of the wood still joining the two sides (`setGauge`, at least `GAUGE_MIN` 2 cm): about a
   diameter for a whole stem, about its own thickness for a hinge. When it changes, each fibre keeps its force.
6. **A fibre past its strength pulls out** like a splinter: its pull falls off linearly with how far it has come
   out, to nothing when it snaps (`PULL_OUT` 1). (Measured: it changes few results either way; kept because it
   is what a splinter does.)

FM-10's checks, overturned for realism: "came free" → "lies on the ground" (a hinge that holds the tree to the
ground is a good hinge); |e| ≤ 15° → ≤ 10° (the plan's target); the release angle is judged only if the hinge
let go; "no lengthwise split" → none before the tree is 45° over (later, a hinge tearing out as the notch shuts
on a falling tree is what real ones do).
FM-11 (no notch) gets the same wedge and hang cut, and the same "lies on the ground" check in place of "comes
free": without the surge, a no-notch tree down on the ground is often still held by its strip of hinge, and a
light one at 4° lean sits back on its hinge until wedged. FM-11 must 80/81 ← 48 (with "comes free" and no wedge
it was 31/81).

No-jump check: the harness follows every segment end and, in any tick a patch forms, logs the worst one within
2 m of it went off its straight-line path (mm) and changed speed (against at least 3 m/s, so 2% is 1 mm a tick).
Every test that forms a patch now checks ≤ 1 mm and ≤ 2%. Worst seen: FM-10 0.2 mm, FM-04 0.3 mm, FM-19 0.2 mm,
FM-14 and FM-24 0; one FM-02 point 13 mm (a point that already failed). Cracks running (rips) are damage and are
not counted.

Must-pass after ← before (node runner, step cost left out since 4 runs share the CPU): FM-10 102/113 ← 32, FM-11 80/81 ← 48,
FM-04 19/49 ← 14, FM-19 12/33 ← 6, FM-24 49/49 =, FM-02 64/81 =, FM-05 0/19 =, FM-12 0/49 =, FM-14 20/81 ← 27.
FM-14 is worse: thick straps (30% of D) now hold a long limb close to level instead of drooping 45°+, which is
what the fibre statics give once the strap is no longer a metre-long spring. Reported, not loosened.

Not in this part (step 3 part 2): the live-patch cap, patches growing ahead of a crack, removing bundles from
intact wood, cut faces with rings and knots.
My calls (unreviewed): wedge rate and cap, the 2 s / 8 s waits, `PATCH_REACH` 1, `GAUGE_MIN` 2 cm, `PULL_OUT` 1,
the 45° split line, the 3 m/s speed floor and 2 m reach of the jump check.

## D164 — Wood Model step 3, part 2: the bar in the kerf, cut faces (2026-12-01)

Owner: "Sag is functional. Please continue." Part 2 of step 3 in the plan's order, cut down to what could be made
to work and checked in one PR.

**Pinch.** FM-12 (a back cut into the lean pinches the bar) passed 0 of 49. Two causes, both physical:
1. A kerf only bore once it had closed its full 8 mm. A real kerf grips the bar long before that: the bar and chain
   fill all but a millimetre of it. While the bar lies in a kerf (the saw marks it each tick; the harness marks a
   cut in progress), those fibres' faces close on the bar after `KERF_CLEAR` (1 mm), in stiff bundles
   (`fibres.gapOf`) and in fibre zones (`liveStep`) alike. The bar bears that load (it is what a pinch is).
2. FM-12's tree had no crown: an 11 m, 50 cm cone at 4–10° lean puts about 1 MPa on the wood left by a 40% cut, so
   its kerf closes well under a millimetre. A real tree's crown weight up high is most of what closes the kerf.
   FM-12 now gives the stem a 600 kg crown at its top (`stem(..., crown)`, `leaf` mass on the top segment).
FM-12 must 28/49 ← 0. Every failure but one is a shallow cut (≤ 0.24 D, or 4° lean at 0.5 D on some seeds): the
kerf closes under a millimetre there, which by the numbers above is what real wood does. Reported, not loosened.

**Cut faces.** Wherever fibres end (a kerf, a notch, a stump top, a felled butt) the end grain is drawn across the
stem over those fibres' cells, out to the bark at the rim: growth rings from `seg.g`, early and late wood, a dark
pith, and buried knots from `seg.kn` as ellipses with their own rings (`view/wood.js cutFaces`, `faceMaterial`).
The bark no longer closes a parted end with a cone. `_divide` now passes rings and knots on to the wood above the
division (it dropped them before), and a lengthwise split keeps the rings.

**Moved to step 4 (Deck pass), not built:**
- The live-patch cap. The plan put it under the risk of many patches; holding a calm patch stiff with its fibre
  state kept needs its two bodies locked and unlocked on load, which is a cost measure and is measured with the
  rest in step 4.
- Bundles out of intact wood (moved from step 2 to here before). No behaviour changes with it; it is memory and
  step cost, so it goes with the Deck profiling.

**Not fixed:** barber chair (FM-19 12/33). Cracks already run up the stem segment by segment inside a moving
trunk (D157 liveRip); what is missing is the split-off slab moving on its own (the whole trunk is one body), and
thin stems (D 0.4 m) never reach the shear to split at all. Limb tear and trunk strip are unchanged.

My calls (unreviewed): `KERF_CLEAR` 1 mm, FM-12's 600 kg crown, the ring and knot colours, knot shape (a cone from
the pith, its half-length 1/sin of its angle to the stem, at most 4 radii).

## D165 Fixed draw distance; the loader's roll cage as bars for drones (2026-12-01)

Owner: "Remove the view distance auto-scaling. The loader roll cage collision isn't tight and drones are crashing
into the empty space. The roll cage bars don't meet at the top either."

**Draw distance.** The far plane is `DRAW_DIST`, fixed. The frame-rate ride-down of D73 is gone with its tunables
(`DRAW_DIST_MIN`, `DRAW_FPS`, `DRAW_ADAPT`) and the HUD note. A drone's preset view can still push it further
(`drawNeed`), and the fog still runs to it.

**Cage.** The bars are now one shared shape, `model/loader.js cageBars()`: the hoop across, four corner bars that
all start at the top point (they used to stop 0.02 rad short, leaving a hole), and the ring round their feet. The
view draws those with a round cap at the top. The collider stays the solid hull (it is what rights the loader,
D160, and it still stops wood, players and vehicles). A drone ignores the hull and is tested against the bars as
capsules (`sim/loader.js frameHit`), as the chipper's cage is (D155). FM-58: through a gap, not through a bar.

My calls (unreviewed): no fore-and-aft hoop (it would cross the arms' path and the driver's head); the cap is
1.8 x the bar radius; players and wood still meet the whole dome, not the bars.


## D166 — Stickers: Stump puller, Gotcha!, Logged!, Timber! (2026-12-01)

The owner asked for four more stickers, each once per player per job: pulling a stump with the loader, grabbing a
player with the loader, grabbing a log with the loader, and chainsawing through the target tree.

- **Stump puller** (`stump`): the driver whose {interact} rips a stump out of the ground (`loader.uproot`). A
  neighbour's stump counts too.
- **Gotcha!** (`grabman`): the driver whose claw picks up another player (`loader.takeThing`). A G.O.E. does not
  count: the owner said "a player".
- **Logged!** (`grablog`): the driver whose claw takes loose wood to carry. Wood too light to stay in the claw
  (slips out halfway up) and wood too long (pinned, the loader tips) do not count, nor a stump (its own sticker)
  or a length torn out of a utility pole.
- **Timber!** (`timber`): the player whose own saw went through the standing job tree's stem: a split of the rooted
  job piece where the cut is on the stem from the base up, followed the way it carries on (`world.stemNext`), so
  everything above came off. A branch cut does not count; a felling cut, a topping cut or a cut lowering the
  spar all do. It is handed out at the split, so a hinge of fibres may still be holding the top. The 3 s
  "last sawyer" fallback used for other stickers is not used here: it must have been that player's saw on that
  segment. `world._split` now also reports the parent of the sawn segment (`info.parent`) so a cut at a segment's
  base can be told from a cut through a branch at its base.

Tests: FM-50, FM-51 and FM-53 now start a job and check the driver got Logged!, Stump puller (and not Logged!)
and Gotcha! respectively.

My calls (unreviewed): the names, the art (the green arm and grey claw on a coloured disc; a chainsaw through a
tipping trunk), that a twig-thin leader topped near the very top counts as "through the tree", the G.O.E.
exclusion, the light/long/pole exclusions for Logged!.

## D167 — The G.O.E. printer replaces the rack on the log truck (2026-12-01)

**Owner's ask:** replace the G.O.E. storage on the truck with a 3D printer arm; activated, a simple animation prints
a G.O.E., made switched off, and a plunger ejects him onto the ground; about 6 s from button to ejection. A sticker
for creating one, once per player per job.

**Built.** Between the bed and the cab (model/loader.js `PRINT_*`): a deck and a pedestal (colliders), a build plate,
an orange two-link robot arm on the pedestal, and a plunger each side of the plate (drawn only, like the loader's
arms). {interact} on the deck or pedestal ("print a G.O.E.") starts a print (sim/goe.js `Goes.press`). The host
keeps the print (`Goes.print`) and sends `aux.gp` = [s since the button, GOE_PRINT_T, side, slot]; the view
(view/printer.js) plays it: the arm swings over, prints him from the feet up with its head going round him (the
printed avatar is cut off at the layer by a clipping plane: `renderer.localClippingEnabled`), swings back, the
plunger behind him creeps to his heels and kicks. At GOE_PRINT_T the host makes the real G.O.E. (player id
GOE_ID0 - slot) on the plate, switched off, and sends him off at GOE_EJECT_V toward the side the presser stood on,
tipping back (pushed at the shins), harmless for 3 s. The presser owns him and gets the **Fresh print** sticker
('print', once per player per job). Test FM-59.

**My calls (unreviewed):**
- At most `GOE_MAX` 4 out at once (the ids are a fixed block, `GOE_SLOTS` 16 at most); past it the prompt says so.
  The slot of a G.O.E. that leaves the game is printed again. Nothing ever removes a G.O.E. from the game but a
  new job (as before).
- He goes out on the presser's side of the truck; the plunger kicks at 3 m/s, so he lands about 1.2 m out from the
  truck's side, usually on his back.
- The ejecting plunger has no collider; its push is a set velocity, not a contact.
- A print under way is host-only state: a host handover mid-print loses it (no G.O.E., no sticker).
- The sticker goes to the presser only if they are still in the game when he comes out.
- Arm look: orange, elbow up, parks over the pedestal; the plate has a scored grid; the sticker art is his head
  and shoulders under the hard hat, the print head above, the body still in layers.

## D168 — Fix: the bar in the kerf set off lengthwise splits (2026-12-01)

Owner, in play after PR #140: a level back cut, no notch; when the fibres took over the trunk "swelled" about
20 cm and the swelling climbed the trunk about 1 m a frame, with the saw still in the cut. PR #139 was fine.

Cause: a lengthwise split (rip) running up the trunk, one segment every few ticks. Each split-off half is drawn
as a tube joined at the segment above like a branch, so its union fillet bulges out of the trunk (that drawing is
older than D164; rips were just rare). The split came from D164's bar in the kerf: while the saw lies in a fibre
zone's kerf, its faces squeeze the bar, and the split check (`liveRip`, and `ripCheck` for stiff wood) counted
those squeezed kerf fibres as severed wood whose load had to shear round into the uncut wood. It doesn't: a kerf
bearing on the bar (or on itself) carries its squeeze straight across the cut. Headless, with the bar left in
the kerf as the game's saw does: FM-11 (level cut, no notch) split in 19 of 81 runs, all before 45° over; with
the bar out, none. The tests missed it because the harness only marked the bar in stiff wood, not in a zone.

Fix (general, no special case for the saw):
1. In both split checks a kerf fibre whose faces bear counts as whole wood (`intact` in `liveRip` and
   `ripCheck`).
2. A bar only takes up the room the kerf still has when it is first counted in a zone fibre (`j.gb`), so a zone
   forming with the bar in it, or a bar counted again, never squeezes the faces at once.
3. The harness marks the bar in a zone's own kerf while a cut is in progress, as the saw does (`barInKerf`).
Results (bar in the kerf): FM-11 0 splits (was 19), 80/81. FM-10 105/113 checks without step cost (was 102),
early splits 14 (15 with no bar at all). FM-12 29/49, FM-19 12/33, FM-04 19/49, FM-24 49/49, FM-14 20/81.

Open (not changed here): a split-off half is drawn as a branch union and bulges; the barber-chair slab work
(next) redraws split halves.

## D169 — Disposing of G.O.E.s: the truck takes them, the chipper eats them (2026-12-01)

**Owner's ask:** "We need a way to dispose of GOEs. Let's let robots go into the truck if they are powered off, and
then they disappear. Let's let GOEs get chipped if you are holding on to one and then you hit feed at a chipper.
Can they produce gray flakes?" And a sticker for each: "Good night, sweet prince" for the truck; for the chipper,
"Purpose Fulfilled" (owner's name), his eyes peering out of a heap of gray flakes with his hard hat leaning on it
(owner liked that art). And: "Let GOE's helmet survive the chipper with scuffs and scratches as debris: frozen after a
minute." The owner expects both ways to free a slot under the GOE_MAX cap.

**Built.**
- **Truck** (sim/loader.js `haulCheck`): a switched-off G.O.E. whose middle lies still (under TRUCK_REST_V) in the
  bed for TRUCK_TAKE_T, held by nobody's hands or claw, is removed from the game (`players.remove`), as wood is
  hauled. Sticker `prince` to whoever last grabbed him or lifted him in the loader's claw (`p.movedBy`), else his
  owner.
- **Chipper** (sim/chipper.js `chipBot`): holding a G.O.E. (switched off or down: the only ways to hold one) with his
  middle within CHIP_BOT_R (1.6 m) of a working chipper's infeed, the prompt is "{interact}: feed G.O.E."; the press
  removes him at once, and the chute blows gray flakes for CHIP_GRAY_T (2.5 s; `aux.chip[k].gray`, the spray
  recoloured in view/chipper.js). His hard hat flies out of the end of the chute at CHIP_HAT_V ('goehat' event): a
  loose piece kept with the broken drones' (`world.droneBits`, k 'hat'; a convex dome on the host, view/drone.js
  `scuffedHat`: white with scratches, smudges and a couple of dents), frozen as scenery after DEBRIS_FREEZE (60 s)
  like them. Sticker `fulfilled` (Purpose Fulfilled) to the feeder.
- Either way his player is removed, so his slot is free and the printer can make another (FM-60 checks it with
  GOE_MAX out).
- Test FM-60 (both ways). A removed slot can be printed again (D167).

**My calls (unreviewed):** he goes into the chipper at once, not drawn in by the rollers; the flakes make no pile and
nothing is paid or charged for him; a switched-on G.O.E. lying down in the truck is not taken (the ask says powered
off); the sticker art (a sleeping box head in a nightcap; his yellow eyes peering out of a heap of gray flakes with
his hard hat leaning on it, no banner); the hat's dome hull and its 3 m/s throw.

## D170 — The printer reworked: real before he leaves, a tipping plate, a dividing wall, a stool and a panel (2026-12-02)

**Owner's ask:** "Make the GOE real before ejecting him from the truck. Remove the plungers and have the print bed
hinge over to 90 degrees instead." Then: "Have the 3d printer arm rest folded low and not clipping with the cab. Move
the printer to the passenger side with a dividing wall. Place a pedestal stool and control panel on the driver's side
of the wall. Let the player sit in the stool. We will implement what they're controlling later."

**Built.**
- **Bay** (model/loader.js TRUCK): the deck between bed and cab is split along the truck's middle by a wall (WALL,
  1.2 m high, the full length of the bay). The printer is on the passenger side (+z): the plate (PRINT_PLATE), the
  pedestal (PRINT_BASE, its red button on the outside face) and the arm. The plungers are gone (PLUNGER,
  GOE_EJECT_V removed).
- **Real, then tipped**: at `printMade(T)` = GOE_PRINT_T − 1.6 s the printed figure becomes the G.O.E. (a real body,
  switched off, standing on the plate; no harm until 3 s after the tip). The arm folds away; over [T − 1, T − 0.2]
  the plate hinges about its outer edge (PRINT_HINGE) up to PRINT_TIP (90°), a kinematic body in sim/goe.js
  `stepPlate`, and he falls off the passenger side onto the ground; it comes back down over 0.8 s. The view tips
  the same plate (`plateAngle`), so host and clients agree from the time alone.
- **Folded arm** (PRINT_FOLD): the turret faces back along the wall, the upper arm level at about 1.5 m and the
  forearm folded back over it, so at rest it stays below 1.7 m, behind the pedestal (x ≤ 2.45 m, the cab starts at
  2.55 m) and off the plate's swing.
- **Driver's side** (−z): a pedestal stool (STOOL) and a control panel (PANEL: a screen, four buttons, a stick).
  Looking at the stool, "{interact}: sit" puts the player on it (MODE.SEAT: a kinematic body at SEAT_AT, facing the
  panel; saw off, lanyard and grabs let go); one at a time. {jump}, or getting hurt, gets them up and down onto the
  ground off the driver's side. The truck moving away (offTruck) also stands them down. Looking at the panel says
  "Printer control panel (not wired up yet)".
- FM-59 now has WAY 0 (print: made 1.6 s before the tip, on the ground off the passenger side) and WAY 1 (stool: sit,
  get up, down on the driver's side).

**My calls (unreviewed):** the wall runs the whole bay and is 1.2 m tall; the printer is pressed only from the
passenger side (one button now, not one each side); he is made 1.6 s before the tip and the plate tips over 0.8 s;
the stool's height and look, its seat faces the panel, getting up with {jump}; the panel's look (screen, four
buttons, stick) and its placeholder prompt.

## D171 — The saw cuts the bark where it goes through it, at any angle (2026-12-02)

Owner: "a chainsaw goes through the bark of a tree and does not cut through that bark"; asked for tests at
different angles. FM-61 drives the real saw (`sawStep`) through a 50 cm trunk and a 20 cm limb with its cut plane
tilted 0 – 70° and rolled ±60° (to 90°, along the grain, in explore), and checks that every place the bar passed
through the skin of bark has none drawn over it. On main 9 / 100 grid points passed. Causes, in the order they
mattered:

1. Past ZONE_AT a saw cut becomes a fibre zone: a joint (host only) takes every further cut (`cutLive`), and the
   model, which the view draws from, never heard of them. So the second half of every felling cut left the bark
   (and the fibres) whole. Now the saw also sends `{t: 'kerf', seg, i, z, g}`: a drawing-only mark on the wood it
   went through (`seg.f.sk`, per fibre z0..z1), kept through divides and in the welcome snapshot. The joint still
   carries what the cut does to the wood; nothing in the sim reads the marks.
2. Where the wood parts at a sawn fibre (`_divide` parting, a split at a branch base), the two sides ended exactly
   at the kerf's edges, so the faces met and the bark ran on unbroken. Each side now ends half a kerf back, the
   wood the chain took out (the joint already used a kerf-wide gap for these fibres, `gapOf`). The probe now
   checks a fibre's ends after the zone checks, so the bar in that half kerf still finds the joint's fibre (pinch).
3. A fibre was cut at the bar's nearest point to its centre line. On a slanted cut the bar reaches a fibre ahead
   of the plane meeting it, so the cut sat a centimetre or more off the plane, and the bark (1.075 R out, owned by
   the outermost fibre behind it) was gapped at the fibre centre's height, up to (1.075 R - r) x slope away: 9 cm
   on a 70° notch cut. Now: a fibre is cut where the plane of the cut (the bar and the way it feeds) crosses it,
   and only in the segment that holds that place; each cut keeps its plane's slope across the bundle, one for the
   kerf's lower edge and one for the upper (`seg.f.cg`, so a notch's level and sloping cuts each keep theirs);
   and `model/bark.js` carries every kerf edge and parted end out to the skin along that slope, widening the kerf
   by the slope, at both edges of each bark quad (a slanted slot runs slanted across a quad), and from the stem's
   segments either side too (a steep cut through a fibre in the next segment takes this segment's bark). Wood cut
   without a known slope (a break, a scripted test cut) takes the slope from its neighbours' same edge.
4. A bar lying along the fibres (within about 25°) cuts the length of fibre it lies along within reach, not one
   point: a rip removes a strip, so the bark has a slot the bar's length.
5. Of a flat row of outer fibres, the bark straight out from one is now that one's (ties went to a corner fibre).

Result: FM-61 96 / 100 (left: the 20 cm limb at TILT 70 ROLL 60 or 90, TILT 45 ROLL 90, 5 – 11 % of the places).
FM-11 80 / 81, FM-12 29 / 49, FM-19 12 / 33 must, identical to before; smoke verdicts identical.
Not done: the view's bark is in sectors about 10 cm round, each owned by one fibre; FM-61 judges by the fibre
straight behind each place, so a narrow slot along the grain can still be hidden where a sector's owner is not the
fibre that was cut. Marks are not carried through a lengthwise split (`_rip`).


## D172 — A chat box replaces the toasts (2026-12-02)

The owner asked for a chat box in the style of a co-op shooter's: no background, fading lines, Enter to type,
the whole history scrollable while typing, and the player model texting on a phone meanwhile. Toasts move into it.

1. **Where.** Bottom left on a computer (`#chat`, 92 px up so it clears the centred prompt line); with the touch
   controls up it joins the HUD's top-left column under the prompt (hud.js `stack`), as the toasts did. The control
   hints that sat bottom left (`#keys`) moved to the bottom right. On touch screens a chat button sits under the
   drone button; it opens the box from the tap itself so the phone's keyboard comes up.
2. **Looks.** No background. Player text is white with a dark shadow; the name is the player's shirt colour, with a
   white glow when the colour is dark (luma under 0.42) and a black shadow when it is light. Game messages (what
   were toasts) are smaller, pale amber and slanted with a bullet, so they read apart from players' words.
3. **Bursts.** Closed, at most `CHAT_LINES` (8) of the newest lines show, of which at most `CHAT_GAME_LINES` (3)
   game messages, so a burst of game lines cannot push a player's message off. Players' lines stay `CHAT_SHOW`
   (8 s), game lines `CHAT_GAME_SHOW` (5 s), then fade over `CHAT_FADE` (1.2 s). Open, all `CHAT_HISTORY` (200)
   lines show and scroll; the newest stays in view unless you scrolled back.
4. **Safety.** A client sends `{t: 'say', s}` (reliable); the host cleans it (`cleanChat`: control and bidi
   characters to spaces, whitespace collapsed, at most `CHAT_MAX` 160 characters), drops it past `CHAT_RATE` (5)
   messages per `CHAT_RATE_T` (5 s) per player with a toast to them, and emits `{t: 'chat', id, s}` to everyone.
   Player text is only ever set as `textContent` and never goes through hud.js's `{token}` expansion, so `<b>`
   and `{interact}` show as typed. Joined / left lines now go to everyone (they were host-only toasts).
5. **Gamepad / Steam Deck.** Start opens the box (no Enter key). With it open: Start sends (closes if empty), B
   closes, the right stick scrolls, and D-pad left / right fill the field with quick lines ("Timber!", "Look out
   below!", "Clear?"...), so a Deck can chat without a keyboard. A web page cannot raise Steam's on-screen
   keyboard, so the hint line says STEAM + X does.
6. **Texting.** While the box is open the game takes no input (input.js returns a still body with `ty: 1`), and
   the host holds the body still with the head down at `TEXT_HOLD_PITCH` (as it does flying a drone). Aux `tx`
   shows other players a phone in portrait in both hands at the chest, screen lit, both thumbs tapping
   (avatar.js `phoneMesh`); it takes the place of the drone remote.

Unreviewed: the colours and sizes, the 8 / 3 line limits and timings, the quick lines, the corner positions,
and holding the body still while typing (the owner's note only said the model texts).

## D173 — Sending the drone home gives the eyes back at once; a broken drone's pieces keep its momentum (2026-12-02)

Owner's ask: "When homing a drone, return perspective to the player immediately. When a drone crashes, try to have
the pieces preserve their momentum."

1. {interact} while flying the drone (To case on phones) now does what {drone} does to the view: the eyes and body
   are the pilot's again in the same frame, and the drone flies its route home on its own, as a parked drone does
   (`DronePilot.toCase(s)`, `tripStep`). The host sees it as parked (the remote put away, the body free), and still
   breaks it on anything it touches on the way. {drone} on the way home looks through it again with the trip still
   going; the sticks then take over as before. The HUD line says "drone flying back to its case".
2. The pilot's machine now sends the drone's velocity with its pose (`dr[7..9]`, m/s, capped at 60, the fastest a
   trip flies). On a crash the host puts it in the `drone` event (`v`), the model keeps it on each piece
   (`droneBits` `v`) and each piece starts at that velocity plus its old random burst. Chosen over working the
   velocity out on the host from successive poses: inputs arrive at 30 Hz against 60 Hz steps, so the host's own
   difference is jumpy. In a drone-on-drone crash the pieces of both knock into each other and share the momentum.
   A drone parked or done with a trip sends zero.

FM-62: a drone flown at 6 – 15 m/s into a parked one; the momentum per kg of both drones' pieces 0.1 s on is half
the flier's speed within 2 m/s (the random burst), 21 / 21 must in three runs; 0 / 21 with the velocity left out.

## D174 — No shader builds mid-game: a fixed pool of headlamp lights, shaders built ahead (2026-12-02)

**Owner's report:** "Getting a one second hang when pushing the printer button and when GOE becomes real."

**Cause.** Both were the GPU compiling shaders on the spot. Pressing the button showed the printed figure, whose
materials carry the print's clipping plane, for the first time: new shaders for each of them. A real G.O.E. added
his headlamp, a SpotLight of his own; three.js builds each lit shader for the number of lights in the scene, so one
more light rebuilt every lit shader in view (13 at once). A player joining did the same.

**Built.**
- view.js `headLights`: a fixed pool of CFG.HEADLAMP_LIGHTS (4; HEADLAMP_LIGHTS_PHONE 2) SpotLights put on the lit
  headlamps, yours first, then the nearest to the camera. Players and G.O.E.s no longer own a light, so the number of
  lights does not change when they come or go. Every helmet's lamp still glows. (Tab menu rows.)
- view.js `warmShaders`: a G.O.E. and a player avatar are compiled (compileAsync, off to the side) after the first
  frame and again whenever the number of lights in the scene changes (checked once a second), so the first one seen
  draws with shaders already built.
- view/printer.js: the printed figure is always drawn, cut away to nothing while idle, so its clipped shaders are
  built when the truck is first seen.
- Checked: no shader is built from the press until he lies on the ground (was 5 at the press and 13 when he became
  real).

**My calls (unreviewed):** four headlamp lights (two on a phone): with more players or G.O.E.s lit than that, the
farthest only glow; the once-a-second check.

## D175 — Chipping a G.O.E. works as chipping logs: winch, rollers, part by part, a gray pile (2026-12-02)

**Owner's ask:** "Chipping GOE should work the same as chipping logs: GOE is winched in, caught by rollers, and pieces
are individually chipped. GOE's on button and emergency routine is not responsive once the winch is attached. The
gray chips should form their own pile distinct from any wood chip pile." (Replaces D169's at-once chipping.)

**Built.**
- sim/chipper.js `feedBot`: {interact} with a G.O.E. in hand at the mouth puts him on the unit's winch, tied where he
  was held (the same `winch` as wood, now given the point and how to pull). `o.fed` from then on:
  `players.setPower` does nothing, sim/goe.js `step` does nothing (no rescue), his button's prompt says he is going
  into the chipper, and nobody can grab him.
- Standing, the pull topples him toward the mouth (the same tip as going limp), head first onto the tray. His box
  does not collide with the hopper or the roll cage's dome while fed (`noHitBot`): standing at the mouth, the cage's
  hoop held him there.
- Once a corner of his box is at the hopper's face (0.3 m, as a log's end), the rollers have him: kinematic, a
  sensor, brought onto the throat's axis with the end further in leading, moving at CHIP_FEED_V.
- His parts (model/loader.js GOE_PARTS: legs, torso, arms, head, by body height) are chipped one at a time as each
  part's middle passes the drum: event 'goechip' (world player `gone`, the view hides those boxes; CHIP_BOT_V m3 of
  gray chips shared out, gray flakes CHIP_GRAY_T, now 1 s, per part). With the head his hard hat is thrown out (D169).
  The last part removes him; sticker 'fulfilled'.
- Gray chips are their own piles ([x, z, V, 1]): they never join a wood pile, and chips of one kind landing on a pile
  of the other slide off to just past its foot (PILE_OFF 0.35 m). Chips carried in the hands stay one kind
  (p.chipsG).
- A wrecked or replaced chipper lets go of the G.O.E.s it had.

**My calls (unreviewed):** the rollers carry him kinematically (not by forces as wood); four parts and their order by
height; CHIP_BOT_V 0.08 m3; he goes in head first when fed standing; chips of the other kind slide off past a pile's
foot (a wood pile that later grows can still cover a gray pile); nothing paid for his chips.

## D176 — Fibres in growth rings; weaker bonds across rings; splits round rings or out from the pith (2026-12-02)

**Owner's ask:** fibres were still a square grid clipped to a circle, against the Wood Model plan. Lay them out in
rings from the pith to the bark from the grown tree's ring count, make bonds across a ring boundary weaker than
bonds within a ring, port every user of `layout()`, before the barber-chair slab. Plus cutting bugs: a barky cone
in the cut, Timber! with nothing falling, a power line snapping, the saw passing through a zone's wood, fibres
going invisible.

**Built.**
- `fibres.layout(N, G)`: at most M = (N + 1) / 2 rings, each about one fibre pitch wide; with G growth rings
  (`ringsOf(seg)`, the mean of `seg.g`, stored on the bundle as `f.G`) fibre ring k holds growth rings
  round(kG/M) .. round((k+1)G/M) - 1, so every fibre ring edge is a growth-ring edge (a 30-ring trunk at N 17:
  9 fibre rings of 3 or 4 growth rings). Fewer growth rings than M: one fibre ring per growth ring. Fibres per ring
  from its area, evenly round, alternate rings half a step round. Same fibre count as the grid (17: 226 vs 225).
  Every layout() caller passes `f.G` (joints carry `G`; packed bundles carry it).
- `fibres.ringGraph`: bonds round each ring and across each ring boundary (each fibre to the nearest of the next
  ring in and out). The snap cascade and fold strips (structure.liveStep, groupStrips) use it; a bond across rings
  breaks under `RING_BOND` (new, 0.5, Tab menu) of the pull one along a ring takes.
- `structure.worstSplit` replaces worstChord: the pieces tried are made of ring arcs and radial lines (every run
  round the stem in 16 steps, from each ring out to the bark), arcs counted at RING_BOND. **What splits prefer
  now:** to run round a ring; to cross rings only straight out from the pith. A straight split through the pith is
  still there (a half-section wedge); an off-centre straight chord is not, the nearest is an arc with two radial
  ends.
- Cut faces: each fibre's cell is its piece of its ring (annular sector), with a faint line between the fibres of a
  ring; the drawn rings come from `f.G` so the cell rings land on drawn ring lines. model/bark.js finds a fibre's
  neighbours by distance. world `_rip` maps the split-off fibres onto the turned-round half one to one.
- Saw in a fibre zone: a joint fibre already severed stood for its wood over the whole patch window (up to 0.6 r
  either side), so a second cut there slid through untouched. Now it stands for its wood only where it was severed
  (the saw's mark, or the kerf the ends were trimmed to); elsewhere the bar cuts the wood as its own.
- `sawMark` no longer joins a mark far from a fibre's existing one: joining them hid all the fibre and bark between.
- Timber!: a sawn-through stem still held by its fibres counts once the last fibres let go or it has tipped
  `STICKER_TIMBER_TIP` (0.35 rad), not when the zone forms; nothing if it settles back.

**Test findings (must, step cost left out; main → now).** FM-01 68 → 67/81, FM-10 105 → 106/113, FM-11 80 → 79/81, FM-12 29 → 29/49,
FM-14 20 → 20/81, FM-24 49/49. FM-02 64 → 60/81: thin long beams now reach the zone threshold under their own
weight (root stress 1.05 x bimodular theory; the coarse grid gave 0.64-0.73 x). FM-04 19 → 0/49: P_live is about
0.6 x ZONE_AT x analytic everywhere now; the grid's small-N sections hid that, and at N 17 the two layouts give the
same stress. The analytic is the tension yield moment, but a zone also starts at ZONE_AT x COMP on the compression
side: the test's expectation, not the wood, looks wrong (left for the owner). FM-19 12 → 6/33: the barber-chair
split now often stops after one segment; RING_BOND 0.25 ran it 0.99 m in one case. Left at 0.5 (not tuned to pass).

**Not done / not reproduced:** the barky cone (most likely the bark gap from joined saw marks, fixed above, not
confirmed); the power line snapping when a zone formed (not reproduced).

**My calls (unreviewed):** RING_BOND 0.5; 16 steps round for split pieces; the cell lines on cut faces;
STICKER_TIMBER_TIP 0.35 rad; two kerf widths as "where it was severed".

## D177 — The ground pushes buried wood out by its volume under, growing with depth, heavily damped (2026-12-02)

**Owner's ask:** "Ground force should only apply to parts of the wood which are below the surface, and force should
be proportional to the volume underground, and exponential with the distance below the surface, with some
impressive damping. This is not our final version." Replaces D96's fixed-speed lift (and D88's spring).

**Built (sim/ground.js).** Every tick, each wood segment on a moving body near the ground is taken in up to 8 slices.
A slice's volume under the surface is its length times the part of its cross-section below the ground there (a
circle cut by a level line; standing wood: all or nothing). The ground pushes it along the ground's normal with
`GROUND_K` (2e5 N/m3) x that volume x e^(h / `GROUND_LEN`), h the depth of the middle of its buried part, `GROUND_LEN`
0.1 m. The body loses velocity at `GROUND_DAMP` (30 /s) times the share of its wood underground (exponential, so
it cannot overshoot). Nothing is thrown out faster than `GROUND_V_MAX` (1.5 m/s), upward or from spin. A segment
whose axis is under still stops colliding with the heightfield, as in D88. All four values are in the Tab menu
(Ground); GROUND_LIFT_V and GROUND_LIFT_TIME are gone.

**Checked headless (seed oak, a freed 12 cm limb, stepped by hand).** Butt 0.3 m under, pitched up: out in 4
ticks, then at rest on the surface (main: 22 ticks, and it went back in to 0.26 m before settling). Lying level
0.15 m under: out in 1 tick. Butt 0.6 m under: out in 14 ticks, at rest by 1 s (main: still 0.25 m in after 3 s,
bouncing). A limb resting on the ground stays still.

**My calls (unreviewed):** all four numbers; the push acts along the ground's normal at the slice's buried part;
damping is body-wide by buried share; the spin cap.

## D178 — Hand what you hold to any G.O.E.: wood and G.O.E.s go into the chipper, a person is set down by it (2026-12-02)

**Owner's ask:** "If I'm holding a physical object like a log, downed player, or a GOE, let me pass it to an active
GOE, even one not owned by me, who takes it and walks it to the chipper. GOE drops players nearby, but attempts to
feed other objects to the chipper." And: do other players' G.O.E. rescues work on my player? (Asimov's first.)

**Rescues: they already did.** `Goe.downed()` looks at every person, whoever owns the G.O.E.: any G.O.E. that is
switched on (or off: he switches himself on to help) and whose owner is still in the game goes to anyone DOWN on the
ground, as long as there is a working chipper to take a salad from. Unchanged.

**Built.** Holding loose wood or a limp body (a person DOWN, a switched-off G.O.E.) and looking at a G.O.E. who is
up and about, anyone's, within reach, the prompt is `{interact}: hand to G.O.E.` (`Goes.aimHand`: the look ray goes
through what you hold). The press moves the hold to his hands (`Goes.hand`): wood at the point you held, a body round
its middle, his arms as long as the gap was (no jerk). Then `Goe.carryStep`, each tick, before his rope work and
following:
- his arms draw it in to `GOE_CARRY_L` (0.8 m) at `GOE_REEL` (0.5 m/s): the same arms as anyone's (`grabStep`);
- he walks (A*) to the nearest working chipper. Wood: to a spot beside its hopper mouth, looks into the hopper
  and presses {interact}, which feeds it as a person's press does (winch, rollers). A G.O.E.: toward a spot behind the
  mouth, and presses {interact} as soon as the G.O.E.'s middle is within `CHIP_BOT_R` of it (D175 takes over);
- a person: to the chipper's salad rack, where {interact} lets go of them. His first aid (D118) then takes a salad
  from the rack and gives it to them;
- not there within `GOE_CARRY_MAX` (90 s), or no working chipper: he puts it down with a toast.
Stickers and awards for what he feeds go to whoever handed it to him (`Goes.credit`).

**Asimov.** Carrying wood or a G.O.E. when someone goes DOWN, he puts it down and goes to help. A person DOWN can be
handed to him even while he is on his way to help someone (he carries them to the salads first). Otherwise he
refuses with a reason on the prompt: helping someone, hands full, on the rope, shaken, nobody to work for, no chipper.

**Test.** FM-63 (WHAT 0 round, 1 G.O.E., 2 person DOWN), player 1 handing to player 2's G.O.E.: 19 / 19 must points.
Round chipped 3.6 s after the press, G.O.E. on the winch at 2.3 s, person set down 1.9 m from the rack and healed at
5.1 s (from 8 m out).

**My calls (unreviewed):** the three numbers; only loose wood (standing wood cannot be handed); he takes a body by
its middle; the stand spots at the hopper; letting go of a person by the rack rather than elsewhere "nearby"; a G.O.E.
on the rope tail, helping someone, or already holding something refuses; carry beats following and rope work (his
owner climbing waits until the hand-off is done).

## D179 — A G.O.E. picks up again what is forced out of his hands (2026-12-02)

**Owner's ask:** "If GOE is carrying something and it is forced out of his hands, he needs to pick it up and try again."

**Built (sim/goe.js `carryStep`, `regrab`).** The carry (D178) now remembers what it is (the wood's piece, or the
body's player id). When his hands come up empty, he is done only if it went where he meant it to (fed: in a chipper's
feed or on its winch; a person let go by the rack: `carry.released`), it is gone, it is standing wood again, or the body
is up and about (healed, switched on). Otherwise it was forced out (pulled out of his hands, knocked off, he went down
and got up again): a toast says so, he walks back to it (A*, within reach of the middle of its nearest segment or of
the body), looks at it and presses {interact}, which grabs it as anyone's press does, and carries on. Still bounded by
`GOE_CARRY_MAX` from the hand-off. Switched off by hand, he drops the job.

**Rule change:** a G.O.E.'s {interact} may now grab a limp body (players.act's `aimBot` was for people only); he never
presses another G.O.E.'s power button.

**Test.** FM-63 gains KNOCK (0, 1): 1 s after he takes it, it is torn from his hands and thrown 2.5 m/s aside. 21 / 21
must points; each of round, G.O.E. and person picked up again and delivered.

**My calls (unreviewed):** no limit on the number of tries within GOE_CARRY_MAX; he grabs the wood at the middle of
its nearest segment and a body at its middle (via the look ray: wherever the ray meets it).

## D180 — Radio boxes on the printer wall: one per G.O.E., owner's colour, {interact} takes him over (2026-12-02)

**Owner's ask:** "Add four radio boxes to the wall behind the GOE printer. Each one has an antenna, a status light, and
a screen. When a GOE becomes real, he gets assigned to a radio box: the status light comes on, and the screen shows the
color of the player that owns him. Interacting with a radio box (make sure player interactions can reach them from the
street level) causes that GOE's ownership to switch to the current player."

**Built.** `TRUCK.RADIO` (model/loader.js, `radioBox(k)`): four dark boxes (18 x 22 x 10 cm) high on the wall's
printer (passenger) face at y 2.0 m, clear of the folded arm, each with an antenna off its top, a status light, a
screen and its number in dots. Each has a collider on the truck (`Goes.radioCols`). A G.O.E. made on the printer
(or restored on a host handover) takes the first radio no G.O.E. is on (`Goe.radio`); it travels to everyone as `rd`
on his player record (`world.apply('player')`), so clients draw it: light green and the screen in his owner's shirt
colour (dim gray with no owner in the game); dark when nobody is on it (he left: chipped, taken by the truck).
{interact} on a radio (`players.act`, `Goes.take`) makes the presser his owner (his band and following change with
it, D134); prompts: "take over G.O.E. on radio N (works for X)", "he works for you", "no G.O.E. on it".

**Reach.** From the ground beside the passenger side the radios are 1.6-2.4 m from a player's eyes (the eye is
1.53 m up, the radios 2.0 m): within REACH (2.6 m) and above the plate, so nothing new was needed. Tested at 1.6 and
2.4 m from the truck's middle (FM-64).

**My calls (unreviewed):** sizes, height and spacing; the passenger face only (the driver's side reaches the wall's
back, not the radios); green light; a G.O.E. past the fourth (GOE_MAX raised) has no radio; taking him over does not
switch him on or off.


## D181 — FM-04 judges the load a limb breaks at, against its worst section (2026-12-02)

**Owner's ask (on PR #151):** rewrite FM-04 to measure the load at which a limb actually breaks, not when a zone
forms; first show whether the zones that start at about 0.6 of the old expected load start from crushing.

**What the zones were.** Logged at zone formation (structure.stiffCheck): on the weak-wood points (MOR 20 MPa) the
zone starts from stretching (tension at 0.50 of MOR, compression 0.46 of COMP); on the strong ones (MOR 50) from
crushing. Either way it forms about two thirds out along the limb, not at the root: the test limb tapers to 0.4 of
its root width, and a tip load stresses that section about 1.5 times as much as the root. The old analytic only
looked at the root. Not a bug in the wood.

**Rewritten.** analytic.js `plasticMoment` and `criticalTipLoad`: over every section (self-weight included) the
tip load that first brings its tension edge to MOR (P_el) and the one that makes it fully plastic (P_pl).
FM-04 now ramps to 1.3 P_pl and passes if 0.9 P_el <= P_break <= 1.1 P_pl (proposed bounds), plus the old
snap-side, snap-order and comes-free criteria.

**Finding (must 0/49).** Limbs come free at 0.33-0.58 of P_el, within 0.1-0.4 s of the zone forming. Traced:
the test's weight hangs from the limb on a Rapier ball joint once the limb is live, and the fibre zone's
implicit solve only knows the limb's own mass (structure.liveStep, addInvMass): with a weight about four times
the limb's, it under-resists every tick, the fibres yield and the limb tears off. Tried and backed out: (a) the
joint-hung mass added into the solve's inverse mass: thick limbs then held to 0.9-1.3 P_el but thin ones (3
fibres across) went unstable; (b) the weight as extra mass on the wood body itself: several limbs then held 1.5-2.2
P_el, beyond fully plastic, which the fibres cannot do. So the measured break load depends on how the test
loads the limb, and neither load model is trustworthy yet. In game nothing hangs on joints from wood (players and
ropes push with forces), so this is first a test-load problem. Left for the owner with the report.

## D182 — Barber-chair slab as its own body; joints that share a body solved together (2026-12-02, stopped for the owner)

**Owner's ask:** the slab PR must bring FM-19 to at least 14 / 33 with `RING_BOND` 0.5, and in game a back cut on a
10°+ leaner with no notch should split up the trunk and leave the slab standing on the stump. If it can't, stop and
say why.

**Built (on the branch, not merged):**
- `structure.slabOff`: when a crack has run up a moving stem from its zone and stops at segment s, the wood beside
  it (zone up to s) becomes a body of its own, joined to the stem above by a new zone at s's base. s's fibres over
  the split-off side meet no wood there and bear on nothing. Done at the start of the next step, before the solve
  (this step's forces were found for the stem as one body: applied to the light slab they launched it at 32 m/s).
- `structure.liveAll / liveSolve`: joints that pull on the same moving body are solved as one system (6 unknowns
  per joint, coupled through each shared body's inverse mass, `crossMobility`), with the same active set. Solved
  one at a time, the slab between its stump and the trunk was pulled apart by each joint in turn and its top zone
  broke in 4 ticks. Each joint keeps its own working arrays. A joint alone is solved exactly as before.
- `sim.js` split: wood that splits off moving wood starts at the speed its own centre had (each part's centre at
  the old body's velocity at that point), not the old centre's speed.

**Measured:** FM-19 6 / 33, unchanged. FM-10 105 / 113 (106 before), FM-11 79 / 81, FM-12 29 / 49, FM-14 20 / 81
(all without step cost). Why the slab does not get FM-19 there:
1. In 18 of the 27 misses the stem never splits at all: the worst shear reaches only 0.37-0.97 of `SHEAR` (thin and
   short stems). A slab cannot help: it only exists once a crack has run.
2. Where the crack runs a segment or two and stops (the other 9 misses), the slab separates, but its bottom (the hinge, where the back
   cut reaches past the split line) has fewer whole fibres than its top (104 vs 151 in one run), and the test goes on
   sawing the hinge for 5 s after the split starts. The bottom folds, the slab goes with the trunk.
3. Where FM-19 passes, the crack runs all the way up (up to 9.4 m, 17 segments) and never stops, so there is never
   a slab to stand: the split plane stays the same fibres all the way and cannot turn out through the bark.
Questions for the owner are in the report.

**Owner, 2026-12-03:** don't start the slab; fix limbs breaking early under climbers first (D184), then one shape
for wood, then the barber chair on that shape. `slabOff` is taken out again; the shared solve of joints on one
moving body, and the split speeds, stay (D184 builds on them).

## D184 — Live wood feels what stands on it; held wood keeps only the speed it really has (2026-12-03)

**Owner's ask:** limbs that climbers stand on must hold their real load; first find out whether the early breaks
are the solver's or the test's.

**Found: the solver's.** A live zone's fibre solve knew only its own pull, gravity and the other joints. A person
standing on a limb loads it through Rapier's contacts, a hung weight through a Rapier joint: both act in Rapier's
step, after the fibres have settled their pull, so every tick the wood arrived lower than the fibres had planned
and they stretched further to catch it. An 85 kg person standing on a 3 m limb 16-20 cm thick (0.2-0.45 of its
first-yield load) folded it and fell off; a test force applied directly held to twice that load.

**Built:**
- `structure.notePredicted / measureOthers / feedOthers`: after each Rapier step, each held body's speed is
  compared with what its joints, gravity and its known pushes alone would have given it; the difference, smoothed
  over `LIVE_LOAD_TAU` (0.033 s, two ticks; 0 turns it off), is taken to act again in the next solve. A person, a rope or the
  ground pressing on live wood is then carried by its fibres.
- `sim.applyForce` on moving wood is a steady force over the coming step (`sim.pushes`, put on in `pushStart` and
  taken off in `pushEnd`), not a kick to its speed at once; the live solve adds the pushes on its bodies to what
  will act (`pushSpeed`). Climbers on spurs, ropes, the chipper and the test loads all go through it.
- The fibres' pull is split (post): the part that answers the speed the wood already has (`lamV`, solved with the
  same system) is a kick at the start of the step, the rest a steady force. All of it as a steady force put the
  wood in the right place but left it with 1/csub (1.6) times the speed it had, the other way, every tick: the wood
  stood still with a phantom speed of metres a second that flipped each tick. A climber's weight eases off as the
  wood under them drops, so it pumped that, and FM-05's held limbs never came to rest.
- `structure.rehome`: when a zone nearer the root splits the wood a live joint hangs from, the joint's parent
  follows its segment into the new body (a stale parent let the inner zone rejoin and drop the outer limb).
- FM-04 loads with a dead weight (`weight`): the force all the time, easing off only as the point it rests on
  drops faster than free fall, and judges the load at which the limb gives way: comes free or folds 30° down
  (`GIVE_DROOP`). New FM-06: a real player standing on a limb.

`LIVE_LOAD_TAU` is two ticks, not more: smoothed over 0.1 s, the fibres' answer lagged a person bouncing on the limb
enough to feed the bounce (a 16 cm limb rocked a little more each time, snapped 6 of its 20 fibres and sagged 12°);
over two ticks it damps out (0.1° sag). One tick gave the same counts.

**Measured (must ranges, step cost aside):** FM-06 18/25: every limb that should hold the person (W <= 0.8 P_el)
holds them and sags under 10° (before: 4 of them folded 27-70° and dropped the person); the 7 misses are 1-3 mm
jumps where a zone forms as the person lands, and a 10 cm limb 2.2x past first yield that sags 7° and holds.
FM-05 19/19 (was 0/19). FM-10 110/113 (107), FM-11 81/81 (80), FM-12 29/49, FM-24 49/49 as before; FM-14 17/81
(19: two strap-life misses); FM-19 6/33 as before. FM-04 3/49.

**Open findings:**
1. **Limbs are now too strong under overload.** FM-04's limbs give way at 1.1-1.3 P_pl or not at all. The zone forms
   near the root and the wood beyond a live zone is one rigid body that is never checked again, so the weaker
   section further out (the analytic worst is about two thirds out) cannot fail. Fix: run the static fibre check
   on moving wood held by a live joint, so further zones can form out along it.
2. **FM-06 misses:** small jumps (1-3 mm) where a zone forms as the person lands; a 10 cm limb 2.2x past first
   yield sags 7° but holds (should break: finding 1).
3. **A heavy mass on a light tip piece** (the old hang load: 7 kg on 0.6 kg of wood) still tears the zone at a third
   of its strength: the fibres learn of the joint's pull over `LIVE_LOAD_TAU`, and the light piece is yanked
   first. People standing on limbs are not hurt by this (their weight acts on far more wood).


## D185 — The weakest place inside a limb; cracks along a limb in a row (2026-12-03)

**Owner's report:** limbs that switched to fibres held until the climber was stopped by "Too thin for spurs";
many limbs pointing up never switched at all. Asked to fix D184's open finding 1 (wood beyond a crack never
re-checked) before one shape for wood.

**What the numbers say about the game's limbs:** over 184 limbs on 8 grown trees, an 85 kg climber standing
anywhere spurs work (r >= `SPUR_MIN_R`), with the limb's own weight, loads its worst section to at most 31 % of its
fully plastic moment (median 14 %); moving on spurs (`CLIMB_BOUNCE` 1.6) at most about 50 %. That reaches
`ZONE_AT` on the squeezed side (COMP is 0.4 MOR), so zones form, but not breaking. With green-wood strength a sound
limb a climber can spur into carries them, as real ones do; limbs pointing up carry less moment again (the lever is
the horizontal reach). Real limbs that fail under climbers are dead or decayed, or take a shock load. Put to the
owner as a choice: move on, add dead / decayed limbs, or weaker wood.

**Built:**
- `structure.insideStep`: besides its base, every standing segment is checked at `INSIDE_N` (3) points inside it,
  by plain beam theory first (cheap); where that is highest, above its base and near a zone, that plane's fibres are
  solved as the base's are and a zone forms there if they say so. Before, a tapered limb could only crack at a
  segment's base, its thick end. The base's own bend is kept when a zone forms inside the segment.
- Wood that parts from standing wood starts at the speed that wood had (`flex.at(.., prev)`: each segment keeps its
  previous bend; `bentPose` of now and a tick ago). It started at rest while the limb was bending, and when cracks
  formed one after another along a limb each new body was kicked: FM-05's held limbs had 6 mm jumps and 6 times the
  peak motion.
- A zone that forms inside a segment shortens it: joints that hung from the part beyond now hang from the new
  segment (`rehome(ev)`). Left on the shortened one, their face moved to the wrong body once the wood below parted.
- A chain of zones along one limb can go back to rigid wood, outermost first (`calmCheck` accepts a parent that is
  itself held by a zone). Before, neither end of a chain could ever go back (FM-41: a 16 cm limb left loose after a
  climber).

**Not built (measured):** re-checking moving wood held by a zone (its weight less its own acceleration, plus pushes
and contacts). Zones formed under a person standing on a light outer piece and tore at once (the fibres learn of a
person through a contact a tick late: D184 finding 3), dropping people off limbs rated to hold them (FM-06 18 -> 15);
counting only pushes, it still jumped where zones formed on moving wood (FM-05 18/19), and FM-04 broke no sooner.

**Why FM-04's overloaded limbs still hold:** a live zone is 3-23 % stronger than the analytic plastic moment (the
fibres' own bending, `mOwn`, largest for 7-fibre limbs), and a chain of zones shares the droop, so at the test's
ceiling of 1.3 P_pl a thin limb sags 25-30° to where the lever is short enough and stays.

**Measured (must ranges, step cost aside):** FM-05 19/19, FM-06 18/25, FM-11 81/81, FM-24 49/49, FM-12 29/49,
FM-10 110/113, FM-14 17/81 as before; FM-19 11/33 (6); FM-04 8/49 (3). Smoke as main (FM-04, 14, 19 fail there too).

## D186 — Boots grip bark: a friction value for boot on bark; on wood the walk follows the grain and stands still on the wood (2026-12-03)

**Owner's ask:** climbers slip too easily walking on limbs without a lanyard; raise boot-on-bark friction so a
level or gently sloping limb can be stood and walked on, with the value in config and the Tab menu.

**Found:** the body has no friction of its own (the legs are all its traction, D102). The legs worked on a face up to
`WALK_SLOPE` (45°) and past that nothing held at all. On a round limb the body rests on the bark's shoulder as soon as
it is off the top line, so a few cm off centre (more on a limb that tapers under a walker going straight) it was on
ice and slid off. Three more things made limbs slippery, all in the legs, all fixed here:
- The walk followed the tilted face under the body: on the side of a limb that face slants across the limb, so a walk
  along it ran into the bark and the contact pushed the walker off sideways.
- The legs held against gravity along the face the ray down from the middle saw; the bark actually pushing (two
  segments at a join, or the shoulder) leant another way, and the difference crept the body downhill about 1 cm/s
  for good.
- The legs held still in the air, not on the wood: a limb that sways walked out from under its walker.

**Built (`players.walk`, `onBark`, `barkDrag`):**
- `BOOT_BARK_MU` (1.5, Tab menu "Boots on bark: friction"): on wood the legs stand on a face up to atan(mu) (56° at
  1.5) when that is steeper than `WALK_SLOPE`; past it, bark drags on sliding soles with mu x the push between them
  (from the contact impulses, at least the weight's share into the bark), against the slide over the bark, and the
  wood gets the same push back (`sim.applyForce`).
- The face the legs work on, on wood, is the way the bark pushes: the contacts' normals weighted by how hard each
  pushed (`onBark`), so the hold matches what the contacts do and nothing creeps.
- On wood the walk climbs or drops as the wood's axis does (not the tilted face), and is measured against the wood's
  own speed under the feet.

Ground (terrain, pavers, roofs) is unchanged: `WALK_SLOPE` alone, as before. Side effect, unreviewed: standing on
a loose log that rolls, you now go with its bark (as a log-roller does) instead of holding still in the air above it.
A downed or shaken player on a limb (no control) also gets the bark's drag now, so slides off more slowly.

**Why a value on the legs, not friction on the collider:** the body's zero friction is what lets the legs push and
pull logs and the chipper (D102); a collider friction would also drag every log a player brushes. Another
thread's "one shape for wood" rework changes the colliders, not this.

**Measured:** new FM-07 (a player set down on a limb 0-40° round its side, standing or walking out along it, level or
±15°, D 0.2-0.4 m): 47/49 must cases pass. With the old legs, an earlier draft of the box (D from 0.15 m, walks
from up to 40° round) failed 10/49: every walk from 40° round fell off; the old legs cannot run the final test, which
reads `onBark`. Standing creep on bark: 0 mm (was 23-30 mm over 2.5 s on a
downhill limb). Smoke as on main (FM-04, FM-14, FM-19 fail on main too).

**Open:**
1. The 2 FM-07 misses: walking out 25° round a 20 cm limb tilted ±15°: the walker is thrown up at a join between
   segments (a bump in the colliders), lands further round, and runs off near the thin tip. Thin limbs (15 cm and
   under) do this more. The "one shape for wood" rework (tapered hulls, no joins) should remove the bump.
2. Walking straight on along a limb that tapers takes the walker round its side; a player steers back to the top.
   Nothing steers for them.
3. Unreviewed: the default 1.5. Real rubber on dry bark is nearer 0.6-0.9; the old feel was "anything to 45°, nothing
   past it", which 1.5 keeps and adds grip to 56° and drag past it.

## D187 — Drone tether ropes, water bags, the spigot and its garden hose (2026-12-03)

**Owner's ask:** a tether button on the drone that hangs a rope over a branch (skipping the throw weight and the
slipknot); a drone crashing into a rope breaks it and unloads it (the remote untie); water bags on the chipper by
the tube salads, tied to the rope's end, filled from a garden hose off a spigot (carried as far as you like, put
down in a small pile when used anywhere else), emptied by using a full bag without the hose, untied by using it
empty, droppable and picked up again; bags are latex party balloons that never burst, so their size shows the
weight; the tie point never lets a balloon touch the ground, and is cheated up the rope to keep it so.

**Built (model/water.js, sim/water.js, view/water.js):**
- `world.water` holds the spigot, the hose (coiled, in a hand, or in a pile), the tethers (knot on a segment,
  piece-local like rope nodes, and rope length L) and the bags (litres, and tied / held / on the ground). Events
  `spigot`, `hose`, `tether`, `bag`, `bagw`. Where a tether's end and its bags hang is worked out on every machine
  from the knot's pose (`hangLayout`), so nothing about it is sent per frame. Water while it runs goes out as
  `bagw` at 5 Hz; aux `wa` says who fills which bag and which let water out (the view draws the streams).
- Tether: {tether} (T, D-pad down, touch "Tether") while flying casts straight down from the drone up to
  `TETHER_REACH` for wood at least `TETHER_MIN_R` thick; the knot goes on the underside of the bark; the end hangs
  `TETHER_END` over the ground. Wood standing straight up is refused (nothing to go over).
- Loosely coupled to how wood collides (the one-shape work): the tether only needs a segment and a piece-local
  point, placed and posed through `segToWorld` / `nodeWorld`; the rope hangs straight down and does not route
  over wood or collide.
- Hanging bags weigh on the wood at the knot, straight down, through `sim.applyForce` (a load on the standing tree,
  a steady force on loose wood). A bag whose knot is too low for it to hang (its wood lying on the ground) sits on
  the ground beside it and weighs nothing on it.
- Balloon: radius from the water (a litre is a kilogram; 20 L is 34 cm across, 100 L 58 cm, 500 L about a metre),
  `BAG_R0` limp when empty. The tie point is `min(L, knot height − neck − 2r − BAG_CLEAR)` below the knot.
- A drone sweeping through a tether rope or the rigging line breaks (the usual crash: $200, sticker) and the rope
  parts: a tether comes down with its bags dropped where they hung; the rigging line is cut as by a saw. Flying
  into a water bag breaks only the drone. A running chain parts a tether rope as it does any rope.
- The spigot stands just outside the wall of the house nearest the job tree, on the tree's side (else a few metres
  from the trunk where there is room), placed by the host two ticks after the buildings (queries see them only
  after a step). It has no collider, like the salad rack.
- The hose is drawn along the ground the way its holder walked (each machine keeps that trail itself; walking
  back within 0.8 m of a stretch pulls it in); a client that joins with the hose out sees it laid straight.

**My choices (unreviewed):** {tether} on T / D-pad down / touch (the Wrap − button relabelled while flying);
crashing into a rope also breaks the drone (the word was "crashing"); flying into a bag breaks the drone; the
rigging line breaks too, not only tethers; `BAG_FILL` 0.4 L/s (24 L/min, a good spigot), `BAG_DRAIN` 1.5 L/s,
`BAG_MAX` 1000 L, `TETHER_END` 1.2 m, `TETHER_MAX` 8, `BAG_COUNT` 12; several bags may hang from one tether in a
bunch; the hose and a bag cannot both be in hand, and either one blocks grabbing wood ({interact} is theirs);
filling stops when the holder walks off (reach + the bag's size); only one spigot and one hose; full bags cannot
be picked up (let the water out first); the rack takes empty bags back; anyone down or leaving drops what they
hold; a G.O.E. does nothing with any of it.

## D188 — One shape for wood, step 1: every span of wood the saw took out of a fibre (2026-12-03)

**Owner's choice:** move on to one shape for wood (plan doc, approved 2026-12-02), step 1 first: spans.

**Before:** a fibre had one removed span, `zmin..zmax`, which every later cut through it widened. A notch's top cut
and a back cut through the same fibres, or two level cuts a hand apart, took out all the wood between them, which
was then neither drawn nor solved: wood the saw never went through vanished.

**Built:**
- `seg.f.sp[i]`: every span taken out of fibre i, in order (`[a0, b0, a1, b1, ...]`, m from the segment base);
  `seg.f.se[i]`: the plane each span edge was cut in; `seg.f.pl`: the cut planes (`z + u X + v Y` in unit-radius
  fibre coordinates). A new cut joins a span only within a kerf width of it. `zmin..zmax` stays, as the span nearest
  the bundle's cut plane (`primary`), which the fibre solve keeps using.
- Wood between two cuts falls out only when the two cuts meet all round it: no neighbouring fibre outside the cut
  ones still has more than a kerf of wood between the two planes (`closeWedges`). A finished notch's wedge goes; a
  half-made notch keeps it; two parallel cuts keep the disc between them unless both go right through (a cookie).
- Readers: the saw's "already a kerf here" check (`inKerf`), the harness's covered check (`cutOver`), the bark (each
  span a gap, each edge carried out to the skin along its own plane), splits and divides (each span goes to the side
  it is on; the one the wood parted at becomes the two faces), the zone patch window (the span nearest the face), and
  the network (`packBundle` sends fibres with more than one span, and the planes).

**Found on the way:** `zmin`/`zmax` are float32 and spans plain numbers, so a parted span was not recognised by `===`
and stayed behind as a cut on the stump side: a stray zone at the next joint down split a block of trunk off
(FM-61 smoke 177 / 608 places left under bark, FM-13 failed). Compared within 1e-4 now.

**Measured (must ranges, step cost aside), same as main for every one:** FM-61 31/33, FM-13 1/9, FM-05 19/19,
FM-06 18/25, FM-11 81/81, FM-24 49/49, FM-12 29/49, FM-10 110/113, FM-14 17/81, FM-19 11/33. Smoke as main (FM-04,
14, 19 fail there too; FM-22's idle p95 is at 1.2-1.9 ms on main as well, measured side by side).

**Not yet:** collision still uses the segment's capsule (step 2, hulls per segment from these spans).

## D189 — The drone's tether goes on the wood at the reticle (2026-12-04)

**Owner's ask:** the tether button should attach the tether where the reticle is targeting, with no tricks about
flying over the branch.

**Done:** {tether} casts the camera's own ray (from where the view puts the camera, 5 cm under the drone, along its
yaw and pitch) up to `TETHER_REACH` (now 3 m, the owner's pick; was 4 m straight down). The first thing it meets decides: wood at
least `TETHER_MIN_R` thick gets the rope at that spot (knot on the underside of the bark there, as before); wood
thinner than that is passed by (the weight would slip off); anything else (a house, the ground, a roof) means no
branch at the reticle. The pilot's own body is ignored. Where the drone is no longer matters. The prompt reads
"{tether}: tether rope on the branch at the reticle" / "tether: aim at a branch". Wood standing straight up is still
refused (nothing for a rope to go over). FM-65 now aims level at the limb from 2 m to the side and checks the knot
lands within 5 cm of the reticle point.

**My choices (unreviewed):** things that are not wood block the aim.

## D190 — Water balloons stretch into teardrops and burst (2026-12-04)

**Owner's ask:** balloons morph from a sphere to a teardrop from 100 L to 1000 L; using the hose on a balloon attaches
it there until the player removes it; pop with a splash at capacity, when a drone crashes into the rope or balloon,
when the tethered branch falls, or on a strong enough impact. Overrides D187's "never burst".

**Built:**
- Shape (`model/water.js bagShape`): one lathe outline `x = sin t · sin(t/2)^m, y = e cos t` (t from the neck), m from 0
  to `BAG_TEAR` and e from 1 to 1 + `BAG_STRETCH` as the water goes `BAG_TEAR_W0` → `BAG_TEAR_W1`, in 32 steps, scaled
  so its volume is the water (by discs). `hangLayout` hangs it by its real height; hit tests (look, drone, knocks) treat
  it as an upright ellipsoid / capsule of its width and height. The view builds one lathe per step.
- Hose: `world.water.hose = {b: bag id}` while its end is in a bag's neck: the bag fills with nobody holding it, until
  {interact} on that bag takes the hose back into the hand or the bag bursts (the hose lies where it was). Drawn round
  the balloon to a brass nozzle in the neck. The per-player fill map and aux `wa.f` are gone.
- Bursts (`sim/water.js pop`): the `bag` event deletes it with `pop: {c, w, col}`; every machine's view splashes from
  that. Causes: `BAG_MAX`; a drone through the bag or its rope (the rope parts too); the tethered wood breaking off (no
  longer rooted nor held by a live joint: a cracked limb still hanging on its fibres has not fallen), once the knot has
  dropped `BAG_CLEAR` for a bag already down as low as it hangs, else `BAG_FALL`; the bag's own speed (from where its
  layout puts it each tick) changing by `BAG_POP_DV` in a tick; a non-fixed body first touching it at `BAG_HIT_V`
  relative (judged only on first touch, since a bag is not a body and things pass through it); a parted rope (saw)
  dropping it from a height where `sqrt(2 g h)` reaches `BAG_POP_DV`. Bags under `BAG_POP_MIN` never burst.
- Splash (view only): the water in the balloon's shape for 0.06 s, then falling and spreading; 30 – 260 drops thrown
  from its skin; five latex scraps; a wet patch over the ground's own shape, radius 0.4 + 0.09 √litres m, drying in
  `BAG_PUDDLE_T`.

**My choices (unreviewed):** `BAG_POP_DV` 3 m/s, `BAG_HIT_V` 4 m/s (a walk is 3.5: walking into one does not burst it,
a falling log or a jump onto it does), `BAG_FALL` 0.5 m, `BAG_STRETCH` 0.35 (a full one is 1.1 m wide, 1.9 m tall),
puddle 40 s; a saw parting a tether only bursts bags that drop hard enough; wood gone from under a tether (chipped,
hauled) bursts its bags; the hose in a bag is not walked off with (no length limit); the fill rate stays 0.4 L/s, so a
bag takes 42 minutes to burst full from empty; no sound (the game has none); a toast for full, drone and branch bursts,
none for knocks. Bags in a hand are never knocked.

**Measured:** FM-66 25 / 25, FM-65 21 / 21 must; smoke as main (FM-04, 14, 19 fail there too).

## D191 — Faster hose, bigger balloons (2026-12-04)

**Owner's ask:** 30x the hose rate and 3x the capacity, for both the default and the Tab menu's maximum.

**Changed:** `BAG_FILL` 0.4 -> 12 L/s (menu max 10 -> 300), `BAG_MAX` 1000 -> 3000 L (menu max 3000 -> 9000). From empty
a bag now bursts full in about 4 minutes. The teardrop still reaches its full shape at `BAG_TEAR_W1` (1000 L) and
grows in size past that (3000 L: about 1.6 m wide, 2.8 m tall); a bag too tall to hang under its knot sits on the
ground beside it as before.

## D192 — Salads, water bags, hose water and G.O.E.s cost money (2026-12-04)

**Owner's ask:** "Salads cost $5, paid when consumed. Water balloons cost $1 per liter they could possibly contain
when popped. Water costs 1 cent per gallon while filling balloons. Printing a GOE costs $480. Returning a GOE to the
truck gives a full refund."

**Built:** every charge is the existing `buy` event (adds to `world.spent`, so it comes off the HUD's cash); a refund
is a `buy` with a negative cost. Prices in `config.js` and the Tab menu's money section: `SALAD_PRICE` 5,
`BAG_PRICE_L` 1, `WATER_PRICE_GAL` 0.01, `GOE_PRICE` 480.
- Salad (`sim/players.js paySalad`): eaten by its holder or handed to someone (who eats it at once), once per salad;
  the toast names the price.
- Water bag (`sim/water.js pop`): when it bursts, `BAG_PRICE_L × BAG_MAX` (3000 L: $3,000), whatever was in it; a
  slack bag under `BAG_POP_MIN` that only drops is not a burst and costs nothing. Toast "A burst water bag: $3,000".
- Hose water: the litres actually run into a bag (not past `BAG_MAX`) ÷ 3.785 L per US gallon × the price, billed
  in whole cents every `SEND` ticks (about $0.03 a second at 12 L/s; a bag from empty to burst is about $7.93). No
  toast: it shows only in the cash.
- G.O.E.: charged when he is made on the plate (a print cut short by the truck leaving costs nothing); a switched-off
  G.O.E. the truck takes away gives back what he cost (`Goe.paid`; after a host handover, `GOE_PRICE`). One fed to
  the chipper is not refunded.

**My choices (unreviewed):** charge at the end of the print rather than on the button; toasts for salad, bag and
G.O.E. but none for hose water; the refund is what was paid even if the price was changed since.

## D193 — Copy changed settings; wood thickness at the saw (2026-12-04)

Owner asks (water-bag test notes, items 3 and 6).

- Tab menu, next to Reset all: **Copy changed settings** puts every `CFG` value that differs from `config.js`
  (`CFG_DEFAULTS`) on the clipboard, one `NAME = value` line each, in SI as `config.js` holds it. A setting in the
  menu gets its label after `//`, and when the menu shows it in other units, the menu's number too
  (`COMP_STRAIN = 0.062   // Compression deformation ... (% of length): 6.2`). The seeds are left out (set from the
  URL or seed box each visit). Values changed from the console (`arb.CFG`) are included. Falls back to the old copy
  command where the clipboard API is not allowed (plain http on a LAN address). The button says how many it copied.
- Saw prompt: "{raise}: plant saw (14 in thick)", and while the bar is planted "wood 14 in thick". The diameter is
  the stem's at the point looked at (the same number the bar length is fitted to, `saw.js aimDia`), shown with the
  new `{dia:m}` HUD quantity: cm (metric) or inches (imperial), a decimal below 10.

**My choices (unreviewed):** SI values with the menu value as a comment rather than menu values alone; the
thickness also stays on the prompt while sawing; under-bark radius (`r0..r1`), no allowance for the collar swell.

## D194 — Loose wood strains, bends and cracks; the stiffness check (2026-12-04)

**Owner's report:** with bark hidden, stress was only worked out for rooted wood (`beamPass`, `bundleStep` and the
fibre colours all skipped pieces that are not fixed). Past a fibre zone everything went inert: no strain, no bend, no
new cracks; a crack near the ground made the whole tree inert, and a falling tree's limbs could not break on impact.
Second, a stiffness check: at default settings the owner needed compression 6.2 % / tension 4.7 % (about 25 times
softer than real wood) for believable sag, and asked whether something in the bending chain is ~10x too stiff. A data
point: a 36 cm limb held a bag 5 m out up to about 2,800 kg, close to what a beam with the engine's 30 MPa predicts.

**Built:**
- `structure.movingStep`: every loose piece (not rooted, awake) gets the same beam pass and fibre solve as standing
  wood, in its own body's coordinates. Its loads: each bit of wood's weight less the force it takes to accelerate it
  with the body (d'Alembert), every contact from the last physics step at the point it touched (read from Rapier's
  contact manifolds), every push (`sim.applyForce`, kept per segment in `sim.movePush`), and the pull of the fibre
  zones holding it and held by it (`j.wl`, what `post` put on the distal body). The body's acceleration is the one
  those known loads give it (Newton-Euler on the same lumps, each segment a rod), so the loads always balance and
  anything not known (the loader's claw joint, friction) moves the wood as a whole and bends nothing. Contacts are
  smoothed over a quarter of the piece's slowest stem period (at least `IMPACT_TAU`): a beam cannot feel a blow
  faster than it can bend, and Rapier shares a rigid log's blow between its contacts any old way.
- A loose piece's root segment: its base is a free end or a zone's face. Its strain plane comes from everything
  beyond the base except the zone's own pull (`rootPlane`), scaled by the part of it past the zone's gauge; it never
  forms a zone itself.
- Bending (`model/flex.js`): every piece bends now, rooted or not. Wood that parts keeps the bend it had
  (`release` keeps each segment's tilt and puts the root's base where it was relative to the new body, `e.off`).
  Held by a zone, the root stays at the zone's face; a free piece bends about its mean position (`meanFrame`: the
  small rigid turn and shift that puts its bent wood's mass back where its straight wood's is), so a log on two
  supports sags in the middle instead of swinging its far end down. Clients get the planes of all wood in aux and
  the held roots from `aux.live`. Colliders of loose wood stay straight (as before).
- Zones on loose wood: wood that nothing holds (a falling tree, a log) forms a zone where its fibres pass
  `LOOSE_ZONE_AT` (1: its full strength) of their limit. Wood held by a zone strains and bends but forms no zone of
  its own (saw cuts and splits in it as before). The zone event on loose wood carries `mv: 1`; the test harness's
  no-jump check skips it (that wood is being stopped by what it hit).
- `movingStep` runs before the live joints step: a zone that forms on moving wood splits a body, and a joint's pull
  worked out for the whole body would then act on what is left of it.
- `rehome` moves a zone's pull on a moving parent to the new parent body. Left on the old one, which `unforce` no
  longer found, it stayed for ever: the piece spun at 47 rad/s.
- `FLEX_DAMP` 0.35 -> 0.4 (owner's tuning). Tab menu rows: `LOOSE_STRESS` (on/off), `LOOSE_ZONE_AT`, `IMPACT_TAU`.
- Tests: FM-67 (a weight on a limb, sag against beam theory with the engine's moduli and with 8 GPa); FM-68 (a
  leaning stem with four limbs sawn through at the base: its limbs break when it lands). INV-3 counts the speed a
  piece had when it split off moving wood (free fall from the height that speed is worth).

**Built and measured, not shipped:** zones on wood held by a zone (at `ZONE_AT`, with a reach of two diameters from
the face, and with "only where the wood is nearer its strength than the zone's fibres"). A limb loaded near its
strength cracked into a chain of short light bodies, one beyond the other, which tore apart far below the limb's
strength (FM-04 broke at 0.44 of first yield, FM-05 dropped its load), as D185 found. Zones on free wood at
`ZONE_AT`: an 11 m stem landing flat on flat ground came apart (FM-10's butt slid 3 m).

**The stiffness check (FM-67, 36 cm limb, 7 m, 35 degrees up, taper 0.5, weight 4.9 m out, first yield 2,045 kg):**
rooted with no cracks the engine sags 1.10-1.13 x beam theory with its own moduli (tension `MOR/TENS_STRAIN` = 5 GPa,
compression `COMP/COMP_STRAIN` = 1.33 GPa), which is 3.6-3.9 x what green wood with E = 8 GPa gives. So nothing in
the chain is too stiff: the defaults are already about 3.5 times softer than real wood. At 30 % of breaking the
limb sags 14 cm (real wood: 3.7 cm); at 90 %, 48 cm (beam theory 38 cm, real 11 cm). Before this, once a zone formed
(at 40 %) the sag stopped growing (24 cm at 90 %): everything past the zone was a straight rigid body, which is what
looked stiff. Real thick limbs barely sag before they break: the strain at MOR is a fraction of a per cent.

**My choices (unreviewed):** `LOOSE_ZONE_AT` 1 and no zones on held wood (both measured above); smoothing contacts
over a quarter period of the slowest stem; loose wood's colliders stay straight while its wood is drawn bent;
sleeping bodies keep the strain they last had.

**Measured:** smoke 41 / 44 judged: FM-04, FM-14, FM-19 fail as on main; FM-13's "release angle decreases as the
hinge thickens" fails on 0.04 degrees (one- and two-row hinges both land at 92.4 degrees; main passes on 0.02). FM-04
now gives way at 0.99 of the fully plastic load (main never did) by folding 30 degrees without a fibre snapping, with
a 2.8 mm jump where a zone forms; FM-22 now passes. FM-67 and FM-68 pass.

## D195 — Wood that is down cracks quietly (2026-12-04)

**Owner's ask:** no cracking notifications and no rings on unrooted wood. Since D194 loose wood forms zones and
splits when it lands, which filled the chat and the ground with rings.

**Rule:** only wood still joined to the standing tree (`structure.isHeld`: fixed, or held to it through live
bundles) is told. A zone, rejoin, split along the grain or "It came free" on anything else makes no toast, and
`zone`/`rejoin` events carry `q: 1` so `view/zones.js` draws no ring. The cracking itself is unchanged.

**My choice (unreviewed):** a limb still hanging on the tree by a zone counts as the tree's (it is told when it
cracks further or comes free); "unrooted" was read as wood that is down or falling.

## D196 — Water let out of a bag sprays at 45° (2026-12-04)

**Owner's ask:** water let out of a bag defaults to 15 L/s and sprays out at 45° upward.

**Changed:** `BAG_DRAIN` 1.5 -> 15 L/s (Tab menu max 20 -> 300). The view draws the water as a jet thrown from the neck
at `BAG_SPRAY_ANGLE` (45°) over level at `BAG_SPRAY_V`, falling under gravity until it meets the ground (up to 2 s of
flight), as thick as it must be to carry `BAG_DRAIN` at that speed. Each bag's jet points its own way (from its id).

**My choices (unreviewed):** `BAG_SPRAY_V` 5 m/s (about 2.5 m of throw on level ground; a real 2 cm neck at 15 L/s would
be ~50 m/s), the direction per bag, the jet passes through whatever is in its way and wets nothing. Drawn only: the
host's rules are unchanged.

## D197 — One shape for wood, step 2: wood collides as the wood that is there (2026-12-04)

**Owner's checks:** nothing passes through visible wood; nothing rests on invisible wood; a log rolls off a notch
naturally. Before this every segment collided as one capsule at the fibre radius, whatever the saw had taken: a
notch's wedge, a kerf, the half of a split stem all still collided, and the bark (7.5 % bigger) sank into whatever
touched it.

**Built (`model/shape.js hullsOf`, `sim.addCollider / placeHulls / reshapeCut`):** a segment is cut into slices at
every cut face and trimmed end (from the spans, D188), and gets up to `HULL_MAX` (32) colliders:
- a slice no fibre is missing from: one round cylinder at the bark's radius at its middle;
- the first segment of a branch: hulls of two 8- or 12-point rings pushed out onto the collar's fillet;
- a slice the saw has been through: one convex hull per group of fibres that end on the same faces (the same cut
  plane, or the slice's ends; ends on no plane, as a break leaves, by height), from the corners of their cells.
Hulls are rebuilt when a `cut` or `kerf` changes spans, at most every `HULL_REBUILD` (0.1 s) per segment. Standing
wood places each collider where the bent wood is at its own height. A piece's mass is shared by fibre volume.
Readers that took one collider per segment now take all of them (`colsOf`, `depthIn`, `hookOn`).

**Found on the way (Rapier):** a convex hull's flat face is met at no more than 4 of its corners. Stacked n-gon
prisms make 9 contacts at 4 corners, 6 at 6, 3 at 8 and 1 at 12, so a stem standing on its stump on hull ends sat
on one side and tipped over (FM-17), and a person on a limb's flat slid off (FM-07). Uncut wood is therefore a
cylinder, not a hull. A segment cut into several shorter cylinders to follow its taper left steps a person standing
there felt (FM-06), so one cylinder per slice. Splitting cut slices into pie slices round the stem made the felled
stems fall further off their notches (FM-10 39/113) and made a notched log hexagonal; groups by end faces fell
closest.

**Tests:** FM-06 and FM-07 set the person down on the bark (a ray onto the segment's colliders) instead of on the
fibre radius, which is now inside the wood.

**Measured (must ranges, step cost aside):** same as main for FM-07 47/49, FM-17 21/21, FM-12 29/49, FM-19 11/33,
FM-14 18/81, FM-16 9/25, FM-61 31/33, FM-68 48/49, FM-05 15/19, FM-24 49/49. Below main: FM-11 80/81 (main 81);
FM-06 20/25 (main 22:
one more jump where a patch forms as the person lands, one limb that now snaps); FM-10 46/113 (main 51): the stem
falls more than 10 degrees off its aim in 6 cases (main 1), all where the hinge breaks early (20-36 degrees over),
so the butt rides the stump's notch faces, which main's capsule did not have; 5 cases jump where a patch forms
(main 1). FM-10 step cost median 9.5 ms (main 9.1). A log set rolling across flat ground with a notch cut in
its side rolls 1.36 m (the same log uncut 2.31 m; on main both roll alike): it rocks onto its notch and stops.

**My choices (unreviewed):** `HULL_MAX` 32; `HULL_REBUILD` 0.1 s; friction 0.8 and restitution 0.05 on every wood
collider, as the capsules had; the open FM-10 heading finding is left for the barber chair / tests step (step 4).

## D198 — Default wood is green northern red oak (2026-12-04)

**Owner's ask:** pick one species and set the default wood to its real green-wood values from the USDA Wood
Handbook, named in the Tab menu.

**Values** (Wood Handbook 1999, Table 4-3a, northern red oak, green): specific gravity 0.56, MOR 57 MPa,
MOE 9.3 GPa, compression parallel (maximum crushing) 23.7 MPa, shear parallel 8.3 MPa. Set as `MOR`, `COMP`,
`SHEAR`; the fibre strains are `TENS_STRAIN = MOR / MOE = 0.00613` and `COMP_STRAIN = COMP / MOE = 0.00255`, so
the wood is 9.3 GPa in tension and in compression (it was 5 and 1.33 GPa). `DENSITY` 980 kg/m3 = 0.56 x (1 + 75%
green moisture). The Tab menu's wood section is titled with the species.

**What it does:** FM-67 now sags like real 8–9 GPa wood (it was ~3.5x softer). A 38 cm limb first crushes on its
underside (a fibre zone) at 23.7 MPa x S = 128 kN m and breaks at the fully plastic moment, 310 kN m, which is
MOR x S to 1%: 3,000 kg breaks it about 10.4 m out (less the limb's own weight), against 5.5 m before.

**Findings, not loosened:** the stiffer, stronger wood changes felling: hinges release at about 44° instead of
92°. Against main with D197's hulls, smoke adds FM-06 (the limb no longer holds the person) and INV-3 in FM-20,
FM-21 and FM-23 (their shared felling scene flings a piece at 5.8 m/s; stronger wood stores more strain energy
before it snaps). FM-13, FM-16 and FM-68 fail on that main too.

**My choices (unreviewed):** northern red oak; 75% as the green moisture (heartwood 80%, sapwood 69%); MOR used as
the fibres' tension strength as before.

## D199 — One shape for wood, step 3: grain runs through branch unions (2026-12-04)

**Owner's ask:** collars were cosmetic (bark shape plus a strength number). Grain must flow from the branch down
and round into the parent, as real wood is built, and the union's strength must come from it.

**Built (`model/grain.js`):**
- Every fibre of a branch's first segment has a tail: past where it leaves the parent's bark it curves from the
  branch's direction to down the parent, in the parent's outer wood (as deep as the fibre is inside the branch),
  fanning round it by half again its angle across the branch. Length `TAIL_LEN` (1.5) branch diameters on the
  underside, falling off as ((1 + cos)/2)² round the sides to nothing on top, shorter toward the pith. Computed
  from the tree, the same on host and client.
- Union strength (`unionStrength`, read through `junctionStrength` as before): the section modulus, for bending
  in the plane the branch hangs in, of the fibres each placed at the middle of its tail (seen end on down the
  branch), over the branch's own. On the three seeds checked it comes out 1.07-1.81, median 1.28-1.35 (it was a
  flat 1.3). Bending across that plane is not counted: the tails reach no further sideways than the branch.
- Included bark: in a fork tighter than `INCLUDED_ANGLE` of stems within `INCLUDED_RATIO`, the fibres facing the
  other stem do not bond. The same section ratio, bending the two apart, gives 0.33-0.39 (it was 0.45).
- The saw cuts tails it passes through (`tail` event, `seg.tc`: what each tail keeps above the cut). A tail holds
  by shear along what is left of it, full strength from `MOR × pitch / (2 × SHEAR)` (about 6 cm); past that the
  fibre holds as its knot does, where it is. A flush cut sweeping the collar of FM-06's limb took its union from
  1.64 to 1.01.
- Drawn with bark hidden: the tails down the parent, and the parent's fibres parting round the knot (in the
  view only: the solve's parent fibres stay straight, the knot is already `KNOT_SHEAR`).
- `COLLAR_STRENGTH` and `INCLUDED_STRENGTH` are gone; `TAIL_LEN` is in the Tab menu.

**Measured (must ranges, step cost aside), same as main:** FM-06 20/25, FM-14 18/81, FM-05 15/19, FM-07 47/49,
FM-12 29/49, FM-19 11/33, FM-61 31/33, FM-11 80/81, FM-16 9/25, FM-24 49/49, FM-17 21/21, FM-10 46/113. FM-68
47/49 (main 48): one tree did not fall. FM-06's smoke limb (16 cm off a 24 cm trunk) gets 1.64 and sags 11.8
degrees under the person (main 7.7, limit 10): the stronger union moves where the limb gives way out along it.
Smoke 35/44 (main 37): FM-06 as above, and FM-22's idle p95, which runs 1.6-2.0 ms on main and here alike.
Solo and a second tab joining are clean.

**My choices (unreviewed):** `TAIL_LEN` 1.5 (the plan's figure), the side fall-off and the fan; strength taken in
the branch's hanging plane only; the facing fibres of a fork judged by more than 0.35 of the way toward the other
stem; parent fibres swerve within 1.1 branch radii of the knot's line, over 1.2 branch radii up and down.

## D200 — One shape for wood, step 4: tests of the one shape (2026-12-04)

**Plan step 4:** test that wood collides where it is drawn, that a log with a flat rests on it, and that the grain
through a union (D199) decides where a limb gives way.

**New tests:** FM-70 (colliders against the drawn wood: whole, real-saw notch and kerf, slab, collar), FM-71 (a
log with a flat sawn along it rolls onto the flat and stops on a ramp), FM-72 (a limb gives way just outside its
collar; with its tails cut, at the union and sooner), FM-73 (a tight fork with included bark splits at the fork,
sooner than a wide one). docs/TESTS.md has them.

**Fixed, found by them:**
- A limb never broke outside its collar. `insideStep` (D185) compared the stress inside a segment with its base's
  raw stress, but a branch base holds `junctionStrength` times more: the inside of the limb was never weaker than
  its base by that measure, so it broke at the next segment's base, further out and later. The base's stress now
  counts over its union's strength. FM-72's 2 m, 12 cm limb now gives way 17 cm out at 1,007 N (before: 67 cm out
  at 1,462 N); over its must points, 4–21 cm past the collar.
- A notch's face stood out of its colliders by up to 11 cm. A cut slice's hull took each fibre's cell at one
  height, the height of the fibre's centre, so a big outer-ring cell's corner stood below a sloped face, and the
  hull of a group of cells stepped up the face ran under it. Each corner is now on the face as it is drawn, sloped
  across the cell as the cut is (`bark.js endSlope`), and no further than the gap the saw left. Where the saw went
  through a fibre twice (a notch's mouth) the slope comes from its neighbours: `seg.f.cg` keeps one slope a side,
  so the later cut's slope had tipped the earlier one's face. The bark itself keeps the known slope there (fitted
  from neighbours, FM-61 lost two points).
- The collar's hulls bridged the hollow of the fillet under a branch by 7 cm: rings now every 0.4 of the branch's
  radius up the flare (was 0.8 and 1.6).
- A parent with no wood below it in its piece (a stub, a log's end) had a round end under it in the collar's
  shape, so the collar's colliders reached below its sawn base. It ends flat there now, in `collarOf` and
  `view/wood.js` alike.

**Measuring:** Rapier's ray cast reports a flat convex hull (as a cut leaves) hit up to a centimetre beyond where
its own point test says the hull ends, so FM-70 steps and halves on the point test. A ray grazing a sloped face
is off by centimetres along it for a collider millimetres proud, so a ray off by more than the tolerance is
measured again the shortest way.

**FM-71's range:** on a steep slope a log whose flat starts uphill of where it touches rolls the long way round to
it, and with most of a turn's speed behind it a shallow flat does not stop it (20°, flat 0.3 of the radius deep:
9 m/s and 65 m down after 15 s), as it would not stop a real one. A log with a shallow flat 75° round can also rest on its
round side on a gentle slope, its weight off centre holding it. The test keeps to slopes of 5–15° and flats that
start within 45° of the ramp (explore 3–30°, ±90°).

**My choices (unreviewed):** FM-70's tolerance, the larger of 8 % of the radius (the plan's) and one fibre cell
corner to corner; FM-71's range as above; the collar ring spacing.

**Measured (must ranges; step cost left out, as four runs at once slow every step), against main:** FM-70 21/21,
FM-71 31/33, FM-72 25/25, FM-73 25/25. Unchanged: FM-04 7/49, FM-05 19/19, FM-06 21/25, FM-11 80/81, FM-12 28/49,
FM-14 17/81, FM-17 21/21, FM-24 49/49, FM-61 31/33, FM-10 46/113. Better: FM-19 6/33 (main 5), FM-23 33/33 (32),
FM-68 47/49 (46).

**Finding, not loosened:** FM-71 fails on a 15° slope with a shallow flat (0.35 of the radius) started 45° round:
the log rocks onto the flat with enough spin to roll over it and on. Its colliders have the flat (checked); whether
a real log would stop there is not settled.

## D201 — One shape for wood, step 5: what it costs (2026-12-04)

**Plan step 5:** state the cost on the job tree with 3 woken yard trees (the accepted target: 30 fps on a Steam
Deck there).

**How measured:** headless Chromium on the cloud container (not a Deck), `?solo&seed=` oak, elm, ash; the 3 yard
trees nearest the job tree woken; `sim.step()` timed directly: 600 steps standing, then the job tree split off
its stump 15 % up its first segment and 1,200 steps (20 s) of it falling, landing and breaking. Three commits:
before the one-shape work (da6216d), after D194–D196 but before collision (82eb165), and main (2cbcf18).

| per step, ms | before | before collision | now |
|---|---|---|---|
| standing, median (oak / elm / ash) | 7.3 / 4.8 / 5.0 | 7.4 / 4.8 / 5.1 | 8.8 / 5.5 / 5.8 |
| falling, mean | 16.7 / 4.5 / 15.3 | 30.5 / 9.7 / 19.6 | 39.6 / 13.4 / 22.0 |
| pieces after the fall | 5 / 6 / 5 | 79 / 8 / 8 | 112 / 12 / 12 |

**Where it goes:** standing, the one shape adds 0.7–1.5 ms a step (15–20 %): the union strength through the grain
(`forkOf`, `unionStrength` lookups, about 6 % of a step) and the interior checks; colliders cost nothing standing
(whole wood is Rapier cylinders). Falling, Rapier's share on oak went from 23 % (7 ms) before collision to 41 %
(16 ms) now, against hulls instead of capsules and half as many pieces again; most of the rise since before the
work is the tree breaking into many more pieces as it lands (loose wood cracking, D194–D195, and the stronger red
oak, D198), not the shapes. Power lines are a large part of oak's falls in all three (`lines.closest`: 36 % before,
10 % now). Thinning a cut hull's corners (24 sectors round per cm along) did not measurably help and was not kept.

**For the Deck:** at 60 steps a second, two steps fit a 30 fps frame only under 16 ms each: standing fits here;
a big tree's fall (oak, 40 ms a step on average, peaks of 0.5 s when it lands) does not, and will run slow. Not
fixed: the choices (fewer pieces, debris asleep sooner, a slower step) change play, so they are the owner's.

## D202 — Fire hoses from street hydrants; hydrants break off into fountains (2026-12-04)

**Owner's ask:** switch from garden hoses to fire hoses coming from hydrants by the street; spraying puts a token
force on the shooter and the target; hoses are picked up from a wide drawer under the driver's side of the truck
bed; hydrants have an impact tolerance and a destruction achievement, and breaking one launches it into the sky,
leaving a standpipe and fountain; hydrant water and fountain water both cost money. Replaces D187's spigot and
garden hose.

**Built:**
- Hydrants (`world.water.hydrants`, event `hydrants` once a job): on the verge just off the +z side of every street,
  `HYDRANT_SPACING` (60 m) apart, counted from 7 m along from the job tree, each moved up to 4.5 m along where
  something is in the way. Red barrel, silver bonnet, three capped outlets. Fixed bodies made from the model, so a
  new host has them too.
- Drawer: `TRUCK.DRAWER`, 1.7 m wide under the driver's (-z) side of the bed, a collider and a red front with a
  handle. {interact} takes a hose (`HOSE_COUNT` 4) or puts the one in hand back. Hoses (`world.water.hoses`,
  event `hose` with `y` the hydrant it is coupled to) are carried rolled up until {interact} on a hydrant couples
  them; coupled, the hose trails from an outlet as the garden hose did. Up to three per hydrant get their own outlet.
- Spray: hold {spray} ({throttle}, left mouse / RT / touch "Spray") with a coupled hose and the saw not out. The jet
  (`HOSE_FLOW` 9.5 L/s at `HOSE_V` 20 m/s, a 1¾" line) is cast as a falling arc; what it meets first is pushed
  `HOSE_PUSH` (0.25) of ρ·Q·v (about 48 N), along the water's way; the shooter gets the same share back (on a
  standing player the legs take it up). A bag in the jet bursts (the jet is far over `BAG_HIT_V`). The nozzle in a
  bag's neck fills it only while its hydrant stands.
- Breaking: anything moving except a person pushing on a hydrant with `HYDRANT_BREAK_F` in a tick. What hit it gets
  back its velocity from before the step. Its top (`HYDRANT_MASS` 80 kg) becomes a loose piece like a broken drone's
  (`droneBits` k `hyd`), thrown up at `HYDRANT_LAUNCH_V` (22 m/s, about 25 m) and falling back as physics (it can
  hurt someone it lands on); the standpipe stays with a fountain (`FOUNTAIN_FLOW` 60 L/s, `FOUNTAIN_H` 10 m) that
  pushes what is over it by the same jet rule, drawn with spray raining round it and a spreading wet patch. Hoses on
  it are uncoupled. Costs `HYDRANT_COST`, gives the culprit (as for cars, D107) the "Sorry, Hydrant!" ghost sticker.
- Money: hydrant water (sprayed or into a bag) at `WATER_PRICE_GAL` ($0.01/gal, D192's hose price), fountain water at
  `FOUNTAIN_PRICE_GAL`; both into the cents bill with no toast.
- Test FM-74: a 0.4 m ball rolled at a hydrant (100 – 600 kg, 1 or 8 m/s) breaks it only when hard enough, and then
  the top flies at least half its launch height, the standpipe and fountain are left, it costs `HYDRANT_COST` and the
  ball goes on; a player spraying a floating 50 kg crate gives it the jet's share of push within 15 %, the shooter
  gets it back within 5 %, and the water is billed. FM-66's full case now fills through a coupled fire hose.

**My choices (unreviewed):** `HYDRANT_BREAK_F` 80 kN (about 1,300 N·s in a tick: 400 kg at 8 m/s breaks it, 600 kg
at 1 m/s does not; a loader at about 0.5 m/s), `HYDRANT_COST` $3,500, `FOUNTAIN_PRICE_GAL` $0.05 (5x hydrant water:
a 10-minute fountain is about $475), `FOUNTAIN_T` 600 s, `HOSE_PUSH` 0.25, hose spacing and side of street, no hose
length limit (as the garden hose), a hydrant's flying top does not itself break things it lands on (other than
hurting people), the fountain timer restarts after a host handover, the first-person nozzle is drawn whether or not
the hose is coupled, no sound.

## D203 — Saw, not jet, bursts water bags; fountain lifts a chipper; the water company comes in a minute, slowly (2026-12-04)

**Owner's asks:** remove water jets breaking bags, but let the player place the chainsaw to a bag and let running it
break the bag. Fountains push hard enough upward to raise a chipper 10 ft in 4 s. Water company response time 1
minute; fountain water $1 every quarter second. Then: "gradual shutoff from the company".

**Built:**
- The jet (`sim/water.js jet`) no longer looks for bags: it goes through them to what is behind.
- The saw (`sim/saw.js`): {raise} with a bag on the aim within reach plants the bar against it (`sw.bag`); running
  the chain ({throttle}) bursts it (`water.pop`, the usual price and splash), or puts an empty one on the ground.
  The bag prompt names {raise} when the saw is out and off.
- The jet takes a share argument: hoses `HOSE_PUSH`, fountains `FOUNTAIN_PUSH` 4.47, tuned in FM-74 HOW 2 so a
  350 kg chipper centred over the standpipe rises 3.13 m in 4 s (10 ft is 3.05 m). The push falls as the water slows
  with height, so the chipper rises fast at first and settles near 3-4 m; it is very sensitive (4.4 gives 2.6 m, 4.6
  gives 4.0 m). It is about 3.7 kN at the standpipe, over four times the water's real push: the owner's number.
- `FOUNTAIN_T` 60 s. At it the water company starts closing the valve over `FOUNTAIN_SHUT` (15 s): the fountain's
  speed and flow (and its bill) scale with how far open it is, so it sinks to nothing; then it is dry. A toast when
  they arrive and when it is off. Aux `wa.f` carries the valve opening so guests draw it sinking.
- `FOUNTAIN_PRICE_S` $4/s (replaces `FOUNTAIN_PRICE_GAL`): about $240 for the minute plus about $30 while it closes.
- FM-74 gains HOW 2 (lift) and HOW 3 (saw a bag), and HOW 0 checks the gradual shutoff.

**My choices (unreviewed):** `FOUNTAIN_SHUT` 15 s; valve opening scaling speed and flow together (so the height
falls with its square); price scaled by the opening; the push share is a plain multiplier, not a physical model of
a wider plume; the empty-bag case puts it down rather than bursting it.

## D204 — Hillier ground: tunable hill octaves, a global grade, retaining walls on 75 % of ledges (2026-12-04)

**Owner's asks:** more hilliness, with tunable frequencies and amplitudes of the hill waveforms; a global slope from
northwest to southeast that can go negative; 10–20 ft swells and a 5 % grade; keep the ledges; give 75 % of them
breakable retaining walls.

**How the hills were made, and what is tunable now:** not summed waves. The hills were three octaves of seeded
gradient (Perlin-style) noise with fixed weights (1, 0.35, 0.12 of `TERRAIN_HILL_H`, at 1, 2.1 and 4.3 times the
frequency of `TERRAIN_HILL_W`). Each octave now has its own height and spacing in the Tab menu ("Ground"):
`TERRAIN_HILL_H/W` (big swells), `TERRAIN_HILL2_H/W`, `TERRAIN_HILL3_H/W`. Noise is kept rather than sines because it
does not repeat or line up into rows. A height is now from an octave's lowest troughs to its highest crests (one
octave spans about 1.2 of the noise's units, `HILL_N`); old specs (`hillH, hillW`) build the old ground unchanged.
`TERRAIN_GRADE` (m per m, shown in %, negative allowed) and `TERRAIN_GRADE_DIR` (compass bearing it falls toward,
135 = southeast; north is −z, the sun rises at +x).

**Defaults:** 6 m at 45 m, 1.5 m at 20 m, 0.4 m at 9 m, grade 5 % toward 135°. On seed 3 the ground in the 200 m
square spans 3.8 m between its 5th and 95th percentiles (before: about 1.5 m), the steepest 3 % of the yards is over
34° (before 2 %).

**Retaining walls:** a new build kind `wall` (model/builds.js `wallParts`, model/walls.js `planWalls`), planned on
the host after the ground (so on the finished ground) and emitted with the other builds. `model/terrain.js
ledgeLines` traces each ledge face by marching squares over the ledge field and breaks it where the face eases into
a walkable ramp; each such stretch gets a wall with chance `TERRAIN_WALLS` (0.75). Sections are about 1.6 m, glued
in a row, each standing on the ground. The heightfield cannot be vertical (a face is a slope across one 0.5 m cell),
so each section measures the steep stretch on the finished ground across the line: the blocks (0.3 m deep, courses
of 0.45 m blocks with a cap) stand on the lower ground just in front of it, and a soil-coloured backfill box fills
the slope behind them; the foot is 0.25 m under the lower ground, the top 6 cm over the upper ground. No slope shows
in front or behind. A section is left out where the step is under half a ledge (a pad or street levelled it), where
it would be wider than 1.2 m, and within 0.6 m of a house, shed, fence, car, paving, yard tree, pole, the job
tree's trunk or a street and its blend, and beyond the yards (`YARD_EXTENT + YARD_LOT_MAX`).

When a section breaks (`WALL_BREAK_F` 40 kN, like a fence's rule), parts that start more than 3 cm inside the
ground (the backfill, the footing course) are frozen where they are at once (a 'freeze' event), and only the blocks
above fall. Without that, the blocks buried in the bank were thrown out by the ground and the whole 10-section
wall came apart from one hit; with it, a 600 kg box at 8 m/s broke 3 sections, which slumped forward. Blocks are
concrete, `WALL_DENSITY` 2100 kg/m³.

**My choices (unreviewed):** the default octave sizes; walls only in the yards; 1.6 m sections (a section's top is
level, so on a slope along the wall it steps); the backfill drawn as a strip of soil behind the cap; 40 kN; breaking
a wall gives the fence sticker; walls along streets, pads and building edges are not added (only on ledges).

## D205 — Retaining walls run whole ledges (2026-12-05)

**Owner's ask:** make the retaining walls more contiguous; roll once for each complete ledge instead of by segment.

**What was patchy:** D204 rolled once per stretch of ledge face between two ramps, and within a stretch every 1.6 m
section was fitted on its own. Since the hills went in, a face often eases for a metre or two (a step under half a
ledge, or a climb a little gentler than the strict fit), so walls stopped and started: on seed `oak` 49 walls,
19 of them a single section.

**Now:** `ledgeLines` numbers each whole ledge face (one unbroken contour, `ledge`) and its stretches between ramps
share the number; `planWalls` rolls once per number, so a ledge is walled along all its length on both sides of its
ramps, or bare. Ramps stay open. Inside a stretch, a gap of up to `WALL.BRIDGE` (4) sections between two fitted
sections is fitted again with a looser fit (`WALL.LOOSE`: climbs faster than 0.45, by at least a quarter ledge,
over at most 1.8 m) and filled if every section in it fits and is clear of other things. Gaps for houses, fences,
paving, trees, poles, streets and pads stay. Seed `oak`: 36 walls, 291 sections, 4 single sections; seed `3`:
13 walls, 118 sections; `maple`: 13 walls, 81 sections (before 170 and 117: a few long ledges rolled bare). Within
the yards there are about 12–14 ledges, so the walled length now swings more from seed to seed.

**Join fix found on the way:** the world sent to a joining player was close to WebRTC's 256 kB message limit (wood
about 160 kB, builds up to 100 kB); with the longer walls on `oak` it went over and the guest never loaded.
`net.js` now sends a reliable message over 60 000 characters as ordered parts and joins them on arrival.

**My choices (unreviewed):** the loose fit's numbers and bridging at most 4 sections (6.4 m); the 60 000-character
part size.


## D206 — Driveways sit on level ground, front to back (2026-12-05)

**Owner's ask:** driveways should dictate flat ground beneath them from front to back.

**Was:** a driveway was paving laid on the ground as it was (D138). Since the hillier ground (D204) a driveway could
fall up to 2.4 m along its length, and on some lots a ledge or bank ran straight through it (seed `maple`).

**Now:** each driveway asks the terrain for a rectangular pad (`{x, z, hx, hz, yaw}`, new beside the round pads),
0.6 m wider each side and 0.5 m longer than the slabs so their edges sit on level ground too. Its height is the
street's own height where the driveway meets it (`yStreet`), so it runs dead level from the street to its far end.
The house the driveway belongs to, and that house's patio, take the same height, so a driveway beside a house runs
level up to the house instead of meeting a different pad at a step. The street's blend no longer tilts the end of
a driveway to the street's grade: the only change of height is inside the last half-metre grid cell, at most a few
cm, where the street's along-the-road grade meets the level slabs. Sides blend into the hills over `TERRAIN_BLEND`
like any pad. Measured on seeds `oak`, `maple`, `birch` (18 driveways): within 1 cm along every driveway, was up to
2.4 m. Retaining walls, cars and houses fit as before (walls already left driveways out; wall counts unchanged).

**My choices (unreviewed):** level with the street rather than with the house's natural ground (so houses with a
driveway may now sit up to a metre or two higher or lower than before, cut into or built up from the hill); the house
follows its driveway; dead level rather than a slight fall for drainage.

## D207 — Driveways slope with the ground, which meets them (2026-12-05)

**Owner's ask (correcting D206):** level is boring; what was wanted is consistency. Let a driveway slant, but shape
the ground to meet the slant so the driveway does not clip into the ground.

**Was clipping:** each slab is laid flat, tilted to the ground under its middle. On curved ground its corners went
into the ground or hung over it, and slabs of one driveway tilted different ways.

**Now:** a driveway's pad is a ramp (`ramp`, `y1At` on a rectangular pad, D206's shape kept): one even slope, level
across, from the street's height where the driveway meets it to the house's level ground at its far end. Every slab
lies on the same plane (seeds `oak`, `maple`, `birch`: 18 driveways within 2.5 cm of a plane; grades 0–33 %), and the
sides blend into the hills over `TERRAIN_BLEND`. Houses are back on their own ground (D206 moved them to the
street's height). The view stretches each paver by its tilt so its plan size still covers the ground: on a slope
the joints no longer open into wide grass gaps (any paving on a slope, not only driveways).

**My choices (unreviewed):** the far end at the house pad's height (both placements of a driveway end inside that
pad); no cap on the grade (the steepest seen was 33 %, under the 30° paver limit).

## D208 — Performance pass outside the wood: lighter network, cheaper physics bookkeeping, tiled ground (2026-12-05)

**Owner's ask:** a performance pass on everything but the wood simulation, especially the multiplayer
connection; is compression present, and would it help?

**Measured (seed `oak`, fresh job tree, nobody moving):** nothing was compressed. The welcome was 269 kB of JSON
(segments 161 kB, builds 98 kB), sent in five parts (D205). Aux was 8.9 kB ten times a second, 8.5 kB of it the
wood stress `fs` (487 segments x 4 numbers), which barely moves between packets; a two-tab game received 94 kB/s per
player. An 8.9 kB message on the unreliable channel goes as about eight network packets, and losing any one loses
it all, so 2 % packet loss lost about 15 % of aux. Snapshots were 126 bytes. Rapier 0.21's `World.step` walks all
3 259 colliders and 74 bodies across to JS after every step to map any the step made (0.5 ms of a ~5 ms step). The
ground was one mesh of 320 000 triangles drawn whole every frame.

**Now:**
- Aux wood stress goes as changes (`net/auxpack.js`): a key packet with every segment every `AUX_KEY_EVERY` (10)
  packets, when someone joins and when the set of segments changes; between them only the segments more than
  `NET_STRAIN_STEP` (1e-6 strain) off the key. Measured against the key, not the last packet, so a lost packet
  costs nothing. Idle aux: 405 bytes (one network packet). Two tabs: 94 → 17 kB/s per player; the client's stress
  matched the host's exactly.
- Reliable messages over `NET_ZIP_MIN` (16 384 characters) go deflated (`CompressionStream`), in binary parts;
  sends and receipts keep their order while one is being packed. Welcome 269 → 55 kB (one part); about 10 ms to
  pack, 2 ms to unpack. Small messages go as before.
- The host steps Rapier through `physicsPipeline.step` directly, without the remap (bodies, colliders and joints are
  mapped when made or removed through the World; only soft-body cuts make them inside a step).
- The ground is drawn in 50-cell tiles cut from the whole grid (normals from the whole, so no seams: the rendered
  frame was pixel-identical), so ground off-screen is not drawn: 769 k → 589 k triangles in the default view.

**Not done, worth considering:** the host's sim runs on the main thread (5–7 ms a step, mostly the wood), so the
host's frame rate carries it; `src/sim` is already worker-safe (D41), and moving it into a Web Worker, with the host
drawing from it like a client, would free the frame. Key packets (8.9 kB, once a second) still fragment. Drone
lights (six) are in every lit shader even with no drone out (D174 fixed counts).

**My choices (unreviewed):** the three tunables' values; deflate only above 16 kB (small events stay plain strings).
Clients need `DecompressionStream` (Safari 16.4+); a host without `CompressionStream` sends plain strings.

## D209 — Divots: wood landing hard digs a hole as deep as its energy allows (2026-12-05)

**Owner ask:** buried water and gas lines that wood can break by sinking into the ground (design proposal, project
doc "Buried water and gas lines"); the owner asked for the hole rule ("divots") to get its own pass first, before
any pipes.

**Rule (sim/divots.js):** the ground stays a hard surface; what a blow would have dug is worked out when it lands.
Energy is the one `sim/pavers.js` already uses for cracking paving: E = ½ m_eff v_n², v_n the closing speed at the
contact before the step, m_eff the mass the body presents there. It is spent pushing the area that strikes into
soil resisting `SOIL_Q` (1 MPa) per m²: each segment touching strikes with its end face (π r² sin φ, φ its angle to
the ground) and a strip 2r wide along it, as long as the part of it within the depth reached (plus `SOIL_GIVE`,
2 cm) at its angle, up to its whole length. A segment further from the ground than the nearest joins once the
hole is that deep. Depth d solves E = Q ∫₀ᵈ A(x) dx (stepped in 2 mm). Paving resists `SOIL_Q_PAVED` (5×) or
`SOIL_Q_ASPHALT` (8×) more and is not dug (it cracks by its own rule). On bare ground a hole at least `DIVOT_MIN`
(3 cm) deep is a `divot` event, one per segment that struck: as wide as the wood and as long as the strip, plus
`DIVOT_SPREAD` (0.5) of its depth all round. A deeper hole where one already is replaces it. The world keeps
`DIVOT_KEEP` (300); a new tree clears them.

**What it gives:** a 2 m log end first sinks ρ L v² / 2Q whatever its thickness: 3.5 cm landing at 6 m/s
(a 1.8 m drop), 19 cm at 14 m/s (a 10 m drop). Landing flat, the same log digs under 3 cm and leaves no divot.

**Why `SOIL_GIVE`:** with perfectly rigid soil a log lying 0.2° off level strikes with one end first and needs a
centimetre of hole before its whole length is in; real ground gives that much without being dug.

**Drawn (view/divots.js):** one mesh of torn-soil patches lying on the ground, darker inside the deeper the hole.

**Found on the way:** `contactPair`'s manifold points are in each collider's own frame; `sim/pavers.js` adds the
ground's translation to them, which is only right for the heightfield at the origin. Divots use the solver's
world-space contact points, and drop the odd one the solver lists far from the wood (seen 1.9 m off a 2 m log
standing on its end). Pavers left as they are.

**My choices (unreviewed):** SOIL_Q 1 MPa, SOIL_GIVE 2 cm, DIVOT_MIN 3 cm, the spread and colours; only wood digs
(players, the chipper, the loader and cars do not yet); paving gets no divot; no dent in the ground itself.

## D210 — A fire hose's jet on a live power line shocks whoever holds the hose (2026-12-05)

**Owner's ask:** if the player sprays a power line, shock the player.

**Now:** water conducts. Every tick a hose sprays, each step of the jet's arc (up to the first thing it meets) is
checked against the power lines (`lines.liveOn`): if it comes within `HOSE_JET_R` (3 cm, stream radius) plus the
line's radius of a live line, the player holding the hose gets the existing shock (`players.shock`: hurt and thrown
back, DOWN if already hurt, the white 'zap' flash at the point on the wire, a toast "... sprayed a power line and was
shocked"). The same `SHOCK_AGAIN` cooldown as touching a line, shared with it. The jet goes on past the wire (it is
3 cm thick). The neutral never shocks; downed lines still do (D122). Fountains shock nobody (no one holds them).
Host only; clients see it through the zap event, the toast and the player's injury, as with any shock.

**My choices (unreviewed):** any distance counts (a 20 m/s jet reaches about 40 m), no fall-off with distance or
voltage; the stream radius 3 cm; the player is thrown away from the point on the wire, as with a touch; the jet is not
stopped by the wire. FM-74 HOW 4 (a phase across the jet: one shock) and HOW 5 (the neutral: none).

## D211 — Sidewalks on half the street sides; hydrants never stand on paving (2026-12-05)

**Owner's ask:** a fire hydrant stood in a driveway. Add concrete sidewalks along the streets, each side of a street
with a 50 % chance, making sure driveways still reach the road; sidewalks count toward "Sorry, Ground!".

**Hydrants:** they were placed against colliders only, and driveways are paving on the ground, so nothing stopped
one. Now a hydrant spot is also turned down if any paving but the street's asphalt is within `HYD_PAVE` (0.45 m) of
its foot (driveway, path, porch, sidewalk); it moves along the street as before (now up to 6 m either way). Seed
`a10` reproduced it on main (hydrant at x 7 in a driveway); with this it stands at x 5.5, beside it.

**Sidewalks:** each side of a street is the row of lots facing it, and gets a coin toss (`YARD_WALK` 0.5) from its own
random stream (the job tree's row first), so nothing else in the plan moved. A side with a sidewalk has, from the
asphalt out: a grass verge `WALK_VERGE` (1 m), then a sidewalk `WALK_WIDTH` (1.5 m) of concrete slabs (`mat 'walk'`,
about `WALK_CELL` 1.5 m long), the whole length of the street. The terrain levels the verge and sidewalk across at the
street's height (`streets[].l0/l1`), and the street's blend into the hills starts past them, so a sidewalk follows the
street's grade along it and is never cross-sloped. A lot on that side keeps everything behind the sidewalk (house,
trees, sheds, fences, the job tree's trunk and paving); the front fence runs along the back of the sidewalk.

**Driveways still reach the road:** a driveway's slabs stop at the back of the sidewalk, the sidewalk runs on through
(as on a real street), and a second piece of driveway slab crosses the verge to the asphalt. Its ramp starts at the
street's height at the back of the sidewalk. Paths from the door end at the sidewalk.

**Street furniture:** utility poles (and their streetlights) stand in the verge when their side has a sidewalk
(otherwise just inside the asphalt, as before), moved along up to 3 m off any driveway. Hydrants were already on the
verge side (0.5 m out), and stay there.

**Sorry, Ground!:** a sidewalk slab cracks like any paving (`WALK_CRACK_E` 2000 J), is rubble at `WALK_GRAVEL` 40, and
costs `WALK_COST` $250 the first time; that cost counts toward the sticker like pavers, driveways and street.

**My choices (unreviewed):** the verge and its width, the widths, slab size, crack energy and cost; flush with the
street (no raised kerb: the ground is a 0.5 m heightfield); a street side with no row of lots never gets one.

## D212 — Mailboxes: a square wooden post, a box that smashes and scatters its mail (2026-12-06)

**Owner's ask:** mailboxes, about as easy to smash as fences. They don't open, but scatter mail debris when smashed.
The post is a wooden square and can be chainsawed, the box black with a red flag, silver street numbers run down the
side of the post. $1000 when smashed. (Coordinator: one per house near where the driveway meets the street, clear of
driveways; consider a "Sorry, Mailbox!" sticker; general rules, not special cases.)

**Built:** the post is a stand of kind 2 (wood, dormant until sawn, climbed or grabbed); the box is a one-module
build on its arm. DESIGN 6.6 has the details.

**Square wood without a second wood model.** The wood model is round fibres in growth rings everywhere (saw,
collision, bending, bark). A square post keeps them: it is round wood of the same cross-section, drawn as the square
of the same area. The concentric map from disc to square keeps area, so each fibre's cell on a cut face is its own
share of the square, and the skin follows the square. The colliders stay round (the faces are up to 1 cm inside or
outside them on a 9 cm post). Any segment can be square (`seg.sq`); only mailbox posts are, so far.

**What holds the box up.** A general rule for things that sit on wood: they stay put while the wood under them is
dormant or standing, and come loose (one body, a `loosen` event) once a slab just under them finds no standing wood.
At first the box only came loose when the wood under it was gone; a post sawn through then stood on its stump
(round, balanced, its arm alone not heavy enough to tip it) with the box floating on it. On loose wood the box is
loose too, so its weight tips the post over, as in life.

**Scatter.** D60 has smashed structures slump, not scatter. The owner asked for the mail to scatter, so a smashed
mailbox's parts get a burst: mail at MAIL_SCATTER (1.5) of the speed it was hit at, away from the hit and up a
little, the box's sheets at half that (at first only the mail was thrown, and the box's own walls, loose round it,
kept it in). Paper gets air drag MAIL_DRAG (3 /s) so it flutters down, and is drawn 6 mm thick (3 mm letters were
pressed through the ground by a log).

**My choices (unreviewed):** the "Sorry, Mailbox!" ghost sticker and its art; one mailbox per house (YARD_MAIL 1);
placed beside the driveway on the side picked first (else the path, else the door); post sizes (4x4, 1.2 m, set 0.3 m
deep), arm 0.46 m, brace, box 48 x 17 cm; flag always up; numbers 3x5 dot digits 7.5 cm tall on both side faces,
counting up along the street, even on one side, odd on the other, a hundred per street; MAIL_BREAK_F 10 kN (as a
fence), MAIL_DENSITY 900 (a 3 kg box); MAIL_COST once per mailbox, box or post; a dormant post is not broken by
wood falling on it (only the box is), like every dormant stand; cut-face growth rings drawn round the pith, as sawn
lumber shows them.


## D213 — Helmets hold 30 stickers; Sorry, Not Sorry! and Honest Mistake (2026-12-06)

**Owner's ask:** after 30 stickers, sticking another peels off the oldest. Two new stickers: "Sorry, Not Sorry!"
(an A+) for a 100% with no Sorry stickers this job, and "Honest Mistake" (a plain ghost with an evil smile) for
earning every Sorry this job.

**Now:** `STICKER_MAX` is 30 (was 40, already oldest-first in `StickerBook.stick`); a saved helmet over 30 is
trimmed oldest-first on load, and `cleanStickers` keeps the newest 30 (it used to keep the first, the oldest).
`SORRY` in model/stickers.js lists the Sorry kinds (every "Sorry, X!" ghost and Sorry! for someone else's lanyard);
view/stickers.js logs a console error if a sticker whose name starts "Sorry" is missing from it, so a new Sorry
cannot be forgotten. sim/awards.js: Sorry, Not Sorry! goes with the 100% to those of its earners who have no Sorry
this job (it stays if one comes later, like the gold 100%). Honest Mistake goes to a player who has, this job,
every Sorry kind the map allows (`sorryHere`).

**My choices (unreviewed):** "every Sorry" means every one this job's map makes possible: house, shed, fence
(fences and retaining walls), car, mailbox (D212), hydrant, power line, neighbour's tree only if there is one; chipper whenever a
chipper is out; Sorry! (someone else's lanyard) only while another player is in the game; drone and ground always
count; a Sorry kind not named in `sorryHere` counts as possible. Both stickers are per player, judged on that
player's own Sorries. The art: a test paper with a circled red A+ and a gold star on blue; a sheet ghost with arms
up, slanted brows and a fanged grin on the ghosts' navy.
## D214 — The default world seed is Wiktionary's Word of the Day (2026-12-06)

Owner: use Wiktionary's Word of the Day for seeds, preloaded into the repo (366 of them) rather than fetched on
every load, and pick by the current date.
- *The list.* `src/model/wotd.js`, one word per month-day ('MM-DD'), Feb 29 included. Wiktionary is blocked from
  the cloud machine, so the owner pasted 2025's 365 Words of the Day (`tools/wotd-2025.txt`, from
  Category:Word_of_the_day_archive/2025) and asked for them shuffled: `node tools/bake-wotd.mjs` lays them over the
  days in a fixed shuffle, so a word is not on its real day. Feb 29 is "leapling" (owner: "use your imagination for
  the 366th"). `tools/fetch-wotd.mjs [year]` is kept for words on their real days; it reads the day pages through the
  MediaWiki API and needs en.wiktionary.org (checked against a mocked API only). The game makes no network call.
- *Filter.* D82's rude-word filter matches its stems anywhere, which is fine for made-up words but rejects about
  half of real ones ("title", "world", "therapist", "anchor": 20 of 39 sample words). Dictionary words go through
  `isCleanWord` instead: a word fails only if one of its words, normalised the same way, *is* a listed stem
  ("cock", "tit"). All 365 of 2025's words pass; the bake script leaves out any that fail, the fetch script takes that day's word from an
  earlier year.
- *Credit.* Wiktionary's text is CC BY-SA 4.0: the credit is in `wotd.js`, the README and the lobby seed box's
  tooltip.
- **My choices (unreviewed):** the date is the player's *local* date (the owner's later shuffle makes the real day moot) (the host's, since the host's seed is the
  world's); words are shown lower case like every seed; New picks another day's Word of the Day at random instead
  of a made-up word (made-up words remain the fallback when the list lacks a day); the seed box takes 48 characters
  (some entries are phrases); random made-up seeds keep D82's filter as it was.


## D215 — The loader has no roll cage; it never tips past 90° and its ballast rights it (2026-12-06)

Owner: "Remove the roll cage entirely and hard code that the loader cannot tip more than 90 degrees in any direction,
and ensure its center of gravity is low enough that it always returns to its wheels." (Replaces D160's dome and
D165's drone bars. The single-arch rework, PR #156, was closed unmerged.)

- *No cage*: no collider, no drawing, no drone special case (`isCage`, `frameHit` gone from sim/loader.js).
- *Ballast* (`LOADER.BALLAST`): 75% of `LOADER_MASS` is added as mass with no collider at (-0.33, -0.62, 0) in the
  loader's frame (`setAdditionalMassProperties`), the colliders keep their old shares of the other 25%. Its centre of
  mass is then about 0.47 m below its origin: below the wheels' centres (-0.3) and the platform's underside (-0.37).
  The wheels are balls, so whatever it rests on, wheel or platform corner, is above the weight at any tilt up to
  90°, and it rolls back.
- *Hard limit* (`Loader.limitTilt`, each tick after physics): if its up axis points below the horizon it is turned
  back to 90° about its centre of mass, and its spin onward about that axis is removed.
- FM-57 (random drops) and FM-58 (flung spinning; replaces the drone-through-the-cage test) judge: never past 90°,
  back on its wheels within 15°, at rest.

**My calls (unreviewed):** the 75% share and the ballast's place; the limit is a turn back (no bounce); tested on
flat ground only (on a steep slope or against a wall it can still rest tipped under 90°); driving with the lower
centre of mass is untried by a human.

## D216 — Retaining walls on 25 % of ledges (2026-12-06)

Owner's ask: reduce the retaining wall frequency from 75 % to 25 %. `TERRAIN_WALLS` default 0.75 → 0.25 (still one roll per whole ledge, D205). Tab menu → Ground still sets it.

## D217 — A hydrant fountain draws in what touches it and holds it in the middle (2026-12-06)

**Owner's ask:** it was too hard to ride the fountain. Give fountains a sucking force that brings in objects touching
the jet, unless they are near the top.

**Found:** the jet pushed what it met as if it stood still, so a person-sized body (85 kg) met low down, where the
water is fastest, got about 44 m/s² of lift and was thrown 29 m up, far past the top, and came down beside the
fountain. A rider could never settle, centred or not.

**Now:** two general rules, both in `sim/water.js`.
1. The push of any jet (hose or fountain) goes with the water's speed past what it meets (its speed less the body's
   along the water), not the water's own speed. Something riding up with the water takes less of it, so a rider
   settles where the push holds its weight: an 85 kg body about 0.45 m under the top of a 10 m fountain, a chipper
   lower. That slowed the chipper's rise, so `FOUNTAIN_PUSH` went from 4.47 to 4.8 to keep the owner's "chipper
   rises 10 ft in 4 s" (2.98 m measured; still very sensitive: 4.95 gives 3.47 m, 5.2 gives 4.2 m).
2. A fountain draws in anything dynamic touching a column `FOUNTAIN_PULL_R` (0.6 m) round its axis, from the
   standpipe up to where the water reaches now: a sideways acceleration `FOUNTAIN_PULL` (6 /s² per m off the axis)
   toward the axis, less `FOUNTAIN_PULL_DAMP` (4 /s) times its sideways speed (the water slowing sideways sliding, so
   it settles instead of swinging), the same for any mass, like a ball held in a jet of air. It is scaled by how far
   open the valve is, so it weakens as the water company closes it. Over the top `FOUNTAIN_FREE` (8 %) of the
   current height it fades out linearly, so what gets up there is let go. How high a thing is: where the jet meets
   it if the jet meets it, else a person's feet, else its centre of mass. Wood gets it through `sim.applyForce`,
   people and other bodies as an impulse. Applied after the query (Rapier refuses pushes inside its own callback).

FM-74 HOW 6: a person-sized ball let go 0.5 m off the axis at 2 m is drawn in and rides at about 9.5 m, within
1 cm of the axis. HOW 7: half way up the pull draws a ball in (0.38 m/s after 0.3 s); at the top it does nothing.

**My choices (unreviewed):** all four numbers; pull as an acceleration (mass-independent) rather than a force from
the water's flow; the free band as a share of the height (8 %, 0.8 m on a full fountain), which leaves a person
riding just under it fully held while anything much lighter rides up into it and drifts off; no vertical part to the
pull.


## D218 — Divots are all or nothing; buried water and gas lines, the metal detector and yard flags (2026-12-06)

**Owner's ask:** "No need to break the bank over this. We'll call divots an all-or-nothing past a certain force per
area. Make the divot a dulled teardrop shape pointing in the direction of the strike. Spawn 5 dirt particles that
freeze like debris, and break any utilities beneath it. Take the dirt color from the uprooted stump model, and don't
shade it dynamically with impact. You're clear to implement the whole utility feature now." Earlier (2026-12-05):
burns harm like a shock (knockback and one damage point); the design proposal for the lines, detector and flags.

**Divots (`sim/divots.js`).** The depth rule of D209 is gone (`SOIL_Q*`, `DIVOT_MIN`, `DIVOT_SPREAD`). A blow's force
is the momentum it brings, effective mass x closing speed, over `DIVOT_T` (0.02 s); the area that strikes is as in
D209 (end face plus a strip within `SOIL_GIVE`). Force over area at `DIVOT_P` (500 kPa) or more on bare ground: a
divot; under it, or on paving, nothing. With the defaults a log dropped end first from about 1.3 m or more digs one
(588 kPa at 6 m/s); a log landing flat does not even at 14 m/s (100–220 kPa). The divot is a dulled teardrop: a head
of radius r + `DIVOT_PAD` where it struck, narrowing to a blunt tip (0.35 of the head) the way the contact was
moving across the ground, else along the wood away from the end that struck; its length is the strip that struck
plus the head. One flat colour, the uprooted stump's dirt (0x5a3d26), lit like the ground. `DIVOT_CLODS` (5) dirt
clods fly up and on the way of the strike and freeze like drone debris (world.droneBits k 'dirt'); they go when
their divot is the oldest past `DIVOT_KEEP`.

**Lines (`model/pipes.js`, `sim/pipes.js`).** Laid out once the hydrants are up, one 'pipes' event: a water main 2 m
in from each street's hydrant side and a gas main 2 m in from its pole side, in 15 m lengths; a lateral from the
water main to each hydrant; per house a water service from the main to a meter lid 1 m inside the lot, then to the
front wall, and a gas service from the gas main to a gas meter on the front wall 0.6 m from a corner. Depths
`PIPE_DEPTH_*` ± `PIPE_DEPTH_VAR`. Anything that digs breaks every unbroken line within its reach, whatever its
depth (owner: "break any utilities beneath it"): a divot (its head-to-tip stroke, head radius either side) and a
stump ripped out by the loader (its dirt patch). A broken line is charged `PIPE_COST_*` and gives the culprit a
Sorry sticker (Sorry, Water Line! / Sorry, Gas Line!).
- Water: a fountain out of the ground where it broke, the hydrant fountain's code with its own height and flow
  (`LEAK_H/Q_SERVICE` 4 m, 3 L/s; `LEAK_H/Q_MAIN` 15 m, 120 L/s), the water company's shut-off, pull and push; billed
  at `FOUNTAIN_PRICE_S` scaled by flow.
- Gas: a flame, `GAS_H_SERVICE` 3 m / `GAS_H_MAIN` 10 m high, 0.35 / 0.9 m across, until the gas company closes the
  valve after `GAS_T` over `GAS_SHUT`; `GAS_PRICE_S_*` per second. A player whose body overlaps the flame is burnt:
  `players.burn`, the shock's path (thrown back `BURN_KNOCK`, up `BURN_LIFT`, one injury step) without the zap,
  again no sooner than `BURN_AGAIN`. No fire spread, nothing else burns.

**Detector and flags.** The detector lives in a case under the passenger (+z) side of the log truck's bed, opposite
the hose drawer (a collider). {interact} on the case takes it (hands must be empty) or puts it back. Holding it, its
coil sweeps 1 m ahead of you; the prompt shows a 10-dot bar, `exp(-(d/DETECT_R)²) x (1 - depth/DETECT_DEPTH)` of the
strongest line, and WATER or GAS once it reads half or more; {interact} plants a flag there: blue water, yellow gas,
white when the signal is weak. `FLAG_COUNT` (30) flags; {interact} on a flag picks it up. The coil glows with the
signal for everyone. "Called Before You Dug": everyone at the 100% gets it when no line broke this job and every
line within one tree height of the tree has a flag within `FLAG_EVERY`/2 of every point `FLAG_EVERY` (3 m) along it.

**My choices (unreviewed):** every number above; divot force from momentum over a fixed stop time; any depth breaks
(a 1.5 m main under a 30 cm divot); the teardrop's proportions; telling water from gas by the reading (a real
detector can't); the flag rule for the sticker; the gas meter and lid art; the flame hurting only players, not wood,
G.O.E.s or drones; no sound (the game has none yet).

## D219 — Utilities round 2: shorter Sorry names, meters on side walls, angled services, flag sticker (2026-12-06)

**Owner's asks:** "Sorry, Water!" and "Sorry, Gas!"; gas meters can't face the street; underground lines leave at a
random bounded angle and aren't always straight; Called Before You Dug once 3 water and 3 gas flags are planted, each
at least 0.5 m from others like them.

**Now:** gas meters sit on a house side wall 0.6 m back from the front corner, facing sideways; the gas service runs
from the main to a point off that corner in front of the house, then round to the meter. Every service leaves its
main up to `SERVICE_ANGLE` (30°) off square, either way, and each leg bends once, at 30–70 % of the way, up to
`SERVICE_JOG` (1.5 m) off the straight line (never more than the angle allows). The sticker goes to everyone here as
soon as `DUG_FLAGS` (3) blue and 3 yellow flags each stand `DUG_APART` (0.5 m) from every other counted flag of their
colour (white flags never count); no 100 % or no-break condition any more (`FLAG_EVERY` removed). Flag colour is set
by the detector's reading when planted, and flags can only be planted while holding the detector (unchanged).

**My choices (unreviewed):** 30°, 1.5 m, one bend per leg, the water service still enters the front wall, the meter
0.6 m back, the sticker to everyone present rather than to who planted.

## D220 — Called Before You Dug is per player (2026-12-06)

**Owner's ask:** "Called before you dug should be per player and not everyone present." Each flag now records who
planted it (`by` on the 'flag' event and in world.pipes.flags); a player gets the sticker once the flags they
planted themselves hold `DUG_FLAGS` blue and `DUG_FLAGS` yellow, each `DUG_APART` from their others of its colour.
Flags someone else planted never count toward yours. Unreviewed: a flag you pick up that someone else planted is gone
from their count.

## D221 — The host's simulation in its own thread, with a load readout (2026-12-08)

**Owner's ask:** build the plan "host simulation on a background thread" (claude.ai/artifact/So3rCMhBRo3uHhEEuMyUAj);
earlier: keep a way to see how hard the program is working, since frame rate was that gauge.

**Now:**
- `sim/load.js`: every second the host reports sim speed (simulated s per real s) and step cost (mean ms, its share
  of `TICK`, worst), split into wood (`structure.step`, `reshapeCut`, `syncColliders`, `measureOthers`), Rapier and
  the rest (`sim.cost`, timed in `sim.step`). The host's status line always shows `sim 1.00x, 5.7 ms a step (34%)`;
  `NET_STATS` adds the split. Joined players get it in the ping answer (`po.sl`) and the network box shows it.
- `SIM_WORKER` (on; Tab menu, takes effect at the next game): `sim/worker.js` runs `Sim` in a Web Worker and steps on
  its own clock (up to 4 steps to catch up, as the page loop did). After each batch it posts the events, a full
  transform snapshot, aux, the network snapshots and aux due on their usual ticks, and the load report. The page
  (`src/simhost.js`, `WorkerSim`) keeps its own world from those events and draws like a joined player: `Interp`
  at `HOST_INTERP_DELAY` (30 ms) behind the newest step, flex from `aux.fs`, power lines from `aux.ln`, and the
  climb prediction (D103) for the host's own climber. It forwards events, snapshots and aux to joined players.
- Commands (add, remove, look, input, chat, toast, regrow, skip) are messages; before each, CFG values changed on the
  page since the last are sent, so live tuning reaches the worker. A joiner's welcome is the worker's world, posted
  after every earlier event. Continue as host (D104) builds the worker from the page's world and the last poses,
  aux and power-line points. `arb.simEval('sim.tick')` runs an expression of `sim, world, CFG` in the worker.
- `SIM_WORKER` off is the old path, unchanged.

**Measured (headless, software drawing at about 4 fps, seed `oak`):** sim on the page 0.28x speed (the world ran
in slow motion with the drawing); in the worker 1.00x at the same fps. Two tabs over a local PeerServer: the
worker's world, the host page's and the joined player's agree after joining and after a regrow; a Tab-menu change
reached the worker; walking moved the host's player in both copies; a joined player took over as host in worker
mode. Smoke as main.

**Not checked:** a hidden host tab (the worker should keep stepping and the page keeps forwarding, but browsers
throttle hidden pages differently); real hardware; how 30 ms of drawing delay feels for the host's own walking.

**My choices (unreviewed):** worker on by default; `HOST_INTERP_DELAY` 30 ms; the readout always on for the host;
the host sends its input every frame (not at `INPUT_HZ`).

## D222 — Carry a tether's end anywhere and tie it down (2026-12-10)

**Owner's ask:** let the player pick up the dropped end of a tether rope and carry it around with no distance cap
(the rope arches from the tree, never drags along the ground, and coils around obstacles), and tie it down to the
loader claw or other trees, including power poles and mailboxes. Tied to a tree, a grabbable tail on a friction
device to increase the tension.

**Now:**
- `tether.e` in the model says where the end is when it does not hang: `{h}` carried, `{seg, p}` tied off through a
  friction device on that wood's bark, `{claw: 1}` on the loader's claw; `L` is then the rope's length knot to
  anchor. One `tether` event (`set`) changes it.
- While the end is out the rope is the rigging line's taut string (`model/ropepath.js`) from knot to end, over every
  segment the rigging rope goes round plus the dormant yard trees' trunks (`model/water.js standObstacles`). Host and
  view route it each on their own (nothing more sent); the view hangs it in a shallow arc (`TETHER_SAG`), never under
  the ground (2 cm over it).
- Tied, it is a spring with the rigging line's numbers (`ROPE_EA`, `ROPE_KCAP`, `ROPE_DAMP`, `ROPE_BREAK`), pulling
  every point of its path toward its neighbours: the knot's wood toward the anchor, contacts on the wood in between,
  and the anchor (a load on standing wood, an impulse on the loader's body) back. aux `wa.t` carries tension, slack
  and who holds the tail.
- The tail: `{interact}` at the device; mode rope with `p.tet`. `{raise}` hauls at `TETHER_HAUL_V`, taking in no more
  per tick than gets the spring to `TETHER_HAUL_MAX`; `{throttle}` eases; `{rig}` unties into the hand; `{interact}`
  ties off and sends `L`.

**My choices (unreviewed):** `{interact}` throughout (the rigging tail is `{rig}`); `TETHER_HAUL_MAX` 1500 N (three
times a person's `HAUL_MAX`, for a device's purchase); `TETHER_SLACK` 0.1 m; `TETHER_HAUL_V` 0.5 m/s; `TETHER_SAG`
4 %; the end only comes off a tether with no bags on it; any standing wood is a target, the job tree's own included;
the claw is tied from `TETHER_CLAW_R` 0.5 m round the jaws (it has no colliders); untie from a device only from its
tail ({rig}); houses, fences, vehicles are not obstacles for the rope (it passes through them); the carried end
drops back to hanging when its carrier leaves, goes down or the anchor goes; a person holding the tail can walk off
as far as they like.

**Found:** the loader driving off pulls about 20 kN (its drive force), enough to tear a 20 cm limb off and to come
within 0.1 kN of snapping the rope.

## D223 — Tether ropes go round buildings and hydrants, tie to hydrants, and over-tension breaks or uproots (2026-12-10)

**Owner's ask (follow-up to D222):** the rope should wrap round houses, fences and sheds, so that over-tensioning
damages them at their own impact tolerance; tethers tie to fire hydrants too; tensioning on a hydrant, a mailbox or a
tree uproots it once the force matches its tolerance.

**Now:**
- `model/ropepath.js` takes box obstacles (`{box: {c, q, h}}`): closest point and outward normal on the box (the
  nearest face's from inside), the deepest point of a run in it by golden section (its signed distance is convex),
  and contacts slide in steps as big as the box. A taut string round a box's corner is the shortest path, as for wood.
- A tether goes round (`model/water.js tetherObstacles`) every intact module of the builds still in place (houses,
  sheds, fences, retaining walls, cars, mailbox boxes, as their collision boxes) and the standing hydrants, besides
  the wood and the dormant trunks. The rigging line is unchanged.
- Where it presses, every point's pull (as in D222) is added up per module and per hydrant as a vector, once a
  tick, and goes in with the contact forces that break them (`builds.ropeHit`; the hydrants' own hits): a module
  breaks at `FENCE_BREAK_F`, `SHED_BREAK_F`, `HOUSE_BREAK_F`..., a hydrant at `HYDRANT_BREAK_F`. A rope pressing on
  a dormant trunk wakes it (it is wood from then on).
- `e: {hyd}`: {interact} on a hydrant ties the carried end round its barrel (no friction device); {interact} on the
  knot unties it. The rope leaves the barrel on the knot's side.
- Rooted wood the rope pulls on (anchor or wrapped) comes out of the ground, roots and dirt patch as the loader's
  stump rip-out (`loader.uproot`): a mailbox post when the rope's force on it reaches `MAIL_BREAK_F` (the box's
  impact tolerance); a tree when the rope's turning moment about its base (horizontal axes) reaches `TREE_UPROOT_K`
  (140 N m) per kg of its wood, the root-plate hold trees winched over in studies show (about 100–200 N m/kg). Poles
  are not uprooted (their wood and lines take it).

**What can break what, at the defaults:** a person hauls 1.5 kN; the loader pulls about 20 kN; the rope snaps at
`ROPE_BREAK` 25 kN. Over a sharp corner the rope presses up to twice its tension. So fences and mailboxes (10 kN),
cars (20 kN) and sheds (25 kN) go with the loader; a house room (40 kN) only over a sharp corner near the rope's
limit; a hydrant (80 kN) never: lower `HYDRANT_BREAK_F` or raise `ROPE_BREAK` in the Tab menu for that. Trees: a
small tree (12 cm, 4 m) holds against a person and comes out with a few kN more; a 30 cm yard tree needs the loader.

**My choices (unreviewed):** the tree rule (turning moment per kg) since trees have no impact tolerance; loose
debris and loose groups are not obstacles; the rope's force on a build's module does not move it until it breaks;
no sticker or blame for what a rope breaks (it is charged as any damage).

## D224 — A hydrant pulled hard springs a leak, and pops if the pull is held (2026-12-10)

**Owner's ask (answering D223's note that the rope snaps at 25 kN before a hydrant breaks at 80 kN):** "Have the
hydrant spring a leak if it gets to 20 kN, and it pops if that force is sustained for 20 seconds."

**Now:** a hydrant pushed with `HYDRANT_LEAK_F` (20 kN) in a tick, by a tether rope's pull or by anything that hits
it (the same per-tick force that `HYDRANT_BREAK_F` judges), springs a leak: the 'hydrant' event's `lk`, the heading
of a crack on the side away from the push (a pulled post's tension side; random for a hit, which gives no
direction). From then on a thin jet sprays out of the crack low on the barrel (`HYDRANT_LEAK_FLOW` 3 L/s, billed as
hydrant water at `WATER_PRICE_GAL`) until the hydrant breaks. Held at `HYDRANT_LEAK_F` for `HYDRANT_LEAK_T` (20 s)
it pops: it breaks off exactly as at `HYDRANT_BREAK_F` (top thrown up, fountain, cost). Dips under the force of up to
0.25 s (`LEAK_GAP` in sim/water.js) do not restart the count, since a hauled rope's tension wavers; a longer one does.
`HYDRANT_BREAK_F` 80 kN still breaks it at once. Test: FM-78 WAY 3.

**My choices (unreviewed):** a hit counts toward the leak as a pull does; the leak never stops by itself (no water
company visit) and pushes nothing; the leak's flow, its look, the crack's place, the 0.25 s grace; no toast when the
count restarts.

## D225 — A tether's end handed to a G.O.E.: he pulls it straight away from the trunk (2026-12-11)

**Owner's ask:** "If I pass the rope to GOE, have him pull it straight away from the trunk."

**Now:** with a tether's end in hand, {interact} on a G.O.E. who is up and about (anyone's) hands it to him
(`Goes.aimRope`; he refuses, saying why, while helping someone, carrying, on the rigging tail, shaken or with nobody
to work for). The end's `e` is `{h: his id, g: 1}`. The line he pulls on runs level from the trunk (the bottom of
the rooted wood the knot is on; for wood already off, the nearest rooted wood's) out through the knot; a knot on the
trunk itself uses the line out through where he stands. With the rope running free through his hands he first walks
onto that line, at least `GOE_TOW_IN` (2 m) past the knot (farther if he is already farther out); there he grips it
(`water.grip`: the rope's length from then on is what it is now) and walks on out along the line, facing out, until
`GOE_TOW_D` (30 m) from the trunk, where he stands. Gripped, the rope is the tied tether's spring (D222) with his
hand as its end: its pull goes on his body, and his legs hold against it with `LEG_FORCE` as anyone's do, so he
pulls about 1 kN and stops where the rope holds him. What the rope wraps or presses on takes it as in D223.
{interact} on the end in his hand takes it back. He lets go (the end hangs again) when switched off, down, his
owner gone, or to help someone down.

**My choices (unreviewed):** the trunk line through the knot (not through where he stands) when they differ; the
2 m and 30 m; he pulls only with his walking force (no harder hauling); he walks forward facing out, not backward;
the end needs no bags off it to hand over.

