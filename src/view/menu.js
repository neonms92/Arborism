// The Tab menu: a slider and a number box for every variable worth iterating
// on. Each row edits one key of CFG in place, so a change takes effect on the
// next tick or frame. Changed values are kept in localStorage.
//
// To add a variable: put it in config.js and add one line to ROWS.
// Rows marked host only do something on the machine running the simulation
// (the host, or solo); on a joined client they are shown but have no effect.
// Above the rows sits the world seed (CFG.WORLD_SEED, model/seed.js): a word
// for the next tree, ground and yards, by default Wiktionary's Word of the Day
// (D214). It is not remembered between visits.

import { CFG, CFG_DEFAULTS } from '../config.js';
import { otherSeed } from '../model/seed.js';
import { budgetMath, wageMath } from './hud.js';

const KEY = 'arb-settings-v1';
const OPEN_KEY = 'arb-settings-open-v1';   // which sections are expanded
// [config key, label, min, max, step, scale (shown value = CFG value / scale), host only]
export const ROWS = [
  ['Controls'],
  ['SAW_SENS', 'Chainsaw sensitivity (turns of the bar per screen of mouse)', 0.05, 2, 0.05, Math.PI * 2],
  ['LOOK_SENS', 'Look sensitivity (mouse)', 0.5, 10, 0.1, 0.001],
  ['TOUCH_LOOK_SENS', 'Look sensitivity (touch)', 1, 20, 0.5, 0.001],
  ['TOUCH_SAW_SENS', 'Chainsaw sensitivity, touch (times the mouse)', 0.2, 5, 0.1, 1],
  ['TOUCH_STICK_R', 'Touch stick size (px of thumb travel for full speed)', 20, 150, 5, 1],
  ['INVERT_Y', 'Inverted vertical look'],
  ['LEAVE_GUARD', 'Ask before Back or a swipe-back leaves the game'],
  ['LANYARD_TIME', 'Hold time to spur in or move the lanyard (s)', 0, 10, 0.1, 1, true],
  ['LETGO_TIME', 'Hold time to let go of the tree (s)', 0, 10, 0.1, 1, true],
  ['LAND_DIST', 'Climber reaching the ground is put down this far back from the stem (m)', 0, 10, 0.25, 1, true],
  ['SPAWN_HEIGHT', 'Respawn / landing height of a player\'s middle over the ground (m)', 0.9, 3, 0.05, 1, true],
  ['PUNCH_FORCE', 'Punch: force added per press (N)', 0, 3000, 10, 1, true],
  ['PUNCH_DECAY', 'Punch: how long each one lasts (s)', 0.02, 1, 0.01, 1, true],
  ['PUNCH_MAX', 'Punch: most force stacked presses reach (N)', 0, 20000, 100, 1, true],
  ['BOOT_BARK_MU', 'Boots on bark: friction (stand on bark up to atan of this steep; higher grips more)', 0, 3, 0.05, 1, true],
  ['LEG_FORCE', 'Legs: most force you push or pull with (walking into things, or away from what you hold; N)', 50, 5000, 10, 1, true],
  ['GRAB_MAX', 'Pulling: force that tears what you hold out of your hands (N)', 50, 10000, 10, 1, true],
  ['GRAB_CONE', 'Grab assist: angle round the reticle that still grabs loose wood (°)', 0, 20, 0.5, Math.PI / 180, true],
  ['GRAB_K', 'Grabbed wood: stiffness of the hold (N/m)', 500, 100000, 500, 1, true],
  ['Chat'],
  ['CHAT_SHOW', 'Chat: how long a player\'s message stays up (s)', 1, 60, 0.5, 1],
  ['CHAT_GAME_SHOW', 'Chat: how long a game message stays up (s)', 1, 60, 0.5, 1],
  ['CHAT_LINES', 'Chat: lines shown with the box closed', 1, 20, 1, 1],
  ['CHAT_GAME_LINES', 'Chat: game messages among them, at most', 0, 20, 1, 1],
  ['CHAT_MAX', 'Chat: longest message (characters)', 20, 500, 10, 1, true],
  ['View'],
  ['NET_STATS', 'Network and debug info on the HUD (fps, ping, loss, wage math; network box when joined)'],
  ['SIM_WORKER', 'Host: simulation on its own thread (off: on the drawing thread, as before; takes effect at the next game)'],
  ['HOST_INTERP_DELAY', 'Host, sim on its own thread: drawing delay behind the newest step (ms)', 0, 100, 5, 0.001],
  ['NET_QUEUE_MAX', 'Most data queued for a player before stale updates are skipped (kB; caps network lag)', 4, 512, 4, 1, true],
  ['NET_LAG_MAX', 'Most delay a slow link may queue before stale updates are skipped (ms)', 50, 2000, 10, 0.001, true],
  ['PREDICT', 'Climbing answers at once when joined (predicted, corrected by the host)'],
  ['PREDICT_BLEND', 'How fast a correction from the host is taken up (per second)', 1, 60, 1, 1],
  ['INTERP_DELAY', 'Render delay when joined (ms; lower answers sooner, too low stutters)', 0, 300, 5, 0.001],
  ['BARK_OPACITY', 'Bark visibility', 0, 1, 0.05, 1],
  ['SHOW_FIBRES', 'Draw fibres'],
  ['STRESS_COLORS', 'Colour fibres by load'],
  ['KERF_DEBUG', 'Label saw cuts: load across the kerf (kN), gap (mm), lean of the stem above (°)'],
  ['COLOR_GAMMA', 'Load colour contrast (lower = stronger)', 0.2, 1, 0.05, 1],
  ['LEAF_OPACITY', 'Foliage visibility', 0, 1, 0.05, 1],
  ['IMPERIAL', 'Imperial units on the HUD (ft, lb, mph)'],
  ['WOBBLE', 'How far the view swims while shaken (degrees)', 0, 30, 0.5, Math.PI / 180],
  ['WOBBLE_HZ', 'How fast the view swims while shaken (per second)', 0.1, 3, 0.05, 1],
  ['DOWN_EYE', 'Eye height above the ground while down (cm)', 2, 100, 1, 0.01],
  ['DRAW_DIST', 'Draw distance (m)', 20, 400, 5, 1],
  ['AUTO_FOG', 'Fog hides the edge of the draw distance'],
  ['FOG_START', 'Fog begins at this fraction of the draw distance', 0, 0.95, 0.05, 1],
  ['WEEDS', 'Weeds grow along fences, buildings and tree trunks'],
  ['WEEDS_DENSITY', 'Weeds: tufts per metre of edge', 0.5, 20, 0.5, 1],
  ['WEEDS_HEIGHT', 'Weeds: height of an average tuft (cm)', 5, 120, 1, 0.01],
  ['WEEDS_DIST', 'Weeds: drawn out to this distance (m)', 5, 300, 5, 1],
  ['HEAD_PITCH', 'Head nod: how far heads tilt up/down with where players look (degrees)', 0, 85, 1, Math.PI / 180],
  ['Day, night and moon'],
  ['DAY_LENGTH', 'Length of a whole day and night (minutes; 0 = time stands still)', 0, 120, 0.5, 60, true],
  ['MOON_DAYS', 'Days from one full moon to the next', 1, 30, 1, 1, true],
  ['@skip', 'Skip ahead', 'Skip ahead to the next sunrise, noon, sunset or midnight'],
  ['SUN_LIGHT', 'Sunlight brightness', 0, 5, 0.05, 1],
  ['MOON_LIGHT', 'Moonlight brightness under a full moon', 0, 2, 0.01, 1],
  ['NIGHT_AMBIENT', 'Sky glow on a moonless night', 0, 1, 0.01, 1],
  ['MOON_AMBIENT', 'Extra sky glow under a full moon', 0, 1, 0.01, 1],
  ['STARS', 'Star brightness', 0, 1, 0.05, 1],
  ['HEADLAMPS', 'Headlamps come on at night'],
  ['HEADLAMP', 'Headlamp brightness (candela)', 0, 100, 1, 1],
  ['HEADLAMP_ANGLE', 'Headlamp beam half-width (degrees)', 5, 80, 1, Math.PI / 180],
  ['HEADLAMP_LIGHTS', 'Headlamps near you that shine real light', 0, 12, 1],
  ['HEADLAMP_LIGHTS_PHONE', 'The same on a phone', 0, 12, 1],
  ['FLOOD', 'Chipper floodlights: brightness (candela)', 0, 400, 5, 1],
  ['FLOOD_ANGLE', 'Chipper floodlights: beam half-width (degrees)', 5, 85, 1, Math.PI / 180],
  ['FLOOD_DIM', 'Chipper floodlights: share of light kept while chipping', 0, 1, 0.05, 1],
  ['FLOOD_FLICKER', 'Chipper floodlights: flicker while chipping (0 steady, 1 to black)', 0, 1, 0.05, 1],
  ['LAMPS', 'Streetlights, porch lights and windows at night'],
  ['STREETLIGHT', 'Streetlight brightness (candela)', 0, 400, 1],
  ['STREETLIGHT_POOL_I', 'Streetlight pool on the ground', 0, 1, 0.01],
  ['PORCH', 'Porch light brightness (candela)', 0, 50, 0.5],
  ['LAMP_LIGHTS', 'Lamps near you that shine real light', 0, 12, 1],
  ['LAMP_LIGHTS_PHONE', 'The same on a phone', 0, 12, 1],
  ['CLOUDS', 'Cloud cover (0 clear, 1 overcast; -1 = changes by itself)', -1, 1, 0.05, 1, true],
  ['CLOUD_HOURS', 'Clouds: game hours between changes in the weather', 0.25, 24, 0.25, 1, true],
  ['CLOUD_CHANGE', 'Clouds: time to go from clear to overcast (s)', 5, 1200, 5, 1, true],
  ['CLOUD_DIM', 'Clouds: share of sun and moon light that full cover blocks', 0, 1, 0.05, 1],
  ['CLOUD_WIND', 'Clouds: drift speed (m/s)', 0, 4, 0.05, 1],
  ['FOREST_HEIGHT', 'Far tree line: tree height (m; 0 = none)', 0, 80, 1, 1],
  ['FOREST_DIST', 'Far tree line: distance (m)', 50, 2000, 10, 1],
  ['FOREST_DARK', 'Far tree line: darkness against the sky', 0, 1, 0.05, 1],
  ['FOREST_MIST', 'Far tree line: share of its height lost in the haze', 0, 1, 0.05, 1],
  ['Wood fibres: defaults are northern red oak, green (USDA Wood Handbook)'],
  ['MOR', 'Tension strength (MPa)', 2, 80, 1, 1e6, true],
  ['COMP', 'Crushing strength (MPa)', 1, 60, 1, 1e6, true],
  ['TENS_STRAIN', 'Tension deformation: stretch at full tension strength (% of length)', 0.05, 10, 0.05, 0.01],
  ['COMP_STRAIN', 'Compression deformation: shortening at crushing strength (% of length)', 0.05, 10, 0.05, 0.01],
  ['FLEX_FREQ', 'Stretch response along a stem (rad/s)', 2, 30, 0.5, 1],
  ['FLEX_DAMP', 'Swing damping (1 = no bounce)', 0.05, 1.5, 0.05, 1],
  ['LOOSE_STRESS', 'Loose wood strains, bends and cracks (1 = on)', 0, 1, 1, 1],
  ['LOOSE_ZONE_AT', 'Loose wood cracks at this share of its strength', 0.3, 2, 0.05, 1, true],
  ['IMPACT_TAU', 'Shortest blow on loose wood (s)', 0.005, 0.2, 0.005, 1, true],
  ['ROD_W_MIN', 'Slowest swing of any stem (rad/s)', 0.1, 5, 0.1, 1],
  ['ROD_W_MAX', 'Fastest swing of any stem (rad/s)', 5, 200, 1, 1],
  ['FIBRE_STRETCH', 'Stretch at which a fibre snaps (mm)', 2, 80, 1, 0.001, true],
  ['FIBRE_PLY', 'Fold ply: how thin the layers a folded fibre acts as (mm)', 1, 30, 0.5, 0.001, true],
  ['FIBRE_SLIP', 'Sideways slip at which a fibre shears (mm)', 5, 100, 1, 0.001, true],
  ['SHEAR', 'Shear strength along the grain (MPa). Lower = wood splits lengthwise more readily', 1, 30, 0.5, 1e6, true],
  ['BOND_LEN', 'Fibre bond length (mm). Longer = cracks run across, shorter = wood splits along the grain', 5, 300, 5, 0.001],
  ['RING_BOND', 'Bond across growth rings: fraction of SHEAR. Lower = splits follow the rings (ring shake)', 0.1, 1, 0.05, 1, true],
  ['BEND_MAX', 'Fold angle no fibre survives (rad)', 0.2, 3.15, 0.05, 1, true],
  ['KNOT_SHEAR', 'Wood with a branch knot in it splits at this fraction of SHEAR', 0.1, 1, 0.05, 1, true],
  ['TAIL_LEN', 'Branch grain runs this many branch diameters down into the stem below a union (collar)', 0, 4, 0.1, 1, true],
  ['INCLUDED_ANGLE', 'Included bark: forks tighter than this (rad)', 0, 1.2, 0.05, 1, true],
  ['ZONE_AT', 'Wood turns into a fibre zone at this fraction of its strength (stretched or squeezed)', 0.1, 1, 0.05, 1, true],
  ['ZONE_SAW', '...or once the saw has cut this fraction of its fibres (1 = never)', 0.05, 1, 0.05, 1, true],
  ['ZONE_BACK', 'An uncut zone turns back into rigid wood under this fraction of that load (0 = never)', 0, 1, 0.05, 1, true],
  ['ZONE_BACK_TIME', '...held that low for (s)', 0.1, 10, 0.1, 1, true],
  ['CREEP_X', 'Creep: squeezed wood in a zone shortens up to this many times its elastic give', 0, 5, 0.1, 1, true],
  ['CREEP_TAU', 'Creep time (s, 0 = no creep)', 0, 30, 0.5, 1, true],
  ['LIVE_COMP_X', 'Moving wood: compression strength × COMP', 1, 2000, 1, 1, true],
  ['BREAK_STRAIN', 'Moving wood: stretch at which a fibre snaps (fraction of its length, 0 = use the mm value)', 0, 1, 0.01, 1, true],
  ['PATCH_REACH', 'A fibre patch takes in cuts this many stem diameters either side of it', 0, 3, 0.1, 1, true],
  ['GAUGE_MIN', 'Shortest stretch of grain a patch\'s fibres strain over (cm)', 0.5, 20, 0.5, 0.01, true],
  ['PULL_OUT', 'How much of its pull a stretched fibre loses as it pulls out, by the time it snaps (0 = none)', 0, 1, 0.05, 1, true],
  ['SURGE_RATIO', 'Moving wood: snap if a fibre\'s pull grows this many times... (0 = off)', 0, 10, 0.1, 1, true],
  ['SURGE_TIME', '...within this time (s)', 0.02, 1, 0.01, 1, true],
  ['SURGE_MIN', '...counting from at least this fraction of its strength', 0, 1, 0.01, 1, true],
  ['FOLD_DAMP', 'Drag on folding fibres (s)', 0, 1, 0.01, 1, true],
  ['DENSITY', 'Wood density (kg/m3)', 200, 1400, 10, 1, true],
  ['ROLL_RESIST', 'How hard the ground stops a log rolling (cm; 0 = rolls for ever)', 0, 10, 0.5, 0.01],
  ['GROUND_K', 'Ground push on buried wood (kN per litre under)', 0, 2, 0.01, 1e6, true],
  ['GROUND_LEN', 'Ground push grows e-fold every this much deeper (cm)', 1, 50, 1, 0.01, true],
  ['GROUND_DAMP', 'Ground damping on buried wood (per s, times the share buried)', 0, 200, 1, 1, true],
  ['GROUND_V_MAX', 'Fastest the ground throws wood out (m/s)', 0.1, 10, 0.1, 1, true],
  ['DIVOT_P', 'Blow that leaves a divot (kPa: force / striking area)', 10, 20000, 10, 1000, true],
  ['DIVOT_T', '...time a blow takes to stop (ms; force = momentum / this)', 1, 200, 1, 0.001, true],
  ['SOIL_GIVE', '...how far soil gives: wood within this of level strikes all along (cm)', 0, 20, 0.5, 0.01, true],
  ['DIVOT_PAD', 'Divot reaches past the wood (cm)', 0, 50, 1, 0.01, true],
  ['DIVOT_CLODS', 'Dirt clods thrown up by a divot', 0, 20, 1, 1, true],
  ['Wood chipper'],
  ['CHIP_PULL', 'Feed rollers: most they pull with (N)', 500, 40000, 100, 1, true],
  ['CHIP_CAPACITY', 'Feed rollers: heaviest piece they take before seizing (kg)', 5, 2000, 5, 1, true],
  ['CHIP_FEED_V', 'Feed rollers: speed (m/s)', 0.05, 3, 0.05, 1, true],
  ['CHIP_WINCH_F', 'Hopper winch: most pull (kN)', 0.5, 30, 0.5, 1000, true],
  ['CHIP_BOT_V', 'Gray chips from one G.O.E. (m³)', 0.01, 0.5, 0.01, 1, true],
  ['CHIP_ROLL', 'Wheels: rolling resistance while towed (fraction of weight)', 0, 0.3, 0.005, 1, true],
  ['CHIP_BRAKE', 'Wheels: brakes when nobody holds the grip (fraction of weight)', 0, 1.5, 0.05, 1, true],
  ['CHIP_MASS', 'Mass (kg, applies at the next new tree)', 100, 5000, 50, 1, true],
  ['CHIP_SWELL', 'Chips: loose volume per volume of wood', 1, 5, 0.1, 1, true],
  ['CHIP_CARRY', 'Chips a player can carry (litres)', 1, 500, 1, 0.001, true],
  ['BIN_RIGHT_T', 'Chip bin: seconds it is stood back up for after you let go (0 = off)', 0, 10, 0.5, 1, true],
  ['BIN_RIGHT_K', 'Chip bin: how hard it is stood back up (1/s²)', 1, 200, 1, 1, true],
  ['BIN_CATCH', 'Chip bin: how far past its rim chips landing still go in (m)', 0, 2, 0.05, 1, true],
  ['BIN_LID_K', 'Chip bin: how hard a press swings the lid (1/s²)', 10, 1000, 10, 1, true],
  ['BIN_HINGE_DAMP', 'Chip bin: friction in the lid hinge (1/s)', 0, 20, 0.1, 1, true],
  ['CHIP_BREAK_F', 'Hit that crumples it (kN, from wood or a structure)', 1, 500, 1, 1000, true],
  ['@chipper', 'Buy a new chipper', 'Buy another chipper (CHIPPER_PRICE off the cash), parked near where the first one was; the ones you have stay'],
  ['CHIP_MAX', 'Most chippers at once (the buy button stops there)', 1, 20, 1, 1, true],
  ['@bin', 'Buy a new chip bin', 'A 96 gallon chip bin, put down in front of you. Chips in a bin are gone: it has no bottom'],
  ['Grapple loader and log truck'],
  ['LOADER_SPEED', 'Loader: top speed (m/s)', 0.5, 10, 0.1, 1, true],
  ['LOADER_DRIVE_F', 'Loader: most drive force (kN)', 1, 80, 1, 1000, true],
  ['LOADER_GRIP', 'Loader: tyre grip (fraction of weight)', 0.1, 1.5, 0.05, 1, true],
  ['LOADER_TURN', 'Loader: turning (fraction of top speed each side)', 0.1, 1, 0.05, 1, true],
  ['LOADER_SKID', 'Loader: sideways tyre grip (fraction of weight)', 0.05, 1.5, 0.05, 1, true],
  ['LOADER_LIFT_T', 'Loader: arms up or down (s)', 0.5, 8, 0.1, 1, true],
  ['LOADER_CLOSE_T', 'Loader: claw closes or opens (s)', 0.1, 3, 0.05, 1, true],
  ['LOADER_MAX_LEN', 'Loader: longest wood it lifts (m; longer tips it forward)', 0.5, 8, 0.05, 1, true],
  ['LOADER_LIGHT', 'Loader: lightest it holds (x chipper limit; lighter slips through)', 0, 2, 0.05, 1, true],
  ['LOADER_JAW_REACH', 'Loader: how far from the jaws the claw still takes hold (m)', 0, 1, 0.05, 1, true],
  ['LOADER_POLE_LEN', 'Loader: length of pole it tears out (m)', 0.3, 4, 0.1, 1, true],
  ['LOADER_SOFT_T', 'Loader: no harm after putting a thing down (s)', 0, 10, 0.5, 1, true],
  ['LOADER_STUMP_H', 'Loader: tallest stump it rips out (m)', 0.2, 4, 0.05, 1, true],
  ['LOADER_TIP', 'Loader: how far it tips before giving up (°)', 5, 60, 1, Math.PI / 180, true],
  ['LOADER_MASS', 'Loader: mass (kg, applies at the next new tree)', 500, 10000, 100, 1, true],
  ['TRUCK_TAKE_T', 'Log truck: seconds wood lies in the bed before it is hauled away', 0, 10, 0.1, 1, true],
  ['Houses, sheds and fences (breakable structures)'],
  ['HOUSE_BREAK_F', 'House: force from wood that breaks one room apart (N)', 500, 400000, 500, 1, true],
  ['SHED_BREAK_F', 'Shed: force from wood that breaks it apart (N)', 500, 200000, 500, 1, true],
  ['FENCE_BREAK_F', 'Fence: force from wood that breaks one section apart (N)', 500, 200000, 500, 1, true],
  ['MAIL_BREAK_F', 'Mailbox: force that smashes its box (N)', 500, 200000, 500, 1, true],
  ['MAIL_DRAG', 'Mailbox: air drag on its scattered mail (1/s)', 0, 20, 0.5, 1, true],
  ['MAIL_SCATTER', 'Mailbox: how hard its mail is thrown, share of the hit speed', 0, 3, 0.1, 1, true],
  ['CAR_BREAK_F', 'Parked car: force from wood that breaks one part apart (N)', 500, 200000, 500, 1, true],
  ['DEBRIS_FREEZE', 'Broken pieces become scenery (no collision) after (s)', 1, 600, 1, 1, true],
  ['SHED_DENSITY', 'Board density (kg/m3)', 100, 1200, 10, 1, true],
  ['Money: budget, wages and damage'],
  ['BUDGET_BASE', 'Budget for the reference tree ($; applies when you press Grow)', 0, 100000, 500, 1, true],
  ['BUDGET_REF_H', 'Reference tree height (m)', 1, 40, 0.1, 1, true],
  ['BUDGET_REF_D', 'Reference tree diameter (m)', 0.1, 3, 0.05, 1, true],
  ['BUDGET_LOT_REF', 'Reference lot width (m)', 8, 60, 1, 1, true],
  ['WAGE', 'Wage per player per game hour ($)', 0, 100, 0.25, 1, true],
  ['PAVER_COST', 'Cost of a cracked paver ($)', 0, 500, 5, 1, true],
  ['DRIVE_COST', 'Cost of a cracked driveway slab ($)', 0, 5000, 25, 1, true],
  ['STREET_COST', 'Cost of a cracked patch of street ($)', 0, 5000, 25, 1, true],
  ['WALK_COST', 'Cost of a cracked sidewalk slab ($)', 0, 5000, 25, 1, true],
  ['CAR_COST', 'Cost of one smashed part of a parked car ($; four to a car)', 0, 50000, 250, 1, true],
  ['FENCE_COST', 'Cost of a broken fence section ($)', 0, 5000, 25, 1, true],
  ['MAIL_COST', 'Cost of a smashed mailbox ($, once a mailbox: box smashed or post felled)', 0, 10000, 50, 1, true],
  ['SHED_COST', 'Cost of a smashed shed ($)', 0, 20000, 100, 1, true],
  ['HOUSE_COST', 'Cost of a smashed room of a house ($)', 0, 200000, 500, 1, true],
  ['CHIPPER_PRICE', 'Price of a new chipper ($, the Buy a new chipper button)', 0, 100000, 500, 1, true],
  ['CHIPPER_COST', 'Cost of a wrecked chipper truck ($)', 0, 200000, 500, 1, true],
  ['YARD_CUT_COST', "Sawing into a neighbour's tree ($ per m2 sawn)", 0, 50000, 100, 1, true],
  ['YARD_LOSS_COST', "Wood off a neighbour's tree ($ per kg)", 0, 100, 0.5, 1, true],
  ['YARD_FELL_COST', "Felling a neighbour's tree, extra ($)", 0, 100000, 500, 1, true],
  ['LINE_COST', 'Cost of a power line brought down ($)', 0, 100000, 500, 1, true],
  ['DRONE_CRASH_COST', 'Cost of a broken camera drone ($)', 0, 5000, 10, 1, true],
  ['POLE_FELL_COST', 'Felling a utility pole, extra ($)', 0, 100000, 500, 1, true],
  ['BIN_PRICE', 'Price of a new chip bin ($)', 0, 1000, 5, 1, true],
  ['SALAD_PRICE', 'Price of a tube salad, paid when eaten ($)', 0, 100, 1, 1, true],
  ['BAG_PRICE_L', 'Water bag: $ per litre it could hold (BAG_MAX), paid when it bursts', 0, 10, 0.05, 1, true],
  ['WATER_PRICE_GAL', 'Hydrant water through a fire hose ($ per US gallon)', 0, 1, 0.005, 1, true],
  ['FOUNTAIN_PRICE_S', "A broken hydrant's fountain running ($ per second)", 0, 100, 0.25, 1, true],
  ['HYDRANT_COST', 'Cost of a broken fire hydrant ($)', 0, 50000, 100, 1, true],
  ['Buried utilities'],
  ['PIPE_DEPTH_GS', 'Gas service depth (m)', 0.1, 3, 0.05, 1, true],
  ['PIPE_DEPTH_GM', 'Gas main depth (m)', 0.1, 3, 0.05, 1, true],
  ['PIPE_DEPTH_WS', 'Water service depth (m)', 0.1, 3, 0.05, 1, true],
  ['PIPE_DEPTH_WM', 'Water main depth (m)', 0.1, 3, 0.05, 1, true],
  ['PIPE_DEPTH_WL', 'Hydrant lateral depth (m)', 0.1, 3, 0.05, 1, true],
  ['PIPE_DEPTH_VAR', '...each run varies by (share)', 0, 0.9, 0.05, 1, true],
  ['PIPE_COST_GS', 'Broken gas service ($)', 0, 100000, 100, 1, true],
  ['PIPE_COST_WS', 'Broken water service ($)', 0, 100000, 100, 1, true],
  ['PIPE_COST_GM', 'Broken gas main ($)', 0, 200000, 500, 1, true],
  ['PIPE_COST_WM', 'Broken water main ($)', 0, 200000, 500, 1, true],
  ['LEAK_H_SERVICE', 'Water service fountain height (m)', 0, 30, 0.5, 1, true],
  ['LEAK_Q_SERVICE', '...flow (L/s)', 0, 200, 0.5, 1, true],
  ['LEAK_H_MAIN', 'Water main fountain height (m)', 0, 40, 0.5, 1, true],
  ['LEAK_Q_MAIN', '...flow (L/s)', 0, 500, 5, 1, true],
  ['GAS_H_SERVICE', 'Gas service flame height (m)', 0, 20, 0.5, 1, true],
  ['GAS_H_MAIN', 'Gas main flame height (m)', 0, 40, 0.5, 1, true],
  ['GAS_T', 'Gas company closes the valve after (s)', 5, 1200, 5, 1, true],
  ['GAS_SHUT', '...over (s)', 0, 120, 1, 1, true],
  ['GAS_PRICE_S_GS', 'Gas service burning ($ per s)', 0, 100, 0.5, 1, true],
  ['GAS_PRICE_S_GM', 'Gas main burning ($ per s)', 0, 200, 0.5, 1, true],
  ['BURN_KNOCK', 'Burn: thrown back at (m/s)', 0, 20, 0.5, 1, true],
  ['BURN_LIFT', 'Burn: thrown up at (m/s)', 0, 20, 0.5, 1, true],
  ['BURN_AGAIN', 'Burn: no second burn for (s)', 0, 10, 0.1, 1, true],
  ['DETECT_R', 'Metal detector: signal width off a pipe (m)', 0.05, 3, 0.05, 1, true],
  ['DETECT_DEPTH', 'Metal detector: deepest pipe it hears (m)', 0.2, 6, 0.1, 1, true],
  ['FLAG_COUNT', 'Yard flags in the case', 0, 200, 1, 1, true],
  ['DUG_FLAGS', '"Called Before You Dug": water flags and gas flags needed (each)', 1, 20, 1, 1, true],
  ['DUG_APART', '...each this far from others of its colour (m)', 0, 5, 0.1, 1, true],
  ['SERVICE_ANGLE', 'Service lines leave the main up to (° off square)', 0, 80, 1, Math.PI / 180, true],
  ['SERVICE_JOG', '...and bend up to (m off straight)', 0, 5, 0.1, 1, true],
  ['GOE_PRICE', 'Price of printing a G.O.E. ($, refunded when the truck takes him back)', 0, 5000, 10, 1, true],
  ['New tree (these apply when you press Grow)'],
  ['TREE_HEIGHT', 'Height (m)', 3, 30, 0.5, 1, true],
  ['TREE_LEAN', 'Lean from vertical (°, -1 = random)', -1, 30, 0.5, 1, true],
  ['TREE_LEAN_AZ', 'Lean direction (° round from +x, -1 = random)', -1, 359, 5, 1, true],
  ['TREE_DIAMETER', 'Trunk diameter at the base (m)', 0.1, 1.5, 0.02, 1, true],
  ['ROOT_SINK', 'Tree bases sit below the lowest ground round the trunk by (m)', 0, 0.3, 0.01, 1, true],
  ['BRANCH_DENSITY', 'Branch density (1 = a limb about every metre)', 0, 3, 0.1, 1, true],
  ['BRANCH_LENGTH', 'Branch length (multiplier)', 0.2, 3, 0.1, 1, true],
  ['TREE_AGE', 'Age (years grown: one ring each)', 5, 80, 1, 1, true],
  ['CROWN_RATIO', 'Crown share of the height (lower limbs are shed)', 0.2, 0.95, 0.01, 1, true],
  ['TREE_FORK', 'Chance the leader forks into a tight V', 0, 1, 0.05, 1, true],
  ['TWIG_LIFE', 'Years a twig lives before it is shaded out', 1, 30, 1, 1, true],
  ['FIBRE_PITCH', 'Fibre density: fibre width (mm). Smaller = more fibres', 8, 100, 1, 0.001, true],
  ['GRID_MAX', 'Most fibres across one stem', 3, 25, 2, 1, true],
  ['SEG_LEN', 'Fibre segment length (m)', 0.15, 2, 0.05, 1, true],
  ['Ground (applies when you press Grow)'],
  ['TERRAIN_HILL_H', 'Big swells: height, lowest trough to highest crest (m; 0 = none)', 0, 20, 0.1, 1, true],
  ['TERRAIN_HILL_W', 'Big swells: spacing, top to top (m)', 5, 200, 1, 1, true],
  ['TERRAIN_HILL2_H', 'Smaller hills: height (m; 0 = none)', 0, 10, 0.1, 1, true],
  ['TERRAIN_HILL2_W', 'Smaller hills: spacing (m)', 3, 100, 1, 1, true],
  ['TERRAIN_HILL3_H', 'Bumps: height (m; 0 = none)', 0, 4, 0.05, 1, true],
  ['TERRAIN_HILL3_W', 'Bumps: spacing (m)', 2, 50, 0.5, 1, true],
  ['TERRAIN_GRADE', 'Grade: the whole map falls this % toward the bearing below (negative = rises)', -30, 30, 0.5, 0.01, true],
  ['TERRAIN_GRADE_DIR', 'Grade bearing (degrees: 0 north, 90 east, 135 southeast)', 0, 360, 5, 1, true],
  ['TERRAIN_LEDGES', 'Ledge levels (0 = no ledges)', 0, 10, 1, 1, true],
  ['TERRAIN_LEDGE_H', 'Ledge height (m)', 0, 4, 0.05, 1, true],
  ['TERRAIN_LEDGE_W', 'Ledge spacing (m; bigger = fewer, longer ledges)', 5, 150, 1, 1, true],
  ['TERRAIN_LEDGE_SHARP', 'Ledge face width (fraction of the gap between ledges; smaller = steeper)', 0.005, 0.5, 0.005, 1, true],
  ['TERRAIN_LEDGE_GAPS', 'Ledges ease into walkable slopes over about this fraction of their length', 0, 1, 0.05, 1, true],
  ['TERRAIN_WALLS', 'Share of ledges with a retaining wall', 0, 1, 0.05, 1, true],
  ['WALL_BREAK_F', 'Retaining wall: force from wood that breaks one section apart (N)', 500, 400000, 500, 1, true],
  ['TERRAIN_BLEND', 'Level ground (under houses, sheds, patios) blends into the hills over (m)', 0.5, 20, 0.5, 1, true],
  ['Yards (apply when you press Grow)'],
  ['YARD_DENSITY', 'Density of houses, sheds, fences and paving (0 to 1; lots shrink as it rises)', 0, 1, 0.05, 1, true],
  ['YARD_LOT_MAX', 'Lot width at density 0 (m)', 8, 60, 1, 1, true],
  ['YARD_LOT_MIN', 'Lot width at density 1 (m)', 8, 60, 1, 1, true],
  ['YARD_EXTENT', 'Yards reach this far from the tree (m; 0 = only the tree\'s yard)', 0, 90, 1, 1, true],
  ['YARD_STREET', 'Street width between blocks (m)', 3, 30, 0.5, 1, true],
  ['STREET_SMOOTH', 'Street grade: ground averaged this far along it (m; bigger = flatter)', 0, 100, 1, 1, true],
  ['STREET_BLEND', 'Street edge blends into the ground over (m)', 0, 10, 0.5, 1, true],
  ['YARD_FENCE', 'Chance a yard is fenced', 0, 1, 0.05, 1, true],
  ['YARD_MAIL', 'Chance a house has a mailbox', 0, 1, 0.05, 1, true],
  ['YARD_DRIVE', 'Chance a yard with a house has a driveway (where one fits)', 0, 1, 0.05, 1, true],
  ['YARD_CARS', 'Chance a driveway has a parked car', 0, 1, 0.05, 1, true],
  ['DRIVE_WIDTH', 'Driveway width (m)', 2, 6, 0.1, 1, true],
  ['YARD_WALK', 'Chance each side of a street has a sidewalk', 0, 1, 0.05, 1, true],
  ['WALK_WIDTH', 'Sidewalk width (m)', 0.5, 4, 0.1, 1, true],
  ['WALK_VERGE', 'Grass between street and sidewalk (m)', 0, 4, 0.1, 1, true],
  ['WALK_CELL', 'Sidewalk slab length between joints (m)', 0.5, 4, 0.1, 1, true],
  ['DRIVE_CELL', 'Driveway slab length between joints (m)', 0.5, 6, 0.1, 1, true],
  ['STREET_CELL', 'Street cracks in patches this big (m)', 0.5, 10, 0.5, 1, true],
  ['YARD_TREE_CLEAR', 'Clear ground round the trunk (m; no house, shed or chipper)', 0, 10, 0.1, 1, true],
  ['YARD_TREE_EDGE', 'Trunk at least this far inside its lot\'s lines (m)', 0, 10, 0.1, 1, true],
  ['YARD_TREES', 'Other trees per yard (average)', 0, 6, 0.1, 1, true],
  ['YARD_TREES_HMIN', 'Other trees: shortest (m)', 3, 30, 0.5, 1, true],
  ['YARD_TREES_HMAX', 'Other trees: tallest (m)', 3, 30, 0.5, 1, true],
  ['YARD_TREES_THICK', 'Other trees: trunk diameter per metre of height (cm)', 1, 10, 0.1, 0.01, true],
  ['YARD_TREES_PITCH', 'Other trees: fibre width once sawn or climbed (mm; bigger = fewer fibres, faster)', 8, 200, 1, 0.001, true],
  ['Power lines'],
  ['LINE_BREAK_F', 'Tension that snaps a conductor (kN)', 1, 200, 1, 1000, true],
  ['DROP_BREAK_F', 'Tension that snaps a service drop (kN)', 0.5, 50, 0.5, 1000, true],
  ['LINE_DEAD_T', 'Downed line stops sparking after (s)', 0, 300, 1],
  ['LINE_EA', 'Line stretch stiffness (MN for 100% stretch)', 0.2, 50, 0.1, 1e6, true],
  ['LINE_SLACK', 'Line slack (% longer than straight; applies when you press Grow)', 0, 2, 0.05, 0.01, true],
  ['POLE_HEIGHT', 'Pole height (m; applies when you press Grow)', 5, 20, 0.5, 1, true],
  ['POLE_SPACING', 'Pole spacing along a street (m; applies when you press Grow)', 15, 80, 1, 1, true],
  ['SHOCK_KNOCK', 'Shock: thrown back at (m/s)', 0, 20, 0.5, 1, true],
  ['@grow', 'Grow tree', 'Clear all wood and grow a new tree'],
  ['@respawn', 'Respawn player', 'Put yourself back where you started, unhurt'],
  ['Camera drone'],
  ['DRONE_SPEED', 'Drone: speed across (m/s)', 1, 40, 0.5, 1],
  ['DRONE_FAST', 'Drone: times faster while left mouse / RT / Fast is held', 1, 8, 0.25, 1],
  ['DRONE_CLIMB', 'Drone: climb and descent speed (m/s)', 0.5, 20, 0.5, 1],
  ['DRONE_ACCEL', 'Drone: responsiveness (per second)', 0.5, 20, 0.5, 1],
  ['DRONE_LAUNCH', 'Drone: height it rises on its own out of its case (m)', 0, 10, 0.25, 1],
  ['DRONE_CEIL', 'Drone: highest it flies over the job tree\'s foot (m)', 10, 300, 5, 1],
  ['DRONE_RETURN', 'Drone: speed flying on its own, to a preset view or back to its case (m/s)', 2, 60, 1, 1],
  ['DRONE_FOV', 'Drone: field of view (degrees; the preset views use it too)', 30, 110, 1, Math.PI / 180],
  ['DRONE_ISO_ELEV', 'Drone: how far the isometric view looks down (degrees)', 15, 80, 0.5, Math.PI / 180],
  ['TETHER_REACH', 'Tether: how far from the drone camera the reticle finds a branch (m)', 0.5, 40, 0.5, 1],
  ['TETHER_END', 'Tether: height its end hangs over the ground (m)', 0.3, 3, 0.05, 1],
  ['TETHER_MAX', 'Tether: ropes up at once', 1, 30, 1, 1],
  ['TETHER_SLACK', 'Tether: slack left when its end is tied off (m)', 0, 2, 0.05, 2],
  ['TETHER_HAUL_V', 'Tether: hauling / easing speed at the friction device (m/s)', 0.05, 3, 0.05, 2],
  ['TETHER_HAUL_MAX', 'Tether: tension one person hauls it to (N)', 100, 10000, 50, 0],
  ['TETHER_SAG', 'Tether: sag of a carried rope (share of its length)', 0, 0.2, 0.01, 2],
  ['TREE_UPROOT_K', 'Tether: root hold of a tree (N m of turning moment per kg of its wood)', 10, 1000, 5, 0],
  ['BAG_FILL', 'Water bag: hose fill rate (L/s)', 0.05, 300, 0.05, 1],
  ['BAG_DRAIN', 'Water bag: rate water lets out (L/s)', 0.1, 300, 0.1, 1],
  ['BAG_SPRAY_V', 'Water bag: speed the water sprays out (m/s)', 0.5, 20, 0.5, 1],
  ['BAG_SPRAY_ANGLE', 'Water bag: angle the water sprays out over level (degrees)', -90, 90, 1, Math.PI / 180],
  ['BAG_MAX', 'Water bag: most it takes (L)', 10, 9000, 10, 1],
  ['BAG_CLEAR', 'Water bag: gap kept under a hanging bag (m)', 0, 1, 0.01, 1],
  ['BAG_COUNT', 'Water bag: bags out at once', 1, 40, 1, 1],
  ['BAG_TEAR_W0', 'Water bag: litres it starts to stretch from a ball', 0, 3000, 10, 1],
  ['BAG_TEAR_W1', 'Water bag: litres it is a full teardrop at', 10, 3000, 10, 1],
  ['BAG_TEAR', 'Water bag: how pointed the teardrop is', 0, 3, 0.05, 1],
  ['BAG_STRETCH', 'Water bag: how drawn out the teardrop is', 0, 1.5, 0.05, 1],
  ['BAG_POP_DV', 'Water bag: speed change in a tick that bursts it (m/s)', 0.5, 20, 0.1, 1],
  ['BAG_HIT_V', 'Water bag: speed of a hit that bursts it (m/s)', 0.5, 20, 0.1, 1],
  ['BAG_FALL', 'Water bag: drop of a broken branch that bursts its bags (m)', 0.05, 5, 0.05, 1],
  ['BAG_PUDDLE_T', 'Water bag: wet patch drying time (s)', 1, 300, 1, 1],
  ['HOSE_COUNT', 'Fire hose: hoses in the truck drawer', 1, 12, 1, 1],
  ['HOSE_FLOW', 'Fire hose: water out of the nozzle (L/s)', 0.5, 60, 0.5, 1],
  ['HOSE_V', 'Fire hose: speed the water leaves the nozzle (m/s)', 2, 60, 0.5, 1],
  ['HOSE_JET_R', 'Fire hose: stream radius (a live power line it touches shocks the holder) (m)', 0, 0.3, 0.005, 3],
  ['HOSE_PUSH', 'Fire hose: share of the jet\'s real push on target and shooter', 0, 2, 0.01, 1],
  ['HYDRANT_BREAK_F', 'Hydrant: force that breaks it off (N)', 500, 200000, 500, 1],
  ['HYDRANT_LEAK_F', 'Hydrant: force that springs a leak (N)', 500, 200000, 500, 1],
  ['HYDRANT_LEAK_T', 'Hydrant: s held at that force until it pops', 0.5, 120, 0.5, 1],
  ['HYDRANT_LEAK_FLOW', 'Hydrant: leak flow (L/s)', 0, 30, 0.5, 1],
  ['HYDRANT_LAUNCH_V', 'Hydrant: speed the water throws a broken one up (m/s)', 0, 60, 0.5, 1],
  ['HYDRANT_MASS', 'Hydrant: mass of the part that flies (kg)', 5, 300, 1, 1],
  ['FOUNTAIN_FLOW', 'Hydrant fountain: water out of the standpipe (L/s)', 1, 300, 1, 1],
  ['FOUNTAIN_H', 'Hydrant fountain: height (m)', 1, 40, 0.5, 1],
  ['FOUNTAIN_T', 'Hydrant fountain: water company arrives and starts closing the valve (s, 0 = never)', 0, 3600, 5, 1],
  ['FOUNTAIN_SHUT', 'Hydrant fountain: time the water company takes to close the valve (s)', 0, 120, 1, 1],
  ['FOUNTAIN_PUSH', 'Hydrant fountain: share of its real push on what is over it', 0, 20, 0.05, 1],
  ['FOUNTAIN_PULL_R', 'Hydrant fountain: reach of its pull round the jet (m)', 0, 3, 0.05, 1],
  ['FOUNTAIN_PULL', 'Hydrant fountain: pull toward the middle (1/s² per m off it)', 0, 60, 0.5, 1],
  ['FOUNTAIN_PULL_DAMP', 'Hydrant fountain: water slowing sideways sliding (1/s)', 0, 30, 0.5, 1],
  ['FOUNTAIN_FREE', 'Hydrant fountain: share of its height at the top where the pull fades out', 0, 1, 0.01, 1],
  ['DRONE_MARGIN', 'Drone: room round the tree and street in the preset views (times)', 1, 2, 0.02, 1],
  ['DRONE_GHOST', 'Drone: opacity of buildings in the way of a preset view', 0, 1, 0.05, 1],
  ['DRONE_R', 'Drone: radius it touches things with (m)', 0.05, 0.6, 0.01, 1],
  ['DRONE_HH', 'Drone: half its thickness for touching things (m)', 0.02, 0.3, 0.01, 1, true],
  ['DRONE_STROBE_T', 'Drone: seconds between strobe flashes', 0.3, 3, 0.05, 1],
  ['DRONE_STROBE', 'Drone: strobe light at night (cd)', 0, 40, 0.5, 1],
  ['DRONE_NAV', 'Drone: red and green lights at night (cd)', 0, 10, 0.1, 1],
  ['DRONE_LIGHTS', 'Drones near you that shine real light', 0, 6, 1, 1],
  ['DRONE_SAFE_V', 'Drone: fastest it may touch the ground without breaking (m/s)', 0, 10, 0.1, 1],
  ['Chainsaw'],
  ['CUT_RATE', 'Cutting rate (cm2 of wood per second)', 10, 1000, 10, 1e-4, true],
  ['BAR_LEN', 'Shortest chainsaw bar (cm)', 20, 150, 5, 0.01, true],
  ['BAR_FIT', 'Bar length per wood diameter (bar grows to fit thick wood)', 0.5, 2, 0.05, 1, true],
  ['SAW_FEED', 'Feed speed in open air or an open kerf (m/s)', 0.02, 1, 0.01, 1, true],
  ['PINCH_STUCK', 'Kerf force that pinches the bar (N)', 200, 20000, 100, 1, true],
  ['KERF_CLEAR', 'Room left in a kerf with the bar in it: closing more pinches the bar (mm)', 0, 8, 0.1, 0.001, true],
  ['PINCH_TOAST_GAP', 'Shortest time between two "saw is pinched" toasts for one player (s)', 0, 120, 1, 1, true],
  ['Climber and rope'],
  ['JUMP_SLOPE', 'Steepest ground you can still jump off while sliding (degrees)', 0, 90, 1, Math.PI / 180, true],
  ['P_MASS', 'Climber mass (kg)', 40, 400, 5, 1, true],
  ['DV_SHAKEN', 'Impact that shakes you (sudden change of speed, m/s)', 0.5, 30, 0.5, 1, true],
  ['DV_HURT', 'Impact that hurts you (m/s)', 0.5, 40, 0.5, 1, true],
  ['DV_DOWN', 'Impact that puts you down (m/s)', 0.5, 60, 0.5, 1, true],
  ['SHAKEN_TIME', 'How long being shaken lasts (s)', 0, 10, 0.1, 1, true],
  ['STUB_LEN', 'Shortest branch that stops the lanyard at a union (m it juts out past the bark, at right angles to the stem)', 0, 3, 0.05, 1, true],
  ['STEM_BEND', 'Sharpest turn the lanyard slides round on its own, along one stem (degrees)', 0, 90, 1, Math.PI / 180, true],
  ['CLIMB_BOUNCE', 'Weight multiplier while moving on spurs', 1, 3, 0.1, 1, true],
  ['ROPE_MU', 'Friction per wrap on the lowering device', 0.02, 0.5, 0.01, 1, true],
  ['ROPE_WRAP_R', 'Thinnest wood the rope catches on (m)', 0, 0.3, 0.005, 1, true],
  ['BLOCK_DROP', 'Block sling: bark to block (m)', 0.1, 1, 0.01, 1, true],
  ['GRIP_MAX', 'Grip strength on the rope tail (N)', 50, 1000, 10, 1, true],
  ['GOE_LOWER_V', 'G.O.E.: how fast he lets wood down on the rope (m/s)', 0.1, 3, 0.05, 1, true],
  ['GOE_FOLLOW_FAR', 'G.O.E.: how far his owner gets before he follows (m)', 1, 15, 0.5, 1, true],
  ['GOE_FOLLOW_NEAR', 'G.O.E.: how close he follows his owner (m)', 1, 10, 0.5, 1, true],
  ['GOE_CARRY_L', 'G.O.E.: how close he carries what he is handed (m)', 0.3, 2.5, 0.1, 1, true],
  ['GOE_REEL', 'G.O.E.: how fast he draws in what he is handed (m/s)', 0.1, 3, 0.1, 1, true],
  ['GOE_TOW_D', 'G.O.E.: how far from the trunk he walks a tether rope out (m)', 2, 100, 1, 1, true],
  ['GOE_CARRY_MAX', 'G.O.E.: how long he tries to get it to the chipper (s)', 10, 600, 10, 1, true],
  ['GOE_RISE_W', 'G.O.E.: how fast he gets up when switched on (rad/s)', 0.3, 8, 0.1, 1, true],
  ['GOE_RISE_F', 'G.O.E.: his strength getting up (N)', 100, 5000, 50, 1, true],
  ['GOE_REST_T', 'G.O.E.: how long wood lies still before he unties it (s)', 0.2, 10, 0.1, 1, true],
  ['GOE_PRINT_T', 'G.O.E. printer: button to plunger (s)', 1, 30, 0.5, 1, true],
  ['GOE_MAX', 'G.O.E. printer: G.O.E.s out at once, at most', 1, 16, 1, 1, true],
  ['Concrete pavers'],
  ['PAVER_CRACK_E', 'Impact energy that cracks a paver (J)', 50, 10000, 50, 1, true],
  ['PAVER_GRAVEL', 'Damage at which a paver is gravel (1 = one cracking impact)', 2, 200, 1, 1],
  ['DRIVE_CRACK_E', 'Impact energy that cracks a driveway slab (J)', 50, 50000, 50, 1, true],
  ['DRIVE_GRAVEL', 'Damage at which a driveway slab is rubble', 2, 400, 1, 1],
  ['STREET_CRACK_E', 'Impact energy that cracks a patch of street (J)', 50, 50000, 50, 1, true],
  ['STREET_GRAVEL', 'Damage at which a patch of street is a pothole', 2, 400, 1, 1],
  ['WALK_CRACK_E', 'Impact energy that cracks a sidewalk slab (J)', 50, 50000, 50, 1, true],
  ['WALK_GRAVEL', 'Damage at which a sidewalk slab is rubble', 2, 400, 1, 1],
  ['PAVER_MAX_SLOPE', 'Steepest ground a paver is laid on (degrees; applies when you grow a new tree)', 0, 90, 1, Math.PI / 180, true],
  ['PAVER_SIZE', 'Paver length (m; applies when you grow a new tree)', 0.2, 1.5, 0.05, 1, true],
  ['PAVER_RADIUS', 'Largest paving round the trunk (fraction of tree height; applies when you grow a new tree)', 0.1, 2, 0.05, 1, true],
];

