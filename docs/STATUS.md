# Status

Last updated after the engine tests (Testing menu, docs/TESTS.md) and the
fifth round of owner feedback (ESDF controls, no tools, held lanyard / let
go, punch).
Keep this file current.

## How things were checked

The fibre model now has automated tests: main menu → Testing, or headless
`?test=all&mode=must` (docs/TESTS.md section 8). The rest of the game still
has none. Everything marked "verified" below was
exercised in headless Chromium by scripts driving the real sim — through the
same input structure a gamepad or mouse produces where noted, otherwise by
calling the sim directly. **Nothing has been played by a human or run on a
Steam Deck.** Feel, comfort and tuning are unknown; in particular nobody has
yet swung the saw with a real mouse.

## What works (verified)

| Area | State |
|---|---|
| Page | Loads with a clean console; starts in first person with bark on and foliage at 0.7 (the test viewer starts with bark hidden, D64). |
| Fibres everywhere | Every segment has a bundle (≈ 2000 fibres on the demo tree), solved every tick, drawn and coloured per fibre: yellow → red (compression), → blue (tension), → green (bending in a live bundle), dark (snapped). |
| Bending | Every fibre stretches or shortens with the force on it (separate tension and compression deformation); each segment's end disc is placed and tilted from its fibres' lengths; severed fibres do not count; loads are taken on the bent shape, so tilt can cascade. Demo limb tip: ≈ 3 cm low at rest, ≈ 11 cm with an 85 kg climber far out, ≈ 60 cm with both deformations at 3 %. Back-cutting 80 % of the trunk with no notch: the lean fed itself and the worst fibre went from 8 to 30 MPa with no further cutting. Fibres are drawn individually between their own ends. Clients compute the same shape. |
| Stickers (D213) | Helmets hold 30 stickers; one more peels off the oldest. Sorry, Not Sorry! (A+) with a 100% and no Sorry; Honest Mistake (evil ghost) for every Sorry the map allows in one job. Checked headless: award logic and the dialog. |
| Tuning copy (D193) | Tab menu "Copy changed settings" copies every non-default setting as `NAME = value` lines. The saw prompt shows the wood's thickness where you look (cm, or inches when imperial). |
| New tree | Height, trunk diameter, branch density, branch length, fibre density, fibre segment length and seed are in the Tab menu; "Grow tree" rebuilds the world from them. Host, client and late joiner agree afterwards. Tried: an 18 m, 0.9 m, dense tree (capped at ≈ 900 segments, 13 000 fibres, ≈ 3 ms per step) and a 6 m sapling with 21 fibres across. |
| Lanyard union length | In the menu ("Shortest branch that stops the lanyard"). |
| Overload | A 400 kg test load far out a limb: bundle goes live, limb bends ~0.25 rad on stretched fibres, the next bundle in goes, it comes free; climber rides it down at free-fall speed and is hurt. |
| Limb cuts (direct fibre severing) | Top cut only: bottom fibres hold as a strap and the limb swings. Undercut then top cut: parts clean. |
| Felling (direct fibre severing) | Notch toward the lean + back cut: tips over on an 11-fibre hinge over ~2.5 s, fibres snap progressively, comes free, lands along the notch line. Back cut against the lean: kerf closes (pinch), tree stands. Straight through: free, slides off toward the lean. |
| Saw (through input) | Plant on the wood looked at (bar across the stem, feed toward its heart); press feeds it in and severs fibres at `CUT_RATE`; pivoting swings the bar in the cut and tilts the cut plane. A square cut pressed and pivoted through the trunk took ≈ 15 s and the tree came down. Plants on a rope when looking at one and cuts it; cuts lanyards. Bar length fits the wood (D128): headless, planted on a 1.18 m trunk it was 1.18 m, on a 0.58 m limb 0.58 m, on a 4 cm twig 0.4 m (the minimum). When the bar gets pinched, everyone gets a toast ("Sam's saw is pinched: the kerf closed on the bar"), at most once every `PINCH_TOAST_GAP` (10 s) per player (D148). |
| Fibre drawing | Fixed: fibres were drawn mis-rotated on every stem that was not near-vertical (crown looked disconnected). They now sit exactly where the physics has them. |
| Bark | Built from the fibres: a kerf is a slot, a notch is a missing wedge with pale wood inside. `Bark visibility` in the menu blends bark over fibres. Fitted around the fibre boxes as drawn (D64): no fibre shows through on thin twigs (checked on every segment of the demo tree). |
| Tab menu | Sliders + number boxes for sensitivity, inverted look, bark/foliage/fibre display, fibre strengths, cutting rate, climber and rope values. Changes apply live and persist across reloads. The action buttons (buy chipper, buy bin, grow tree, respawn) sit at the top and close the menu when pressed (D115). |
| Draw distance (D73, D165) | `DRAW_DIST` (150 m) is the far plane, fixed: it no longer rides down with the frame rate (owner, D165). A drone's preset view may push it further to reach its subject. Sky-coloured fog from `FOG_START` (0.3) of the distance hides the clipped edge; `AUTO_FOG` off removes the fog. All in the Tab menu under View. |
| Day, night and moon (D76) | Host clock, 20 min a day by default (`DAY_LENGTH`), synced to clients in aux. Sun and moon cross the sky; the moon goes through 8 phases (`MOON_DAYS`) and moonlight and night glow scale with how much of it is lit; stars at night; sky and fog colour follow the time of day. Headlamps on every player at night. Tab menu: Day, night and moon (with a skip-ahead button). Headless: full, crescent and new-moon nights drawn as intended, a joined client stayed within a second of the host's clock and lit both headlamps. Not tried on real hardware. |
| World seed (D82) | One word (random eight letters, alternating consonants and vowels, rerolled past a rough word filter) drives the tree, ground and yards. Lobby and Tab menu boxes, New button, "This world" line. Checked headless: the word sets all three seeds; host and client (local PeerJS) agree on the world and both menus show the host's word; smoke 18 / 22 (FM-05, 12, 13, 20 as before). Clouds drift at 0.6 m/s. |
| Word of the Day seed (D214) | The lobby's seed box starts with a Wiktionary Word of the Day picked by the local date, from a 366-day list in the repo (`model/wotd.js`: 2025's 365 words shuffled by `tools/bake-wotd.mjs`, Feb 29 "leapling"); New picks another day's word. Real words go through a whole-word rude check (D82's anywhere match rejects about half of real words). Empty list: falls back to D82's made-up words. |
| Streets (D92) | Asphalt-coloured with a dashed centre line, level across and at most about a 2 % grade along (seed bamitoro and a test spec), blending into the hills over 3 m. Host and a joined client build the same streets. Smoke 18 / 22 as before (FM-05, 12, 13, 20). |
| Sidewalks (D211) | Each side of a street, 50 %: a 1 m grass verge then a 1.5 m concrete sidewalk the whole length, level with the street across. Driveways stop at the sidewalk and cross the verge to the street; poles and hydrants stand in the verge; no hydrant on any paving but asphalt (seed a10 had one in a driveway). Sidewalk slabs crack and count toward Sorry, Ground!. Headless: smoke results as on main (FM-10 flaked once under load, passed 3/3 alone); two-tab join not run (the local PeerServer would not install). |
| Rigging gear in the owner's colour (D133) | The block, friction device, block sling and the tie on the branch (knot and hitch) take the shirt colour of whoever set the block (`rope.by`); the rope stays cream. Headless with a local PeerServer: host (red) set a block, both tabs drew it red; a joined client (blue) set one, both drew it blue. Smoke 18 / 22 as on main (FM-05, 12, 13, 20). |
| Prices for consumables (D192) | Tube salad $5 when eaten, a burst water bag $1 per litre of `BAG_MAX` ($3,000), hose water $0.01 per US gallon as it fills a bag, a G.O.E. $480 when printed and $480 back when the truck takes him away; all in the Tab menu. Headless: each charge measured off the cash, a joined client (local PeerServer) showed the same cash. |
| Driveways, parked cars, cracking streets (D138) | Driveways of concrete slabs from the street on lots with room (seed bamitoro: 6 driveways, 4 cars), cars parked on some. Headless: a log dropped on a car smashed its four parts ($4 000 each, toasts), one on the street cracked it, one on the driveway cracked a slab; rubble and a pothole drawn past their thresholds. A joined client (local PeerServer) built the same driveways, cars and street patches and saw the host's crack. Smoke 18 / 23 (FM-05, 10, 12, 13, 20; FM-10 passes run alone, so a timing flake under load). |
| Grapple loader and log truck (D129, D130, D137, D139, D140, D142, D160, D165, D215) | A green stand-on skid steer with short arms and an over-and-under claw, parked in the street in front of the lot with every new tree. One button: grab and lift overhead / let go and lower, turning round mid-motion on a press (animation; only the loader is physical). The prompt says what is in the claw before you press. FM-50 drives it as a player would (get on with {interact}, drive up to a round, grab, drive to the truck, let go): 25 / 25 over radius 0.3 – 0.55 m, length 0.8 – 1.6 m, turned 0 – 40°. A stump no taller than 1.2 m is ripped out roots and all, leaving a dirt patch (D139); FM-51 21 / 21. With no wood in its jaws it picks up the chipper, a chip bin, a player or a G.O.E. and puts it down unharmed (D140); FM-52 and FM-53 19 / 19 each. It tears a 1.5 m length out of a utility pole, leaving a stub (D142); FM-54 19 / 19. The chipper and its bin now start in the street behind the loader. D160: stumps up to 2 m come out, and what is in the claw meets nothing until let go. D215 (owner): no roll cage. 75% of its mass is a ballast low in the chassis, below the wheels' centres, and it is never let tip past 90° in any direction, so it always rolls back onto its wheels: FM-57 21 / 21 random drops (rolled 0 – 180°, pitched ±90°), FM-58 25 / 25 flung spinning (3 – 10 rad/s, thrown up to 4 m/s), all upright within 5 s. Flat ground only. Not driven by a human since D137: speeds and turning untuned. |
| Clouds (D79) | Host drifts cloud cover between clear and overcast (`CLOUDS` -1) or holds it (`CLOUDS` 0..1), sent with the clock. Cover dims sun and moon light, softens shadows, greys the sky and fog, hides sun, moon and stars, and thickens a drifting cloud layer. Tab menu: Day, night and moon. No rain. Headless: clear, broken, overcast, sunset and night all render as intended. |
| Far tree line (D98) | A dark band of tree crowns round the horizon, with a hazier ridge behind, so the yard reads as a clearing in a wooded valley. Its colour is the sky's darkened (`FOREST_DARK`), so it is dark at night and silhouetted at dusk; its foot fades into the fog. `FOREST_HEIGHT` 25 m at `FOREST_DIST` 300 m (about 5 degrees), `FOREST_MIST`. Tab menu: Day, night and moon. Headless: day, dusk, night and overcast render as intended. Not tried on real hardware. |
| Job tree seated on the finished ground (D136) | The job tree is rooted at the origin, and the ground used to be set to 0 there before the house pads and street blends were laid, so near a street or a house its base could float (up to 0.84 m in 14 seeds) or sit buried. Now the finished ground is shifted so its lowest point round the trunk base is `ROOT_SINK` (5 cm) above it, the same rule as the yard trees and poles. On a ledge the uphill side buries the trunk up to about 1 m. Headless: 7 seeds all seat at 5 cm; a joined client builds the same ground; smoke 18 / 22 (FM-05, 12, 13, 20, the same on main). |
| Tree anywhere on its lot, pruning (D113) | The job tree stands anywhere in its lot (its leaning trunk up to pole height 0.3 m inside the lines, 0.6 m from houses, sheds and the chipper), so it can be right by a fence, the street or the house; other trees share its lot in 183 of 200 plans (113 before). Branches that would grow into a build, a power line, another trunk or the ground are cut off at planting, the job tree on the host, the yard trees through a `prune` event. Planning and pruning take about 25 ms. Headless: host and a joined client agree on the cuts; smoke 18 / 22 (FM-05, 12, 13, 20 as on main). Not tried on real hardware. |
| Power lines (D110, D114) | Utility poles every 35 m along the streets, North American style: braced crossarm, three phases and a neutral pole to pole, transformer cans with service drops to the houses (D114). Lines are simulated on the host and sent in aux; a sawn pole hangs on its lines (3–10 kN, break 30 kN), a dropped tonne log snaps one. Poles can be sawn, felled and climbed (D115); waking one no longer rings its lines up and snaps its crossarm (D116). Touching a line hurts and throws a player back, a second touch puts them down. Spraying a live line with a fire hose shocks the player holding it the same way (D210; the neutral doesn't). A snap makes a bright white flash with a halo; downed ends spark. 30 s after a line first comes down its ends stop sparking, but it still shocks (D112, D122; checked headless, and the count carries over a host handover). Headless: host and client agree on the points and a handover keeps broken lines. Smoke as before (FM-05, 12, 13, 20 fail on main; FM-10 noisy). Not tried on real hardware. |
| Lanyard (through input) | Spur in = lanyard on. Stops at unions. Hands + interact on another stem moves it there. Let go = fall. Reaching the ground takes the lanyard off and puts you down standing 1 m further back from the stem than you hung, clear of everything and not under a roof, with no fall (D100, D131). New players and respawns are never put inside a house or shed (D131). |
| Rigging | Block, tie-off, friction device as before. 55 kg limb with 1 m slack peaks ≈ 5.3 kN, is caught, and lowers when the tail is eased. Rope is a 3-D tube. Rope over wood (D125): the line wraps the trunk and limbs instead of passing through them (headless: a line tied on the far side of the trunk wound round it, and stayed outside the bark, within 1–3 cm, while the tied limb fell and swung); block on a sling, knot and device on the bark; a joined phone-sized client drew the same contact points. Not tried on a real phone. |
| Cracked wood, wood inside wood (D127) | Wood cracked off the tree but still held by fibres can be spurred into, lanyarded onto and climbed past the crack, up and down (headless: trunk cracked at 3 m, a climber went from 0.4 m to 7.8 m and back down and landed; before, they stopped at 3.15 m). A limb that becomes its own body while inside other wood (treegen grows some through the trunk) no longer gets pushed out at hundreds of kN: seed oak with the chipper on the rope, contact was 360 kN and snapped a second limb, now no spike and no second break. 20 chipper-on-rope runs (5 seeds, block 5–17 m): the trunk held every time (measured before this change), so the tree breaking was limbs and cracks, not the base. Smoke 18 / 22 as on main (FM-05, 12, 13, 20; FM-10 passed alone); a second tab joins. Not played by a human. Open: fast-changing rope wraps can pump the rope's rest length past CHIP_PULL so the feed stops pulling. |
| Network | Host, client and a late joiner agree on fibres cut, pieces, live bundles and rope. Tested against a **local** PeerJS server only. |
| Concrete pavers (D49) | Basket weave in a circle of half the tree height (5.5 m on the demo tree). Numbers below were measured on an earlier, larger square: A player dropped from 1 m: no damage; from ≈ 4 m: 4 units on one paver and DOWN. A 93 kg limb cut at 4 m: 2 units. Felled demo tree: the crown tip hit one paver for 28 units. Cracks at 1, 2, 4, 8, 14, 20, 27 units grow as intended; 35 and 80 are gravel. Host, client and a late joiner agree on damage and draw the same cracks. Headless only. |
| Tube salads, more chippers (D95) | Headless (Playwright, solo with a second player added on the host): looking at the rack, R took a salad (prompt "take salad"), left mouse ate it and HURT went to ok; another salad given with R to a DOWN second player brought them to ok with one toast. Phone (Pixel 7 emulation, ?touch): Action said "Take salad", then an "Eat salad" button appeared and a tap ate it. Buy a new chipper: cash -$5,000, a second and third chipper parked 5-6 m from the first, clear of fences and the house; grabbing chipper 2's grip towed it (its brakes off); wrecking it left chipper 1 whole; a world packed for a joiner kept both units and the spend. Respawn player from the Tab menu got a DOWN player up. Not checked: two real tabs over PeerJS (no local PeerServer here), feeding wood into a bought chipper. |
| Wood chipper (D57, D58, D63, D66, D67, D70, D91) | Parked 3 m outside the paving, hopper toward the tree. Holding loose wood, R at the chipper feeds it: a 25 kg limb went in and was chipped in ≈ 2.5 s, leaving a 0.07 m³ pile. A rigging line tied to it went into the rollers when its knot reached the drum; with the rope over a block 4.7 m up the trunk, the rollers dragged the 600 kg chipper 9 m to the trunk and hoisted it 2.2 m, holding 15 kN until the rope came free. Cutting the fed rope, taking the block down, or the block's limb tearing off each ended the feed, and the rest of the rope went into the chipper. A new tree put it back, with no chips and no rope, and fresh pavers. R at the grip tows it (1.7 m in 5 s from rest, turns about its axle); let go and the brakes hold it. Host, client and a late joiner agree on piles, the fed rope and the chipper's pose. Headless only. Feeding pulls wood to the hopper mouth first, then down the throat. A limb started 2.2 m beside the truck was only chipped inside it. Picking up chips: 40 L came off a pile with R, and R again put them down. A 1 t log dropped 4 m on the chipper crumpled it into 17 loose parts (256 kN against 120 kN). Being dragged into the trunk by the rope feed (66 kN) did not. Respawn chipper in the Tab menu gave a whole one back and kept the piles. With the capacity set just under a 25 kg limb, the rollers seized at the drum and held it still (under 0.08 m in 2 s) with one toast; splitting it into 7 kg and 9 kg parts let the inner part chip at once and dropped the sawn-off outer part. Dropped 0.3 m onto the paving it cracked one paver, from 1.5 m two; parked, respawned or rolled across it, none. Dropped on the shed it smashed it. Fed from 1.2 m behind the mouth: 5 kg and 25 kg branches, an 81 kg log and a 136 kg limb all chipped completely with the wood peaking at 1-4 m/s (before D70: flung at 42-58 m/s, and the log and limb never went in); a 307 kg log went in and seized. Self-righting (D91): a roll cage dome and a low centre of mass; dropped on its roof or side on open ground (flat or a 6° slope) it rolled back onto its wheels 18 of 18 times, in 2.5–11.5 s; on its hopper end it still stays. Axle under the drum (D120): a steady load on the winch tipped it at about 60 kg before, now it holds 280 kg and tips at 340 kg (seed maple, headless). |
| Chipper floodlights (D120) | Headless screenshots at night: two pools of light on the ground either side of the hopper; with the chipper chipping they dim and flicker; after a wreck they are out. By day they are off. Host and a joined tab (local PeerJS) both load with a clean console. Smoke 18 / 22 as on main. Not seen on real hardware; brightness unreviewed. |
| Start-screen camera (D121) | Dragging down on the start-screen player lifts the camera from the default view to 80° above the horizon, closing in on the helmet near the top (stickers visible). Focusing the name box turns the tag to you and eases in on it; blurring eases back. Headless screenshots at desktop size; console clean; smoke 18 / 22 as on main. Not tried on a real phone. |
| Chip bins and progress (D93) | A 96 gal bin is parked by the chipper's drawbar on the chute side. {interact} on the lid swings it open (it comes to rest on the handle bar, ≈ 198°) or shut; it flops when the bin is shoved. {interact} on the handle bar holds it; walking away tips it onto its wheels and tows it (9 m in 6 s). Chips landing in an open bin's mouth (bin wheeled under the chute) went in: 9.6 kg branch, 0.027 m³ made, 0.027 m³ gone, no pile; shut, they made a pile as before. Carrying chips at an open bin, {interact} tips them in; at a shut one it opens the lid. Tab menu "Buy a new chip bin" puts one down in front of whoever pressed it (a joined client's press worked). HUD under the status line: "Chopped: x%, Chipped: y%, Chucked: z%" (D141; was "Tree chipped" and "Chips in bins"), red / amber / green / blue at 60 / 90 / 99 %. Host, client and a late joiner agree on bins, lid poses and progress (local PeerJS server). Smoke 18 / 22 as on main. Headless only. |
| Shed (D59) | Put up 3 m outside the paving opposite the chipper's chute, door toward the tree: 40 boards, one module. A 127 kg log dropped 3 m onto the roof (62 kN) smashed it (boards then landed up to 4.4 m away with the D59 scatter kick, since removed); dropped 0.5 m (27 kN) it still broke; a 42 kg log from 1 m (12.5 kN) did not. Two sheds glued one on the other (kind `stack`, console only): a log thrown into the lower one smashed it, the upper one fell intact and broke where it landed. A new tree put it back intact. Host, client and a late joiner agree on where the boards are. Headless only. |
| Fences (D60) | A run each of two-rail (4 sections), split rail (3) and 6 ft privacy (4), 3 m outside the paving. A 127 kg log dropped 3–4 m on a section broke that section only (50 kN); a 42 kg log from 1.6 m (8.5 kN) broke nothing. Broken modules (shed and fences) now slump with no scatter kick (D60). A new tree puts them back. Headless only. |
| Hillier ground, grade, retaining walls (D204) | Hills are three tunable octaves (swells 6 m trough to crest at 45 m, smaller hills 1.5 m at 20 m, bumps 0.4 m at 9 m) plus a 5 % grade falling from northwest to southeast; typical swells come out about 3.5–4 m (12 ft), the biggest about 6 m. 25 % of the ledges (D216; was 75 %) get breakable concrete block retaining walls, rolled once per whole ledge so a ledge is walled along all its length or bare, with short soft stretches bridged (D205; about 80–290 sections in the yards on 3 seeds), left out where houses, sheds, fences, cars, paving, trees, poles, streets or the trunk are. A 600 kg box dropped at 8 m/s on a wall broke 3 sections; the blocks slumped forward and the backfill stayed. Lots, streets, houses (foundations 0.45–1.3 m), cars, the tree's seat and the spawn checked on 3 seeds; host and a joined client build the same walls (local PeerJS server; the join world now goes in parts past 60 000 characters, D205); console clean. Smoke 38–39 / 49, the same failures as main (FM-10 passes alone; it failed once in the full run). Headless only. |
| Ground: hills and ledges (D62) | A seeded height field (200 m, 0.5 m cells) with hills, winding 0.8 m ledges that ease into walkable slopes in places, and level pads for the tree's yard, the shed and the chipper. Settings under "Ground" in the Tab menu, applied by Grow. The collider matches `heightAt` to 2e-5 m over 2000 rays. Sticks, poles and logs dropped at 0–20 m/s on about 20 steep spots per run, 4 runs: none fell through (they did before soft CCD). The tree cut straight through on 13 grounds lands on the slopes; the worst wood point was under 0.05 m into the ground on 12 of them and 0.32 m (a thin twig tip, pressed in under the crown) on one. A walker crossed 58° ledge faces; stepping off one ledge shook them once. Jumping again while sliding on a ledge face (D68): 23 of 30 scripted ledges climbed by walking at them and jumping every 0.4 s; about a third of tries got briefly shaken by hitting the face or falling back; shed walls still can't be jumped up. A log dropped on the privacy fence on a slope broke 3 sections, boards settled on the ground. Chipper settles on its wheels on its pad. Solid ground (D88, D96): a branch put down with its butt 0.3 m under the surface was lifted out at 0.6 m/s within 3 s and dragged normally (before: it sank to 0.9 m and a pull of 1.5 times its weight barely moved it); full-tree fells on 3 seeds land as before. Host, client and a late joiner build the same ground, also after Grow with a new seed (local PeerJS server). Engine tests keep flat ground; smoke run 18 / 22 before and after (FM-05, 12, 13, 20 fail as before). Headless only. |
| Debris freezes (D94) | Loose boards and groups from a broken structure become scenery `DEBRIS_FREEZE` s (60) after the break, once slower than 0.3 m/s (at 120 s regardless): no body, no collision, drawn where they lie. Smashed shed: 77 → 37 Rapier bodies. Host, client and late joiner agree on the frozen poses (local PeerJS server). Smoke 18 / 22 as before. Headless only. |
| Yards (D65, D69) | The tree's lot is now an ordinary lot (width 26 / 19 / 12 m at density 0 / 0.5 / 1, seed 1), with paving round the trunk only when the plan gives it (a circle or a square), a shed by the ordinary rules, and the chipper parked where it fits, or in the street on small lots (density 1). Checked headless: smoke 18 / 22 as before, host / client / late joiner agree.  A neighbourhood round the tree, planned from `YARD_SEED` and `YARD_DENSITY` (Tab menu, "Yards"): blocks of lots between streets; houses (one or two storeys, some L-shaped) as one glued module per room on a concrete foundation, with paver porches and sidewalks; patios; sheds; fences of one style per lot round sides and back, sometimes the front. Density 0 / 0.5 / 1 at the defaults: 5 / 10 / 15 houses, 17 / 37 / 49 builds, about 4 000 boards as 1 800 colliders. A 300 kg log dropped 3 m onto a roof broke the two rooms it hit; the rest of the house stood. A 60 kg log from 1 m broke nothing. The tree, its paving and the chipper now sit on the natural ground (no pad); the chipper's brakes hold it on a 6.5° slope (it crept 0.8 m in 20 s before). Step cost with the default yards ≈ 0.45 ms against ≈ 0.25 ms on main. Smoke run 18 / 22 (FM-05, 12, 13, 20 as before; tests keep flat ground, now with no builds). Host, client and a late joiner agree on the builds and on rooms broken (local PeerJS server). Headless only. |
| Other trees in the yards, the X (D74) | 15 trees at the default yards (8–16 m), drawn on every machine from their shape numbers, with only trunk colliders. A bot holding the saw at one 1.1 m away woke it (23 segments, 339 fibres at 60 mm) and planted the bar; 10 s of pressing cut 35 fibres. Holding {interact} at another woke it and spurred in. The wood grown on the host matched the skeleton drawn on a client exactly. Host, client and a late joiner agree on which trees are awake and on the X (local PeerJS server). Step cost: none measurable while dormant; all 15 awake, median 1.5 → 3.9 ms. The orange X sits 1.2 m up the job tree on the street side and follows the bark. Smoke run: FM-05, 12, 13, 20, 22 fail as on main (FM-10 failed once in the full run and passed 2 of 2 alone, timing). Headless only. |
| Frosted windows, weeds (D77) | House windows are opaque frosted glass. Tufts of long grass along the foot of fences, sheds, houses and round every trunk (job tree and the other trees), on by default, Tab menu → View: Weeds, density, height, distance. About 10 400 tufts at the default yards, built in ≈ 30 ms, not drawn past 60 m. Host and a joined client draw the same 10 418 tufts (local PeerJS server). Smoke run: FM-05, 12, 13, 20, 22 fail as on main; FM-10 failed (timing, as before). Headless only. |
| Leaving (D78) | In a game, Back / swipe-back pops an entry of the game's own and asks "Leave the game?" (Stay / Leave); a second Back is asked too; closing the tab asks through the browser (not on iOS). Pull-to-refresh and Chrome's overscroll swipe-back are blocked in CSS. Checked in headless Chromium: Back asked, Stay kept the game, Leave went to the previous page, `?solo` armed at the first tap, the test viewer still closes on Back. Not tried on a real phone. |
| Hidden whole bundles (D80) | Under solid bark, fibre bundles that are whole and shut in on both ends are not drawn; a cut, a split end, a twig tip and their neighbours still are, and see-through bark (test viewer) draws everything. Play tree: 13 558 → 748 fibre boxes; software GL frame 150 → 117 ms at the trunk, 133 → 83 ms looking into the crown. A third of one trunk segment cut: 748 → 1 498 boxes on host and joined client alike (local PeerJS server). Smoke run 18 / 22 (FM-05, 12, 13, 20 as before). Headless only. |
| Hopper winch, budget and wages (D87) | Feeding puts the grab rope on a winch inside the hopper's top lip; the rollers take the wood as soon as any of it is past the mouth. Headless: 0.3-57 kg branches from 2 m behind or beside all went in; 57 kg chipped in ≈ 9 s sim time. Budget $30,000 at defaults, $5,000 for 18 ft × 0.8 m ($3,500 / $8,000 at density 0 / 1); wages $7.50 per player per game hour (100 s of play at 1 player: $15). Status line shows cash and the wage math, Tab menu the budget math. Smoke 18 / 22 as on main; host and joined client agree on cash. Headless only. |
| Neighbours' trees cost money (D97) | Once a yard tree has woken into wood, sawing into it costs `YARD_CUT_COST` ($3,000 per m² sawn through, each fibre once), wood that comes off it for good costs `YARD_LOSS_COST` ($3 per kg, with the sawing that took it off on the same toast), and the first time half its wood is off it counts as felled: `YARD_FELL_COST` ($5,000) more. All three in the Tab menu under Money. Headless (seed oak): an 11 kg limb sawn off $60, a third of a stem sawn $294, the 2,109 kg tree sawn through at the base $12,350. Smoke 18 / 22 as on main; host and joined client agree on cash. Headless only. |
| Quieter HUD, stacked on phones (D99) | Network and debug figures (fps, ping, loss, wage math, network box) are off by default behind "Network and debug info on the HUD" in the Tab menu. HUD lines stack in a top-left column, and on touch the prompt, rope line, network box and toasts join it under the status lines, clear of the gear. Checked headless at 864x400 and 390x844 with every line showing; smoke 18 / 22 as on main (FM-05, 12, 13, 20); a second tab joins. |
| Continue as host (D104) | When the host goes (6 s of silence, or the connection closes) every player gets "Continue as host" and keeps trying to rejoin. The one who takes over rebuilds the sim from their copy of the world and registers the same room code (or `CODE-2` while the old one is held); the others come back as themselves. Headless, 3 tabs, local PeerJS: host tab closed, the taker hosted in the same room, the third player rejoined with their own player, a climber kept climbing, a limb on a live hinge still hung. Not restored: speeds, a chipper mid-feed, broken-structure debris collisions, rope or wood in hand. Smoke 18 / 22 as on main (FM-10 failed once in the full run, passed 2 of 2 alone). Not tried on the public signaling server or a real LAN. |
| Stickers (D105–D112, D123, D154, D166) | The start screen shows you (whole body, blinking, swaying; drag turns it) with your name, shirt and stickers as you type. The host hands out stickers: tree (brown / yellow / green at 60 / 90 / 99 % of the job tree chopped into pieces the chipper can take; only players who did 10 % of the sawing), chipper (bronze / silver / gold at the same shares chipped; only players who fed 10 % of it), 100% (99 % chipped and in bins; only players who put 10 % of the chips in bins), Sorry, House! / Shed! / Fence! / Chipper! ghosts (your wood or runaway chipper broke one), Oops! and Sorry! (you sawed through your own / someone else's lanyard; Sorry! once ever), Rigged (on spurs, sawed free rigged wood), Soft landing (on the rope, let 600 kg+ down with nothing damaged for 10 s), Going down! and Look out! (sawed free wood you / someone else was lanyarded to; Look out! once ever), Sorry, Tree! (sawed down a neighbour's tree), Bankrupt (cash below zero, everyone, once a job), Sorry, Electricity! (you sawed a power line, or your wood brought one down); Sorry, Ground! (you cracked $100 (STICKER_GROUND) of pavers, driveway or street in a job, by landing hard on it or with wood, a chipper or a loader you sent; D149); Stump puller, Gotcha! and Logged! (driving the loader: ripped out a stump, picked up a player, took a log in the claw; D166), Timber! (your saw went through the job tree's trunk; D166); 100% is gold if cash is still above zero, skull (you went DOWN, once a job), salad (you ate 3 tube salads; one handed to you counts for you). A glowing button top right (Q, or tap) opens the dialog: your helmet close up with the sticker's shadow where it will go, dashed guide lines, two small turn arrows (drag, tap them, or arrow keys), Discard and Stick! (confetti when it goes on). The dialog opens turned to the emptiest patch of the helmet (furthest from every sticker on it, sides and top, clear of the face and the name; D154), and after Stick! the sticker flies from beside the head onto its shadow and the helmet turns to the next emptiest patch; each ghost's tail is fitted to the bottom of its body. Stuck stickers are kept in localStorage and sent with your name and shirt; others see them on your helmet. A tree / chipper sticker stuck this job changes colour when the crew reaches the next mark. Headless, 2 tabs, local PeerJS: both got the same stickers, the joiner's stuck sticker showed on the host, an upgrade changed it there, the joiner took over as host and carried on without awarding anything twice. Smoke 18 / 22 as on main. Not tried on a real phone. |
| Climb prediction (D103) | A joined client moves its own climber (camera, body, lanyard) on the frame the stick moves, with the host's own rule, and fades in the host's corrections. Headless with 150 ms added each way (sandbox host at ~40% speed): first movement next frame (was 6 frames), 7 cm past the release point (was 33 cm); at the top of a limbless stem the drawn climber stayed at the host's stop. Host climbing unchanged (end stop, push again to climb off). Smoke 18 / 22 as on main; a second tab joins. Not tried on a real LAN. |
| Lag cap, route in the network box (D89) | Snapshots, aux and inputs are skipped while the link is more than 0.25 s behind, instead of PeerJS queueing up to 8 MB. Emulated slow link (headless, 6–10 kB/s): lag 12 s → 24 s growing without the cap, 0.4 s steady with it; on a healthy link nothing is skipped. The box adds route (direct LAN / internet / relay), the network's own round trip, how late snapshots arrive, and the host's send queue. Right after joining, snapshots run ~3 s late for a few seconds while the joiner builds the world, then settle (~0.1 s here). Smoke 18 / 22 as on main. Not tried on a real LAN or through a real relay. |
| Network box, end-of-wood stop (D85, D86) | A joined client shows ping (last, average, jitter), loss down (snapshots) / up (inputs) / ping, the estimated delay before your own moves show, kB/s in, and warnings when the host runs below real time or below 40 fps; the host's status line lists each player's ping and loss. Inputs carry a sequence number and stale ones are dropped. Climbing off the free end of wood takes a second push. Checked headless with a local PeerJS server: host, client and a late joiner (software GL: host 11 fps, 18% sim speed, ping ≈ 350 ms, all of it the host's frame time; loss 0%). A scripted climber held "up" for 4 s stopped at the top, released, pushed again and fell off. Smoke 17 / 22: FM-05, 12, 13, 20 as on main, FM-10 timing (passed 3 of 3 alone). Not tried on a real LAN. |
| Weight and captions (D83) | Grab / let go / feed captions carry the loose wood's weight; "It came free: 1898 lb". Button captions two words at most. Checked headless (touch layout): a freed limb toasted its weight and the held piece showed "Let go 1898 lb" on the action button; smoke 18 / 22 as on main; a second tab joined (local PeerJS). |
| Controls text | Lobby help, HUD hint line, prompts and toasts name keys or buttons for the device last touched. |
| Grab assist (D101) | Looking just past loose wood within reach, {interact} still grabs it: the piece nearest the reticle within `GRAB_CONE` (5°, Tab menu "Grab assist") whose surface the eyes can see, scored by angle off the reticle and then distance (`GRAB_CONE_DIST`). The exact look ray still wins when it hits wood in reach. The wood that would be grabbed is not highlighted (the sleeve was removed, D135); the {interact} prompt still names it and its weight. Touch uses the same aim (the Action button appears for a cone target). Headless: looking 0-6° off a thin twig (probe made the tree count as loose) picked that twig, 8° off picked its neighbour; the prompt said grab and the highlight drew. Smoke 18 / 22 as on main (FM-05, 12, 13, 20); a second tab joined over a local PeerServer. Not tried by hand. |
| Controls (D47) | ESDF; R hold 2 s spurs in (was 4 s until 2026-11-25, owner) (ring round the reticle fills), C hold 4 s lets go, a tap of either does nothing; W hangs the block, ties, unties, takes the block down when looking at it; R on the ground grabs / lets go of wood (a short rope; pulled out of the hands past `GRAB_MAX`); G punches and stacks; saw always on the mouse. Checked in headless Chromium through real key presses; a second tab joins and sees the new HUD. Gamepad mapping (Y rigging, RB punch) not tried on a pad. |
| Standing on slopes (D102) | The legs work along the ground and hold against the slope: on fixed 30°, 40° and 44° ramps a standing player drifted 0.000 m in 4 s (before: up to 0.3 m), and walking across a 40° ramp drifted nothing downhill; 50° still slides. Smoke run as on main; a second tab joined (local PeerJS server). Headless only. |
| G.O.E. the groundbot (D117) | Solo games only: a gray box robot in a hard hat with square yellow eyes, "G.O.E." on tag and hat. Stands by the tree, takes the tail once a block is hung, puts on 4 wraps once the knot is tied, lets the wood down at about `GOE_LOWER_V` once it is cut free, ties off once it lies still, walks to the knot (A* round houses, fences and logs) and unties it. Checked headless on seed maple (one limb, block to untie) and paths on three seeds. Not played by a person. Rope tail: taken with {rig}, and its holder walks freely; in range of the tail {interact} still grabs, climbs and so on (D132). |
| G.O.E. printer on the truck (D167, D170; was a rack, D134) | A bay between the log truck's bed and cab, split down the middle by a wall. Passenger side: a build plate, an orange robot arm (folded low by the wall at rest, clear of the cab) and a pedestal with a red print button. {interact} on the printer ("print a G.O.E.") prints one: the arm unfolds and builds him layer on layer from the feet up (the view clips him at the layer), and 1.6 s before `GOE_PRINT_T` (6 s) he becomes real, standing on the plate, switched off; the arm folds away and the plate hinges up to 90° and tips him off the passenger side onto the ground (no plungers). Whoever pressed owns him. At most `GOE_MAX` (4) out at once; the prompt says so past that, and a press while printing does nothing. The presser gets the Fresh print sticker (once per job). Driver's side: a pedestal stool and a control panel; {interact} on the stool sits on it, {jump} gets up; the panel does nothing yet. FM-59: 19 / 19 (both). He stays off until someone presses his power button.  and works for you. No more auto-spawn; solo and online alike. A band in the owner's shirt colour runs round his torso on his right. He follows his owner (walks once 3.5 m off, stops within 2 m) and, while they climb, stands by that tree and works the rope as before; he takes the tail only while his owner climbs. Owner gone: he switches himself off; whoever switches him back on owns him. Checked headless (solo and a host with a joined client). Not played by a person.  |
| Disposing of G.O.E.s (D169, D175) | A switched-off G.O.E. lying still in the log truck's bed for 1.5 s is taken away (gone from the game); sticker "Good night, sweet prince" to whoever last grabbed or lifted him. Holding one by a chipper's mouth, {interact} ("feed G.O.E.") puts him on the winch, as wood: standing, he topples head first onto the tray; his box passes through the hopper and under the cage hoop. Once any of him is past the mouth the rollers have him (kinematic, on the throat's axis, lead end first), and his legs, torso, arms and head are chipped one at a time as each reaches the drum (the view hides each), each blowing gray flakes and CHIP_BOT_V shares of gray chips onto a gray pile of their own (landing on a wood pile, either kind slides off past its foot; carried chips stay one kind). His scuffed hard hat comes out with his head and lies as debris (scenery after a minute). From the winch on his power button and rescue routine do nothing. Sticker "Purpose Fulfilled". Either way his slot under the 4-G.O.E. cap is free again. FM-60: 19 / 19. |
| G.O.E. power and first aid (D118) | A red button on his right shoulder: {interact} on it switches him off (dark gray eyes, lamp off, a rigid box that tips, slides and can be grabbed and towed) and on again; switched on while tipped over, he pushes himself upright in a second or two before he stands (D151, FM-55 21 / 21). Anyone DOWN (people and G.O.E.) goes limp the same way, toppling over, and can be grabbed and towed; a salad has them push themselves back up (D152, FM-56 19 / 19). Down and switched on, G.O.E.'s eyes flash red. When a person goes DOWN off the tree he ties off, takes a tube salad from the nearest chipper rack and gives it to them, switching himself on for it and back off after if he was off. With no way to a goal found he now walks to the nearest reachable spot instead of straight through the trunk. Headless only; not tried on real hardware. |
| Handing things to a G.O.E. (D178) | Holding loose wood, a person DOWN or a switched-off G.O.E., {interact} on any G.O.E. who is up and about (not only your own) hands it to him. He draws it in, walks to the nearest chipper, feeds wood and G.O.E.s in, and sets a person down by the salad rack, then gives them a salad. Someone going DOWN while he carries wood or a G.O.E.: he puts it down and goes to help. Forced out of his hands, he goes back, picks it up and tries again (D179). FM-63 21 / 21. Headless only; not tried on real hardware. |
| G.O.E. radio boxes (D180) | Four radio boxes high on the printer wall (antenna, status light, screen). Each new G.O.E. takes the first free one: light on, screen in his owner's colour, seen by everyone. {interact} on one, from the deck or the ground beside the passenger side, takes him over. FM-64 21 / 21. Headless only. |
| Night lights (D119) | A streetlight on every pole, a porch light by every front door and glowing windows come on through dusk, each at its own moment, and go off at dawn. Power flows from the first pole of each street along whole lines: snapping a span darkened the streetlights and houses past it on host and joined client alike, the upstream ones stayed lit. Four nearest lamps cast real light (one on a phone); the rest are glows and ground pools. Headless only; frame rate on a real phone not measured. |
| Players (D90) | Tube torso, round head, helmet and headlamp, flat eyes (blink, wince when shaken, worry when hurt, X when down), saw in the shirt colour. Lumberjack plaid shirt over work jeans (D143): lobby pickers for shirt, plaid stripe and pants colours, synced to other players; names in toasts, on a name tag over the left breast pocket and the back of the helmet; seen by a second tab (local PeerJS server, headless). Heads nod up and down with where each player looks (D144, `HEAD_PITCH` 0.8 rad, Tab menu "Head nod"); checked over a local PeerServer with the guest looking up and down. |
| Camera drone (D145, D146) | The drone button top right (Q, LB; under the gear on phones) launches it: the host puts a case in the pilot's shirt colour down 1 m in front (or on the ground below a pilot who is off it: the drone then starts at the head), the drone (also in their colour) rises 1.5 m out of it, and the view goes to its camera; the body stays put holding a remote. {move} flies, {look} turns, hold {jump} / {drop} up / down, hold {throttle} fast. {rig} / {punch} send it once to a top-down / isometric view of the job tree and its street, {interact} back to its case; those trips plan a way round standing wood, buildings, fences, yard trees, vehicles, bins and power lines, and the field of view never changes. {drone} again parks it (it hovers; the remote is put away and the player plays on) and flies it again. Host (sim/drones.js): it breaks on anything solid but the ground (players standing, climbing or limp, its own pilot once clear of them), on another drone (both break, D153), on a power line, or on the ground faster than DRONE_SAFE_V; $200 (DRONE_CRASH_COST), a "...'s drone crashed into X" toast, and a Sorry, Drone! ghost sticker once per job; flying into its own case puts both away free. A broken one falls apart into host physics pieces that clatter about and freeze into scenery after DEBRIS_FREEZE (D147). Stickers moved to Z. Lights (D155): a white strobe on top and red (port) and green (starboard) nav lights that glow and faintly light their surroundings at night; forward and back follow the camera's pitch; for a drone the hit shape is a flat disc and the chipper's cage is its open frame, so it flies between fence rails and under the cage. Checked headless: solo (launch, park, presets, back to case, ground and tree crashes), phone size, and a guest over a local PeerServer. Not tried on real hardware. |
| Drone tether and water bags (D187) | Flying the drone, {tether} (T, D-pad down, touch "Tether") hangs a rope in the pilot's colour on the branch at the camera's reticle (at least 5 cm thick, within 3 m; D189), cinched round its underside, its end at hand height (1.2 m). A bag rack beside the chipper's tube salads gives empty latex water bags (12 out at most); {interact} at a rope's end ties one on, at the rack puts it back, elsewhere puts it down. Bags are filled from a fire hose (D202, which replaced the spigot and garden hose). A bag with water: {interact} lets it out (a stream); empty: {interact} unties or picks it up. Bags grow with their water (60 L is 49 cm across) and the rope's end rises to keep them off the ground. Their weight loads the branch at the knot. A drone flying into a tether (or the rigging rope) breaks with it: the rope comes down and its bags drop full where they hung; a saw parts a tether too. FM-65 21 / 21 must. Headless solo playthrough through the input, and a guest over a local PeerServer filling a bag (both saw the same bags, hose and stream). Not played by a person. |
| Fire hoses and hydrants (D202, D203) | Red fire hydrants stand along every street (one about 7 m along from the job tree). A wide drawer under the driver's side of the log truck's bed holds 4 fire hoses: {interact} takes one (rolled up) or puts it back; {interact} on a hydrant couples it, and the hose then trails from the outlet along the ground. Hold {spray} (left mouse, RT, touch "Spray") to spray: a 9.5 L/s jet at 20 m/s that arcs down, pushes what it hits (a quarter of the real push, about 48 N) and you back by the same, and passes through water bags; the nozzle in a bag fills it. With the saw out, {raise} on a bag plants the bar on it and running the chain bursts it (D203). A hydrant hit hard (80 kN in a tick, by anything moving but a person) breaks off: its top is thrown about 25 m into the sky and falls back as physics, the standpipe is left with a 10 m fountain (60 L/s) strong enough to lift a chipper 10 ft in 4 s (`FOUNTAIN_PUSH` 4.8, D217), raining round a wet patch; it draws in whatever touches it toward the middle and holds it there, so a person or a log can ride it (a person rides about 9.5 m up), except over its top 8 %, where things are let go and can fall off (D217); after 1 minute the water company closes the valve over 15 s and the fountain sinks away. $3,500 and a "Sorry, Hydrant!" sticker; hydrant water $0.01/gal, fountain water $4 a second ($1 a quarter second). FM-74 25/25 must (chipper lifted 3.13 m in 4 s). Played headless through the controls (drawer, couple, spray, break, saw a bag) and with a guest over a local PeerServer (both saw the hoses, the jet, the flying top and the fountain). Not played by a person. |
| Look | First person. Vertical look inverted (`INVERT_Y`). |
| Touch controls (D61) | Floating stick, drag to look, context button labelled from the prompt, Rig / Punch / Let go / Saw shown only when they apply, Saw toggle + Cut, rope slider and wraps, ⚙ / ↺. Checked in headless Chromium at Pixel 7 size through real touch events: walked, looked, planted the saw and cut 55 fibres, held the action button 4 s and spurred in (ring filled); a phone tab joined a desktop host and moved. Not tried on a real phone. |
| Saw by finger (prototype, test viewer) | `?view=FM-03` → Saw: a finger on the wood plants the bar, drag pivots, a second finger held cuts (mouse: drag, Space). Drives the real `sawStep`; cut 66 fibres headless. Not tried on a real phone; not in the game yet. |

Sim cost on the dev machine: ≈ 0.1 ms per step idle, ≈ 0.2 ms with the saw
against the trunk; colouring all fibres ≈ 0.2 ms. Rendering has only run in
software GL.

## Carry and tie down tether ropes (D222, 2026-12-10)

{interact} on a hanging tether's end (no bags on it) takes it into the right hand. Carry it anywhere: the rope pays
out from the knot with no cap, goes round the wood and the dormant yard trees' trunks in its way, and is drawn in a
shallow arc that never touches the ground. {interact} on standing wood (another tree, a pole, a mailbox post; a
dormant one wakes) ties it off through a friction device on the bark; on the loader's claw it ties straight on, and
driving off pulls the branch. At a device, {interact} takes the tail: {raise} hauls to about `TETHER_HAUL_MAX`
(1500 N), {throttle} eases, {rig} unties and takes the end, {interact} ties off. Tied ropes pull like the rigging
line and snap at `ROPE_BREAK`. FM-77 passes (post and claw); smoke otherwise as on main (FM-16 and FM-74 flaky on
main too). Headless: solo on seed `oak` (end carried, tied to a woken yard tree, hauled to 1500 N, console clean);
a second tab joined and saw the end taken and let go. Not played by a person.

## Hand a tether rope to a G.O.E. and he pulls it away from the trunk (D225, 2026-12-11)

Carrying a tether's end, look at a G.O.E. and press {interact}: "hand the rope to G.O.E.". He walks onto the line
from the trunk out through the knot, at least 2 m past the knot, grips the rope there and leans out along that line,
pulling about 1 kN (his legs' `LEG_FORCE`) until the rope holds him or he is 30 m out. {interact} on the end in his
hand takes it back. FM-79 (handed in front of him, and off to the side) 19 / 19 must; smoke as on main. Solo on seed
`oak`: printed G.O.E. walked round the oak, gripped and held about 860 N; console clean; a second tab joined.
Not played by a person.

## A hard-pulled hydrant leaks, then pops (D224, 2026-12-10)

A hydrant a tether rope pulls on with 20 kN (`HYDRANT_LEAK_F`; the loader can do it) springs a leak: a thin jet out
of a crack low on the barrel, on the side away from the pull, with a "sprang a leak" toast. It goes on leaking. Held
at 20 kN for 20 s (`HYDRANT_LEAK_T`) it pops off as a broken hydrant does, fountain and all. FM-78 WAY 3 (leak at
6 kN, pop after 3 s) passes: leaked the first tick at the force, eased off it kept leaking without popping, held
again it popped 3.02 s later. FM-78 19 / 19 must. Not played by a person.

## Tether ropes round buildings, tied to hydrants, breaking and uprooting (D223, 2026-12-10)

A carried or tied tether now goes round houses, sheds, fences, walls, cars, mailbox boxes and hydrants as well as
wood. Pulled tight over one, it presses on it with up to twice its tension, and that counts toward the same impact
tolerance as a hit: fences and mailboxes break at 10 kN, sheds at 25 kN. The end ties round a hydrant too. Rooted
wood it pulls on comes out of the ground: a mailbox post at 10 kN, a tree at a turning moment of `TREE_UPROOT_K`
(140 N m per kg of its wood). A person hauls 1.5 kN and the loader about 20 kN; the rope snaps at 25 kN, so a
hydrant (80 kN) cannot be pulled out at the defaults. FM-78 (fence, small tree, hydrant) 19 / 19 must; FM-77
19 / 19; smoke as on main. Headless: on seed `oak` a carried rope drapes over a house's wall; solo console clean;
a second tab joined. Not played by a person.

## The host's simulation on its own thread (D221, 2026-12-08)

The host's status line shows how hard the sim is working: `sim 1.00x, 5.7 ms a step (34%)` (debug info adds wood,
physics and the rest); joined players see the host's figure in the network box. With `SIM_WORKER` on (default, Tab
menu, next game) the sim runs in a Web Worker and the host's page draws like a joined player, 30 ms behind the
newest step. Headless with slow software drawing (about 4 fps): sim speed 0.28x on the page, 1.00x in the worker.
Two tabs, regrow, live tuning and Continue as host checked headless; smoke as main. A hidden host tab and real
hardware not yet tried. Not played by a person.

## Buried water and gas lines, metal detector, all-or-nothing divots (D218, 2026-12-06)

Divots are now all or nothing: a hard enough blow per area (end first, not flat) leaves a dulled teardrop of dirt
pointing the way it struck and throws up 5 clods. Under every street run a water and a gas main, with services to
every house (meter lids in the lawns, gas meters on the house fronts). A divot or a ripped-out stump over a line
breaks it: water comes up as a fountain, gas as a flame that burns players like a shock, until the utility company
shuts it off. The metal detector is in a case under the passenger side of the log truck; it reads lines ahead of
you and plants blue, yellow or white yard flags. Stickers: Sorry, Water!, Sorry, Gas!, Called Before You
Dug (per player, D220: 3 blue + 3 yellow flags of their own, 0.5 m apart by colour; D219). Gas meters are on side walls; services leave their
mains at an angle and bend once (D219). Tunables: Physics (divots) and "Buried utilities" in the Tab menu. Tests FM-75 (rewritten), FM-76. Screenshots
in the project's `pipes/`.

## Mailboxes (D212, 2026-12-06)

Every house gets a mailbox by its driveway at the street: a square wooden post with an arm and a brace, a black box
with a red flag, the house number in silver down both sides of the post. The post is wood (saw it, climb it); its
cut faces are square. A box smashes like a fence section, throws its mail about and costs $1000 (once a mailbox,
also when its post is sawn down), with a "Sorry, Mailbox!" sticker. Sawing the post through drops it with its box.
Checked headless with a scripted log and a scripted cut (screenshots in the project's `mailboxes/`), not with a
player's saw. Fits main; the sidewalks branch (D211) was not merged yet.

## Divots: wood landing hard digs a hole (D209, 2026-12-05)

First step toward buried water and gas lines (owner: divots first). Wood landing hard on bare ground leaves a patch
of torn soil as long and wide as what struck, its depth worked out from the landing energy over `SOIL_Q` and the
area that struck. End first digs deep, flat barely at all. Synced as `divot` events, kept in the world for late
joiners, cleared with a new tree. Tunables under Physics in the Tab menu. Test FM-75. Next: the pipelines
themselves, once the owner has judged divots in play.

## Performance pass: lighter network, tiled ground (D208, 2026-12-05)

A joined player now receives about 17 kB/s instead of 94 kB/s with nobody moving (two tabs, local PeerServer):
aux sends only the wood stress that changed, with a whole key packet once a second. The world a joining player
is sent is deflated, 269 → 55 kB. The host skips Rapier's per-step remap of every collider (0.5 ms a step) and
draws the ground in tiles, so ground off-screen is not drawn (769 k → 589 k triangles; the frame is
pixel-identical). Smoke as main (FM-22's timing passed this time). Solo console clean. Not tried on a real LAN or
over the internet. Next big win, not built: the host's sim in a Web Worker (DECISIONS D208).

## Driveways slope evenly with the ground (D207, 2026-12-05)

Every driveway lies on one even slope from the street to its house, level across, with the ground shaped to meet it
(D206's level driveways were reverted by the owner). Slabs sit flush, within 2.5 cm of a plane on seeds `oak`,
`maple`, `birch`. Pavers on a slope stretch to keep thin joints. Smoke as main; solo console clean; a second tab
joins. Screenshot: project files `driveways/ramp-after.png`. Not played by a person.


## Loose wood strains, bends and cracks (D194, 2026-12-04)

Wood beyond a fibre zone, a falling tree and logs on the ground now carry loads, bend and show strain colours like
standing wood. To check in game (bark hidden): crack a limb near the trunk with weight on it; the wood beyond the
crack stays coloured and keeps bending as the load grows. Fell a tree with limbs: limbs that hit the ground first
snap. Wood a zone holds bends but does not crack again (tried; it shattered limbs into short pieces); free wood cracks
at its full strength (`LOOSE_ZONE_AT`). Stiffness: at defaults the engine is about 3.5 times softer than real green
wood (FM-67), so nothing in the bending chain is too stiff; the rigid wood past a zone was what looked stiff. Smoke
as main except FM-13 by 0.04 degrees (D194). Not played by a person.


No toasts or zone rings for wood no longer joined to the standing tree (D195).

## Water balloons stretch and burst (D190, 2026-12-04)

- Balloons are balls up to 100 L and stretch into a teardrop, narrow at the neck, by 1000 L (1.1 m wide, 1.9 m tall).
- {interact} with the hose on a bag puts its end in the neck; it stays there filling until someone takes it out
  ({interact} on the bag) or the bag bursts at `BAG_MAX` (3000 L since D191; at 12 L/s that is about 4 min from
  empty). The hose then lies where the bag was.
- Bursts: full; a drone into the bag or its rope; the branch the rope is on breaks off and falls; the bag's own speed
  jumping 3 m/s in a tick; anything moving touching it at 4 m/s; a parted rope dropping it hard enough. A splash: drops,
  latex scraps, the water's body falling, a wet patch that dries in 40 s.
- FM-66 25 / 25 must, FM-65 21 / 21. Smoke as main (FM-04, 14, 19 fail there too). Solo console clean; a guest over a
  local PeerServer saw the hose in the bag, the burst and the splash. Screenshots `water/balloons-stretch.png`,
  `water/balloon-burst.png`, `water/burst-wet-patch.png`. Not played by a person.

## Drone: home at once, pieces keep momentum (D173, 2026-12-02)

{interact} (To case) while flying the drone gives the pilot their own eyes back in the same frame; the drone flies
home on its own and docks (headless solo and a joined client over a local PeerServer: back in its case, not
broken). A crashed drone's pieces start at the drone's velocity plus their random burst (FM-62 21 / 21 must).
Smoke as on main (FM-05, 13, 14, 19, 20 fail there too). To check in game: fly the drone a way off, press
{interact}: you look through your own eyes at once and the drone comes back on its own; fly one fast into a
wall: the pieces carry on and bounce off it.

## Chat box replacing toasts (D172, 2026-12-02)

Toasts are now lines in a chat box with no background, bottom left on a computer and in the top-left column on
touch screens; the control hints moved to the bottom right. Enter (Start on a gamepad, the speech-bubble button
on a phone) opens a text field with the whole history scrollable; players' names are in their shirt colour, game
messages are smaller, pale amber and slanted, and at most 3 of them show at once with the box closed so a burst
cannot hide players' words. Player text is cleaned and rate-limited on the host (160 characters, 5 per 5 s) and
only ever drawn as plain text. While typing you stand still with a phone in both hands, head down, thumbs
tapping. Steam Deck: Start opens it, D-pad left / right picks quick lines, STEAM + X brings up Steam's keyboard.
Checked headless: solo (send, history, burst limit, `<b>` and `{interact}` shown as typed, 300 characters cut
to 160, typing freezes the body, the sixth message in 5 s dropped), a Pixel 7 emulation (button opens the field,
Send works), and host + joined client over a local PeerServer (both see both messages, the host sees the
client's phone). Not tried on a real Steam Deck or phone keyboard.

## Fix: the saw cuts the bark it goes through, at any angle (D171, 2026-12-02)

The owner saw the saw pass through bark without cutting it. Three causes: once a cut was about half through, the
fibre zone's joint took the rest of the cut and nothing in the model (so nothing drawn) knew; where the wood
parted at a cut the two faces met with no kerf, so the bark ran on over it; and a slanted cut gapped the bark at
the height it met each fibre's centre line, up to 9 cm from where the bar went through the bark. Now the saw
marks the wood a joint's cut goes through (`kerf` event, `seg.f.sk`), parted faces end half a kerf back, a fibre
is cut where the cut plane crosses it, each cut keeps its plane's slope (`seg.f.cg`) and the bark carries every
kerf and end out to the skin along it (`model/bark.js`), across segment ends too. Along the grain the bar cuts
the length it lies along. FM-61: 96 / 100 angle combinations (was 9 / 100). FM-11, FM-12, FM-19 must runs
unchanged. To check in game: saw a trunk level past half way, then a steep notch cut and a slanted cut on a limb:
the bark has a slot where the bar went, all the way in, and the slot slants with the cut.

## One shape for wood, step 5: what it costs (D201, 2026-12-04)

Measured on this container, not a Deck, with the job tree and 3 woken yard trees. Standing: 5.5–8.8 ms a sim
step, 15–20 % more than before the one-shape work (the grain's union strength and interior checks; colliders cost
nothing standing). A falling tree: 13–40 ms a step on average, mostly Rapier and the many pieces the tree now
breaks into when it lands. A big tree's fall will run slow on a Deck at 30 fps; what to do about it is open.

## One shape for wood, step 4: tests (D200, 2026-12-04)

Four new tests check the one shape, and what they found is fixed. To check in game: load a limb until it gives
way: it now goes a hand's width out past the swelling where it joins the trunk, sooner than before (it used to go
at the next joint out, later). Cut a notch and look closely at its sloped face: what you bump into is the face you
see, within a couple of centimetres (it stood up to 11 cm proud near the notch's mouth). Under a big branch, the
hollow of its collar is hollow to touch too. FM-70 21/21, FM-71 31/33 (a shallow flat on a 15° slope: the log
rocks onto it and rolls over), FM-72 25/25, FM-73 25/25; existing must runs as main or better (FM-19, FM-23,
FM-68 one more each). Next: step 5, the cost on the job tree and woken yard trees.

## One shape for wood, step 3: grain through branch unions (D199, 2026-12-04)

A branch's grain now runs on down into the trunk below it and round its sides, and the union's strength comes
from that: a bigger limb on a smaller trunk gets a deeper anchor. To check in game: Tab menu, bark visibility to
0 and show fibres: below each branch the fibres fan down the trunk, and the trunk's fibres part round the branch.
Load a limb until it gives way: it goes a little way out from the trunk, not flush. A tight fork of two equal
stems splits apart. Must runs as main (FM-68 one fewer).

## One shape for wood, step 2: wood collides as its shape (D197, 2026-12-04)

Wood now collides as the wood that is there, not as a capsule round the whole segment. To check in game: cut a
notch in the side of a lying log and roll it: it rocks onto the notch and stops there, and the notch's open wedge is
empty (a hand or a stick goes in). Saw a kerf half way into a trunk: nothing rests on the missing wood. Stand on a
limb: your boots are on the bark, not sunk into it. Must runs as main except FM-10 (46 vs 51 of 113: when the hinge
breaks early the butt now rides the stump's notch faces and the stem can fall more than 10 degrees off its aim),
FM-06 (20 vs 22) and FM-11 (80 vs 81). Next: step 3, grain through branch unions.

## One shape for wood, step 1: spans (D188, 2026-12-03)

Each fibre now remembers every piece of wood the saw took out of it, not one widening gap. To check in game: on a
trunk, make two level cuts a hand apart, each half way in: the wood between them stays, drawn with bark and holding
weight. Cut a notch: while only the top cut is in, the wedge stays; once the bottom cut meets it, the wedge falls
out. Must runs unchanged from main. Collision still uses capsules until step 2.

## The weakest place inside a limb (D185, 2026-12-03)

A limb can now crack anywhere along it, not only where two segments meet, and cracks that form one after another
along a limb no longer kick the wood beyond them. Such a chain goes back to rigid wood once the load is off. Checked
against the grown trees: a climber loads a sound limb to at most about a third of its breaking point (half while
moving), so sound limbs hold climbers, as real ones do; the owner is choosing between moving on, dead / decayed
limbs, or weaker wood (D185). To check in game: climb out a limb and bounce: it may crack (toast) part way out
rather than at a joint, and nothing jumps when it does; step off and it goes rigid again.

## Boots grip bark (D186, 2026-12-03)

Standing and walking on limbs with no lanyard: boots now grip bark with a friction value, `BOOT_BARK_MU` (1.5,
Tab menu → "Boots on bark: friction"). On wood you stand on a face up to atan of it (56° at 1.5; it was 45° and then
nothing, so a little off the top of a round limb you slid straight off), and past that the bark still drags on your
soles. On wood the walk follows the limb's slope and holds you still on the wood, not in the air, so a limb that sways
carries you and you no longer creep downhill. Ground is unchanged. Headless: new FM-07 47/49 (2 misses where a walker
is bounced at a join between segments on a 20 cm limb, see D186); smoke as on main. To check in game: climb onto a
level or gently sloping limb, unclip, stand a little off its top line: you stay put. Walk out along it and stop: you
stop on the limb. Turn the value down in the Tab menu to feel the old slipperiness, up for more grip.

## Limbs hold the people standing on them (D184, 2026-12-03)

A limb that a person stands on now carries them: the fibre solve feels what presses on live wood (people, ropes,
weights, the ground), and held wood no longer buzzes with a speed it does not have. Headless: an 85 kg player on a
3 m limb 16-20 cm thick held (it folded and dropped them before); every FM-06 limb rated to hold the person holds
them. FM-05 (a cracked limb comes to rest) 19/19, was 0/19. Open: overloaded limbs are now too strong (they give way
at 1.1-1.3 x their plastic load or not at all, because wood beyond a live zone is never checked again), see D184.
To check in game: climb the job tree, walk out on a limb thicker than your thigh and stand near its end: it dips a
little and holds. A thin limb (wrist-thick) far out bends a lot or breaks. Nothing should buzz or jitter under you.

## Ground pushes buried wood out (D177, 2026-12-02)

The ground now pushes only on wood under its surface: by the volume under, growing e-fold every 10 cm deeper, with
strong damping while buried. Headless: a limb with its butt 0.3 m in comes out in 4 ticks and lies still (was 22
ticks and back in to 0.26 m); 0.6 m in, out in 14 ticks (was still in after 3 s). Tunables under Ground in the Tab
menu. To check in game: drop a log off a ledge or drag a branch with the rope over a bank: no wood stuck in the
ground, no bouncing.

## Fibres in growth rings (D176, 2026-12-02)

Fibres are laid out in rings from the pith to the bark, from each segment's growth rings (several growth rings per
fibre ring on the trunk). Bonds across a ring boundary hold RING_BOND (0.5) of one along a ring, and lengthwise
splits run round a ring or straight out from the pith. Cut faces show each fibre's cell in its ring. Also fixed:
Timber! waits for the wood to come down, the saw cuts a zone's whole wood instead of sliding through, and fibres no
longer vanish after several saw passes. Must runs: FM-10, 11, 12, 14, 24 as before; FM-02 60/81 and FM-04 0/49 (the
finer sections give the theory's stress; FM-04's expectation looks wrong); FM-19 6/33 (was 12). Not reproduced: the
barky cone, the power line snap.
To check in game: saw through a trunk and look at the stump (cells in rings on the ring lines); saw part way, let the
fibres take over, then cut again a hand's width lower (the bar bites); a split follows a ring or runs from the centre.

## Fix: trunk "swelling" with the saw in the cut (D168, 2026-12-01)

After PR #140 a level fell with the saw still in the cut set off a lengthwise split that ran up the trunk, drawn
as a bulge climbing it. A kerf squeezing the bar now counts as whole wood in the split check, and the bar never
squeezes the faces at once. Headless with the bar in the cut: level no-notch fells 0 splits (was 19 of 81).
To check in game: level back cut, no notch, leave the saw in the cut as the fibres take over: no bulge.

## Wood Model step 3, part 2: the bar in the kerf, cut faces (D164, 2026-12-01)

A bar lying in a kerf now gets pinched when the kerf closes by a millimetre (`KERF_CLEAR`), not the full 8 mm, and
FM-12's tree has a crown: FM-12 must 28/49 (was 0); shallow cuts (about 0.2 D) still don't pinch. Cut ends show
end grain: growth rings from the pith out and buried knots with their own rings, on stumps, logs, kerfs and
notches. No regressions in the felling and overload must tests (FM-02, 04, 05, 10, 11, 14, 15, 16, 17, 18, 23, 24
as after part 1). Moved to step 4: the live-patch cap and bundles out of intact wood (cost items). Not fixed:
barber chair slab (FM-19 12/33), limb tear, trunk strip.
To check in game: saw into the lean side of a leaning tree and feel the bar stick; cut through a trunk and look
at the stump for rings and the odd knot.

## Wood Model step 3, part 1: hinges that steer (D163, 2026-12-01)

Notch felling now lands within 10° of the notch's aim on 112 of FM-10's 113 must points (102 pass every
check; 32 did before). Causes fixed: the hinge's pull was out of step with Rapier's substeps (a hanging trunk
crept off its hinge), a notch across a segment end only half counted (a patch now spans the cut), the surge
rule snapped lightly loaded fibres, and hinge fibres strained over most of a metre of grain. FM-10 drives a
felling wedge for trees that sit back, and cuts the hinge of one left hanging. Every test that forms a patch
checks it forms without a jump (≤ 1 mm, ≤ 2% speed). FM-11 (no notch) gets the same wedge and passes 80/81
(was 48). FM-14 got worse (thick straps hold the limb up). Smoke: FM-10 and FM-11 pass; FM-14 and FM-19 fail
(FM-19's default point splits 0.97 m of the 1 m asked), FM-05, 12, 13, 20 as before.
To check in game: fell with a proper notch and hinge, at small and no lean (wedge or push the tree); it should
fold on the hinge and go where the notch points.
Not built yet (part 2): the live-patch cap, patch growth ahead of cracks, bundles out of intact wood, cut faces.

## Wood Model step 2: the tree swings as a rod (D162, 2026-12-01)

Each stem swings at its own natural frequency (trunk about 0.5 Hz, limbs 1.5–5 Hz, twigs about 4 Hz) instead
of one bounce speed for all wood; a zone's fibres start from the bend the wood actually has. The static solve
stays (it is the rod's exact static answer for a tree); segment bundles stay until step 3.
To check in game: limbs sag and spring back under a climber; the trunk sways slowly after a big limb drops.

## Wood Model step 1: grown trees and one skin (D161, 2026-12-01)

Plan approved by the owner (Claude Doc "Arborism — Wood Model Plan"): 1 grown tree and skin (this), 2 rod
network, 3 damage patches with the hinge fix and a no-jump check, 4 Deck pass. Trees are grown year by year
(rings, limbs shed below the crown leave knots, a chance of a codominant V fork) and cut into the same kind
of segments as before, so the physics is unchanged. The bark is one smooth skin per piece with collars that
flare into the parent, bark ridges along the grain and an included-bark seam in a V fork.
To check in game: climb to a union (no gap, the collar flows into the trunk); find a V fork's seam.
Smoke tests: same results as before this change. Not built yet: cut faces showing rings and knots (step 3).

## Fibre zones, round 2 (D159, 2026-12-01)

From the owner's playtest of D157. Built: a toast and a ring on the wood when a zone forms (stretched,
squeezed, saw) or turns rigid again; Tab → `KERF_DEBUG` labels on every saw cut (kN across, gap in mm, lean
in degrees); Tab → New tree → lean and lean direction. A cut through half a section is a fibre zone, creep is
on (it shipped off), the kerf is drawn as wide as it was cut, `ZONE_AT` is 0.5, and an uncut zone that has
gone quiet rejoins the standing tree. Lines part where wood bears on them. Branches start on the parent's
surface with a knot (weaker in splitting), a collar flare, and a dark seam in included forks.

Not built: design note part C (no bundles in intact wood, bark from geometry, zones centred on damage and
merged, zones growing ahead of a split, tear-out). Known regression: FM-19 barber chair (`ZONE_AT` 0.5; the
crack stops one segment into a zone). Rewritten tests: FM-02 (loads only to `ZONE_AT`), FM-04 (judged
against `ZONE_AT`), FM-12 (no "no split"), FM-41 (a climbed limb must be rigid again, not "never live"),
FM-24 (cut side and 0.5 m default). Must-pass, 4 workers (D157 round → now):

| Test | D157 | now | Note |
|---|---|---|---|
| FM-24 deep cut | 33 / 33 | 49 / 49 | wider box now: lean to 9°, any cut side |
| FM-41 climbable | 957 / 1135 | 902 / 1052 | new judge: limb rigid again after the climber |
| FM-02 root stress | 69 / 81 | 65 / 81 | loads only to `ZONE_AT` |
| FM-04 overload | 8 / 49 | 14 / 49 | judged against `ZONE_AT` |
| FM-10 notch steers | 54 / 113 | 37 / 113 | worse: hinge lets go before 10° in 74 runs; default point now 0° off (was 19°) |
| FM-19 barber chair | 14 / 33 | 7 / 33 | worse: the crack stops one segment into a zone |

Smoke: the same failures as D157 (FM-05, FM-12 pinch, FM-13, FM-20, FM-10 step cost) plus FM-19.

## Fibre zones (D157, 2026-12-01)

From the owner's design note. Open kerfs carry nothing; zones form on compression as well as tension, at
`ZONE_AT` 0.9 of the limit for now (the note's 0.5 is the owner's call, see D157); a new zone starts carrying
the static solve's forces at the bent wood's pose; squeezed fibres creep; D50 splitting runs inside zones;
branch unions have a collar, included bark and own no wood buried in the stem. Measured against main
(must-pass, 3 workers; "main → now"):

| Test | main | now | Note |
|---|---|---|---|
| FM-24 deep cut sags shut (new) | floats in some corners | 33 / 33 | the owner's 90 % cut |
| FM-10 notch steers | 57 / 113 | 54 / 113 | ignoring step cost; default point now 19° off (main 5°) |
| FM-11 no notch | 56 / 81 | 52 / 81 | |
| FM-19 barber chair | 15 / 33 | 14 / 33 | default point now passes |
| FM-04 overload | 31 / 49 | 8 / 49 | compression now forms the zone before tension reaches MOR: P_live is ~0.7 of analytic |
| FM-02 root stress | 77 / 81 | 69 / 81 | |
| FM-40 tree stands | 1221 / 1620 | 1214 / 1620 | |
| FM-41 climbable | 1089 / 1206 | 957 / 1135 | at `ZONE_AT` 0.5: 594 / 1053 |
| FM-14 strap | 20 / 81 | 20 / 81 | |
| FM-12 pinch | 0 / 49 | 0 / 49 | unchanged known failure |

Step cost on fells rose from about 0.6 to 1.0 ms p95 (3 workers). Not built yet from the note: wood with no
bundle until damaged, zones off the segment grid, zone merging, tear-out.

## Engine tests: must-pass run

All 18 tests of docs/TESTS.md, must-pass box, 5 613 runs, ≈ 7 min on the dev
container (4 cores, adaptive workers). A failure here is a finding about the
engine or about the manifest's criteria; nothing was loosened to pass.
"First" is the first run; "now" is after D44–D46 (solver oscillation, live
solver launches, rolling resistance), D49 (fibre adhesion) and D50
(lengthwise splitting; FM-10, FM-11, FM-18, FM-19, FM-40 and FM-41 re-run
for it).

| Test | First | Now | What fails now |
|---|---|---|---|
| FM-01 beam sag | 81 / 81 | 81 / 81 | — (sag sits between the two bounds, close to the bimodular answer) |
| FM-02 root stress | 43 / 81 | 43 / 81 | `|minC| ≥ 0.6 M·c/I` at stiffness-ratio corners: the bimodular section genuinely carries less compression stress; the manifest's band does not bracket it there (the bimodular prediction is recorded alongside) |
| FM-03 plain stem | 75 / 81 | 75 / 81 | extra lean at rest > 2 % H for slender, soft corners |
| FM-04 overload | 0 / 49 | 0 / 49 | mostly: the limb goes live near the analytic load (good) but then hangs and never comes free, so no fibre ever snaps; where it does come free, every fibre often goes in one tick (no ordered tearing) |
| FM-05 cracked, holding | 19 / 19 | 19 / 19 | — |
| FM-10 notch steers | 11 / 113 (+9 invalid) | 54 / 113 | hinge often lets go below 10°; heading error > 15° in many corners; 3+ rows of hinge never release at all (logs now settle) |
| FM-11 no notch | 61 / 81 (+3) | 66 / 81 | some corners do not come free (more since D52: the trunk hangs on a folded hinge) or go > 25° off the lean |
| FM-12 pinch | 0 / 49 | 0 / 49 | the kerf now closes as the stem rotates over the cut (D51), but only once the back cut is about 0.68 D deep; the test asks for 0.5 D |
| FM-13 hinge trend | 0 / 9 | 0 / 9 | 1 and 2 rows behave alike; 3 – 4 rows never release |
| FM-14 top cut strap | 2 / 81 | 20 / 81 | 37 thick straps stay stiff (never live: the standing strap is strong enough); 19 heavy limbs on thin straps fold but tear off within 1 s |
| FM-15 undercut + top cut | 80 / 81 (+1) | 74 / 81 | — |
| FM-16 straight through | 5 / 25 | 16 / 25 | a stem with no lean balances on its stump |
| FM-17 straight, level cut (new) | — | 21 / 21 | — |
| FM-18 straight, notch only (new; one notch direction per run since 2026-11-23) | — | 33 / 33 | — |
| FM-19 barber chair (new, D50; depends on FM-10, which now also checks an ordinary fell does not split) | — | 16 / 33 | thin stems at light leans never split; elsewhere the split often stops under 1 m. Where it passes, the trunk still breaks at the cut and takes the split slab with it (no standing slab yet) |
| FM-23 no stump phasing (new) | 5 / 21 before the parting fix | 21 / 21 (12 skipped: the trunk never came free) | — |
| FM-20 discretisation | 0 / 1 | 0 / 1 | fall heading, hinge angle and P_live all move with SEG_LEN / FIBRE_PITCH |
| FM-21 determinism | 1 / 1 | 1 / 1 | identical event logs and transforms |
| FM-22 step cost | 1 / 1 | 0 / 1 | idle p95 1.2 ms against a 1 ms bound while 3 other workers ran; alone it measures 0.7 – 1.0 ms with or without rolling resistance, so this one is timing noise at the edge of its bound |
| FM-40 tree stands | 1 174 / 1 620 (+150) | 1 221 / 1 620 | worst utilisation > 0.7 at 10 s, twigs shed, SEG_CAP hit |
| FM-41 climbable | 892 / 1 268 (+289, 352 skipped) | 1 089 / 1 205 (415 skipped) | limbs ≥ 12 cm that go live under a climber |
| FM-42 generator | 1 620 / 1 620 | 1 620 / 1 620 | — |

No run is invalid any more. The 438 INV-6 runs were `fibres.analyse`
oscillating on a fibre at the neutral axis (D44); the INV-3 runs were one
live-solver active set cycling between caps and launching a piece (D45), and
the test's own load spinning a light limb (load cap now uses the effective
mass, TESTS.md section 8).

## What is rough

- **Bending is quasi-static.** The shape follows the fibres' strains through
  a damped spring per segment (bounce speed and damping are in the menu); it
  is not inertia, so a limb does not keep swaying like a real one, and there
  is no wind. Fallen pieces do not deform.
- Fibres are straight between the two flat discs at their segment's ends.
  They lean, stretch and shorten individually, but do not curve or buckle
  on their own; finer bending comes from a shorter fibre segment length.
- A severed fibre is out for its whole segment, so with long segments a cut
  weakens (and bends) a long stretch of stem.
- Extreme tree settings are only lightly guarded: very dense or very long
  branches hit the segment cap, and a tree can still be grown that sheds a
  twig or two under its own weight. Many fibres across a big tree is slow.
- Growing a new tree leaves players where they stand (anyone climbing is
  put on the ground); it does not clear injuries.
- Sawing into bent wood has only been checked for errors, not for feel.
- **Saw feel is still a guess.** Nobody has used it with a real mouse. The
  pivot directions (which way left/right and up/down turn the bar) were
  chosen by reasoning, not by feel. Sensitivity and cutting rate are in the
  Tab menu.
- A notch has not been made by hand yet. The scripted felling and limb tests
  still sever fibres directly in a plane.
- The bar is 0.5 m and the trunk is 0.52 m across, so one press does not
  cross the trunk: pivot, or come at it from both sides.
- The saw's pinch only works on stiff bundles, and a pinched bar can simply
  be lifted off.
- The menu cannot be driven with a gamepad (touch or mouse only). On the
  Deck use the touchscreen.
- Menu changes to wood strength apply to the standing tree immediately:
  dropping `Tension strength` far enough makes limbs let go on the spot.
- Bark and fibres are both flat-shaded boxes and panels; where bark is
  semi-transparent it does not sort perfectly against foliage.
- The hinge on the demo trunk breaks at ≈ 0.4 rad of lean, before a 50° notch
  closes. `FIBRE_STRETCH` sets this. The notch-closing path (closed faces
  becoming the pivot) is in and stable but has only been seen with the
  earlier, smaller stretch value.
- **Lengthwise splits (D50)** run a whole segment at a time, only in
  standing (stiff) wood, and are never joined again. The split-off half is
  drawn from its fibres but collides as a thinner rod. Only checked headless
  and by FM-19; nobody has watched a barber chair in game yet.
- A live bundle never goes back to stiff. A cracked limb stays a separate
  body for good. Several live bundles in a chain are only loosely coupled
  (DESIGN.md risk 7).
- Pieces joined by a live bundle do not collide at the joint, so a butt can
  sink through its stump while the hinge holds. Once it lets go they collide
  again as soon as their colliders overlap by less than `PART_OVERLAP`
  (1 cm), or sink further into each other than they already were (FM-23).
  Before 2026-11-23 this used the distance between stem axes, which let a
  felled butt sink 36 cm into its stump.
- Fibre colours are faint at everyday loads (a healthy tree is at a few
  percent of its strength). "Load colour contrast" in the menu lifts them.
- First person: the camera can clip into the trunk when pressed against it;
  the player's own body is not drawn; foliage is ghosted in the debug view
  and opaque in bark view.
- A climber is a force on the wood, not a mass. Their weight fades as the
  wood under them accelerates (so it cannot be driven faster than free
  fall), which is a patch, not physics.
- Rope spans are straight lines and pass through branches (D5).
- 2026-11-27, a reported freeze while topping a bare stem: not reproduced headless (11 m stem topped 30 times,
  0.25 m and 1.2 m apart, no slow ticks). One cause of a frozen screen was found and fixed: a piece with no
  fibre long enough to draw (a sliver under 4 mm) made `paintFibres` throw every frame, so nothing was drawn again.
  Also seen: cutting a limb off in half a second (scripted) left it wedged in the trunk, and the contact load
  (1.5 MN for a tick) snapped the trunk at its base. Not checked with the real saw.
- Clients feel their ping in their own movement and in the saw (D3). The network box (D86) shows how much; prediction plan under Next.
- Host tab hidden = game paused for everyone (task P2-8).
- **Unverified against the public PeerJS server** (blocked in the dev
  sandbox). See DECISIONS D11.
- **Branches:** work is pushed to `ccr-7d8cc9c2-99719w`; `main` gets it when
  the owner merges (the previous round was merged as PR #1).

## Known broken / not built

- Bucking: bundles on fallen pieces carry no load, so every cut on the
  ground is a plain cut-through (task P2-3).
- Fallen pieces never break on landing.
- A trapped saw does not stay in the tree (task P2-2).
- One rigging line; no climbing line; no natural-crotch rigging.
- Injury `DOWN` is a toast and a tipped-over capsule. Another player gives a tube salad to get them up (D95); the Tab menu's Respawn player button respawns.
- No sound.
- Pavers: gravel is still flat to the physics, nothing scatters or moves,
  and wood resting on a log on the pavers passes no impact to them.
- Chipper: wood being fed passes through the chipper's body and is chipped
  whole segments at a time; chip piles are cones, not particles; nothing
  about its feel has been tried by a person. Dragging loose wood is now slower
  (feet lean into the load, D58).
- Ground: a heightfield is a surface with nothing under it. Wood whose axis
  ends up under it is pushed out by its volume under the surface, harder the deeper, and heavily damped (D177), rather than pinned;
  only wood is covered, not loose shed or chipper parts. Ledge faces are about one 0.5 m cell wide, so
  they are steep slopes (about 60°), not vertical walls, and their edges show
  the grid's zigzag. Nobody has walked it by hand yet. Houses, sheds and patios sit
  on level pads; the tree's paving, the chipper, fences, sidewalks and loose
  things meet real slopes.
- Yards: nobody can go into a house (the door is a closed board) and there are
  no stairs; the street is grass; the gable ends are stepped strips; towing
  the chipper was not re-tried after its brake change (D65). Houses have not
  been hit by a felled tree yet, only by dropped logs.
- Shed and fences: loose boards are not wood (no saw, grab, chipper or paver cracks);
  the threshold has not been tried against a felled tree; only one kind of
  module (the shed) exists.

## Proposed: automated fibre tests

The owner wants a "Testing" button on the main menu that runs engine tests
in parallel and tracks results. The first step is a manifest of the fibre
mechanics tests, `docs/TESTS.md`, **awaiting approval**. Nothing is
implemented yet; do not build the runner until the manifest is approved.

## Next task

**Owner: look at the first test results above** and decide which are
engine problems to fix and which manifest criteria to retune (FM-02's band,
FM-16 with no lean, FM-10's "settled"). Then **P2-1 in DESIGN.md section 9:
play it and tune `config.js`**, re-running the must-pass tests after each
change. First things
to try with a real mouse and a real gamepad:

1. Is planting and pivoting the saw comfortable, do the pivot directions
   feel right, and can a notch be made with it?
2. Does a notched trunk go where the notch points? Adjust `FIBRE_STRETCH`.
3. Are the fibre colours readable at normal loads? Adjust the contrast
   slider.

Then Phase 3 in order: P2-2, P2-3, P2-4, …

### Client prediction (P2-9): what it would take

**2026-11-26: option 2 (climbing) is built (D103).** Next: walking prediction only if still needed. "Continue as host" is built (D104).

Owner asked (2026-11-25). Where a joined client's own delay comes from:
ping + ~17 ms waiting for the next input packet + up to one host frame +
`INTERP_DELAY` (100 ms). On a good LAN that is about 130 ms, and the render
delay is most of it; a host drawing at 20 fps adds up to 50 ms more and
shows up in the network box. Options, cheapest first:

1. **Tune, no code** (minutes). Lower "Render delay when joined" in the Tab
   menu to 50–60 ms; on a LAN with 0% loss the view stays smooth. Snapshots
   at 30 Hz (`SNAP_EVERY` 2) and inputs at 60 Hz would let it go to ~40 ms
   for 1.5x the bandwidth (≈ 20 kB/s per client).
2. **Predict climbing only** (about 1–2 days). Climbing is kinematic: the
   pose is (segment, t, side) on wood the client already has. Move the
   along/around-the-stem rule (`players.climb`, ends, unions, too thin) into
   a pure function in `model/`, run it on the client from its own inputs,
   draw its own climber from that, and correct to the host's (seg, t, side)
   for the last input number the host used (aux would carry both), replaying
   the newer inputs. Flex and moving pieces still come from snapshots, so a
   climber on swaying wood would see small corrections. Lanyard moves,
   riding a falling piece and injuries stay host-only.
3. **Predict walking** (several days, more risk). Needs a Rapier world on
   the client with the ground, builds and copies of every piece, and the
   walker pushes logs (`LEG_FORCE`) which the client cannot predict, so
   corrections would be visible whenever you touch wood. This is the
   reversal of D3 that DESIGN.md risk 6 warns about.

Recommendation: 1 now, 2 if climbing still feels late afterwards.


## Default wood is green northern red oak (D198, 2026-12-04)

USDA Wood Handbook values: MOR 57 MPa, MOE 9.3 GPa, crushing 23.7 MPa, shear 8.3 MPa, 980 kg/m3. Smoke adds FM-06 and INV-3 in FM-20, FM-21, FM-23: see D198. Next: look at hinge release with the real values.
