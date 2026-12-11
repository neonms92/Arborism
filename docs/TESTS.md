# Fibre mechanics test manifest

**Status: implemented** (`src/test/`, the Testing button on the main menu).
Every test below runs; section 8 lists where the implementation had to pin
down something this manifest left open. Tolerances marked *(proposed)* are
still first guesses, to be tuned against the first real runs.

Scope: the fibre model of `docs/DESIGN.md` section 3: the stiff regime
(`fibres.analyse`, `model/flex.js`), the live regime (`structure.liveStep`),
cuts (`cut` / `divide` / `split` events) and the tree generator
(`model/treegen.js`). Players, rope and networking are out of scope here.

---

## 1. How to read a test

Every test has the same parts.

| Part | Meaning |
|---|---|
| **ID** | `FM-nn`. Stable forever; results are tracked by it. A test whose meaning changes gets a new ID. |
| **Scenario** | What is built and what is done to it. Built from events only (`tree`, `cut`, ...), never by poking the model, so a run can be replayed from its event log. |
| **Parameters** | Every value the test varies. `CFG.*` keys use config.js units (SI). Scenario values (lean, notch angle...) are local to the test. |
| **Must-pass range** | The envelope where every sample must pass. A failure here is a regression. |
| **Explore range** | Wider envelope that is run and recorded but not judged. Its job is to map where the model stops behaving, so the must-pass range and the Tab-menu slider limits can be set from data. |
| **Measured** | Numbers the runner records for every run, pass or fail. |
| **Pass if** | Automatic criteria on those numbers. All must hold. |
| **Time** | Simulated seconds: the run stops at the time limit or when the pass/fail outcome is settled. |
| **View** | What the graphical view of a single run should frame and highlight. |

Defaults for every parameter not listed in a test are the values in
`src/config.js` at the commit under test. The run records a copy of the full
`CFG` it used, so a result can always be reproduced.

### 1.1 Sampling a range

A range is `lo – hi` (continuous) or a list `{a, b, c}` (discrete).

- **Must-pass:** the runner runs every corner of the box (all lo/hi
  combinations, capped at 64 by taking a random subset of corners), the centre,
  and 16 further points from a Latin hypercube. Every one must pass. Seeds:
  the first 3 seeds listed in the test unless it says otherwise.
- **Explore:** a Latin hypercube of N points (N given per test, default 200),
  one seed each, no verdict. Results feed the boundary report (section 6).
- A **sweep** marked `axis` runs one parameter at a time from its default to
  each end of the explore range, others at default, bisecting to locate the
  first failure to within 5 % of the range.

### 1.2 Invariants checked in every run

These are checked every tick in every test. Any breach fails the run
immediately, whatever the test, and the breach is recorded with its tick.

| ID | Check |
|---|---|
| INV-1 | No `NaN` or `Infinity` in any body transform, velocity, strain plane (`f.e0..e2`) or live fibre force. |
| INV-2 | No uncaught exception in the sim. |
| INV-3 | No dynamic piece moves faster than free fall from where it started, plus a margin: `|v| ≤ sqrt(2·g·h₀) + 2 m/s`, where `h₀` is the height of its centre of mass when it became a piece, plus the height its speed then is worth (`v²/2g`) if it split off moving wood (D194). Catches pieces launched by the live solver (DECISIONS D19). |
| INV-4 | No piece's centre of mass below `−0.5 m` (sunk through the ground). |
| INV-5 | No rooted (fixed) piece has moved (its transform is the identity). |
| INV-6 | Every intact stiff bundle is in equilibrium: the fibre forces from its strain plane give back the axial force and the two moments it was solved for, to 1 % (or 1 N / 1 N·m, whichever is larger). Checked on every bundle every 30 ticks. |

### 1.3 Shared measurements

Defined once, used by many tests.

- **Tip displacement** of a segment: distance between `segToWorld(s, s.b)` now
  and at tick 0.
- **Settled:** every tip displacement changes by less than 1 mm over the last
  1 s, no live bundle exists, and every dynamic piece is slower than 0.05 m/s.
- **Worst utilisation** `U`: the largest of `f.maxT / MOR` and
  `−f.minC / COMP` over all stiff bundles.
- **Event counts:** `split` events (separate live and clean), fibres sawn
  (from `cut` events), fibres snapped (live fibres that reached `BROKEN`).
- **Fall heading** of a felled stem: azimuth of the horizontal vector from its
  butt (`a` of its root segment) to its top (`b` of its last trunk segment),
  measured when it has settled. 0° = +x, counted towards +z.
- **Step cost:** wall-clock time of `sim.step()`, mean and 95th percentile.

### 1.4 Scenario building blocks

Tests that do not use the tree generator build their wood from these.

- **Stem(H, D, taper, lean, leanAz, SEG_LEN):** a branchless rooted trunk.
  Base at the origin, base diameter `D`, tip diameter `taper·D` (default 0.4),
  straight, tilted `lean` from vertical towards azimuth `leanAz`, divided into
  `round(H / SEG_LEN)` segments. No foliage. Emitted as one `tree` event.
- **Limb(L, D, angle):** a 0.5 m vertical stub of diameter `1.5·D` rooted at the
  origin, with a straight branchless limb of length `L`, base diameter `D`,
  tip `0.4·D`, leaving the stub's tip at `angle` above horizontal. The stub
  exists because the root segment of a rooted piece is never released by
  overload (`structure.bundleStep` requires a parent or a cut), so the limb's
  first segment must have a parent.
- **Plane cut(seg, height, direction, depth, slope):** sever, with one `cut`
  event, every intact fibre of the segment whose position across the stem lies
  more than `R − depth` along `direction`, at axial position `height` (+ the
  slope rise for that fibre). This is how the earlier scripted felling tests
  cut, and it skips the saw (DESIGN 4) on purpose: these tests are about the
  wood, not the saw. If two cut planes are more than a diameter apart the
  existing `divide` logic applies, as in play.
- **Progressive cut:** the same, but fibres are severed a few at a time in
  order of distance from the starting face, at a rate of `CUT_RATE`
  (m² per s), as the saw would. Used for back cuts, where the timing matters.
- **Point load(seg, t, F, ramp):** a force added to `sim.loads` each tick at a
  fraction `t` along the segment, ramped linearly from 0 over `ramp` seconds.
- **One fell per run (owner, 2026-11-23).** A run builds one world and does
  one thing to it, so what the viewer shows is the whole test. A variant (a
  direction, a depth) is a parameter, not a loop inside the run. Only tests
  that compare runs keep several worlds in a batch: FM-05 (finds `P_live`,
  then holds a fresh limb at k · `P_live`), FM-13 (hinge rows 1 – 4), FM-20
  (resolutions) and FM-21 (the same run twice). Each declares its runs as
  `steps`, and the viewer shows one step at a time. A test that needs
  another scenario checked names it in `dependsOn` instead, and running it
  runs that test too (FM-19 depends on FM-10).
- **Viewer sliders (owner, 2026-11-23).** The viewer's Params panel has a
  slider for every parameter and every step. Each track is coloured by the
  stored run nearest to that point: green passed, red failed, darker when
  the nearest run is some way off, grey where nothing has run. Letting go
  of a slider restarts the run there. For a comparison test, the checks
  across runs come from the latest batch and are listed under the sliders.

---

## 2. Stiff regime: standing wood under its own weight and loads

### FM-01 Cantilever sags as beam theory says

*Why:* the strain plane and the disc tilts are the whole of standing-wood
bending (DESIGN 3.2, 3.2a). This pins them to a textbook answer.

- **Scenario:** Limb(L, D, 0°), self-weight only. Run until settled.
- **Parameters:**

  | Parameter | Must-pass | Explore |
  |---|---|---|
  | L (m) | 1.5 – 6 | 0.5 – 10 |
  | D (m) | 0.06 – 0.30 | 0.03 – 0.6 |
  | `SEG_LEN` (m) | 0.3 – 1.0 | 0.15 – 2 |
  | `FIBRE_PITCH` (m) | 0.02 – 0.04 | 0.008 – 0.1 |
  | `TENS_STRAIN` | 0.004 – 0.01 | 0.0005 – 0.1 |
  | `COMP_STRAIN` | 0.006 – 0.015 | 0.0005 – 0.1 |
  | `DENSITY` (kg/m³) | 600 – 1000 | 200 – 1400 |

- **Measured:** tip sag `δ`; analytic sag of a tapered cantilever under
  self-weight, computed twice, with `E = MOR/TENS_STRAIN` (stiff bound) and
  `E = COMP/COMP_STRAIN` (soft bound); root-bundle `maxT` and `minC`; time to
  settle.
- **Pass if:** `δ` lies between the two analytic bounds, widened by 20 %
  *(proposed)* for the coarse fibre grid and even curvature per segment;
  settles within 5 s; no `split`; INV-6 holds.
- **Time:** 10 s.
- **View:** side-on camera at limb height, fibres coloured, the two analytic
  sag curves drawn as thin lines.

### FM-02 Fibre stress matches beam theory at the root

*Why:* fibre colours and every failure decision come from `maxT` / `minC`.

- **Scenario:** as FM-01, plus a point load P at the tip (ramp 0.5 s).
- **Parameters:** as FM-01, plus P (N): must-pass 0 – 50 % of the analytic
  breaking load; explore 0 – 95 %.
- **Measured:** root `maxT`, `minC`; the analytic `M·c/I` for a solid circle
  at the root; the neutral-axis offset implied by the strain plane.
- **Pass if:** `maxT` and `|minC|` are each within 0.6 – 1.6 × the
  bimodular section's answer (owner's decision: tension and compression
  stiffness differ, so the symmetric `M·c/I` is the wrong reference);
  `maxT` increases monotonically with P across the sweep; no `split`.
- **Time:** 5 s.
- **View:** close-up of the root bundle, fibres coloured, stress values
  labelled.

### FM-03 A plain stem stands and settles