// set at start from the URL or the seed box, not tuning: left out of the copied list
const NOT_TUNING = new Set(['WORLD_SEED', 'TREE_SEED', 'TERRAIN_SEED', 'YARD_SEED']);
const num = (v) => (typeof v === 'number' ? String(+v.toPrecision(6)) : String(v));

/** Every CFG value that differs from config.js, one `NAME = value` line each (SI, as config.js holds it). A setting
 *  that the menu shows in other units gets the menu's number and label after //, so either can be read. */
export function changedText() {
  const rows = new Map(ROWS.filter((r) => r.length > 1 && r[0][0] !== '@').map((r) => [r[0], r]));
  const out = [];
  for (const k of Object.keys(CFG)) {
    const v = CFG[k], d = CFG_DEFAULTS[k];
    if (NOT_TUNING.has(k) || v === d || (typeof v === 'object' && JSON.stringify(v) === JSON.stringify(d))) continue;
    let line = `${k} = ${typeof v === 'object' ? JSON.stringify(v) : num(v)}`;
    const r = rows.get(k);
    if (r) line += `   // ${r[1]}` + (typeof v === 'number' && r[5] && r[5] !== 1 ? `: ${num(v / r[5])}` : '');
    out.push(line);
  }
  return out.join('\n');
}
/** Clipboard without the async API (plain http on a LAN address): a hidden textarea and the old copy command. */
function copyFallback(text) {
  const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.select();
  let ok = false; try { ok = document.execCommand('copy'); } catch { /* not allowed */ }
  ta.remove(); return ok;
}

