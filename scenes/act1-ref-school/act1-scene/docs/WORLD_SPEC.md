# World spec — chunk content briefs

Read `docs/TEAM.md` first. This file is the design brief for each chunk type.

## Coordinate conventions (repeat)

- chunk footprint: 24 × 24 m, centre `(cx+0.5)*24, (cz+0.5)*24`
- floor `f` (0..4): floor top at `y = f*4.2`
- roof level `f = 5`: walkable roof at `y = 21`
- corridor: along X, centre `z = ctx.oz`, inner half width 1.55, ceiling 3.35
- walls: 0.28 thick, inside face at ±1.55
- window wall: south (`z = ctx.oz - 1.55`), room side: north
- chunk boundaries in X are open corridor ports — **never** wall the +X/-X
  ends of the corridor. Chunks in the same row must connect seamlessly.
- Atrium columns (every 9th cx) cross the whole row: their X ends are bridges
  into the neighbouring corridors.
- Avenue columns (every 5th cx) connect along Z, so their ±Z corridor ends
  must be open too.

## Types that already exist (Lead, in corridor.js)

`window` — base corridor with glowing south windows, wood-slat ceiling, tube
lights, plaques and clutter. `sealed` — dark corridor with 2 window bands and
exposed pipes. `avenue` — cross intersection.

Missing types currently fall back to `window`. The builders you add must be
registered in the exported `builders` map of your file:

```js
export const builders = {
  classroom(ctx, rng) { ... },
  stair(ctx, rng) { ... },
};
```

`chunkType()` in `layout.js` already routes: `classroom`, `sealed`, `glitch`,
`grand`, `stair`, `atrium`, `pool`, `avenue`, `window`, plus roof types
`roof`, `roof_atrium`, `roof_avenue`, `roof_stair`.

---

# world-core assignments

Files: `src/world/rooms.js`, `src/world/stair.js`, `src/world/props.js`.
Target types: `classroom`, `stair` (+ optional extra room themes in `rooms.js`).

## `classroom`