*Why:* loads are taken on the bent shape, so a lean feeds itself (3.2a). An
uncut stem must find a resting lean, not creep or run away.

- **Scenario:** Stem(H, D, lean), self-weight only.
- **Parameters:**

  | Parameter | Must-pass | Explore |
  |---|---|---|
  | H (m) | 4 – 20 | 2 – 35 |
  | D (m) | 0.2 – 0.8 | 0.05 – 1.5 |
  | H / D (derived, must hold) | 15 – 60 | 5 – 200 |
  | lean (°) | 0 – 10 | 0 – 30 |
  | `SEG_LEN` (m) | 0.3 – 1.0 | 0.15 – 2 |
  | `FLEX_FREQ`, `FLEX_DAMP` | defaults ± 50 % | menu range |
  | `TENS_STRAIN`, `COMP_STRAIN` | as FM-01 | as FM-01 |

- **Measured:** top displacement over time; extra lean at rest (top
  displacement / H); `U`; settle time; peak overshoot.
- **Pass if:** settles within 8 s; extra lean at rest < 2 % of H; peak
  overshoot < 3 × the resting displacement (the bounce is damped); no `split`;
  `U` < 0.5.
- **Time:** 15 s.
- **View:** whole stem side-on, perpendicular to the lean; trace of the top.

### FM-04 Overload: breaks at the right load, in the right order

*Why:* a limb must break at the load its wood can carry, and the green-wood
break must come out of the fibres (DESIGN 3.3 table). Judged on the load at
which it comes free, not where a fibre zone forms (D181: a zone forms at
`ZONE_AT` of strength on purpose, and on a tapered limb about two thirds out,
where a tip load stresses it most).

- **Scenario:** Limb(L, D, 0°), taper 0.4. Tip load P ramped (over 10 s) to
  1.3 × the fully plastic load of its worst section. The load is a dead weight
  the fibres feel at once (D184), as a person's: the force P all the time, easing
  off only as the wood under it drops faster than it would fall.
- **Parameters:**

  | Parameter | Must-pass | Explore |
  |---|---|---|
  | L (m) | 1.5 – 5 | 0.5 – 10 |
  | D (m) | 0.06 – 0.25 | 0.03 – 0.5 |
  | `MOR` (MPa) | 20 – 50 | 2 – 80 |
  | `FIBRE_STRETCH` (m) | 0.01 – 0.04 | 0.002 – 0.08 |
  | `FIBRE_PITCH` (m) | 0.02 – 0.04 | 0.008 – 0.1 |

- **Analytic:** over every section along the limb (self-weight included), the
  tip load that first brings its tension edge to `MOR` (bimodular, elastic:
  `P_el`), and the tip load that makes it fully plastic (tension side all at
  `MOR`, compression side all at `COMP`: `P_pl`); the smaller over the
  sections, and where (`analytic.js criticalTipLoad`).
- **Measured:** the load at which it gives way (`P_break`: it comes free, or
  folds 30° down, D184); `P_live`; where the
  zone formed; which side the first snapped fibre is on; the snap order;
  time and droop between going live and coming free.
- **Pass if:** 0.9 `P_el` <= `P_break` <= 1.1 `P_pl` *(proposed)*; the first
  fibre to snap is on the tension face; fibres snap in order of decreasing
  tension-side distance (Spearman > 0.8); the limb gives way.
- **Time:** 20 s.
- **View:** close-up of the breaking bundle, fibres coloured; snapped fibres
  dark.

### FM-06 A person standing on a limb

*Why:* limbs that climbers stand on must hold their real load (owner,
2026-12-03). A person's weight reaches the wood through Rapier's contacts, which
the fibre solve did not see (D184); this is the judge for that, with a real
player body, not a test force.

- **Scenario:** Limb(L, D, 0°), taper 0.4. An 85 kg player is put standing on
  the bark at `at` × L and left for 8 s.
- **Parameters:** L 2 – 4 m, D 0.1 – 0.25 m, at 0.5 – 0.9 (must-pass).
- **Analytic:** the person's weight as a load at `at` × L, against the limb's
  worst section (`criticalTipLoad` with `xa`): `ofEl` = W / `P_el`, `ofPl` =
  W / `P_pl`.
- **Pass if:** `ofEl` <= 0.8: the limb holds with no fibre snapped, sags less
  than 10° more under them, and they stay on it. `ofPl` >= 1.25: it breaks or
  folds more than 30° down. Between: not judged.
- **Time:** 8 s.

### FM-07 Standing and walking on a limb without a lanyard

*Why:* climbers slipped off limbs too easily (owner, 2026-12-03, D186): a person must stand and walk on a level or
gently sloping limb without sliding off.