export class Menu {
  /** onChange() is called after any value changes; onGrow() when the grow button is pressed. */
  constructor(onChange, onGrow) {
    this.onGrow = onGrow;
    this.el = document.getElementById('menu');
    this.onChange = onChange;
    this.open = false;
    this.defaults = {};
    for (const r of ROWS) if (r[0] in CFG) this.defaults[r[0]] = CFG[r[0]];
    try { Object.assign(CFG, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { /* ignore bad saved settings */ }
    this.build();
  }

  build() {
    const el = this.el; el.textContent = '';
    const h = document.createElement('h2'); h.textContent = 'Settings'; el.appendChild(h);
    const note = document.createElement('p');
    note.textContent = 'Changes apply at once and are remembered. Wood, chainsaw, climber and rope values only act on the host.';
    el.appendChild(note);
    const close = document.createElement('button'); close.textContent = 'Close'; close.className = 'go';
    close.onclick = () => this.toggle(false);
    el.appendChild(close);
    // the action buttons (grow, buy, respawn) sit at the top; pressing one closes the menu
    const top = document.createElement('div'); top.className = 'actions top'; el.appendChild(top);
    // a search box: shows only the settings whose label (or config name) has every word typed, sections opened
    const search = document.createElement('input'); search.type = 'search'; search.className = 'search';
    search.placeholder = 'Search settings'; el.appendChild(search);
    let open = {};
    try { open = JSON.parse(localStorage.getItem(OPEN_KEY) || '{}'); } catch { /* ignore */ }
    this.inputs = [];
    this.buildSeed(el);
    const sections = [];
    let sec = null;
    for (const r of ROWS) {
      if (r.length === 1) {         // a section: a collapsible block, closed until opened (remembered)
        const d = document.createElement('details'); d.open = !!open[r[0]];
        const sm = document.createElement('summary'); sm.textContent = r[0]; d.appendChild(sm);
        d.ontoggle = () => {
          if (search.value.trim()) return;           // opened by a search, not by hand
          open[r[0]] = d.open; try { localStorage.setItem(OPEN_KEY, JSON.stringify(open)); } catch { /* private window */ }
        };
        el.appendChild(d); sec = { d, title: r[0], rows: [] }; sections.push(sec); continue;
      }
      const into = sec ? sec.d : el;
      if (r[0] === '@grow' || r[0] === '@chipper' || r[0] === '@respawn' || r[0] === '@bin') {   // actions: kept out of the sections, at the top
        const b = document.createElement('button'); b.textContent = r[1]; b.title = r[2] || ''; b.className = 'go';
        b.onclick = () => {
          this.toggle(false);
          if (r[0] === '@grow') this.onGrow();
          else if (r[0] === '@chipper') this.onChipper && this.onChipper();
          else if (r[0] === '@bin') this.onBin && this.onBin();
          else this.onRespawn && this.onRespawn();
        };
        top.appendChild(b); continue;
      }
      if (r[0] === '@skip') {                           // an action that belongs to its section
        const b = document.createElement('button'); b.textContent = r[1]; b.title = r[2] || ''; b.className = 'go';
        b.onclick = () => this.onSkip && this.onSkip();
        into.appendChild(b); if (sec) sec.rows.push({ el: b, text: (r[1] + ' ' + (r[2] || '')).toLowerCase() }); continue;
      }
      const [key, label, min, max, step, scale] = r;
      const row = document.createElement('label'); row.className = 'row';
      const name = document.createElement('span'); name.textContent = label; row.appendChild(name);
      if (typeof CFG[key] === 'boolean') {
        const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = CFG[key];
        cb.onchange = () => this.set(key, cb.checked);
        row.appendChild(cb); this.inputs.push(() => { cb.checked = CFG[key]; });
      } else {
        const sl = document.createElement('input'), nb = document.createElement('input');
        sl.type = 'range'; nb.type = 'number';
        for (const i of [sl, nb]) { i.min = min; i.max = max; i.step = step; }
        const show = () => { const v = +(CFG[key] / scale).toFixed(4); sl.value = v; nb.value = v; };
        sl.oninput = () => { this.set(key, +sl.value * scale); nb.value = sl.value; };
        nb.onchange = () => { if (Number.isFinite(+nb.value)) { this.set(key, +nb.value * scale); sl.value = nb.value; } };   // the box may go outside the slider's range
        show(); row.appendChild(sl); row.appendChild(nb); this.inputs.push(show);
      }
      into.appendChild(row);
      if (sec) sec.rows.push({ el: row, text: (label + ' ' + key).toLowerCase() });
    }
    search.oninput = () => {
      const words = search.value.toLowerCase().split(/\s+/).filter(Boolean);
      for (const sc of sections) {
        const all = !words.length || words.every((wd) => sc.title.toLowerCase().includes(wd));
        let any = false;
        for (const rw of sc.rows) {
          const hit = all || words.every((wd) => rw.text.includes(wd));
          rw.el.style.display = hit ? '' : 'none'; any = any || hit;
        }
        sc.d.style.display = any ? '' : 'none';
        sc.d.open = words.length ? any : !!open[sc.title];
      }
    };
    const reset = document.createElement('button'); reset.textContent = 'Reset all'; reset.title = 'Reset everything to defaults';
    reset.onclick = () => { Object.assign(CFG, this.defaults); localStorage.removeItem(KEY); for (const f of this.inputs) f(); this.onChange(); };
    // every setting that differs from config.js, as name = value lines, for pasting tuning results elsewhere
    const copy = document.createElement('button'); copy.textContent = 'Copy changed settings';
    copy.title = 'Copy every setting that is not at its default to the clipboard, one name = value line each';
    copy.onclick = async () => {
      const text = changedText(), n = text ? text.split('\n').length : 0;
      let ok = true;
      try { await navigator.clipboard.writeText(text); } catch { ok = copyFallback(text); }
      copy.textContent = !ok ? 'Copy failed' : n ? `Copied ${n} setting${n > 1 ? 's' : ''}` : 'All at defaults';
      clearTimeout(this.copyT); this.copyT = setTimeout(() => { copy.textContent = 'Copy changed settings'; }, 2000);
    };
    const foot = document.createElement('div'); foot.className = 'actions';
    foot.append(copy, reset); el.appendChild(foot);
  }

  /** The world seed box: the word the next Grow uses, a reroll button, and the seed of the world in play. */
  buildSeed(el) {
    const box = document.createElement('div'); box.className = 'seed';
    const row = document.createElement('label'); row.className = 'seedrow';
    const name = document.createElement('span'); name.textContent = 'World seed (tree, ground and yards; applies when you press Grow)';
    const tb = document.createElement('input'); tb.type = 'text'; tb.maxLength = 48; tb.autocomplete = 'off'; tb.spellcheck = false;
    const dice = document.createElement('button'); dice.textContent = 'New'; dice.title = 'Another Word of the Day from Wiktionary';
    const now = document.createElement('p'), job = document.createElement('p');
    row.append(name, tb, dice); box.append(row, now, job); el.appendChild(box);
    tb.onchange = () => this.setSeed(tb.value);
    dice.onclick = (e) => { e.preventDefault(); this.setSeed(otherSeed(CFG.WORLD_SEED)); };
    this.showSeed = () => {
      if (document.activeElement !== tb) tb.value = CFG.WORLD_SEED;
      const w = this.world && this.world.seed;
      now.textContent = w ? `This world: ${w}` : '';
      // the job's money, worked out (sim/damage.js)
      const j = this.world && this.world.job;
      job.textContent = j ? `${budgetMath(j)}. Paid out: ${wageMath(Math.max(1, this.world.players.size))}.` : '';
    };
    this.inputs.push(this.showSeed); this.showSeed();
  }

  /** Change the world seed (no localStorage: every visit starts with today's word). */
  setSeed(word) {
    CFG.WORLD_SEED = String(word || '').trim().toLowerCase();
    for (const f of this.inputs) f();
    this.onSeed && this.onSeed();
  }

  set(key, value) {
    CFG[key] = value;
    const changed = {};
    for (const k in this.defaults) if (CFG[k] !== this.defaults[k]) changed[k] = CFG[k];
    try { localStorage.setItem(KEY, JSON.stringify(changed)); } catch { /* private window */ }
    this.onChange();
  }

  toggle(on = !this.open) {
    this.open = on;
    this.el.style.display = on ? 'block' : 'none';
    if (on) { document.exitPointerLock?.(); this.showSeed(); }
  }
}
