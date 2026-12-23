# DEADLINE — neon sportbike arena

Local Three.js take on the Tron "Deadline" adversary mode, rebuilt as a neon-city
sportbike duel: riders leave lethal light ribbons that kill anything touching them and
self-delete after ~60 m. You vs. 7 hunter AIs on a 280 × 280 arena, 3 lives each, last
rider standing.

Everything is procedural — no external textures, audio files or network calls. Three.js
r171 is vendored in `vendor/` (core + bloom post-processing addons).

## Run

```sh
cd tron-deadline
python3 -m http.server 8123
# open http://127.0.0.1:8123/
```

Any static server works; ES modules + import maps need `http(s)://`, not `file://`.
(`npm start` runs the same command.)

## Controls

| Key | Action |
| --- | --- |
| `A` / `D` or `←` / `→` | steer (lean + trail) |
| `S` / `↓` | brake — slower but turns tighter |
| `Shift`, `W`, `↑`, `Space` | boost |
| `X` | wheelie — front lifts, cinematic slow-mo camera |
| `C` | stoppie — rear lifts, cinematic slow-mo camera |
| `Q` | AEGIS — 2.6 s shield, immune to trails |
| `E` | SURGE — burns every rival trail segment within 20 m |
| `F` | WARP — blink forward, trail restarts behind you |
| `R` | SUPER SONIC — charged ultimate: 5.5 s at 52 u/s, ribbon-immune, rams rivals |
| `V` | camera: chase / top / cinema |
| `T` | cycle floor finish (VOID / BONE / DUST) |
| `L` | next arena layout |
| `Esc` | pause |
| `Enter` | start / restart |

Pick the floor finish or arena from the menu; both are remembered in `localStorage`.

## Mechanics

- **Kill streaks**: consecutive deresolves build a streak (`x2`, `x3` …) shown on the
  rider board, a top banner, and announced on milestone kills. Each streak step raises
  top speed by +5% (up to +35%); the streak and bonus reset on death. While a rider is
  on a streak (2+), every AI re-prioritises them as the shared target and spends boost
  sooner to run them down.
- **Wheelies & stoppies**: `X` / `C` at speed. The chassis pivots on the planted tire
  (front lifts for wheelie, rear lifts for stoppie), steering tightens, and the camera
  sweeps a low three-quarter orbit around the bike while the world drops into slow-mo
  (~0.34× for 0.9 s) with cinematic bars and a `WHEELIE // SLOW-MO` tag.
- **Style score**: near-misses on rival ribbons pay +25 and refill boost; deresolves pay
  +100 with a short hitstop. Boost has an ignition kick; turning bite tightens as speed
  drops and widens at full boost.
- **Super Sonic**: a separate slowly-charging ultimate (`R`). It starts each round at
  15%, fills over ~53 s of riding (+0.016/s), and gets small bumps from near-misses
  (+1.2%) and kills (+5%); dying costs 25%. When full, `R` grants 5.5 s at 52 u/s,
  immunity to enemy ribbons, ram-kills on contact, energy aura rings, wide FOV and
  boosted speed streaks. Existing Q/E/F powerups and normal boost remain.
- **Solid, slowing walls**: the outer arena boundary and every layout barrier block
  (fortress, spiral, dunes, stadium) are solid on every frame and bounce the bike with a
  reflected heading. Impact cuts speed to 45%; if the resulting speed drops below 8.5
  u/s (chained hits or hitting while slow) the bike overheats and explodes. Crawling
  below 4 u/s for 0.55 s also blows up. Invulnerable / shielded / Super Sonic hits
  bounce without exploding.
- **Crisp rendering**: 2× MSAA composer targets at capped 1.5 DPR (mobile 1.0), ACES
  filmic tone mapping, emissive-only bloom (no full-screen afterimage/radial blur), a
  procedural studio/city environment map, subtle chromatic edges + 2-tap highlight
  streak, split toning, fine grain, vignette, and camera-space speed streaks.
- **Bikes**: riderless sci-fi light-cycle hybrids — thick treaded tires with large
  Tron-style glowing sidewall rings + inner rim glow, 5-spoke Y-spoke rims, brake discs
  + calipers, USD forks, trellis frame, engine, swingarm/chain, twin left/right exhausts
  with twin afterburners (flames trail at high speed, boost and Super Sonic), sculpted
  gloss fairing/tank/tail, tinted canopy, dorsal neon spine, stabiliser fins, LED
  head/tail lights. Static chassis and wheel meshes are merged by material.
- **Arena**: 280 × 280 neon city grid with eight spawn gates, **eight symmetric ridge
  ramps** kept in the central zone (56 u clear of the wall banks, off the spawn lanes;
  launchable from either direction, raised apex ~15 u), two perimeter tunnels
  set clear of the banks, **continuous quarter-pipe wall banks around all four walls**
  (matching the riding physics) with glowing curve lanes and steel seams, and 8.6-unit
  perimeter walls with aligned top caps, ribs and integrated light seams. Layout
  barrier blocks are dark-steel units with fully rotated/aligned caps, top light seams
  and hazard strips. Full-ring window-lit skyline, stars, dust motes and searchlights.
- **Trails**: wider HDR core ribbon (0.26 u) over a 1.24 u additive halo with deeper
  burn glow; lethal except the ~5 m freshest section of your own. Hitting a cycle or a
  trail deresolves you: explosion, life lost, respawn after 2.2 s at the spawn farthest
  from the nearest living rider, 2 s invulnerability.
- AIs probe ahead for trails/walls/cycles, flank and cut off targets, boost on open
  straights, and break off head-on approaches.

## Files

| Path | Role |
| --- | --- |
| `index.html` | shell, HUD (rider board, streak banner, cinema bars), neon UI |
| `src/main.js` | renderer/composer, env map, round state, collisions, camera, stunts, FX |
| `src/arena.js` | shader floor + themes, walls, ramps, quarter-pipe banks, tunnels, skyline |
| `src/bike.js` | bike state, wheelie/stoppie physics, light ribbon trail |
| `src/bike_model.js` | riderless sci-fi bike mesh, wheels, materials, afterburner, sonic aura |
| `src/ai.js` | streak-aware targeting, danger probing, evasion |
| `src/hud.js` | rider board, streak banner, speed/boost, Super Sonic meter, minimap |
| `src/audio.js` | WebAudio engine drone, crashes, round cues |
| `vendor/` | three.module.js + postprocessing addons |

Tuning knobs: `src/bike.js` (`TRAIL_SPACING`, `MAX_POINTS`, trail width, stunt timings),
`src/main.js` (bloom/exposure, camera, stunt slow-mo, speed streaks), `src/arena.js`
(`ARENA_HALF`, `BANKS`, city), `src/ai.js` (probe distance, streak-hunt weighting).