- **Scenario:** Limb(3 m, D, slope), taper 0.6. An 85 kg player is set down on the bark at 0.25 L, `tilt` round
  the side of the limb (the body's capsule resting on the bark there). They stand for 12 s, or (`walk`) walk out
  along the limb, `aim` off its line, from 2 s until 0.6 L and then stand.
- **Parameters:** slope -15 – 15°, D 0.2 – 0.4 m, tilt 0 – 40° (25° at most when walking), walk 0 / 1, aim
  -5 – 5° (must-pass). Explore: slope ±35°, D 0.08 – 0.5 m, tilt 0 – 65°, aim ±15°.
- **Pass if:** they stay up on the limb; slide no more than 0.15 m further off its top line than the walk's own
  drift; creep no more than 20 mm over the bark (in the wood's own frame) in the last 2.5 s; and, walking, get at
  least 0.7 m out.
- **Time:** 12 s.

### FM-05 Cracked but holding

*Why:* "A limb cracks and sags but holds" (DESIGN 3.3) needs the live solver
to come to rest, not jitter.

- **Scenario:** as FM-04, but the load stops rising at k × `P_live` (k from
  the parameter list) and is then held.
- **Parameters:** k: must-pass 1.0 – 1.1; explore 1.0 – 1.5. Others as FM-04
  must-pass.
- **Measured:** droop angle; kinetic energy of the limb over time; fibres
  snapped after the load stopped rising.
- **Pass if (must-pass range):** the limb is still held at the end; its
  kinetic energy falls below 1 % of its peak within 5 s and stays there; no
  fibre snaps in the last 5 s.
- **Time:** 20 s.
- **View:** as FM-04.

---

## 3. Cuts: notches, hinges and limbs

### FM-10 A notch steers a leaning trunk away from its lean

*The owner's example.* A branchless trunk leans one way; a notch faces
another; a back cut leaves a hinge. The trunk must fall the way the notch
faces, not the way it leans, over the useful range of wood properties and
geometry.

- **Scenario:**
  1. Stem(H, D, lean, leanAz = 0°). Settle for 2 s.
  2. Notch facing azimuth `ψ = Δ` (Δ = how far the intended fall is turned
     away from the lean). Conventional notch: a flat bottom cut at height
     `h_c` and a sloping top cut at `notch angle α` above it, meeting at depth
     `d_n` (fraction of D). Applied as two plane cuts, at once.
  3. Settle for 1 s.
  4. Back cut from the opposite side, level with the notch apex plus a step
     `s`, as a progressive cut at `CUT_RATE`, stopping when the uncut strip
     (the hinge) is `t_h` thick (fraction of D).
  5. Run until the stem is on the ground and settled.
- **Parameters:**

  | Parameter | Must-pass | Explore |
  |---|---|---|
  | H (m) | 8 – 20 | 4 – 30 |
  | D (m) | 0.3 – 0.7 | 0.15 – 1.2 |
  | lean (°) | 0 – 8 | 0 – 20 |
  | Δ, notch away from lean (°) | {0, ±15, ±30} if lean ≤ 5; {0, ±15} if lean ≤ 8 | −90 – 90 |
  | notch angle α (°) | 45 – 70 | 20 – 90 |
  | notch depth `d_n` (× D) | 0.2 – 0.33 | 0.1 – 0.5 |
  | hinge `t_h` (× D) | 0.06 – 0.12, and ≥ 1 full row of fibres | 0 – 0.3 |
  | back-cut step `s` (m) | 0 – 0.03 | −0.05 – 0.1 |
  | cut height `h_c` (m) | 0.3 – 1.0 | 0.1 – 1.5 |
  | `MOR` (MPa) | 25 – 50 | 5 – 80 |
  | `COMP` (MPa) | 8 – 20 | 2 – 60 |
  | `DENSITY` (kg/m³) | 600 – 1000 | 200 – 1400 |
  | `TENS_STRAIN` | 0.004 – 0.01 | 0.0005 – 0.05 |
  | `COMP_STRAIN` | 0.006 – 0.015 | 0.0005 – 0.05 |
  | `FIBRE_STRETCH` (m) | 0.015 – 0.04 | 0.002 – 0.08 |
  | `FIBRE_SLIP` (m) | 0.02 – 0.05 | 0.005 – 0.1 |
  | `BEND_MAX` (rad) | 1.2 – 2.0 | 0.2 – 3.1 |
  | `FIBRE_PITCH` (m) | 0.02 – 0.04 | 0.008 – 0.1 |
  | `SEG_LEN` (m) | 0.4 – 1.0 | 0.15 – 2 |

  Seeds: not used (no generator); the must-pass box is sampled as in 1.1
  with 48 interior points instead of 16, because this is the test the game
  is built around.

- **Measured:**
  - fall heading and its error from the notch, `e = heading − ψ`;
  - how far the fall was turned from the lean (`heading − leanAz`);
  - time from back-cut start to first live `split`, and from that to the last
    hinge fibre letting go (**hinge life**);
  - trunk rotation (from vertical) at the moment the last hinge fibre let go
    (**hinge-release angle**);
  - whether the notch closed before the hinge released (any severed notch
    fibre in contact, DESIGN 3.3);
  - butt displacement from the stump when settled (kick-back);
  - hinge fibres at the start (count), snapped, and still intact at the end;
  - peak `U` on the stump while the hinge holds;
  - step cost during the fall.
- **Pass if:**
  - the stem came free and lies on the ground: top height < 1.5 m, settled;
  - `|e| ≤ 15°` *(proposed)*;
  - when Δ ≠ 0: the heading is turned from the lean by at least `|Δ| − 15°`
    on the notch's side (the hinge, not the lean, chose the direction);
  - hinge life ≥ 0.5 s and hinge-release angle ≥ 10° (the hinge actually
    steered, rather than snapping at once);
  - butt displacement from the stump ≤ 1.5 m towards the notch, ≤ 0.5 m
    back over the stump;
  - INV-3 holds throughout (nothing launched);
  - step cost p95 ≤ 4 ms *(proposed)*;
  - no lengthwise split (an ordinary fell must not barber-chair; FM-19
    depends on this).
- **Time:** back cut takes what it takes at `CUT_RATE`; then 25 s.
- **View:** two cameras: one looking down the intended fall line with the
  notch, lean and actual heading drawn as ground arrows; one close-up on the
  hinge, fibres coloured, with the hinge-fibre count on screen.

### FM-11 No notch: the trunk goes with its lean

*Why:* the control for FM-10. If this also falls towards the "notch", the
notch is not what steers.

- **Scenario:** as FM-10 with no notch. Straight back cut, level, as a
  progressive cut from the side opposite the lean, to leave `t_h` × D.
- **Parameters:** lean 4 – 10° must-pass (2 – 20° explore); `t_h` 0.06 – 0.12;
  wood parameters as FM-10 must-pass.
- **Measured:** fall heading relative to the lean; hinge life.
- **Pass if:** comes free; `|heading − leanAz| ≤ 25°`.
- **Time:** as FM-10.

### FM-12 Cutting into the lean pinches and the tree stands

*Why:* DESIGN 4.4, D13 and D51: a kerf on the compression side closes, carries
load, and clamps the bar.

- **Scenario:** Stem(H, D, lean). A level progressive cut entering from the
  side the tree leans towards (the compression side), to depth `d`.
- **Parameters:** lean 4 – 10°; `d` 0.2 – 0.5 × D must-pass (0.1 – 0.8
  explore); `COMP`, `COMP_STRAIN`, `KERF_CONTACT` as FM-10 must-pass and menu
  range explore.
- **Measured:** `f.closed` on the cut bundle; compression carried by severed
  fibres (the pinch force the saw would see); `U`; any `split`.
- **Pass if (must-pass):** the pinch force (stiff kerf faces, or a fibre
  zone's kerf faces bearing) exceeds `PINCH_STUCK` before `d` reaches
  0.5 × D; the top is still above 0.9 H; settles. (D159: a cut this deep
  becomes a fibre zone, so "no split" and the stiff kerf's own closed flag
  were dropped.)
- **Explore records** the depth at which the stem first goes live, for each
  lean: the "how far into the lean can you cut" curve.
- **Time:** cut duration + 10 s.

### FM-13 A thicker hinge holds longer (monotonic)

*Why:* "A thick hinge breaks early, a thin one folds far" (DESIGN 3.3). A
trend test: it catches regressions that move every number but keep each one
inside its band.

- **Scenario:** FM-10 at its default point (H 11, D 0.5, lean 5°, Δ 0,
  α 55°, `d_n` 0.25) with `t_h` stepped through {1, 2, 3, 4} rows of fibres.
- **Parameters:** `FIBRE_STRETCH` and `FIBRE_PITCH` at three values each
  across FM-10's must-pass range (9 sweeps of 4 runs).
- **Measured:** hinge-release angle and hinge life per `t_h`.
- **Pass if:** in every sweep, hinge-release angle decreases as the hinge
  thickens (thin folds far), and the 1-row hinge reaches at least 20°.
- **Time:** as FM-10.

### FM-14 Top cut only: the limb hangs on a strap

*Why:* "A top-cut limb swings down on a strap" (DESIGN 3.3), and the
underside fibres must act as a hinge that nothing closes on.

- **Scenario:** Limb(L, D, angle). A level plane cut from the top, at `x` m
  from the limb's base, leaving the bottom `t` × D uncut.
- **Parameters:** L 2 – 5 m; D 0.08 – 0.25 m; angle 0 – 30°; `t` 0.1 – 0.3
  must-pass (0 – 0.6 explore); wood as FM-04.
- **Measured:** time from the cut to the first live `split`; peak droop
  angle; whether and when it came free; fibres torn (snapped) vs sawn.
- **Pass if:** the limb goes live; it swings below horizontal (droop
  ≥ 45° + angle) while still held; the strap holds for at least 1 s after
  reaching that droop.
- **Time:** 15 s.

### FM-15 Undercut then top cut: a clean part

*Why:* the counterpart to FM-14; the arborist's way of avoiding a tear.

- **Scenario:** Limb(L, D, angle). An undercut from below to `u` × D, then a
  top cut 0.05 m further out, through to meet it.
- **Parameters:** as FM-14, `u` 0.2 – 0.35.
- **Measured:** fibres torn vs sawn; time the limb stayed held after the top
  cut completed; whether bark/fibres were stripped beyond the cuts (any
  snapped fibre on a segment other than the cut one).
- **Pass if:** the limb comes free within 0.5 s of the top cut; torn fibres
  ≤ 10 % of the bundle; no fibre snaps on any other segment.
- **Time:** 10 s.

### FM-16 Straight through: free, no launch

- **Scenario:** Stem(H, D, lean). A single level plane cut through every
  fibre at once at `h_c`. Half a second later a level push at the top, the
  way it leans, ramping by 2 % of the stem's weight per second until it has
  tilted 10° past its lean (owner's decision: a stem balanced on its stump
  gets a small push; one that overhangs needs none).
- **Parameters:** H 4 – 20, D 0.2 – 0.8, lean 0 – 10°.
- **Pass if:** one clean (not live) `split`; the stem falls (top < 1.5 m at
  the end) and, if lean ≥ 3°, within 30° of the lean; butt slides ≤ 2 m;
  INV-3 holds.
- **Time:** 20 s.

### FM-17 Straight stem, level cut: it stands

*Why (owner, 2026-11-23):* with nothing off-centre, nothing should tip it.

- **Scenario:** Stem(H, D, 0°). One level cut through every fibre at 0.5 m.
- **Parameters:** H 4 – 20, D 0.2 – 0.8.
- **Pass if:** one clean split; the top stays above 0.95 H and drifts
  less than 0.1 m over 20 s.

### FM-18 Straight stem, notch only: it leans into the notch

*Why (owner, 2026-11-23):* wood above a notch sits off-centre on what is
left, so the stem must lean the notch's way before anything lets go. Checks
that a partly cut bundle carries the weight of the wood above at that
wood's own centre of gravity.

- **Scenario:** Stem(H, D, 0°). A notch (upper face at `alpha`) at 0.5 m,
  deepened by 5 % of D every second until the stem goes live. One fell per
  run (owner, 2026-11-23); the direction the notch faces is a parameter.
- **Parameters:** H 4 – 20, D 0.2 – 0.8, alpha 45 – 70°, notch facing
  psi ∈ {0°, 90°, 180°, 270°}.
- **Measured:** the top's sideways movement just before release, its
  heading, the depth at release, the fall heading.
- **Pass if:** the top has moved more than 1 mm before release, within 30°
  of the way the notch faces.

### FM-19 Barber chair: a hard lean back-cut without a proper notch splits

*Why (owner, 2026-11-23):* a hard-leaning trunk back-cut without a proper
notch splits up the stem ahead of the saw. The engine has no barber-chair
rule: wood splits along the grain wherever severed fibres leave more shear
across a lengthwise plane than the wood can carry (DECISIONS D50), so this
test checks the general mechanism on its best-known case.

- **Scenario:** Stem(H, D, lean toward +x). A shallow notch (depth `dn`;
  none when 0) facing the lean at 0.5 m, then FM-10's back cut fed in from
  behind, level with the notch floor. One fell per run.
- **Depends on:** FM-10, which checks that an ordinary fell does not split.
  Running FM-19 from the menu runs FM-10 with it.
- **Parameters:** lean 15 – 25°, dn 0.05 – 0.12 D, H 12 – 20, D 0.4 – 0.7.
- **Measured:** lengthwise splits, how high above the cut the highest one
  reaches, how far the back cut had got when the first came.
- **Pass if:** the stem splits lengthwise at least 1 m above the cut, before
  the back cut is finished.

---

## 4. Solver robustness

### FM-20 Results do not depend on the discretisation

*Why:* `SEG_LEN` and `FIBRE_PITCH` are resolution knobs (D23, D37, D38). A
coarser or finer tree should behave the same within reason.

- **Scenario:** FM-10 at its default point, and FM-04 at its default point,
  each run at every combination of `SEG_LEN` {0.3, 0.5, 0.8} and
  `FIBRE_PITCH` {0.02, 0.03, 0.04}.
- **Measured:** FM-10 fall heading and hinge-release angle; FM-04 `P_live`.
- **Pass if:** spread (max − min) across the 9 runs: heading ≤ 10°,
  hinge-release angle ≤ 50 % of its median, `P_live` ≤ 20 % of its median
  *(all proposed)*.

### FM-21 Same input, same result

*Why:* results are only trackable if a run can be repeated.

- **Scenario:** FM-10 and FM-40 at their default points, each run twice in
  separate workers.
- **Pass if:** identical event logs (same events, same order, same ticks)
  and final body transforms equal to 1e-6 m / 1e-6 rad. If Rapier or
  floating-point order makes this impossible across workers, the fallback
  criterion is the FM-20 tolerances, and the reason goes in DECISIONS.md.

### FM-22 Step cost stays in budget

- **Scenario:** the generated tree at default settings: idle for 10 s; then
  FM-10's cuts applied to its trunk; then 20 s.
- **Measured:** `sim.step()` mean and p95, idle and during the fall; segment
  and fibre counts.
- **Pass if:** idle p95 ≤ 1 ms, falling p95 ≤ 4 ms *(proposed; measured on
  the reference machine, recorded per machine so a slow laptop does not fail
  a good commit)*.
- **Also recorded** for the boundary report: step cost against fibre count
  across all FM-40 runs.

### FM-23 A felled trunk does not pass through its stump

*Why (owner, 2026-11-23):* a felled trunk was seen sinking through its stump.
Where they were joined the colliders overlap a little after the hinge lets
go (colliders know nothing of the notch); the two pieces may come apart
through that overlap, but never sink further in.

- **Scenario:** FM-10's fell. Each tick, the deepest overlap between any
  free piece and the rooted wood.
- **Parameters:** lean 0 – 8°, D 0.3 – 0.7, hc 0.3 – 1.0, dn 0.2 – 0.33 D.
- **Pass if:** once free, the trunk never sits more than 2 cm deeper in the
  stump than it was the moment it came free. Runs where the trunk never
  comes free are skipped (FM-10 covers that).
- **Measured on 2026-11-23:** 5 / 21 before the fix (36 cm deep at FM-10's
  default point), 21 / 21 after it.

### FM-24 A deep cut sags shut instead of floating

*Why (owner, 2026-11-30, the fibre zones design note):* sawing about 90 %
through a trunk left the top floating on an open kerf, held on a few fibres.

- **Scenario:** Stem(H, D, lean). A level progressive cut from `side` round
  from the way the stem leans (0 = from the lean side, the strip left behind;
  180 = from behind, the strip a hinge on the lean side), to depth `d`. Then
  up to 12 s.
- **Parameters:** H 8 – 16 m, D 0.3 – 0.7 m (default 0.5, the owner's
  reference case), lean 0 – 9°, side 0 – 360°, d 0.85 – 0.92 D (D159).
- **Pass if:** the kerf physically shuts (a zone's kerf faces bearing, or a
  stiff kerf rotated shut, `act` 2) or the top commits to falling, within
  10 s of the cut.
- **Measured on 2026-12-01:** 33 / 33 (D157).

---

## 5. Tree generation

### FM-40 A generated tree stands up

*The owner's second example.* Grow a tree from the generator settings and
leave it alone. It must stand: nothing breaks off, nothing goes live, it
settles. The main product of this test is the **explore map**: which
combinations of the "New tree" settings give trees that do not fall apart,
so the menu limits and defaults can be set from it.

- **Scenario:** `regrow()` with the parameters below, no players, no rope.
  Run 30 s.
- **Parameters:** (the "New tree" and "Wood fibres" menu rows)

  | Parameter | Default | Must-pass | Explore |
  |---|---|---|---|
  | `TREE_HEIGHT` (m) | 11 | 6 – 18 | 3 – 30 |
  | `TREE_DIAMETER` (m) | 0.54 | 0.3 – 0.8 | 0.1 – 1.5 |
  | slenderness `TREE_HEIGHT / TREE_DIAMETER` (derived) | 20 | 15 – 35 | any |
  | `BRANCH_DENSITY` | 1 | 0.5 – 1.5 | 0 – 3 |
  | `BRANCH_LENGTH` | 1 | 0.6 – 1.5 | 0.2 – 3 |
  | `FIBRE_PITCH` (m) | 0.03 | 0.02 – 0.04 | 0.008 – 0.1 |
  | `GRID_MAX` | 17 | 11 – 21 | 3 – 25 |
  | `SEG_LEN` (m) | 0.8 | 0.4 – 1.0 | 0.15 – 2 |
  | `MOR` (MPa) | 30 | 25 – 50 | 2 – 80 |
  | `DENSITY` (kg/m³) | 900 | 600 – 1000 | 200 – 1400 |
  | `TENS_STRAIN` | 0.006 | 0.004 – 0.01 | 0.0005 – 0.1 |
  | `COMP_STRAIN` | 0.009 | 0.006 – 0.015 | 0.0005 – 0.1 |
  | `TREE_SEED` | 7 | 1 – 20 (all 20, not 3) | 1 – 200 |

  Explore: N = 2000 points, plus an `axis` sweep on every parameter.

- **Measured, per run:**
  - **grade** (the headline result):
    - `stable` — no `split` of any kind, settled by 10 s;
    - `sheds` — only pieces under `DEBRIS_MASS` came off;
    - `limb loss` — a piece over `DEBRIS_MASS` came off, but less than 25 %
      of the tree's mass;
    - `collapse` — 25 % or more of the mass came off, or the trunk went live;
    - `invalid` — an invariant broke (always a failure);
  - time to the first `split`, and the segment where it happened (trunk /
    limb / twig, depth from the root, its diameter);
  - worst utilisation `U` at 10 s and where it is (the margin a stable tree
    has left);
  - largest limb-tip sag as a fraction of limb length;
  - segment count, fibre count, whether `SEG_CAP` was hit;
  - step cost;
  - generator outputs: actual lean, number of limbs.
- **Pass if (must-pass range):** grade `stable` for all 20 seeds; `U` < 0.7
  at 10 s *(proposed: a tree must have room for a climber)*; `SEG_CAP` not
  hit.
- **Time:** 30 s (stops early once `collapse` or `invalid`).
- **View:** whole tree, fibres coloured by load, the first segment to go
  live highlighted; when picked from the explore map, the view regrows that
  exact tree.

### FM-41 A generated tree can be climbed

*Why:* a tree that only just carries itself is useless in play. Measures the
margin FM-40's `U` hints at.

- **Scenario:** each FM-40 must-pass tree that graded `stable`. A point load
  of `P_MASS · g · CLIMB_BOUNCE` placed in turn at 2/3 of the length of every
  limb, 3 s each, then removed.
- **Measured:** for each limb, `U` under the load and whether it went live.
- **Pass if:** no limb with a base diameter ≥ 0.12 m goes live; the fraction
  of thinner limbs that go live is recorded, not judged (that is the climbing
  risk D15 wants).
- **Time:** 3 s per limb.

### FM-42 Generator output is well formed

Cheap static checks on every FM-40 tree, before simulating:

- parents come before children, every `parent` exists, exactly one root;
- every `r0, r1 > 0`, every segment longer than 5 cm;
- `N` odd, `3 ≤ N ≤ GRID_MAX`, and equal to `gridFor(r0)`;
- segment count ≤ `SEG_CAP` plus one limb's worth;
- the same seed and settings give the same segments (deep equal).

---

## 5b. Machines

### FM-50 Grapple loader: drive up, grab a round, put it in the truck

*Why (owner, 2026-11-28):* they had not managed to grab a log in play. This
drives the loader the way a player does, with every control going through
the player's input (`players.setInput`, button presses as counters), as a
client's would.

- **Scenario:** flat ground. The loader at the origin facing +x, the log
  truck ahead and to its left (`'loader'` event), a round lying 6.5 m ahead
  and 0.8 m to the right, turned from square to the loader. A player behind
  the loader looks at it and presses {interact} (gets on). Stick and
  throttle only: turn toward the round and drive at half throttle until the
  prompt offers "grab and lift"; press {interact}; wait for the arms to be
  up; drive to a spot in front of the truck's side, turn to face it, drive
  in at 0.4 until stopped for 0.5 s; press {interact} (let go and lower).
  The held round's free-fall height (INV-3) is taken from where the claw
  let it go.
- **Parameters:** radius 0.3 – 0.55 m, length 0.8 – 1.6 m, turned 0 – 40°.
- **Pass if:** got on; the prompt offered the round and the press took it;
  it went up overhead (centre of mass ≥ 2 m); let go over the truck, it was
  hauled away.
- **Measured on 2026-11-28:** 25 / 25 (667 kg at the default point). Before
  the D137 fix the turned rounds broke INV-3 while the claw squared them up.

### FM-51 Grapple loader: rip out a stump and put it in the truck

*Why (owner, 2026-11-28, D139):* a short stump comes out roots and all and
goes on the truck.

- **Scenario:** as FM-50, with a rooted stump (one upright segment, no
  roots) standing 6.5 m ahead and 0.8 m to the right in place of the round.
  Drive up until the prompt offers "rip out the stump", press, drive to the
  truck, let go. While wood is held INV-3 takes its free-fall height from
  the claw (it moves at about 2 m/s, not falling).
- **Parameters:** radius 0.12 – 0.6 m, height 0.1 – 1.2 m (stumps up to
  2 m come out since D160; a tall thin one can topple off the truck's near
  side, so the must points stop at 1.2 m).
- **Pass if:** got on; the prompt offered the stump and the press took it
  out (no longer fixed); it went up (top ≥ 1.6 m); it was hauled; one dirt
  patch.
- **Measured on 2026-11-28:** 21 / 21 must points. In game on the felled
  `?solo` job oak (cut at 0.6 m): a 1 862 kg stump came out with its roots.

### FM-52 Grapple loader: pick up the chipper and put it in the truck, unharmed

*Why (owner, 2026-11-28, D140):* the claw picks up the chipper without harm.

- **Scenario:** as FM-50, with the chipper standing 6.8 m ahead and 0.8 m to
  the right, turned YAW. Drive up until the prompt offers "pick up the
  chipper", press, drive to the truck, let go over the bed.
- **Parameters:** YAW 0 – 90°.
- **Pass if:** got on; offered and taken; up (centre of mass ≥ 1.6 m); it
  landed in the bed; not wrecked.
- **Measured on 2026-11-28:** 19 / 19 must points.

### FM-53 Grapple loader: pick up a player and put them in the truck, unhurt

*Why (owner, 2026-11-28, D140):* the claw picks up players without harm.

- **Scenario:** as FM-50, with a second player standing still 7.2 m ahead, Z
  to the right. Pick them up, drive to the truck, let go over the bed.
- **Parameters:** Z 0 – 1.2 m.
- **Pass if:** got on; offered and taken; up (≥ 1.6 m); back on their own
  feet (`MODE.GROUND`); no injury.
- **Measured on 2026-11-28:** 19 / 19 must points. In game (`?solo`, seed
  oak): a switched-off G.O.E. and the chip bin picked up and put down, the
  G.O.E. unhurt, the bin upright.

### FM-54 Grapple loader: tear a length out of a utility pole and put it in the truck

*Why (owner, 2026-11-28, D142).*

- **Scenario:** as FM-50, with a dormant utility pole (no lines) 7 m ahead,
  Z to the right. Drive up until the prompt offers "tear out a length of the
  pole", press, drive to the truck, let go.
- **Parameters:** Z 0 – 1 m.
- **Pass if:** got on; offered and torn out; up (≥ 1.6 m); hauled; a
  grounded stub 0.2 – 1 m tall stays; the pole above came free.
- **Measured on 2026-11-28:** 19 / 19 must points (an 89 kg length, a
  0.25 m stub).

---

## 6. What the runner reports

Per run, one record (JSON):

```
{ test: "FM-10", run: <uuid>, commit: <git sha or "local">, machine: <ua + cores>,
  params: {...}, cfg: {...full CFG...}, seed,
  verdict: "pass" | "fail" | "explore" | "invalid",
  failed: ["e <= 15deg", ...],          // which criteria, by their text
  metrics: {...},                        // every "Measured" value
  simTime, wallTime, ticks, stepMs: {mean, p95},
  breach: null | {inv: "INV-3", tick, detail} }
```

Per test, a summary: pass count / total over the must-pass box, worst
margin per criterion, and the change since the previous recorded run of
the same test (better / same / worse).

**Boundary report** (from explore runs, mainly FM-10 and FM-40): for each
parameter, the widest interval around its default where ≥ 95 % of runs pass
(or grade `stable`), holding the others at default; and two-parameter maps
(height × diameter, branch density × branch length, `MOR` × `DENSITY`,
lean × Δ for FM-10). These are what the must-pass ranges and the Tab-menu
slider limits should be updated from.

---

## 7. Runner notes (written before the runner; section 8 says what was built)

Things the implementation will have to deal with, found while writing this:

- **`CFG` is one shared module object** and the sim reads it live. Runs with
  different parameters cannot share a JavaScript context, so each concurrent
  run needs its own Web Worker (its own module instance and Rapier world).
  The sim has no view dependency, so it can run in a worker as-is.
- **`Sim` grows the default tree in its constructor.** Scenario tests need to
  start from their own `tree` event: `reset` then `tree` works today without
  code changes; a constructor option to skip the first grow would be cleaner.
- **Players and rope** are created by the sim; test runs simply add no
  players.
- **Concurrency:** start with `navigator.hardwareConcurrency − 1` workers,
  and adjust from measured sim speed (simulated seconds per wall second) and
  the main thread's frame time: add a worker while total throughput rises
  and frames stay under ~20 ms, drop one when it does not.
- **Graphical view of one run:** the selected run's event log plus its
  transforms (a snapshot stream, as clients already receive) are enough for
  the existing `View` to replay it on the main thread, with the test's camera
  and overlays. Alternatively, re-run that one case on the main thread with
  the view attached; FM-21 says whether the two agree.
- **Trackable results:** keep records in IndexedDB keyed by test, commit and
  run, with export/import as a JSON file, so runs from different machines
  and sessions can be compared. A URL such as `?test=FM-10` running headless
  and printing JSON to the console would let a script (or Claude, in a
  headless browser) run the suite without the menu.

---

## 8. Implementation notes

Where the code is: `src/test/harness.js` (one run: building blocks of 1.4,
the invariants of 1.2, the measurements of 1.3), `tests.js` (every test as
data + a scenario), `sampling.js` (1.1), `runcase.js` (one record, section 6),
`worker.js` + `pool.js` (parallel runs), `store.js` (IndexedDB, JSON
export/import), `report.js` (summaries, boundary report), `ui.js` (the menu
and the graphical view).

**Running.** Main menu → Testing. Pick tests and a mode, Run selected. Modes:

| Mode | Runs |
|---|---|
| Smoke | the default point (or the box centre), first seed only: a quick "does it still work" |
| Must-pass | the box of 1.1, judged; a failure is a regression |
| Explore | N Latin-hypercube points over the explore box (the box beside the mode sets N), recorded with `wouldPass`, feeding the boundary report |
| Axis sweep | 1.1's bisection per parameter; stores the passing interval around the default |

Click a test for its latest batch: failures per criterion with the worst
margin, every run (failures first) with a **View** button that re-runs that
exact case on the main thread with the game's renderer (speed ¼× – max,
pause, drag to orbit). Results stay in the browser (IndexedDB) and can be
exported/imported as JSON. "better / same / worse than before" compares the
pass rate with the previous batch of the same test and mode.

**Headless.** `?test=FM-10,FM-40` (or `?test=all`) with `&mode=smoke|must|explore|sweep`,
optional `&n=`, `&workers=` (fixed count instead of adaptive) and
`&commit=<sha>` (stored in each record; a static page cannot read git).
Prints `ARBTEST {record}` per run and `ARBTEST-DONE {summary}` at the end;
`window.arbTests` holds the same. Records printed to the console leave out
`cfg` (it is in the stored copy).

**Workers.** Each worker has its own module instance, so its own `CFG`;
every run starts from `CFG_DEFAULTS` (config.js as shipped, not the Tab
menu's saved values) plus the run's parameters. The pool starts at
`hardwareConcurrency − 1` workers and every 4 s moves the count up or down by
one, reversing when simulated-seconds-per-second fell, and stepping down
while the page's frames are slower than 20 ms. Workers cannot see the import
map, so `src/sim/` imports three and Rapier by relative path (D41).

**Choices the manifest left open:**

- **Limb (1.4):** the stub stands on a rooted base at height `L + 1 m`, so a
  limb can hang straight down without reaching the ground (FM-14 needs it to
  droop past 45°). The analytic sag in FM-01 includes the stub's own bending.
- **Point loads on live wood** fade with the speed of the loaded point (0 at
  2 m/s), as a climber's weight does, and is capped at what would accelerate
  the point it acts on at 2 g by itself (the piece's effective mass there,
  rotation included: a load near the tip of a light limb also spins it): a force cannot be allowed to drive wood past
  free fall (one tick of FM-04's 2x load on a freshly live limb launched it
  at hundreds of m/s), or INV-3 would catch the test, not the engine. The
  cost: once live, a limb feels less than the full load, so "comes free" in
  FM-04 and the held load in FM-05 are weaker than a real hanging weight.
- **Viewer:** re-runs the case on the main thread with the view attached.
  It works on a phone: one finger orbits, a pinch dollies the camera
  forward or back (the camera moves, the lens does not zoom; once it reaches
  the target it carries the target ahead), two fingers pan, a double tap
  resets the camera to the test's view. Replay starts the run again and
  keeps the camera where you put it; "‹ Tests" or the phone's back gesture
  returns to the list. `?view=FM-10` opens a test's default point directly.
- **FM-04 / FM-05 load** is a dead weight (`addLoadAt` `weight`, D184): the
  force P all the time, live or not, easing off only as the point it rests on
  accelerates downward (as a climber's does in players.js), and let go when the
  limb comes free. It was a point mass on a ball joint at the tip, which the
  fibre solve could not feel until D184, and which on a light tip piece (a
  7 kg mass on 0.6 kg of wood) still tears the zone at a third of its strength:
  the fibres learn of the joint's pull a few ticks late. FM-22 runs last,
  alone, so other workers do not inflate its timings.
- **Cuts** go through the saw's own `sever()`. Fibres within
  `max(2 r, 0.15 m)` of a live joint's plane are that joint's fibres (cut with
  `cutLive`), the same distance `sever()` uses to keep one cut plane.
- **"Analytic" loads** (FM-02, FM-04) use the exact bimodular section
  (`analytic.js`), integrated independently of the fibre grid; FM-02's band is
  still against the symmetric `M·c/I`, as written, and also records the
  bimodular prediction.
- **FM-02** steps the load through 20 / 40 / 60 / 80 / 100 % of P within one
  run (1 s each) to judge "monotonic".
- **FM-05** finds `P_live` with an FM-04 run, then repeats the ramp in a
  fresh world, holding at `k · P_live`. Kinetic energy uses `m (L/2)²` for the
  rotational inertia.
- **FM-10:** "settled" is its own criterion, separate from "lies on the
  ground", so a rolling log does not hide where it fell. "Notch closed" means
  a severed *notch* fibre bearing in compression in the live joint (back-cut
  kerf contact is recorded separately as `kerfContact`). The hinge is
  `max(t_h · D, one fibre pitch)` thick across the notch apex.
- **FM-12:** the stem is FM-10's default (H 11 m, D 0.5 m), cut at 0.5 m.
  `KERF_CONTACT` ranges 0.3 – 0.7 (explore 0.05 – 1).
- **FM-13** is a grid test: the 9 combinations of the listed values, each
  running FM-10's default four times (1 – 4 rows of hinge).
- **FM-14 / FM-15:** cut at `min(0.4 m, L/3)` from the limb's base. FM-15's
  undercut is made at once and the top cut progressively, 5 cm further out.
- **FM-21** runs each scenario twice, each time in a fresh `World` and Rapier
  world, one after the other in the same worker (a worker's module state is
  only caches and scratch that is rewritten before use).
- **FM-22** cuts the generated tree's root segment (generated trunks are
  not straight, so FM-10's cuts are placed on that one segment), notch
  towards the trunk's lean.
- **FM-40:** a tree with no split that has not settled by 10 s is graded
  `restless` (not `stable`). Trunk segments are the generator's first
  `round(TREE_HEIGHT / SEG_LEN)` segments. `GRID_MAX` samples are rounded to
  odd numbers. Slenderness is enforced by clamping the diameter.
- **FM-41** loads each limb (a chain that starts on the trunk) at 2/3 of its
  length for 3 s, then waits 1 s before the next.


### FM-62 A crashed drone's pieces carry on the way it was going

*Why (owner, 2026-12-02, D173):* "When a drone crashes, try to have the pieces preserve their momentum."

- **Scenario:** two pilots 30 m apart; player 2's drone hovers parked 6 m up, player 1's flies level at V
  along DIR straight into it, each sending pose and velocity as the pilot's machine does. Both break (D153).
  0.1 s later (the pieces have knocked into each other and not reached the ground), the momentum of all
  16 pieces per kg.
- **Parameters:** V 6 – 15 m/s, DIR 0 – 360°.
- **Pass if:** both broke; all their pieces are loose; along the flight, V / 2 within BURST (2 m/s, what
  the pieces' random burst can add); across it, under BURST.
- **Measured on 2026-12-02:** 21 / 21 must points, three runs; 0 / 21 with the velocity left out.

### FM-61 The saw cuts the bark where the bar goes through it, at any angle

*Why (owner, 2026-12-02, D171):* "a chainsaw goes through the bark of a tree and does not cut through that bark".

- **Scenario:** the real saw (`sawStep`, full throttle), its bar put square across a 50 cm stem from the side
  (1.85 m up) or across a 20 cm limb from above (1 m out), then the plane it cuts in tilted TILT about the bar
  and rolled ROLL about the way it feeds; it feeds until DEPTH of the way through. Every tick each place where the
  bar passes through the skin of bark (or lies in it, along the grain) is noted in the wood's own coordinates.
- **Parameters:** WOOD trunk or limb; TILT 0 – 70° (explore 80°); ROLL −60 – 60° (explore ±90°: 90 is along the
  grain); DEPTH 0.3 – 0.7 (explore 0.15 – 0.9).
- **Pass if:** the bar went through the bark in at least 3 places, and at the end at most 5 % of those places
  still have bark over them, as `model/bark.js` (which the view draws with) has it. The last 4 cm of feed (0.3 of
  the bark radius on thin wood) are left out: the chain has not reached the wood behind them yet. The owner of a
  place is the fibre straight behind it, not the view's 10 cm bark sector.
- **Measured on 2026-12-02:** 96 / 100 of the grid WOOD × TILT 0, 30, 45, 60, 70 × ROLL 0, ±40, 60, 90 × DEPTH
  0.3, 0.6. The four left are the 20 cm limb at TILT 70 with ROLL 60 or 90, or TILT 45 ROLL 90 (5 – 11 % left).
  Before the fix (main at PR #145, bark drawn as it was then): 9 / 100; a level cut 60 % through left the bark
  whole at every place the bar crossed it, and steep cuts left 20 – 50 % of the crossed bark standing.

### FM-70 Wood collides where it is drawn

*Why (owner, one-shape plan 2026-12-02, D200):* "nothing passes through wood you can see; nothing rests on wood you
can't see".

- **Scenario:** a 4 m stem (D thick at the cut), whole, notched (55°, 30 % of D deep, facing +x), kerfed (a level
  saw cut 60 % through), or with a 20 cm slab sawn off one side along the grain, 1.2 m up; or a limb 35° up off a
  stub 1.5 x as thick (its collar). Rays every 1 cm along the cut or union (between cut planes, never on one) and
  every 15° round, from outside in toward the axis, against the wood's colliders. Where each should stop is where
  the wood is drawn: the first fibre still there along the ray (one in the outer ring wears bark, 1.075 x its
  radius), or at the union the bark's collar flare (`model/shape.js collarOf`, as `view/wood.js` draws it). The
  notch and the kerf are cut with the real saw (`sawStep`), so their faces are the planes it cuts in. Where a ray
  stops is found with Rapier's point test, stepped and halved (its ray cast reports a flat hull, as a cut face
  leaves, up to a centimetre beyond where the point test ends it). A ray that is off by more than the tolerance is
  measured again the shortest way, to the nearest drawn wood or collider (a ray grazing a sloped face is off by
  centimetres along it for a collider millimetres proud of the face).
- **Parameters:** SHAPE whole / notch / kerf / slab / collar; D 0.2 – 0.6 m (explore 0.08 – 0.9).
- **Pass if:** at least 100 rays; no collider more than the tolerance inside the drawn wood, and none more than it
  outside: the larger of 8 % of the radius (the plan's) and one fibre's width (the drawn wood is a staircase of
  fibres that fine).
- **Measured (2026-12-04, D200):** 21 / 21.

### FM-71 A log with a flat sawn along it rolls onto its flat and stops

*Why (owner, one-shape plan, D200):* "roll a log with a notch cut in it: it rocks onto the flat of the notch and
stops". Before D197 a cut log collided as a whole round one and rolled on.

- **Scenario:** a 2 m log of diameter D across a fixed ramp of SLOPE (friction 0.8), a slab sawn off one side all
  along it DEPTH of the way in to the axis, the flat START round from facing the ramp. Let go from rest.
  The ramp is 140 m long, its top 30 m up, so a log that rolls on is not caught by the flat ground.
- **Parameters:** SLOPE 5 – 15° (explore 3 – 30°), D 0.2 – 0.5 m, DEPTH 0.35 – 0.6 of the radius (explore
  0.15 – 0.8), START −45 – 45° (explore ±90°). Kept to gentler slopes and flats that start near the ramp (a log
  with a shallow flat 75° round from the ramp can rest on its round side on a 5° slope, its weight off centre
  holding it, and does; and on a steep slope a log whose flat starts uphill of where it touches rolls the long way round to it, and with most
  of a turn's speed behind it a shallow flat does not stop it (20°, a flat 0.3 of the radius deep started 60°
  round: 9 m/s and 65 m down after 15 s), as it would not stop a real one).
- **Pass if:** it comes to rest (under 3 cm/s for 1.5 s) within 15 s, with its flat facing the ramp within 20°.
- **Measured (2026-12-04, D200):** 31 / 33. The two left: 15°, a flat 0.35 of the radius deep started 45° round (D 0.2 and 0.5): it rocks onto the flat and rolls over it and on.

### FM-72 A limb gives way just outside its collar; with the collar cut away, at the union and sooner

*Why (owner, 2026-12-04, D199):* collars were cosmetic; grain runs down into the parent, and that is what makes a
union stronger than the limb just out from it.

- **Scenario:** a limb of even thickness D (so without the union's grain it is weakest right at the union), L long,
  ANGLE above level, on a stub 1.5 x as thick; a dead weight at its tip ramped from 0 over 20 s. Twice: as grown,
  and with every tail of its grain cut where it leaves the limb (`tail` event, d 0: a flush cut into the collar
  that leaves the limb on).
- **Parameters:** L 1.5 – 3 m, D 0.08 – 0.2 m, ANGLE −20 – 30°.
- **Pass if:** as grown it gives way (first split) on the limb further out from the stub's axis than the collar
  reaches (the stub's bark plus the flare's fillet, 0.8 of the limb's bark radius); with the tails cut it gives way
  within the collar, at no more than 0.95 of the load.
- **Measured (2026-12-04, D200):** 25 / 25; as grown it gives way 4 – 21 cm past the collar; with the tails cut, at the union at 0.75 – 0.93 of the load.

### FM-73 A tight fork with included bark splits at the fork, sooner than a wide fork

*Why (one-shape plan, D199):* where two near-equal stems fork tightly the facing sides meet bark, not wood.

- **Scenario:** a rooted stub 1.25 x as thick as two stems of diameter D, 2 m long, forking from its top TIGHT or
  WIDE apart. Pulls at their tips spread them, ramped from 0 over 20 s. Each fork in its own world.
- **Parameters:** D 0.12 – 0.3 m, TIGHT 10 – 22° (under `INCLUDED_ANGLE`), WIDE 50 – 80°.
- **Pass if:** the tight fork first gives way at the fork itself, at no more than 0.8 of the pull at which the wide
  fork first gives way anywhere.
- **Measured (2026-12-04, D200):** 25 / 25.

### FM-75 Wood landing hard leaves a divot when its force over the area that strikes passes DIVOT_P, all or nothing

*Why (owner, 2026-12-05, D209; all or nothing 2026-12-06, D218):* divots get their own pass before buried lines hang on them.

- **Scenario:** a 2 m log D across dropped on flat ground from high enough to land at V m/s: HOW 0 standing on its
  end, HOW 1 lying level.
- **Parameters:** HOW 0 or 1, V 6 – 14 m/s (explore 2 – 18), D 0.2 – 0.4 m (explore 0.1 – 0.6).
- **Pass if:** the logged force per area is m V / `DIVOT_T` / area within 30 % (end first π r², flat 2 r L); over
  1.4 `DIVOT_P` one divot, under 0.7 none; `DIVOT_CLODS` dirt clods per divot.
- **Measured (2026-12-06, D218):** 25 / 25 must. End first 588 – 1372 kPa (divot every time), flat 46 – 216 kPa (none).

### FM-79 A tether's end handed to a G.O.E. is pulled straight away from the trunk, and can be taken back

*Why (owner, 2026-12-11, D225):* "If I pass the rope to GOE, have him pull it straight away from the trunk."

- **Scenario:** FM-77's limb (out along +x from a stub at the origin) and tether 2.5 m out. Player 1 takes the end;
  their G.O.E. (switched on) stands 2 m past the knot on the limb's line (SIDE 0) or 2.5 m to its side (SIDE 1).
  Player 1 steps up to him, looks at him and presses {interact}; 8 s later steps up again, looks at the end in his
  hand and presses {interact}.
- **Parameters:** SIDE 0 or 1.
- **Pass if:** the end is handed over; after 8 s he is at least `GOE_TOW_IN` - 0.4 m past the knot along +x and
  within 0.4 m of the line z = 0; the rope's tension reached half of `LEG_FORCE` and ends under 1.3 × it; the limb
  moved ≥ 0.1 mm; {interact} takes the end back, and he walks no farther out.
- **Measured (2026-12-11):** 19 / 19 must. He ends 4.8 m from the trunk on the line, pulling 0.85–1.25 kN (peak
  1.6 kN as he grips); the limb moves 5–13 mm.

### FM-78 An over-tensioned tether breaks a fence it is pulled over and pulls out a small tree or a hydrant it is tied to, at their tolerance

*Why (owner, 2026-12-10, D223):* "over-tensioning could cause damage using the same impact tolerance of those
objects ... Tensioning on hydrants, mailboxes, or trees should uproot the object once the force matches the impact
tolerance."

- **Scenario:** FM-77's limb and tether. WAY 0: a 2.5 m post at z = 6, a privacy fence section across the rope at
  z = 5.2, the end tied low on the post and hauled with `TETHER_HAUL_MAX` raised to 20 kN. WAY 1: a 4 m, 12 cm tree
  at z = 6, tied 1.3 m up, hauled at the default, then at 8 kN. WAY 2: a hydrant at z = 6 with `HYDRANT_BREAK_F` set
  to 6 kN, tied round, the rope shortened 2 mm a tick. WAY 3 (D224, owner: "spring a leak if it gets to 20 kN, and it
  pops if that force is sustained for 20 seconds"): a hydrant at the default `HYDRANT_BREAK_F`, `HYDRANT_LEAK_F` 6 kN
  and `HYDRANT_LEAK_T` 3 s; winched until it leaks, eased 0.3 m for 1.5 s, then winched back and held at 7–9 kN of
  spring until it pops.
- **Parameters:** WAY 0, 1, 2 or 3.
- **Pass if:** the end ties there. WAY 0: the fence section breaks, with the rope at ≥ `FENCE_BREAK_F` / 2. WAY 1:
  one person does not pull the tree out; 8 kN does. WAY 2: the hydrant breaks the first tick the rope pulls 6 kN on
  it, not before, and the rope hangs from its knot again. WAY 3: it leaks (and stands) the first tick the rope pulls
  6 kN, not before; eased off it keeps leaking and does not pop; held again it pops 3 s to 3.35 s after the start of
  the spell at 6 kN that no dip of over 0.3 s broke, and the rope hangs again.
- **Measured (2026-12-10, D223):** 19 / 19 must. WAY 0: broke at 6.2 kN tension. WAY 1: held at 2.5 kN, came out
  at about 4 kN (root hold 3.6 kN m). WAY 2: the tick before 6 kN was under it; the limb gave and sprang back on the
  way, so the breaking tick read 7.8 kN.
- **Measured (2026-12-10, D224):** 19 / 19 must. WAY 3: leaked at 7.8 kN (1.2 kN the tick before); eased, still
  leaking, not popped; popped 3.02 s into the held spell (no dip, lowest 6.0 kN). The winch's first jerk spiked the
  tension past 6 kN and back for 1.45 s, which restarted the count as it should.

### FM-77 A tether's end is carried anywhere, round the wood in the way and never on the ground, and tied off on a post or the loader's claw

*Why (owner, 2026-12-10, D222):* "pick up the dropped end of a tether rope ... carry them around without a distance
cap (the rope arches from the tree, never drags along the ground, and coils around obstacles) and can tie them down"
to the loader's claw or other trees; tied to a tree, a tail on a friction device to tension it.

- **Scenario:** a level limb (3 m, 20 cm, 4.5 m up) with a tether 2.5 m out; a 6 m trunk at z = 3 standing 12 cm off
  the straight line to the anchor. A player takes the end ({interact} on its tie point), is put 40 m off, then
  between the trunk and the anchor, and ties it off ({interact}). WAY 0: a 2.5 m post at z = 6; the player takes the
  tail at its device, hauls ({raise}) 4 s and ties off. WAY 1: the loader at z = 9, claw toward the tree; a second
  player drives it backward 4 s.
- **Parameters:** WAY 0 or 1.
- **Pass if:** the end comes into the hand and stays there 40 m off; the rope's path has a contact on the trunk and
  never comes within its bark (−5 mm), and never lower than 2 cm over the ground; it ties off on the post / claw.
  WAY 0: the tail is taken; hauling reaches ≥ 0.7 and ≤ 1.3 `TETHER_HAUL_MAX` (the limb springing back after the
  last pull adds about 17 %); the device holds ≥ 0.5 of it after letting go. WAY 1: the loader moves back ≥ 5 cm and
  the rope reaches ≥ 500 N. Both: the knot moves ≥ 1 mm toward the anchor.
- **Measured (2026-12-10, D222):** 19 / 19 must. WAY 0: 1754 N hauled, held 1755 N, limb 1.9 cm toward the
  post. WAY 1: the loader backed 7 m and the rope peaked at 24.9 kN, just under `ROPE_BREAK`: the limb broke and the
  knot came 1.5 m toward it.

### FM-76 A divot breaks the buried lines under it: water comes up as a fountain, gas burns whoever stands in it; the metal detector finds them

*Why (owner, 2026-12-06, D218):* "break any utilities beneath it"; burns harm like a shock.

- **Scenario:** a 0.45 m deep service line along x at z = OFF (HOW 0 gas, 1 water) and one of the other kind at
  z = 3; a player standing 0.3 m along it from the origin; a divot dug at the origin pointing +x.
- **Parameters:** HOW 0 or 1, OFF 0 – 0.2 m (explore 0 – 0.4).
- **Pass if:** the line under it breaks and leaks, the other does not; gas: a flame, the player hurt and moved more
  than 0.2 m; water: a fountain; the detector reads ≥ 0.6 over the line and ≤ 0.1 1.5 m off; Called Before You Dug not with water flags closer than
  `DUG_APART` or when another player planted one colour, yes for the player with `DUG_FLAGS` of each colour spread out (D219, D220).
- **Measured (2026-12-06, D219):** 21 / 21 must.

### FM-74 A fire hydrant breaks off when hit hard, flies up and leaves a fountain; a fire hose's jet pushes what it hits

*Why (owner, 2026-12-04, D202):* hydrants have an impact tolerance; breaking one launches it into the sky and leaves
a standpipe and fountain; spraying puts a token force on the shooter and the target. D203: the fountain lifts a
chipper 10 ft in 4 s, the water company shuts it off gradually, and a saw, not the jet, bursts a bag.

- **Scenario:** a hydrant on flat ground. HOW 0: a ball 0.4 m round, M kg, rolled at it at V m/s from 3 m off.
  HOW 1: player 1, 4 m off, with a fire hose coupled to it, holds {spray} for 1.5 s at a 50 kg crate floating (no
  gravity) 2 m ahead at nozzle height. HOW 2: the hydrant broken, a chipper set over the fountain with its centre
  of mass on the standpipe's axis, for 4 s. HOW 3: player 1 looks at a 400 L bag 1.2 m ahead on the ground, holds
  {raise}, then runs the chain.
- **Parameters:** HOW 0 – 3, V 1 or 8 m/s, M 100 – 600 kg.
- **Pass if:** HOW 0: under 0.6 `HYDRANT_BREAK_F` (M V / tick) it stands; over 2x it breaks, its top rises at least
  half of `HYDRANT_LAUNCH_V`² / 2g, the standpipe and a running fountain are left, `HYDRANT_COST` is charged, and the
  ball goes on past; then, jumped to the water company's arrival, half way through `FOUNTAIN_SHUT` the fountain still
  runs about half open (within 0.1) and after it is dry. HOW 1: the crate's momentum along the jet is `HOSE_PUSH` ρ Q v t within 15 %, sideways under
  0.3 m/s; the shooter gets the same share of the nozzle's push back within 5 %; the water is billed at
  `WATER_PRICE_GAL` within 5 cents. HOW 2: the chipper's centre of mass rises 3.05 m (10 ft) within 0.6 m. HOW 3:
  the saw is planted on the bag and the chain bursts it.
- **Measured (2026-12-04, D202):** 25 / 25. **(D203):** 25 / 25; the chipper rises 3.13 m.

### FM-65 A drone hangs a tether over a limb; a water bag on it weighs on the limb and never touches the ground; flying into the rope brings it down

*Why (owner, 2026-12-03, D187):* a tether button on the drone hangs a rope over a branch; water bags (latex
balloons that never burst) tied to its end load the branch, and their tie point moves up the rope so the balloon
never touches the ground; crashing a drone into the rope breaks it and unloads it.

- **Scenario:** a level limb 3 m long and 20 cm thick, 4.5 m up. Player 1's drone flies (poses sent as the pilot's
  machine sends them) over the limb X m out and presses {tether}. A bag with W litres is tied on; 3 s later the
  drone flies out to the side, down to 2 m over the ground and level through the rope.
- **Parameters:** W 5 – 200 L (explore 0 – 900: past about 570 L the ball no longer fits under the rope's end), X 1 –
  2.5 m (explore 0.5 – 2.8).
- **Pass if:** the press hung a rope; its end hung at `TETHER_END` over the ground (5 cm); the load on the limb at
  the knot was the bag's weight (1 %); the limb gave under it; the ball's bottom stayed `BAG_CLEAR` (less 1 cm) or
  more off the ground; flying into the rope broke the drone, brought the rope down, and left the bag on the ground
  with all its water.
- **Measured on 2026-12-03:** 21 / 21 must points (60 L at 2 m: the limb gave 14 mm, the ball 63 cm clear).

### FM-66 Water balloons stretch into a teardrop as they fill, and burst full, when their branch falls, or when hit hard

*Why (owner, 2026-12-04, D190):* balloons morph from a sphere to a teardrop from 100 L to 1000 L; the hose put on a
balloon stays until removed; they burst at capacity, when a drone hits the rope or balloon, when the tethered
branch falls, or on a strong enough impact, splashing.

- **Scenario:** a level limb 3 m long and 35 cm thick (it carries a tonne without cracking); a tether 2 m out with a
  bag of W litres tied on. HOW 0: 4 s of nothing. 1: the hose put in it with the fill rate set to reach `BAG_MAX` in
  3 s. 2: the limb sawn through 0.3 m from the stub. 3: a 20 kg stone dropped from H m over the bag's top (bags are
  not bodies: the stone goes through it).
- **Parameters:** HOW 0 – 3, W 150 – 900 L (explore 5 – 990), H 0.15 or 2 m (explore 0.05 – 3).
- **Pass if:** the balloon's outline holds W (2 %); it is a ball up to `BAG_TEAR_W0` and drawn out past it (height /
  width at least 1 + half the stretch so far); it hangs `BAG_CLEAR` clear; left alone it does not burst; filled it
  bursts at `BAG_MAX` leaving the hose on the ground; sawn off, it bursts; a stone at 10 % over `BAG_HIT_V` bursts
  it, one 10 % under does not.
- **Measured on 2026-12-04:** 25 / 25 must points (a sawn limb's bag burst 0.07 s after the cut; a stone from 2 m
  burst it on first touch; 900 L is 1.66 times as tall as wide).

FM-65 since D190: flying into the rope bursts the bag instead of dropping it full, and the bag hangs whole for 3 s
first. 21 / 21.

### FM-64 G.O.E. radio boxes: each new G.O.E. gets one; {interact} on it from the ground takes him over

*Why (owner, 2026-12-02, D180):* radio boxes on the printer wall show who owns each G.O.E. and let anyone take him
over, reachable from street level.

- **Scenario:** the truck at (6, 0, 0). Player 2 has two G.O.E.s made on the printer. Player 1 stands on the ground
  on the passenger side, D from the truck's middle, level with radio K, looks at it and presses {interact}.
- **Parameters:** D 1.6 – 2.4 m (explore 1.5 – 2.8), K radio 1 or 2.
- **Pass if:** the G.O.E.s are on radios 1 and 2 in the order made; the prompt offered to take over the one on radio
  K; the press made player 1 his owner and left the other player 2's; the radio then said he works for them.
- **Measured on 2026-12-02:** 21 / 21 must points.

### FM-63 Handed to any G.O.E., wood and G.O.E.s go into the chipper and a downed person is set down by it and helped

*Why (owner, 2026-12-02, D178):* "let me pass it to an active GOE, even one not owned by me, who takes it and walks
it to the chipper. GOE drops players nearby, but attempts to feed other objects to the chipper."

- **Scenario:** a chipper at the origin; player 2's G.O.E. (switched on) stands 8 m out from its mouth, player 2
  beside him. Player 1 stands 1.5 m further out holding WHAT, looks at the G.O.E. and presses {interact}, all
  through the input. Wood in anyone's hands is judged by INV-3 as from 0.5 m above where it is (as in the loader's
  tests: a walk's jerk on a light round).
- **Parameters:** WHAT 0 (a loose round, 0.3 m x 1 m), 1 (a switched-off G.O.E.), 2 (a person DOWN). KNOCK 0 or 1:
  1 s after he takes it, it is torn out of his hands and thrown 2.5 m/s aside (D179).
- **Pass if:** the prompt offered "hand to G.O.E."; the press put it in his hands and out of player 1's; WHAT 0: he
  fed it and it was chipped; WHAT 1: he put the G.O.E. on the winch; WHAT 2: he let go of them within 3 m of the
  chipper's salad rack and they were healed; KNOCK 1: he picked it up again; all within 40 s.
- **Measured on 2026-12-02:** 21 / 21 must points (chipped 3.6 s after the press, 4.9 s knocked; on the winch at 2.3 s; set down
  1.9 m from the rack and up again at 5.1 s).

### FM-60 A switched-off G.O.E. goes away on the truck, or is winched into a chipper and chipped part by part onto a gray pile

*Why (owner, 2026-12-01, D169; reworked 2026-12-02, D175):* a way to get rid of G.O.E.s; chipping him works as
chipping logs does.

- **Scenario:** WAY 0: a switched-off G.O.E. dropped lying in the log truck's bed, last handled by player 1.
  WAY 1: 0.3 m3 of wood chips lie where the chipper's chute blows; player 1 holds a switched-off G.O.E. standing
  by the chipper's mouth and presses {interact}; once he is on the winch his power button is pressed and a second
  player goes DOWN nearby. Three more G.O.E.s stand far off, so GOE_MAX are out.
- **Parameters:** WAY 0 or 1.
- **Pass if (WAY 0):** he is gone within TRUCK_TAKE_T + 1.5 s.
- **Pass if (WAY 1):** the prompt offered "feed G.O.E."; the press put him on the winch; he never came on (button,
  rescue routine); all four of his parts were chipped, at no fewer than 3 distinct moments; gray flakes came out;
  CHIP_BOT_V of gray chips lie on a pile of their own and the wood chips are as they were; his hard hat lies on
  the ground; he is gone within 20 s.
- **Both:** player 1 got that way's sticker; with GOE_MAX G.O.E.s out the printer had no free slot before, and has
  his after.
- **Measured on 2026-12-02:** 19 / 19 must points (WAY 1: in the rollers 0.5 s after the press, head first; head,
  arms, torso, legs chipped from 2.5 s; gone at 4.3 s).

### FM-59 G.O.E. printer: the button prints one, the plate tips him onto the ground switched off; the stool seats a player

*Why (owner, 2026-12-01, D167; reworked 2026-12-02, D170):* the truck prints G.O.E.s instead of racking them; he is
real before he leaves, and the plate tips him off; a stool on the driver's side of the wall.

- **Scenario:** the truck at (6, 0, 0) facing +x. WAY 0: a player on the passenger side (+z) looking at the
  printer's pedestal presses {interact}, and again a second later; run until a G.O.E. exists, then 5 s more.
  WAY 1: a player on the driver's side (−z) looking at the stool presses {interact}, then {jump} a second later.
- **Parameters:** WAY 0 or 1.
- **Pass if (WAY 0):** the prompt offers "print a G.O.E."; he exists GOE_PRINT_T − 1.6 s after the button (−0.1 /
  +0.3 s); the second press made no second one; he is switched off, unhurt, owned by the presser, his middle within
  0.95 m of the ground, more than the truck's half width out on the passenger side; the presser got the 'print'
  sticker.
- **Pass if (WAY 1):** the prompt offers "sit"; the press seats the player up on the bay; {jump} gets them up and
  down onto the ground more than the truck's half width out on the driver's side.
- **Measured on 2026-12-02:** 19 / 19 must points (made at 4.43 s, lying 3.1 m out; stood up 2.6 m out).

### FM-57 Grapple loader: its roll cage rolls it back onto its wheels

*Why (owner, 2026-12-01, D160):* a roll cage like the chipper's.

- **Scenario:** flat ground; the loader put down 2.2 m up turned ROLL about
  its length and PITCH about its width, no one on it; run until still.
- **Parameters:** ROLL 70 – 180°, PITCH −80 – 80°.
- **Pass if:** back on its wheels (up axis within 15° of vertical) and at rest.
- **Measured on 2026-12-01:** 21 / 21 must points, 200 / 200 explore.

### FM-58 Grapple loader: a drone flies through the gaps in its roll cage, not through its bars

*Why (owner, 2026-12-01, D165):* drones crashed into the empty space inside the cage.

- **Scenario:** the loader parked upright; a drone's disc flown level from 1 m
  outside the cage to 0.3 m inside it, through the gap between the hoop across
  (90°) and a corner bar (45°), at PHI round from the nose and ANG down from the
  top; then the same flight aimed at the corner bar; then straight down onto the
  top where the bars meet.
- **Parameters:** PHI 60 – 72°, ANG 42 – 72° (the disc's edge clears both bars
  and the chassis).
- **Pass if:** the gap flight touches nothing, the bar flight and the top
  flight touch the cage.
- **Measured on 2026-12-01:** 21 / 21 must points.

### FM-55 G.O.E. switched on while tipped over gets up smoothly

*Why (owner, 2026-11-30, D151):* power-on should have him right himself
smoothly, not snap upright.

- **Scenario:** a switched-off G.O.E. dropped at the origin, turned TILT
  backwards about his right then ROLL about his front, settles for 3 s (on his
  back, side, front or head); his owner stands 4 m off. His power is switched
  on and the run goes on until he stands (8 s at most).
- **Parameters:** TILT 20 – 180°, ROLL 0 – 90°, SLOPE −8 – 8° (a slab under
  him tilted about x; D158: a street's camber left him stuck).
- **Pass if:** he stands on his legs; within 4 s; under 8° from upright when
  he turns into the standing capsule; it moves him under 0.15 m; he turns no
  faster than 1.5 × GOE_RISE_W; unhurt.
- **Measured on 2026-11-30:** 21 / 21 must points; up in 1.4 – 2.2 s,
  at most 2.3 rad/s. 2026-12-01 with SLOPE: 25 / 25 (5 / 25 before D158).
### FM-56 A player knocked DOWN goes limp, and a salad gets them back up smoothly

*Why (owner, 2026-11-30, D152):* downed players ragdoll like a switched-off
G.O.E. and right themselves like his power-on once healed with a salad.

- **Scenario:** a player on flat ground moving at V takes a DOWN impact
  (players.impact). 4 s later they are healed (players.heal, what a salad
  does), and the run goes on until they stand (8 s at most).
- **Parameters:** V 0 – 3 m/s.
- **Pass if:** limp (a box) once DOWN; toppled (≥ 60° from upright) 4 s on;
  stands within 4 s of the heal; under 8° from upright at the switch; it
  moves them under 0.15 m; turns no faster than 1.5 × GOE_RISE_W.
- **Measured on 2026-11-30:** 19 / 19 must points; lying at 90°, up in
  1.4 – 1.6 s, at most 2.3 rad/s.
