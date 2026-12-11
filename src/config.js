// Every tunable number lives here. Units are SI (m, kg, s, N, Pa) unless noted.
// Tune here first; change code only if a number cannot express what you want.

export const CFG = {
  // --- loop / net ---
  TICK: 1 / 60,            // sim step
  SNAP_EVERY: 3,           // ticks between snapshots (20 Hz)
  AUX_EVERY: 6,            // ticks between aux packets (10 Hz)
  FULL_EVERY: 60,          // ticks between full (all bodies) snapshots
  INTERP_DELAY: 0.1,       // s, client render delay
  INPUT_HZ: 30,
  PING_EVERY: 0.5,         // s between pings from a joined client (net/stats.js)
  PREDICT: true,           // a joined client draws its own climber ahead of the host's word (D103)
  PREDICT_BLEND: 12,       // 1/s: how fast a correction from the host fades in
  HOST_TIMEOUT: 6,         // s with nothing from the host before a client calls it gone and offers to take over (D104)
  NET_STATS: false,        // network and debug figures: the network box when joined, ping, fps, wage math
  NET_QUEUE_MAX: 64,       // kB: snapshots / aux / inputs are skipped while more than this waits to be sent (D89)
  NET_LAG_MAX: 0.25,       // s: ...or while what waits would take longer than this to go out at the link's pace
  SIM_WORKER: true,        // the host's simulation runs in its own thread (sim/worker.js, D221); off: on the page, as before. Takes effect at the next game
  HOST_INTERP_DELAY: 0.03, // s: with SIM_WORKER, how far behind the worker's newest step the host's page draws
  NET_ZIP_MIN: 16384,      // characters: a reliable message longer than this goes deflated (the joining world, big event batches; D208)
  NET_STRAIN_STEP: 1e-6,   // strain: a joined player's copy of the wood's stress is sent again only once it is off by more than this (D208)
  AUX_KEY_EVERY: 10,       // aux packets between two that carry every segment's stress (the rest carry only what changed, D208)
  INVERT_Y: true,          // push forward / mouse forward looks down
  LOOK_SENS: 0.008,         // rad of look per pixel of mouse travel
  TOUCH_LOOK_SENS: 0.006,  // rad of look per pixel a finger drags on the right of the screen
  TOUCH_SAW_SENS: 1.5,     // touch: the bar pivots this many times as far per pixel as with the mouse (SAW_SENS)
  LEAVE_GUARD: true,       // in a game, Back / swipe-back asks before leaving, and so does closing the tab (src/leave.js)
  TOUCH_STICK_R: 60,       // px a thumb moves from where it landed for full speed (CSS px)
  // --- view (all in the Tab menu) ---
  BARK_OPACITY: 1,         // 0 = bark hidden, 1 = solid bark (the test viewer starts from TEST_DEFAULTS instead)
  SHOW_FIBRES: true,       // draw every fibre
  STRESS_COLORS: true,     // colour fibres by load (off: plain wood)
  KERF_DEBUG: false,       // label every saw cut with the load across it (kN), its gap (mm) and the lean of the stem above it
  LEAF_OPACITY: 0.7,
  EYE: 0.65,               // m, eye height above the body centre
  DOWN_EYE: 0.1524,        // m (6 in): eye height above the ground while down (the view is also turned on its side)
  WOBBLE: 0.08,            // rad, how far the view swims while shaken (0 = steady)
  WOBBLE_HZ: 0.6,          // how fast it swims (cycles per second)
  IMPERIAL: true,          // HUD numbers in feet, pounds, mph... (the settings menu stays in SI)
  DRAW_DIST: 150,          // m, how far the view draws (the camera's far plane; fixed, D165)
  AUTO_FOG: true,          // fog thickens towards the draw distance so the far edge fades into the sky instead of being clipped
  FOG_START: 0.3,          // fog begins at this fraction of the draw distance
  WEEDS: true,             // tufts of long grass along the foot of fences, sheds, houses and tree trunks (drawing only)
  WEEDS_DENSITY: 8,        // tufts per metre of edge
  WEEDS_HEIGHT: 0.45,      // m, height of an average tuft
  WEEDS_DIST: 60,          // m, weeds further from the eye than this are not drawn
  PEER_PREFIX: 'arborism-',

  // --- sky: sun, moon and headlamps (view/sky.js; the host keeps the clock and sends it in aux) ---
  DAY_LENGTH: 1200,        // s of play for one whole day and night (0 = time stands still)
  DAY_START: 0.3,          // time of day the game starts at (0 = midnight, 0.25 = sunrise, 0.5 = noon, 0.75 = sunset)
  MOON_DAYS: 8,            // days from one full moon to the next (it changes phase each noon)
  SUN_LIGHT: 2.0,          // intensity of sunlight with the sun high
  MOON_LIGHT: 0.35,        // intensity of moonlight under a full moon; it scales with how much of the moon is lit
  NIGHT_AMBIENT: 0.06,     // sky glow on a moonless night (the ambient light is 1.2 at noon)
  MOON_AMBIENT: 0.22,      // extra sky glow under a full moon, scaled the same way as MOON_LIGHT
  STARS: 1,                // how bright the stars are on a dark night (0 = none)
  HEADLAMPS: true,         // players switch headlamps on when the sun goes down
  HEAD_PITCH: 0.8,        // rad: how far other players' heads nod up or down with where they look (the view itself goes to 1.5)
  HEADLAMP: 14,            // candela: brightness of a headlamp (lights a surface 1 m away with this, 3 m away with a ninth)
  HEADLAMP_ANGLE: 0.45,    // rad, half-width of a headlamp's beam
  HEADLAMP_LIGHTS: 4,      // how many headlamps shine real light (yours first, then the nearest); a fixed number, so players coming and going never rebuild the shaders (D174)
  HEADLAMP_LIGHTS_PHONE: 2, // the same on a phone or tablet
  FLOOD: 45,               // candela: each of the chipper's two floodlights (on at night, D120)
  FLOOD_ANGLE: 0.75,       // rad, half-width of a floodlight's beam
  FLOOD_DIM: 0.55,         // share of its light a floodlight keeps while the chipper is chipping (the engine bogs down)
  FLOOD_FLICKER: 0.35,     // how far it flickers below that while chipping (0 = steady, 1 = to black)
  LAMPS: true,             // streetlights, porch lights and windows come on at night (view/lamps.js), while the power lines feed them
  STREETLIGHT: 60,         // candela: a streetlight's real light (about 1.3 lx on the road under its 6.7 m high head)
  STREETLIGHT_REACH: 26,   // m: how far a streetlight's real light reaches
  STREETLIGHT_POOL: 9,     // m: radius of the pool of light drawn on the ground under a streetlight
  STREETLIGHT_POOL_I: 0.3, // brightness of that pool at its middle (added to the ground's colour)
  STREETLIGHT_GLOW: 0.9,   // brightness of the glow round a lit streetlight's lens
  PORCH: 5,                // candela: a porch light's real light
  PORCH_REACH: 9,          // m
  PORCH_POOL: 3,           // m: radius of the pool of light on the ground in front of a porch light
  PORCH_POOL_I: 0.25,
  PORCH_GLOW: 0.8,
  LAMP_LIGHTS: 4,          // how many of the lit lamps nearest you shine real light (on wood, players, walls); each costs every pixel a little
  LAMP_LIGHTS_PHONE: 1,    // the same on a phone or tablet
  // clouds: the host drifts one number, cover (0 clear .. 1 overcast), and sends it with the clock
  CLOUDS: -1,              // -1 = the weather changes by itself; 0..1 = hold the cover there
  CLOUD_HOURS: 3,          // game hours, about how long between changes in the weather
  CLOUD_CHANGE: 120,       // s of play for the cover to go all the way from clear to overcast
  CLOUD_DIM: 0.85,         // fraction of sunlight and moonlight that full cover blocks
  CLOUD_WIND: 0.6,         // m/s the cloud layer drifts overhead
  // the far tree line: a dark band of crowns round the horizon, so the yard reads as a clearing in a wooded valley (view/sky.js)
  FOREST_HEIGHT: 25,       // m, how tall the distant trees stand (0 = no tree line)
  FOREST_DIST: 300,        // m, how far away they stand: with the height this sets how high the band reaches (25 m at 300 m is about 5 degrees)
  FOREST_DARK: 0.65,       // how much darker than the sky the nearest trees are (0 = invisible, 1 = black); it follows the sky, so it is dark at night
  FOREST_MIST: 0.45,       // fraction of the tree height, from the foot up, that fades into the haze (and the fog on the ground)

  // --- wood: northern red oak, green (USDA Wood Handbook 1999, Table 4-3a: SG 0.56, MOR 57 MPa, MOE 9.3 GPa,
  //     crushing 23.7 MPa, shear 8.3 MPa; D198) ---
  DENSITY: 980,            // kg/m^3, green: specific gravity 0.56 x (1 + 75% moisture)
  MOR: 57e6,               // Pa, modulus of rupture (tension failure in bending)
  SHEAR: 8.3e6,            // Pa, shear parallel to the grain
  KNOT_SHEAR: 0.7,         // a segment with a branch's knot in it splits along the grain at this fraction of SHEAR (D159)
  GRAVITY: 9.81,
  CONTACT_TAU: 0.04,       // s, low-pass on contact-force loads
  CONTACT_MIN: 150,        // N, contact-force event threshold
  ROLL_RESIST: 0.02,       // m, rolling resistance of loose wood on the ground: lever arm of the normal force
  GROUND_K: 2e5,           // N/m3: the ground pushes wood under its surface out with this x the volume under (D177)...
  GROUND_LEN: 0.1,         // m: ...growing e-fold for every this much deeper the buried part is
  GROUND_DAMP: 30,         // 1/s: a body loses velocity at this rate times the share of its wood that is underground
  GROUND_V_MAX: 1.5,       // m/s: the ground never throws wood up faster than this
  DIVOT_P: 5e5,            // Pa: a blow on bare ground leaves a divot when its force / the area that strikes reaches this; all or nothing (D218)
  DIVOT_T: 0.02,           // s a blow takes to stop: its force is the momentum it brings (effective mass x closing speed) / this
  SOIL_GIVE: 0.02,         // m the soil gives: wood lying within this of level strikes with all its length at once
  DIVOT_PAD: 0.08,         // m a divot reaches past the wood that struck it, round its head
  DIVOT_CLODS: 5,          // dirt clods thrown up by a divot; they settle and freeze like debris
  DIVOT_KEEP: 300,         // divots kept in the world; the oldest go first
  DEBRIS_MASS: 2,          // kg, pieces lighter than this are removed...
  DEBRIS_LIFE: 10,         // ...this many seconds after creation

  // --- world seed: one word for the tree, the ground and the yards (model/seed.js; applied when a tree grows) ---
  WORLD_SEED: '',          // '' = use TREE_SEED, TERRAIN_SEED and YARD_SEED as they are (the engine tests); the game picks a random word

  // --- tree generation (applied by "Grow a new tree" in the Tab menu) ---
  TREE_SEED: 7,
  TREE_HEIGHT: 22,         // m
  TREE_LEAN: -1,           // degrees from vertical the trunk leans (-1 = random, 6 to 9 degrees)
  TREE_LEAN_AZ: -1,        // degrees: compass direction it leans towards, 0 = +x, 90 = +z (-1 = random)
  TREE_DIAMETER: 1.2,      // m at the base
  ROOT_SINK: 0.05,         // m every tree's base sits below the lowest ground round its trunk, so none floats (D136)
  BRANCH_DENSITY: 1,       // 1 = a limb roughly every metre of trunk
  BRANCH_LENGTH: 1,        // multiplier
  SEG_CAP: 900,            // stop adding branches once the tree has this many segments
  TREE_AGE: 30,            // years the tree has grown from a sapling: one ring a year (D161)
  CROWN_RATIO: 0.66,       // the crown keeps this share of the height as the tree grows: limbs below it die and are shed (their knots stay)
  TREE_FORK: 0.5,          // chance the leader forks into two codominant stems (a tight V that traps bark)
  TWIG_LIFE: 14,           // years a twig on a limb lives before it is shaded out and shed
  SEG_LEN: 0.8,            // m, length of a fibre segment (how finely stems are divided along their length)

  // --- the ground (model/terrain.js; made again with every new tree) ---
  TERRAIN_SEED: 3,         // shape of the hills and ledges
  TERRAIN_SIZE: 200,       // m, side of the square of ground (centred on the tree)
  TERRAIN_CELL: 0.5,       // m between ground heights (a ledge is at least this wide)
  // Hills are three octaves of smooth noise added together (not sine waves: noise does not repeat). Each rises
  // about _H from its lowest troughs to its highest crests (typical swells are about two thirds of that), and _W
  // is about how far from one of its tops to the next.
  TERRAIN_HILL_H: 6,       // m, the big swells (0 = none)
  TERRAIN_HILL_W: 45,      // m, from one big swell's top to the next
  TERRAIN_HILL2_H: 1.5,    // m, smaller hills on top of them
  TERRAIN_HILL2_W: 20,     // m
  TERRAIN_HILL3_H: 0.4,    // m, bumps
  TERRAIN_HILL3_W: 9,      // m
  TERRAIN_GRADE: 0.05,     // m per m the whole ground falls toward TERRAIN_GRADE_DIR (negative: rises that way)
  TERRAIN_GRADE_DIR: 135,  // degrees, compass bearing it falls toward (0 north, 90 east, 135 southeast)
  TERRAIN_WALLS: 0.25,     // share of the ledges that get a retaining wall along their face
  TERRAIN_LEDGES: 4,       // ledge levels across the ledge field (0 = no ledges)
  TERRAIN_LEDGE_H: 0.8,    // m, height of one ledge (stepping off one at 0.8 m lands under DV_SHAKEN)
  TERRAIN_LEDGE_W: 40,     // m, scale over which ledges wind (bigger = fewer, longer ledges)
  TERRAIN_LEDGE_SHARP: 0.015, // fraction of the gap between two ledges taken by the riser (smaller = steeper)
  TERRAIN_LEDGE_GAPS: 0.3, // about what fraction of a ledge's length eases into a slope you can walk up
  TERRAIN_CCD: 0.5,        // m a moving body looks ahead for ground contacts (the ground is a surface with nothing under it)
  TERRAIN_BLEND: 4,        // m over which level ground (under houses, sheds and patios) blends into the hills

  // --- concrete pavers round the tree (laid again, undamaged, with every new tree) ---
  PAVER_SIZE: 0.6,         // m, a paver is PAVER_SIZE x PAVER_SIZE / 2 (two to a basket-weave cell)
  PAVER_RADIUS: 0.5,       // largest paving round the trunk (its radius), as a fraction of TREE_HEIGHT; the lot may allow less
  PAVER_PIT: 0.3,          // m of open soil left between the trunk and the nearest paver (at least)
  PAVER_CRACK_E: 800,      // J of impact energy on one paver that cracks it; each hit adds (its energy / this) damage
  PAVER_MAX_SLOPE: 0.5236, // rad (30°): no paver is laid on ground steeper than this
  PAVER_GRAVEL: 30,        // damage at which a paver is drawn as gravel (the counter goes on past it)
  // driveways (concrete slabs) and streets (asphalt) crack by the same rule, panel by panel (model/pavers.js MATS)
  DRIVE_CRACK_E: 3000,     // J of impact energy on one driveway slab that cracks it
  DRIVE_GRAVEL: 40,        // damage at which a driveway slab is drawn as rubble
  DRIVE_CELL: 2.5,         // m, about how long a driveway slab is between control joints
  DRIVE_WIDTH: 3,          // m, a driveway's width
  STREET_CRACK_E: 2500,    // J of impact energy on one patch of street that cracks it
  STREET_GRAVEL: 40,       // damage at which a patch of street is a pothole
  STREET_CELL: 3,          // m, side of the patches a street cracks in (they are not drawn: the asphalt is one surface)
  WALK_CRACK_E: 2000,      // J of impact energy on one sidewalk slab that cracks it
  WALK_GRAVEL: 40,         // damage at which a sidewalk slab is drawn as rubble

  // --- fibres (every segment is a bundle of them) ---
  FIBRE_PITCH: 0.03,       // m, target fibre width; a segment gets round(diameter / pitch) fibres across
  GRID_MAX: 17,            // most fibres across a diameter
  KERF_WIDTH: 0.008,       // m
  HULL_MAX: 32,            // at most this many colliders per segment of wood (model/shape.js, D197): past it, the shortest neighbouring slices merge
  HULL_REBUILD: 0.1,       // s: a segment the saw is cutting gets new hulls at most this often (D197)
  KERF_CLEAR: 0.001,       // m, room left in a kerf while the bar is in it (both sides together): a kerf closing by more pinches the bar (D164)
  COMP: 23.7e6,            // Pa, compressive yield (maximum crushing strength parallel to the grain): above this the wood crushes and kerfs close
  KERF_CONTACT: 0.5,       // relative stiffness of a closed kerf in compression (static analysis)
  TENS_STRAIN: 0.00613,    // (= MOR / MOE, MOE 9.3 GPa) how much a fibre has stretched, as a fraction of its length, when it reaches MOR
  COMP_STRAIN: 0.00255,  // (= COMP / MOE) how much a fibre has shortened, as a fraction of its length, when it starts to crush
                           // (so its stiffness is MOR / TENS_STRAIN in tension and COMP / COMP_STRAIN in compression)
  FLEX_FREQ: 9,            // rad/s, how fast a stem's stretch along its length follows a change of load
  FLEX_DAMP: 0.4,          // damping ratio of the wood's swing (1 = no bounce); each stem swings at its own frequency (D162)
  LOOSE_STRESS: 1,         // 1 = loose wood (beyond a fibre zone, falling, lying) carries loads, bends and cracks as standing wood does (D194)
  LOOSE_ZONE_AT: 1,        // loose wood that nothing holds becomes a fibre zone once a fibre reaches this fraction of its strength (D194)
  IMPACT_TAU: 0.02,        // s, how long a blow on loose wood lasts at least (contacts are smoothed over this: wood and soil give a little)
  ROD_W_MIN: 0.5,          // rad/s: no stem swings slower than this...
  ROD_W_MAX: 25,           // ...or faster than this (4 Hz: a twig. Faster, a nearly sawn-through section would follow the stiff solve's huge bend in a tick)
  FIBRE_STRETCH: 0.02,     // m, elongation at which a fibre snaps (it stretches plastically in between)
  FIBRE_PLY: 0.01,         // m, a fibre bundle folds like layers this thick sliding on each other (FIBRE_PITCH or more = one solid block)
  FIBRE_SLIP: 0.03,        // m, sideways slip at which a fibre shears off
  PART_OVERLAP: 0.01,      // m: two pieces that were joined start colliding once they overlap by less than this
  BOND_LEN: 0.05,          // m, length along the grain over which neighbouring fibres are bonded (SHEAR acts over it)
  RING_BOND: 0.5,          // wood bonding one growth ring to the next holds this fraction of SHEAR (splits run round rings readily, D176)
  FIBRE_DAMP: 0.01,        // s, stiffness-proportional damping of a live bundle
  BEND_MAX: 3.14,          // rad, no fibre survives being folded further than this (3.14 = folded right over)
  LIVE_COMP_X: 1,          // how many times COMP a live fibre bears in compression before it crushes (D54)
  TAIL_LEN: 1.5,           // branch diameters a branch's grain runs down into its parent below the union, on its underside (model/grain.js, D199)
  INCLUDED_ANGLE: 0.45,    // rad: a fork tighter than this between stems of near the same size traps bark (included bark)
  INCLUDED_RATIO: 0.7,     // ...where the smaller stem is at least this fraction of the other's radius: the facing sides do not bond (D199)
  LIVE_LOAD_TAU: 0.033,      // s, how quickly a live zone's fibres take up a load something else puts on their wood (a person, a rope; 0 = they never do, D184)
  INSIDE_N: 3,              // points inside each segment where its wood is checked for its weakest place, besides its base (0 = base only, D185)
  ZONE_AT: 0.5,            // a stiff bundle becomes a fibre zone once a fibre reaches this fraction of MOR (stretched) or COMP (squeezed) (D157, D159)
  PULL_OUT: 1,             // how much of its pull a stretched fibre loses as it pulls out of the wood, by the time it snaps (0 = none) (D163)
  GAUGE_MIN: 0.02,         // m, the shortest stretch of grain a patch's fibres strain over (a thin hinge) (D163)
  PATCH_REACH: 1,          // a fibre patch takes in cuts this many stem diameters either side of its face, across segment ends (D163)
  ZONE_SAW: 0.5,           // ...or once the saw has severed this fraction of its fibres (1 = never) (D159)
  ZONE_BACK: 0.5,          // a zone with nothing cut or broken is rigid wood again once its load stays under this fraction of ZONE_AT... (0 = never)
  ZONE_BACK_TIME: 1,       // s ...for this long
  ZONE_BACK_ANGLE: 0.05,   // rad ...while bent less than this from the shape it grew in
  ZONE_TOAST_GAP: 5,       // s: a zone forming again at the same place within this long is marked on the wood but not toasted
  CREEP_X: 1.5,            // squeezed wood in a zone creeps towards this many times its elastic shortening at COMP (scaled by load / COMP)
  CREEP_TAU: 2,            // s, how fast it creeps there (0 = no creep)
  BREAK_STRAIN: 0,         // a live fibre snaps once stretched this fraction of its length (0 = use FIBRE_STRETCH instead)
  SURGE_RATIO: 0,          // a live fibre snaps if its pull grows this many times within SURGE_TIME (0 = off)
  SURGE_TIME: 0.2,         // s
  SURGE_MIN: 0.03,         // ... counting only from a pull of at least this fraction of its tensile strength
  FOLD_DAMP: 0.1,          // s, drag on folding fibres (plies rubbing): this times a solid fibre's bending stiffness
  COLOR_GAMMA: 0.6,        // debug fibre colours: (stress / limit) ^ gamma

  // --- chainsaw ---
  BAR_LEN: 0.4,            // m, the shortest bar: on wood thinner than this, and on ropes
  BAR_FIT: 1,              // planted on wood, the bar is this many times the wood's diameter there (never under BAR_LEN)
  CUT_RATE: 0.065,         // m^2 of wood cross-section the chain clears per second at full throttle
  SAW_FEED: 0.3,           // m/s the bar moves forward under full throttle when nothing is in the way
  SAW_REACH: 2.0,          // m from the eyes to where the bar can be planted
  SAW_SENS: Math.PI,       // rad the bar pivots per screen-width of mouse travel
  PINCH_STUCK: 3000,       // N of kerf compression that stops the bar
  PINCH_TOAST_GAP: 10,     // s: a pinch toasts at most this often per player (the pinch flickers while the bar is wiggled)

  // --- rope ---
  ROPE_EA: 200e3,          // N (stiffness * length)
  ROPE_BREAK: 25e3,        // N
  ROPE_RADIUS: 0.02,       // m, drawn (and cut) thickness
  ROPE_CUT_TIME: 0.15,     // s of a running chain on a rope or lanyard before it parts
  ROPE_KCAP: 0.1,          // k <= KCAP * m / dt^2 (explicit-spring stability)
  ROPE_DAMP: 0.5,          // damping ratio
  ROPE_MU: 0.15,           // friction per radian on the device
  GRIP_MAX: 250,           // N a person can hold
  HAUL_MAX: 500,           // N a person can pull against
  HAUL_SPEED: 1.0,         // m/s
  SLIP_V0: 1.0,            // m/s slip speed at 2x capacity
  WRAPS_MAX: 4,
  DEVICE_RANGE: 2.5,       // m to grab the tail
  // rope over the wood (model/ropepath.js, D125)
  ROPE_WRAP_R: 0.03,       // m: wood thinner than this does not catch the rope (twigs bend out of the way)
  ROPE_WRAP_ITERS: 2,      // passes of the rope-over-wood solver per tick
  ROPE_PUSH_G: 3,          // rope pressing on loose wood (not the piece it is tied to) shoves it at most this many g
  BLOCK_DROP: 0.18,        // m from the bark to the middle of the block, on its sling
  DEVICE_OFF: 0.085,       // m from the bark to the middle of the friction device
  // G.O.E., the groundbot on solo games (sim/goe.js, D117)
  GOE_LOWER_V: 0.6,        // m/s: how fast he lets the rope run through the device when lowering wood
  GOE_REST_V: 0.15,        // m/s: wood slower than this (and off the rope's weight) is lying still...
  GOE_REST_T: 1.5,         // s: ...for this long, and he goes to untie it
  GOE_GRID: 0.5,           // m: the cells of his path finding
  GOE_SEARCH: 10000,        // cells looked at, at most, for one path
  GOE_REPLAN: 3,           // s between fresh paths (wood moves)
  GOE_BOX: [0.37, 0.88, 0.16],   // m, half sizes: the box he is while switched off (arms' width, his height, the torso's depth) (D118)
  GOE_OFF_FRICTION: 0.4,   // friction of that box on what it lies or slides on
  GOE_RISE_W: 2.0,         // rad/s: switched on while tipped over, he turns himself upright this fast (D151)...
  GOE_RISE_F: 1200,        // N: ...pushing his top end round with at most this (lying flat, his own weight takes ~420)
  GOE_RISE_DONE: 0.1,      // rad: this near upright (and not tipping) he stands up on his legs...
  GOE_RISE_REST: 0.3,      // rad: ...or this near and at rest (flat on a slope, he cannot get nearer)
  LIMP_TIP_W: 1.5,         // rad/s: going DOWN, a player (or G.O.E.) starts toppling this fast, the way they moved (D152)
  GOE_DOWN_FLASH: 2,       // Hz: down (and switched on), G.O.E.'s eyes flash red this often (D152)
  GOE_RISE_HEAD: 1.75,     // rad: tipped further than this he is on his head: he swings his feet round first, not his head up (D158)
  GOE_RISE_MAX: 4,         // s: held down longer than this (a log on him), he stands up anyway at the nearest clear spot
  GOE_BUTTON: [0.28, 0.33],      // m: his power button, on top of his right shoulder ([right, up] from his middle)
  GOE_FOLLOW_FAR: 3.5,     // m: his owner further off than this and he walks after them (D134)...
  GOE_FOLLOW_NEAR: 2.0,    // m: ...until he is this close
  GOE_CARRY_L: 0.8,        // m: handed something (D178), he draws it in to this far from his hands...
  GOE_REEL: 0.5,           // m/s: ...this fast
  GOE_TOW_IN: 2,           // m past the knot (out from the trunk) at the least where he gets onto the line and grips the rope (D225)
  GOE_TOW_D: 30,           // m from the trunk a G.O.E. walks a tether rope he was handed out to, pulling, then holds (D225)
  GOE_CARRY_MAX: 90,       // s: not at the chipper with it by then, he puts it down
  GOE_BUTTON_R: 0.15,      // m: looking this close to it (across his front, back or side) is looking at the button
  GOE_MAX: 4,              // G.O.E.s out at once, at most: the truck's printer refuses past this (D167; 16 at most, GOE_SLOTS)
  GOE_PRINT_T: 6,          // s: the printer, from its button being pressed to the plunger pushing the new G.O.E. off the truck (owner)

  // --- player ---
  P_MASS: 85, P_RADIUS: 0.28, P_HALF: 0.6,
  PLAYER_NAME_MAX: 16,     // characters in a player's name (lobby box, toasts, name tag, helmet)
  BLINK_GAP: 4,            // s, mean time between blinks (view only)
  // --- chat box (D172, view/chat.js): game messages and player chat, bottom left (top left on touch screens) ---
  CHAT_MAX: 160,           // characters in one chat message (the box, and the host cuts anything longer)
  CHAT_RATE: 5,            // messages a player may send per CHAT_RATE_T s; the host drops the rest
  CHAT_RATE_T: 5,          // s
  CHAT_SHOW: 8,            // s a player's message stays up with the box closed, before it fades
  CHAT_GAME_SHOW: 5,       // s a game message stays up (they come in bursts)
  CHAT_FADE: 1.2,          // s the fade out takes
  CHAT_LINES: 8,           // lines up at most with the box closed (the newest)
  CHAT_GAME_LINES: 3,      // of those, game messages at most, so a burst of them cannot push players' messages out
  CHAT_HISTORY: 200,       // lines kept to scroll back through with the box open
  TEXT_HOLD_PITCH: -0.7,   // rad: where a player typing in the chat looks (down at the phone in their hands)
  // --- stickers (achievements, D105, D106): handed out by the host (sim/awards.js) ---
  STICKER_T1: 0.6,         // share of the job tree chopped (chipper- or loader-sized) / chipped for the brown tree / bronze chipper sticker
  STICKER_T2: 0.9,         // ... yellow tree / silver chipper
  STICKER_T3: 0.99,        // ... green tree / gold chipper
  STICKER_BIN: 0.99,       // share of the job tree chucked (chips in bins, logs on the truck) for the 100% sticker
  STICKER_TIMBER_TIP: 0.35,  // rad: sawn-through job wood its fibres still hold counts as felled (Timber!) once it has tipped this far (D176)
  STICKER_SALADS: 3,       // tube salads a player eats in a job for the salad sticker
  STICKER_LOWER_KG: 600,   // kg: the piece let down on the rope for the "lower" sticker (owner)
  STICKER_LOWER_T: 10,     // s after it touches down with nothing damaged (owner)
  STICKER_GROUND: 100,     // $ of pavers, driveway, sidewalk and street one player cracks in a job for Sorry, Ground! (owner)
  STICKER_LINE_T: 10,      // s: a line that snaps is blamed on whoever's wood last leaned on it, or held its end, this long before (owner)
  STICKER_SHARE: 0.1,      // share of the sawing (tree) or of the feeding (chipper) a player must do to get those stickers
  STICKER_TRIES: 48,       // candidate spots weighed when the sticker dialog picks the emptiest patch of the helmet (D155)
  STICKER_FLY: 0.2,        // s: on Stick!, the sticker beside the head flies onto its shadow on the helmet (owner, D154)
  STICKER_SIZE: 0.1,       // m across, a sticker on a helmet
  STAGE_TILT_MAX: 80,      // deg above the horizon: the start-screen camera's highest look down on you (owner's)
  STAGE_HELMET_FROM: 0.4,  // share of the tilt range where the start-screen camera starts closing in on the helmet
  STAGE_ZOOM_RATE: 4,      // 1/s, how fast the start-screen camera eases to and from the name tag
  STICKER_MAX: 30,         // most stickers a helmet carries: sticking one more peels off the oldest (owner, D213)
  WALK: 3.5, JUMP: 3.4,
  WALK_SLOPE: 0.785,       // rad (45°): ground up to this steep is stood on (the legs work on it)
  BOOT_BARK_MU: 1.5,       // friction of boots on bark (D186): on wood the legs stand on faces up to atan(this) steep (56° at 1.5) if over WALK_SLOPE, and past that the bark drags on sliding soles with this times the push between them
  JUMP_SLOPE: 1.22,        // rad (70°): sliding on ground up to this steep (a ledge face), a jump still pushes off it
  CLIMB: 1.1,              // m/s along the stem
  AROUND: 1.4,             // m/s around the stem
  CLIMB_BOUNCE: 1.6,       // weight multiplier while moving on spurs
  STANDOFF: 0.38,          // m from bark to body centre
  SPUR_MIN_R: 0.03,
  STEM_BEND: 0.35,         // rad: a child segment turning less than this from its parent carries on the same stem (the lanyard slides onto it)
  STUB_LEN: 0.8,           // m: a branch jutting out less than this past the bark does not block the lanyard
  REACH: 2.6,              // m, interact reach
  DV_SHAKEN: 4, DV_HURT: 7, DV_DOWN: 11,   // m/s impact thresholds (sudden change of velocity)
  SHAKEN_TIME: 2,          // s a shaken player has no control (a hurt player is shaken first too)
  // --- controls that take time (hold the button; let go to cancel) ---
  LANYARD_TIME: 2,         // s of holding {interact} to spur in or move the lanyard
  SPAWN_HEIGHT: 1.2,       // m, a respawned or landed player's middle above the ground (the feet 0.32 m up)
  LAND_DIST: 1,            // m back from where a climber who reaches the ground hung on the stem: where they are put down
  SPAWN_SKY: 30,           // m of open sky (but for wood) a spawn or landing spot needs over it: never under a roof
  LETGO_TIME: 4,           // s of holding {drop} to let go of the tree
  // --- punch ({punch}): every press adds a short shove; presses faster than it fades stack up ---
  PUNCH_FORCE: 400,        // N added by one punch, along the look direction at the point hit
  PUNCH_DECAY: 0.12,       // s, time constant the shove fades with (one punch is about FORCE * DECAY N*s)
  PUNCH_MAX: 4000,         // N, most that stacked punches add up to
  // --- grabbing wood on the ground ({interact} toggles): a short rope from the hands to the point grabbed ---
  GRAB_K: 20000,           // N/m, stiffness of that rope (capped for stability on light pieces)
  GRAB_STEER: 3000,        // N/m: walking with what can move in hand, the arms keep it on the line of the walk (at most LEG_FORCE)
  GRAB_TAU: 0.1,           // s over which the force on the hands is averaged before it can tear the hold out
  GRAB_MAX: 2500,          // N, pull at which the wood is pulled out of the player's hands
  LEG_FORCE: 1000,         // N, most a player's legs push the body across the ground with: walking, pushing and pulling alike (keep under GRAB_MAX)
  GRAB_HEIGHT: 0.3,        // m, hands above the body centre
  GRAB_CONE: 0.0873,       // rad (5°): looking just past loose wood in reach, {interact} still grabs the piece nearest the reticle within this angle (0: exact aim only)
  GRAB_CONE_DIST: 0.02,    // rad per m: between candidates in the cone, how much being nearer counts against being off the reticle
  // --- wood chipper (sim/chipper.js): a towable chipper on two wheels and a jockey wheel ---
  CHIP_MASS: 350,          // kg (applies when it is put back by a new tree or respawned)
  CHIP_GAP: 3,             // m between the tree's paving (or the trunk) and the chipper, where it is parked
  CHIP_PULL: 15000,        // N, most the feed rollers pull with (on wood and on rope); they slip past it
  CHIP_FEED_V: 0.6,        // m/s the feed rollers draw wood and rope in
  CHIP_WINCH_F: 6000,      // N, most the winch over the hopper pulls the grab rope with (it reels at CHIP_FEED_V)
  CHIP_ROLL: 0.02,         // rolling resistance of its wheels, as a fraction of the weight on them
  CHIP_BRAKE: 0.7,         // braked wheels (whenever nobody holds the grip), as a fraction of the weight on them
  CHIP_GRIP: 0.9,          // sideways grip of the tyres (friction coefficient)
  CHIP_BREAK_F: 120000,    // N of contact force in one step, from wood or a structure's parts, that crumples it
  CHIP_CARRY: 0.04,        // m3 of chips a player can carry (an armful, about 40 L)
  CHIP_CAPACITY: 150,      // kg: the heaviest contiguous piece the rollers take; heavier wood seizes them until it is sawn
  CHIP_MAX: 6,             // most chippers in the world at once ("Buy a new chipper" stops there; each is a 350 kg body with its own tyres and feed)
  CHIP_SWELL: 2.5,         // m3 of loose chips per m3 of wood chipped
  // --- grapple loader and log truck (sim/loader.js): a stand-on skid steer with an over-and-under claw, and a truck in the street ---
  LOADER_MASS: 2800,       // kg, most of it the counterweight over the back axle (applies at the next new tree)
  LOADER_SPEED: 3,         // m/s at full throttle, forward or back
  LOADER_TURN: 0.6,        // at full turn, each side drives this fraction of LOADER_SPEED, one forward and one back
  LOADER_DRIVE_F: 20000,   // N, most the four driven wheels push with between them
  LOADER_GRIP: 0.9,        // tyre grip along the wheel (drive and brakes), as a fraction of the weight on it
  LOADER_SKID: 0.45,       // tyre grip sideways, as a fraction of the weight on it (low enough for it to skid round)
  LOADER_BRAKE: 0.8,       // brakes with no throttle, as a fraction of the weight on a wheel
  LOADER_CLOSE_T: 0.5,     // s the claw takes to close (and to open)
  LOADER_LIFT_T: 2.5,      // s the arms take from the ground to overhead (and back down)
  LOADER_JAW_REACH: 0.35,  // m from the middle of the open jaws to the bark that closing still takes hold of
  LOADER_MAX_LEN: 2.44,    // m (8 ft): longer wood is too heavy: the loader tips forward trying, and the wood stays put
  LOADER_LIGHT: 0.75,      // wood lighter than this x CHIP_CAPACITY slips through the claw halfway up (it is for the chipper)
  LOADER_POLE_LEN: 1.5,    // m of a utility pole the claw tears out, from the jaws' height up
  LOADER_SOFT_T: 2,        // s after the claw puts a thing down (a chipper, a bin, a player, a G.O.E.) in which nothing hurts it
  LOADER_STUMP_H: 2.0,     // m: a stump no taller than this above the ground the claw rips out, roots and all (D160: any cut made from the ground)
  LOADER_TIP: 0.35,        // rad the loader tips forward, trying to lift wood too long, before it gives up
  LOADER_TIP_HOLD: 0.8,    // s it stays tipped before the claw lets go and it comes back down
  TRUCK_TAKE_T: 1.5,       // s loose wood lies still in the log truck's bed before it is hauled away
  TRUCK_REST_V: 0.5,
  CHIP_BOT_R: 1.6,         // m: a G.O.E. held with his middle this near a chipper's infeed can be fed in (D169)
  CHIP_GRAY_T: 1.0,        // s of gray flakes out of the chute after each part of a G.O.E. reaches the drum (D175)
  CHIP_BOT_V: 0.08,        // m3 of gray chips a whole G.O.E. makes, shared out among his parts (model/loader.js GOE_PARTS)
  CHIP_HAT_V: 3,           // m/s: his hard hat flies out of the chute this fast (and 1 m/s up), then lies as debris       // m/s: wood slower than this is lying still
  // --- chip bins (sim/bin.js): 96 gal wheeled bins with no bottom; chips in them are gone ---
  BIN_MASS: 15,            // kg, the bin without its lid
  BIN_LID_MASS: 2,         // kg
  BIN_LID_K: 80,           // 1/s2: how hard a press on the lid drives it round its hinge (acceleration, for 1.5 s)
  BIN_HINGE_DAMP: 2,       // 1/s: friction in the hinge while it swings freely
  BIN_RIGHT_T: 3,          // s after a player lets go of a bin that it is stood back up for (0 = it stays as it lands)
  BIN_RIGHT_K: 30,         // 1/s2: how hard it is tipped back upright (acceleration per radian of lean)
  BIN_RIGHT_MAX: 300,      // N m, most torque that tips it upright
  BIN_CATCH: 1,            // m past the rim of an open bin's mouth that chips landing still go in
  BIN_PRICE: 100,          // $ a new bin costs (the Tab menu's "Buy a new chip bin")
  SALAD_PRICE: 5,          // $ a tube salad costs, paid when someone eats it (D192)
  BAG_PRICE_L: 1,          // $ per litre a water bag could hold (BAG_MAX), paid when it bursts (D192)
  WATER_PRICE_GAL: 0.01,   // $ per US gallon (3.785 L) of hydrant water through a fire hose, sprayed or into a bag (D192, D202)
  FOUNTAIN_PRICE_S: 4,     // $ per second a broken hydrant's fountain runs ($1 every quarter second, owner, D203)
  HYDRANT_COST: 3500,      // $ to replace a broken fire hydrant (D202)
  // Buried utilities (D218): water and gas mains under each street, services to each house
  PIPE_DEPTH_GS: 0.45,     // m deep: gas service to a house
  PIPE_DEPTH_GM: 0.9,      // m deep: gas main under the street's pole side
  PIPE_DEPTH_WS: 1.0,      // m deep: water service to a house
  PIPE_DEPTH_WM: 1.5,      // m deep: water main under the street's hydrant side
  PIPE_DEPTH_WL: 1.5,      // m deep: lateral from the water main to a hydrant
  PIPE_DEPTH_VAR: 0.15,    // each run's depth varies by up to this share either way
  PIPE_COST_GS: 4000,      // $ to repair a broken gas service
  PIPE_COST_WS: 2500,      // $ to repair a broken water service
  PIPE_COST_GM: 30000,     // $ to repair a broken gas main
  PIPE_COST_WM: 20000,     // $ to repair a broken water main or hydrant lateral
  LEAK_H_SERVICE: 4,       // m high: fountain from a broken water service
  LEAK_Q_SERVICE: 3,       // L/s it runs
  LEAK_H_MAIN: 15,         // m high: fountain from a broken water main
  LEAK_Q_MAIN: 120,        // L/s it runs
  GAS_H_SERVICE: 3,        // m high: flame from a broken gas service
  GAS_H_MAIN: 10,          // m high: flame from a broken gas main
  GAS_T: 120,              // s the gas company takes to close the valve...
  GAS_SHUT: 20,            // ...over this many seconds
  GAS_PRICE_S_GS: 2,       // $ per second a gas service burns
  GAS_PRICE_S_GM: 10,      // $ per second a gas main burns
  DETECT_R: 0.5,           // m: metal detector signal falls e-fold (squared) this far off a pipe...
  DETECT_DEPTH: 2,         // ...and to nothing for a pipe this deep under the coil
  FLAG_COUNT: 30,          // yard flags in the detector case
  DUG_FLAGS: 3,            // "Called Before You Dug": this many water flags and this many gas flags planted... (owner, D219)
  DUG_APART: 0.5,          // ...each at least this far (m) from every other flag of its colour that counts
  SERVICE_ANGLE: 0.52,     // rad: a service line leaves its main up to this far off square to the street, either way (D219)
  SERVICE_JOG: 1.5,        // m: and bends once on the way in, up to this far off the straight line
  GOE_PRICE: 480,          // $ a printed G.O.E. costs; one the truck takes back is refunded in full (D192)
  // --- breakable structures (sim/builds.js): the shed; rigid until hit hard enough, then loose boards ---
  SHED_BREAK_F: 25000,     // N of contact force from wood in one tick that breaks a module (the shed) apart
  FENCE_BREAK_F: 10000,    // N of contact force from wood in one tick that breaks one fence section apart
  MAIL_BREAK_F: 10000,     // N of contact force that smashes a mailbox's box (as easy as a fence section, D212)
  MAIL_DENSITY: 900,       // kg/m3 of a mailbox's box (thin steel drawn thicker: about 3 kg in all)
  MAIL_DRAG: 3,            // 1/s: how fast the air slows a smashed mailbox's letters and magazine (paper flutters down)
  MAIL_SCATTER: 1.5,       // the share of the speed it was hit at that a smashed mailbox's mail is thrown with, every which way
  WALL_BREAK_F: 40000,     // N of contact force from wood in one tick that breaks one section of a retaining wall apart
  WALL_DENSITY: 2100,      // kg/m3 of a retaining wall's concrete blocks
  HOUSE_BREAK_F: 40000,    // N of contact force from wood in one tick that breaks one room of a house apart
  CAR_BREAK_F: 20000,      // N of contact force from wood in one tick that breaks one part of a parked car (cabin, bonnet, boot, body) apart
  CAR_DENSITY: 700,        // kg/m3 of a car's panels and blocks once loose (a whole car is about 1 300 kg)
  DEBRIS_FREEZE: 60,       // s after a structure breaks that its loose pieces become scenery: no body, nothing collides with them
  DEBRIS_FREEZE_V: 0.3,    // m/s: a piece still moving faster than this then waits until it slows (not frozen mid-fall or while carried), at most until twice DEBRIS_FREEZE
  HOUSE_RAISE: 0.15,       // m a house's floor stands above the highest ground under it (its foundation shows)
  // --- yards (model/yards.js): lots of houses, sheds, fences and paving round the tree's own lot ---
  YARD_SEED: 1,            // layout of the yards
  YARD_DENSITY: 0.5,       // 0..1: chance of a house, shed, patio... on each lot; lots shrink as it rises
  YARD_LOT_MAX: 30,        // m, lot width at density 0 (lots are about 1.4 times as deep)
  YARD_LOT_MIN: 14,        // m, lot width at density 1
  YARD_EXTENT: 45,         // m from the tree that lots reach (0 = only the tree's own lot)
  YARD_STREET: 9,          // m, street between blocks of lots
  STREET_SMOOTH: 30,       // m: a street's grade is the ground averaged this far either way along it (bigger = flatter)
  STREET_BLEND: 3,         // m beside a street over which it blends into the ground
  YARD_WALK: 0.5,          // chance each side of a street gets a concrete sidewalk (owner, 2026-12-05)
  WALK_WIDTH: 1.5,         // m, a sidewalk's width
  WALK_VERGE: 1,           // m of grass between the street and its sidewalk (hydrants and utility poles stand in it)
  WALK_CELL: 1.5,          // m, about how long a sidewalk slab is between joints
  YARD_FENCE: 0.5,         // chance a lot is fenced round its sides and back
  YARD_MAIL: 1,            // chance a house has a mailbox by its driveway at the street (D212)
  YARD_DRIVE: 0.8,         // chance a lot with a house gets a driveway from the street, where one fits
  YARD_CARS: 0.6,          // chance a driveway has a car parked on it
  YARD_TREE_CLEAR: 0.6,    // m beyond the trunk (as it leans, up to POLE_HEIGHT) kept clear of houses, sheds and the chipper (D113)
  YARD_TREE_EDGE: 0.3,     // m from the trunk (as it leans, up to POLE_HEIGHT) to its lot's lines: the job tree stands anywhere inside that
  // --- other trees in the yards (model/stands.js): drawn, with only a trunk to bump into, until someone saws or climbs one ---
  YARD_TREES: 1.5,         // trees per lot, on average (as many as fit)
  YARD_TREES_HMIN: 8,      // m, shortest
  YARD_TREES_HMAX: 16,     // m, tallest
  YARD_TREES_THICK: 0.045, // m of trunk diameter per metre of height
  YARD_TREES_PITCH: 0.06,  // m, fibre width once one comes to life (FIBRE_PITCH is the job tree's): wider = fewer fibres, cheaper
  MARK_HEIGHT: 1.4,        // m above the ground of the orange X sprayed on the job tree
  // --- what breaking things costs (sim/damage.js), in dollars, added to a running total on the HUD ---
  // the job's budget (sim/damage.js): BUDGET_BASE for a tree BUDGET_REF_H tall and BUDGET_REF_D across at the base on a
  // lot BUDGET_LOT_REF wide, in proportion to height x diameter and to BUDGET_LOT_REF / the lot width, rounded to BUDGET_ROUND
  BUDGET_BASE: 5000,       // $
  BUDGET_REF_H: 5.4864,    // m (18 ft)
  BUDGET_REF_D: 0.8,       // m
  BUDGET_LOT_REF: 22,      // m, the lot width at the default yards (density 0.5)
  BUDGET_ROUND: 500,       // $
  WAGE: 7.5,               // $ per player per game hour (U.S. federal minimum wage, rounded); a game hour is DAY_LENGTH / 24
  PAVER_COST: 25,          // one paver, the first time it cracks
  DRIVE_COST: 400,         // one driveway slab, the first time it cracks
  STREET_COST: 600,        // one patch of street (STREET_CELL square), the first time it cracks
  WALK_COST: 250,          // one sidewalk slab, the first time it cracks
  CAR_COST: 4000,          // one part of a parked car broken apart (a car is four: body, cabin, bonnet, boot)
  FENCE_COST: 300,         // one fence section broken apart
  MAIL_COST: 1000,         // a mailbox smashed (its box) or its post felled: once a mailbox (D212)
  SHED_COST: 2500,         // the shed broken apart
  HOUSE_COST: 20000,       // one room of a house broken apart
  CHIPPER_COST: 45000,     // the chipper truck wrecked
  CHIPPER_PRICE: 5000,     // $ for another chipper from the Tab menu (placeholder, unreviewed)
  // the other trees in the yards (not the job's), once woken into wood (D97)
  YARD_CUT_COST: 3000,     // $ per m2 of wood sawn through (a 20 cm limb sawn right through: about $95)
  YARD_CUT_QUIET: 1.5,     // s the saw is out of a yard tree before what it sawed is charged (one toast per cut)
  YARD_LOSS_COST: 3,       // $ per kg of wood and leaves that comes off a yard tree for good
  YARD_FELL_COST: 5000,    // $ more, once, when half a yard tree's wood has come off (it counts as felled)
  SHED_DENSITY: 450,       // kg/m3 of the shed's and fences' boards
  // --- power lines (model/lines.js, sim/lines.js): wooden poles along the streets, a line from pole to pole and a drop to each house ---
  POLE_HEIGHT: 10,         // m of pole above the ground
  POLE_DIAMETER: 0.3,      // m at the ground (it tapers to two thirds of that at the top)
  POLE_SPACING: 35,        // m between poles along a street (each about 10% either way)
  DROP_MAX: 32,            // m: a house further than this from every pole on its street gets no drop
  LINE_SLACK: 0.002,       // extra length of a line over the straight distance between its ends (0.002 on 35 m: about 0.9 m of sag)
  LINE_LINK: 2.5,          // m between the points a line is simulated as
  LINE_EA: 4e6,            // N: stretch stiffness of a line (force for 100% stretch)
  LINE_KG_M: 0.4,          // kg per m of line
  LINE_BREAK_F: 30000,     // N of tension that snaps a phase, the neutral or a tap (about a 4/0 ACSR conductor; one hanging pole pulls well under it)
  DROP_BREAK_F: 8000,      // N that snaps a service drop (triplex on a 1/0 messenger is about 8.4 kN)
  LINE_COST: 1500,         // $ for each line brought down (a span is four) (snapped, or torn off a house or pole)
  POLE_FELL_COST: 6000,    // $ more, once, when half a utility pole's wood has come off it (sawing into one costs as a yard tree does)
  SHOCK_KNOCK: 5,          // m/s a shock throws you away from the line
  SHOCK_LIFT: 2.5,         // m/s up as well
  LINE_DEAD_T: 30,         // s after a line first comes down until it stops sparking (it still shocks)
  BURN_KNOCK: 5,           // m/s a gas flame throws you away from it (burns harm like a shock, owner, D218)
  BURN_LIFT: 2.5,          // m/s up as well
  BURN_AGAIN: 1.5,         // s after a burn before the same player can be burnt again
  SHOCK_AGAIN: 1.5,        // s after a shock before the same player can be shocked again
  // the camera drone (src/drone.js, D145, D146): a spectator / scouting camera flown from a remote. It comes out of a case
  // in the pilot's colour; {drone} parks it (it hovers, the pilot plays on) and flies it again
  DRONE_SPEED: 8,          // m/s flat out across
  DRONE_FAST: 3,           // times DRONE_SPEED (and DRONE_CLIMB) while {throttle} is held
  DRONE_CLIMB: 4,          // m/s up or down
  DRONE_ACCEL: 4,          // 1/s: how fast it takes up the speed asked of it (higher = snappier)
  DRONE_LAUNCH: 1.5,       // m it rises on its own out of its case on the ground
  DRONE_CEIL: 120,         // m over the job tree's foot it may climb to
  DRONE_RETURN: 12,        // m/s it flies at on its own: to a top or isometric view, or back to its case
  DRONE_HOLD_PITCH: -0.6,  // rad: where the pilot looks while flying (down at the remote's screen)
  DRONE_FOV: 1.26,         // rad: the drone camera's vertical field of view (72°, like the eyes); the preset views use it too
  DRONE_ISO_ELEV: 0.6155,  // rad: how far the isometric view looks down (35.26°, true isometric)
  DRONE_MARGIN: 1.12,      // the top and isometric views frame the tree and its street this much wider
  DRONE_R: 0.2,            // m: the drone's size for touching things: a flat disc this round (its rotors reach 0.26 m)...
  DRONE_HH: 0.06,          // m: ...and twice this thick, so it fits between a fence's rails as it looks like it should (D155)
  DRONE_SAFE_V: 1.5,       // m/s: the fastest it may touch the ground without breaking
  DRONE_CRASH_COST: 200,   // $ for a broken drone
  DRONE_CASE_AT: 1,        // m in front of the pilot its case is put down
  DRONE_STROBE_T: 1.0,     // s between flashes of a drone's white anti-collision strobe (D155)
  DRONE_STROBE: 4,         // candela: the strobe's real light at night while it flashes (up and out only)
  DRONE_STROBE_REACH: 12,  // m
  DRONE_NAV: 0.6,          // candela: each red and green navigation light's real light at night
  DRONE_NAV_REACH: 4,      // m
  DRONE_LIGHTS: 2,         // how many drones nearest you shine real light (three lights each)
  DRONE_LIGHTS_PHONE: 1,   // the same on a phone or tablet
  DRONE_GHOST: 0.15,       // opacity of a building that stands between a top or isometric view and the tree
  // tether ropes and water bags (model/water.js, sim/water.js, D187)
  TETHER_REACH: 3,         // m from a flying drone's camera that {tether} finds the branch at the reticle to put a rope on
  TETHER_MIN_R: 0.025,     // m: the thinnest wood a tether goes over (thinner is passed by: the weight slips off)
  TETHER_END: 1.2,         // m over the ground that a new tether's end (its tie point) hangs: hand height
  TETHER_MAX: 8,           // tethers up at once
  // a tether's end carried about and tied off (D222): on standing wood through a friction device, or to the loader's claw
  TETHER_SLACK: 0.1,       // m of rope left slack when the end is tied off (haul it in at the device's tail)
  TETHER_CLAW_R: 0.5,      // m round the middle of the loader's jaws that the end is tied to it from
  TETHER_SAG: 0.04,        // of the run's length: how far a carried rope sags (drawn; never onto the ground)
  TETHER_HAUL_V: 0.5,      // m/s the tail is hauled in, or eased out, at the friction device
  TETHER_HAUL_MAX: 1500,   // N one person hauling a tether tight gets it to (a friction device's mechanical advantage over HAUL_MAX)
  TREE_UPROOT_K: 140,      // N m per kg of a tree's wood: the turning moment about its base a rope must reach to pull it out of the ground (root plate hold, as trees winched over; D222)
  BAG_FILL: 12,            // L/s a fire hose's nozzle fills a bag at (owner's 30x of a real spigot's 0.4, D191)
  BAG_DRAIN: 15,           // L/s out of a bag whose neck is let go (owner's, D196)
  BAG_SPRAY_V: 5,          // m/s the water leaves a let-go neck at (drawn only, D196)
  BAG_SPRAY_ANGLE: 0.785,  // rad over level the jet leaves the neck at (45°, owner's, D196)
  BAG_MAX: 3000,           // L: the most a bag takes: it bursts there (D190; owner's 3x, D191)
  BAG_R0: 0.035,           // m: an empty bag's size (a limp balloon)
  BAG_M0: 0.003,           // kg: the latex
  BAG_NECK: 0.07,          // m from the tie point to the top of the ball
  BAG_CLEAR: 0.1,          // m kept between a hanging ball and the ground: the tie point moves up the rope to keep it
  BAG_COUNT: 12,           // bags out at once: a chipper's rack gives no more past this
  // balloons stretch and burst (D190)
  BAG_TEAR_W0: 100,        // L: up to this a bag is a ball ...
  BAG_TEAR_W1: 1000,       // L: ... and from there it stretches into a teardrop, all the way by this
  BAG_TEAR: 1,             // how pointed the full teardrop is toward its neck (0: a ball)
  BAG_STRETCH: 0.35,       // how much longer than wide the full teardrop is drawn out (0: not at all)
  BAG_POP_DV: 3,           // m/s: a balloon whose own speed changes by this in a tick bursts (it lands, or is jerked)
  BAG_HIT_V: 4,            // m/s: anything moving that touches a balloon this fast (relative) bursts it (a walk is 3.5)
  BAG_POP_MIN: 1,          // L: a bag with less than this in it is too slack to burst from a knock
  BAG_FALL: 0.5,           // m: a bag on a rope whose branch broke off bursts when the knot has dropped this far, or when it is down as far as it hangs
  BAG_PUDDLE_T: 40,        // s a burst bag's wet patch takes to dry (drawn only)
  // fire hoses and street hydrants (model/water.js, sim/water.js, D202)
  HOSE_COUNT: 4,           // fire hoses in the drawer under the truck bed
  HOSE_FLOW: 9.5,          // L/s out of a fire hose's nozzle while it sprays (150 US gal/min, a 1¾" hand line)
  HOSE_V: 20,              // m/s the water leaves the nozzle at
  HOSE_JET_R: 0.03,        // m, radius of a hose's stream: a live power line it touches shocks the player holding the hose (D210)
  HOSE_PUSH: 0.25,         // of the jet's real push (water density x flow x speed) put on the target and back on the shooter: a token
  HYDRANT_SPACING: 60,     // m between hydrants along a street
  HYDRANT_BREAK_F: 80000,  // N of contact force in one tick from anything moving but a person that breaks a hydrant off (about 1300 N s in a tick: a 100 kg limb falling 9 m, a loader at 1 m/s)
  HYDRANT_LEAK_F: 20000,   // N on a hydrant in a tick (a tether rope's pull counts) that springs a leak (owner, D224)
  HYDRANT_LEAK_T: 20,      // s held at HYDRANT_LEAK_F that pops a leaking hydrant: it breaks off (owner, D224)
  HYDRANT_LEAK_FLOW: 3,    // L/s out of a leaking hydrant's crack (billed as hydrant water; placeholder, D224)
  HYDRANT_LAUNCH_V: 22,    // m/s straight up that the water throws a broken hydrant at
  HYDRANT_MASS: 80,        // kg: the part that breaks off and flies
  FOUNTAIN_FLOW: 60,       // L/s out of a broken hydrant's standpipe
  FOUNTAIN_H: 10,          // m the fountain rises
  FOUNTAIN_T: 60,          // s until the water company shuts a broken hydrant's water off (0 = never; owner's 1 minute, D203)
  FOUNTAIN_SHUT: 15,       // s the water company takes to close the valve: the fountain's speed and flow fall to nothing over it (owner asked for a gradual shutoff; 15 s a placeholder, D203)
  FOUNTAIN_PUSH: 4.8,      // of the fountain's real push (water density x flow x speed past the thing) put on what is over it: lifts a chipper 10 ft in 4 s (owner, D203; 4.47 before the push went by speed past it, D217)
  FOUNTAIN_PULL_R: 0.6,    // m round a fountain's axis that its water and spray reach: anything touching that column is drawn to the middle (D217)
  FOUNTAIN_PULL: 6,        // 1/s² sideways pull toward the axis per m off it, like a ball held in a jet of air (any mass alike, D217)
  FOUNTAIN_PULL_DAMP: 4,   // 1/s: the same water slowing what slides sideways through it, so it settles in the middle instead of swinging (D217)
  FOUNTAIN_FREE: 0.08,     // share of the fountain's height at its top where the pull fades out, so things can fall off there (D217)
};