A teaching room off the corridor's north side — the emotional centre of the
whole piece (see ref/主要教室/*.png). Do it properly.

- Corridor part: use `southWindows`, `corridorCeiling`, `slabs`.
- North wall: two wide double-door openings (~2.4 m each) at `x = ctx.ox ± 4.0`
  with door frames (one leaf open, one ajar). The corridor wall should feel
  interrupted by the room, not a sealed door.
- Room: depth from `z = ctx.oz + 1.83` to `z = ctx.oz + 11.6`, width
  `x = ctx.ox ± 10.5`. Ceiling 3.35 (same slab). The far north wall is a
  **continuous glowing window band** (use `windowBank` with heavy mullions,
  some blinds at different heights, curtains maybe).
- Blackboard zone on the west wall: 4.2 × 1.35 light-grey board panels with
  aluminium/white frame, chalk tray. **No writing.** Add a low wooden platform
  (0.16 m high, 5 m wide) in front of it, teacher desk/podium, projector screen
  casing above the board, wall speaker, clock, two ceiling fans (4 blades),
  projector hanging from the ceiling, 2 rows of LED panels.
- Desks: 5–6 rows × 2 blocks of paired desks + chairs, low-poly, white/light
  wood, metal legs (use boxes/cylinders, no thin wires). Leave the middle aisle
  and side aisles walkable. Desks should be `solid` (you can't walk through)
  but the player must be able to walk between rows: keep rows ≥ 0.95 m apart.
  Chairs tucked in; some row irregular / one chair knocked over for story.
- Window side: curtains (white, geometric folds — a few chunky vertical
  prisms), projector screen, floating dust can be faked with a couple of
  additive-quad helpers? (skip particles: engine handles dust globally)
- Ceiling: LED flat panels (use `ledPanel`), fans, vents.
- Add a second smaller variant: `classroom_small` not needed — but sometimes
  make the room darker/more over-furnished via rng, and sometimes a "storage
  room" instead (shelves, boxes, buckets) with a smaller footprint.
- Make sure the corridor-north wall opening is sealed around the doorway.

## `stair` (stairwell chunk, every stair column, every floor)

Must make vertical exploration work. One switchback stairwell on the north side.
Keep the corridor open and straight through the chunk.

Layout (all relative to `ctx.ox / ctx.oz / ctx.oy`):
- Stairwell bay: `x ∈ ox ± 2.2`, `z ∈ oz + 1.83 .. oz + 8.6`.
- Corridor floor + ceiling must be cut around the stairwell void (see below).
- Floor landing at the current floor level: `x ∈ ox ± 1.75`, `z ∈ oz + 1.9 .. oz + 3.45`
  at `y = oy` (walkable). The player steps from the corridor through an opening
  in the north wall of the corridor at this location.
- Flight A (up from this floor): along +Z, on the west half `x ∈ [-1.75, -0.1]`,
  starts at `z = oz+3.45`, 12 steps, rise 0.175 / run 0.26 → reaches
  `y = oy + 2.1` at `z = oz + 6.57`.
- Mid landing at `y = oy + 2.1`, `z ∈ oz + 6.57 .. oz + 7.9`, full bay width.
- Flight B (continues up): along −Z, east half `x ∈ [0.1, 1.75]`, from the mid
  landing back to `z = oz + 3.45`, reaching `y = oy + 4.2` (= next floor
  landing). The top step meets the next floor's landing platform.
- Enclosing walls: `x = ox ± 2.2` from `z = oz+1.83 .. oz+8.6` full floor height
  (sealed), north wall `z = oz+8.6`. Leave the corridor-side opening at
  `z = oz+1.83`, `x ∈ ox ± 1.75`, up to 2.7 m.
- The stairwell is a vertical shaft: do NOT put a ceiling over the bay for
  `z > oz+3.45`; do NOT put floor over `z > oz+3.45` except landings. Cut the
  full-chunk `slabs()` accordingly (build floor and ceiling as explicit boxes
  around the void). Neighbouring floors' `stair` chunks build their own landing
  and flights, so the shaft lines up.
- Add chunky handrails (round metal, 0.06 radius) along both sides of the
  flights and across the open edges of the landing; handrails count as solid
  colliders on their line so the player can't fall over. Guard rail at the
  mid-landing edge.
- Details: one glowing tall window on the north wall above the mid landing
  (half-landing window), wall paint, wainscot lower band, fire hose cabinet,
  a bucket/bin, a wall clock (optional), an empty chair, ceiling lamp grid above
  the corridor only, threshold nosing strips on steps (slightly darker), wall
  numbers must NOT exist (no text).
- `roof_stair` (world-special) will close the shaft at the roof: the top of the
  shaft at roof level is `z > oz+3.45`, and the roof landing is
  `z ∈ oz+1.9 .. oz+3.45`. Coordinate exact numbers with the Lead.

## `props.js` (world-core)

A shared props library used by both world teammates. Export functions that take
`ctx` (ChunkBuilder) and options in world coords and build detailed low-poly
props with the kit materials:

- `deskPair(ctx, {x, y, z, yaw, withChair, knocked})` — paired student desk + two
  chairs, metal frame, thick top.
- `teacherDesk(ctx, ...)`, `podium(ctx,...)`, `blackboard(ctx, {x,y,z,w,h,axis})`
  (light grey panel + frame + tray), `ceilingFan(ctx, ...)` (4 chunky blades +
  motor), `projector(ctx, ...)` (box + lens + bracket), `curtainFold(ctx, ...)`
  (3–5 chunky vertical prisms with slight taper), `shelf(ctx,...)`, `cardboardStack`,
  `bucket`, `mopCart`, `chairSingle`, `waterCooler`, `radiator`.
- Keep every prop out of the walking line unless intentionally solid.
- Coordinate with world-special: they can import your props too (read-only use).

Deliver in the order: classroom → props → stair. Screenshot each. The stair must
be verified by actually walking up/down using `__TEST.teleport` + simulated key
events? Simplest acceptance: place the camera on the mid-landing and on the next
floor, confirm no holes and the flights line up visually, then physically walk
via Playwright `page.keyboard.down('KeyW')` for a few seconds.

---

# world-special assignments

File: `src/world/special.js` (plus helper files in `src/world/` if you want,
prefix `special_`). Target types: `atrium`, `glitch`, `pool`, `grand`, `roof`,
`roof_atrium`, `roof_avenue`, `roof_stair`.

## `atrium` (every 9th column, all floors) — the mega-structure

The whole chunk becomes an open sky-well the corridor bridges across.
- No full floor/ceiling. Build a bridge: corridor strip (3.1 wide) crossing X
  at `z = oz`, floor `y = oy`, ceiling 3.35 with a thin slab; railings on both
  sides (1.06 m, solid colliders).
- Void: the rest of the 24×24 footprint is open from `f*4.2` down to ground /
  up to roof. Boundary walls at `z = oz ± 11.86` (thick white walls full floor
  height) with recessed panels, long vertical fins/pilasters every 3 m, and
  deep horizontal balcony ledges at each floor line (decorative, no access) —
  these repeat up the shaft when other floors load, giving the mega-scale.
- Hanging lamps: 2–3 long pendant tubes/panels suspended from above into the
  well (emissive fixture on chain cylinders). Include one huge square light
  grid high above (a soft emissive frame), visible through fog.
- The X ends of the bridge must be open corridor ports; make a visible portal
  frame (thick white frame 0.4 m deep) where the bridge meets the chunk edge.
- Do NOT put a ceiling slab over the shaft (sky must be visible above).
- Player safety: railings/solid colliders along all edges.
- `roof_atrium`: same bridge at roof level (`y = 21`) with taller parapet, the
  shaft below open; add roof railing and two service boxes.

## `grand` (rare)

A monumental double-height-ish hall. Since floors are 4.2 m, make this chunk
read as a cathedral of white: use the full 24 m width, no side rooms, 2 rows of
oversized square columns (0.9 × 0.9 m) supporting a coffered beam ceiling at
3.35, gigantic glowing window walls (full height, 5 m wide bands, mullion grids)
on both long sides, a very long pendant light row, polished floor with a
reflective strip, a monumental staircase to nowhere at the far end (a 6-step
wide stair climbing 1.2 m into a wall alcove), and atmospheric clutter
(scaffolding pipes, hanging cloth sheets?). Keep the X corridor open; make the
hall feel like the corridor widens into it — no wall at the corridor mouth, just
columns and steps in the floor at the transition.
- Solid: columns, stair; walkable: floor, stair steps.

## `pool`

The pool-core room. Corridor stays on the south side (windows to the south
wall). North side becomes a big tiled hall:
- Hall footprint `x ∈ ox ± 9`, `z ∈ 1.83 .. 11.6`, ceiling 3.35 (or cut a
  skylight strip in the roof, glowing, aligned above the water).
- Long shallow pool 12 × 5 m, top water at 0.35 m above floor, 0.35 m deep.
  Water surface: use material `water` (add via kit — ask Lead if missing) with
  a very calm, almost mirror-like finish. White tile grid on the pool walls
  (thin inset grooves only, no colored tiles), chunky ladder rails, a tiled
  step block at one end, handrail.
- Do not let the player fall in: add a low kerb + solid colliders around the
  water, or make the water shallow enough to wade (but then floor under water
  must be walkable and the player's feet at water level = weird). Kerb + solid
  railing segments (waist-high glass/white railing? white balustrade).
- Skylight/emissive ceiling strips; steam wisps impossible to do cheaply — skip,
  the volumetric fog will do the work.
- Columns along the pool, wall benches, stacked towels/white boxes, a valve
  wheel on the wall, ladders. Keep it serene and empty.

## `glitch`

A corridor that has lost track of itself. Still walkable along X.
Ideas (use rng to pick a set):
- Duplicate a 6–10 m corridor segment shifted 0.6–1.2 m sideways/up, clipping
  into the main space; same material so it reads as folded architecture.
- Insert floating/rotated door frames, a window panel in the floor, a pillar
  that does not reach the ceiling, a chair on the ceiling, a few stair steps
  rising out of the floor at a wrong angle.
- One section with the ceiling lower (2.2 m) immediately followed by a section
  2× higher; a wall that ends mid-air; a duplicate row of lockers intersecting
  the window wall.
- Keep a clear 1.4 m wide walkable path through all of it, with solid colliders
  only where the player would obviously bump.
- Localize the glitch: normal corridor at both ends, weirdness in the middle.
- Optional: denser fog patch, one light tube rotated 90°, one floating
  emissive panel at an impossible height.
- No z-fighting: offset coplanar surfaces by ≥ 2 cm.

## `roof` (f = 5, open sky)

Rooftop promenade — the payoff view where sky and volumetric clouds are visible.
- Floor: continuous at `y = 21` (walkable, `slab`), no ceiling. Low parapet
  (1.05 m, solid) along the **±Z edges only** — X direction stays open so the
  promenade is infinite.
- Roof structures: stair hut(s), water tank on a steel frame, antenna mast,
  vent stacks, a skylight box or two, a big blank billboard frame with no text,
  utility pipes, a couple of puddles (flat thin water material patches, mirror
  like), loose chairs/tables? Keep it architectural and empty.
- The sky above and fog below. Some distant white blocks poking out of the fog
  beyond the parapet (8–15 m beyond the chunk? No: only within your own chunk
  to avoid cross-chunk overlaps — place silhouettes near the ±Z edges, outside
  the parapet, as decorative geometry, e.g. a 03 m wide roof lip and a distant
  tower block 20 m away can NOT be done per-chunk because it would overlap next
  chunk. Instead just use the parapet and sky; the Lead adds distant blocks.)
- At stair columns: `roof_stair` — a stair hut building (walls + flat roof) with
  the vertical shaft hole at `x ∈ ox ± 2.2, z ∈ oz + 3.45 .. oz + 8.6` (so the
  stair from floor 4 comes up through it), and the landing platform
  `z ∈ oz + 1.9 .. oz + 3.45` at y=21 as the roof floor. Hut walls enclose the
  shaft, door opening onto the roof. Make sure the player arrives safely.
- At avenue columns: `roof_avenue` — a roof plaza with the same floor and a
  pair of large canopies / pergola beams crossing the chunk, plus the parapets.
- No ceiling anywhere on roof chunks. No full-height walls in the middle of
  ±X edges (the roof must stay traversable in X).

## `grand`/`pool` etc. coordinate check

`chunkType()` routes `pool` only at `f === 1` (so it feels special). `grand`
anywhere. If you need a different frequency, ask the Lead to tweak `layout.js`
(you must not edit it yourself).

---

# Acceptance checklist (both teammates)

- [ ] `node build.mjs` clean, no console errors in the page.
- [ ] Screenshot of the chunk type at two sun angles (e.g. 0.26 warm, 0.55
      high sun) and one night angle (0.9).
- [ ] No light leaks at chunk seams (look at the fog view, mode 2).
- [ ] Walkable: teleport into the chunk, walk around with keyboard for a few
      seconds, no falling through floors, no getting stuck.
- [ ] Chunk generation `< 4 ms` typical, `< 6 ms` worst. Report in the message.
- [ ] `index.html` still builds and the spawn view is not broken.