// The values above as shipped, before the Tab menu loads saved settings over them (the test runner starts from these).
export const CFG_DEFAULTS = Object.freeze({ ...CFG });
// What the test runner and its viewer start from instead: the same, except that tests are watched for their
// fibres, so the bark starts hidden there (the viewer's Tune panel can still change it), and tests keep the
// smaller tree they were written for (play grows the bigger one, D75).
export const TEST_DEFAULTS = Object.freeze({ ...CFG_DEFAULTS, BARK_OPACITY: 0, TREE_HEIGHT: 11, TREE_DIAMETER: 0.54 });

/** Half sizes (m) of a camera drone's case (D146): x across, y up, z front to back; its foot is on the ground. */
export const DRONE_CASE = [0.26, 0.09, 0.2];
/** The pieces a broken camera drone falls into (D147): [half sizes (m), mass (kg), 'dark' | 'paint' (the pilot's colour) | 'prop']. */
export const DRONE_BITS = [
  [[0.08, 0.03, 0.11], 0.45, 'dark'],            // the body, with its battery
  [[0.07, 0.025, 0.09], 0.08, 'paint'],          // the shell
  [[0.0125, 0.009, 0.11], 0.04, 'paint'], [[0.0125, 0.009, 0.11], 0.04, 'paint'], [[0.0125, 0.009, 0.11], 0.04, 'paint'], [[0.0125, 0.009, 0.11], 0.04, 'paint'],   // the arms
  [[0.1, 0.003, 0.011], 0.01, 'prop'], [[0.1, 0.003, 0.011], 0.01, 'prop'],   // two rotor blades
];
/** A dirt clod a divot throws up (D218): half sizes (m), mass (kg), colour (the uprooted stump's dirt, view/loader.js). */
export const DIRT_CLOD = [[0.04, 0.028, 0.034], 0.12, 0x5a3d26];
export const INJ = { OK: 0, SHAKEN: 1, HURT: 2, DOWN: 3 };
export const INJ_NAME = ['ok', 'shaken', 'HURT', 'DOWN'];
export const MODE = { GROUND: 0, CLIMB: 1, ROPE: 2, DRIVE: 3, CLAW: 4, SEAT: 5 };   // SEAT: on the stool on the log truck (sim/goe.js, D170)   // DRIVE: on the grapple loader's platform; CLAW: held in its claw (sim/loader.js)
