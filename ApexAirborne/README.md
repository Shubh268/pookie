# APEX AIRBORNE — Browser Arcade Racing Roguelike (Three.js)

An Asphalt 8: Airborne-inspired static browser arcade racer built with pure ES modules, vendored Three.js (zero CDN, zero build step), procedural geometry/textures/WebAudio, and a single-session roguelike gauntlet (zero saves/localStorage).

## Features
- **15 Procedural Cars + Livery Picker**: From *Vanta GT* and *Brute 69* to *Halcyon E1* (electric whine), *Ronin 86* (drift king), and *Aurora X* (turbine hypercar) — lofted greenhouse roofs with anchored pillars, recessed alloy rims, hood scoops, tail clusters, underglow, clearcoat paint, stat numbers, signature traits, and 6 colors × 3 stripe styles with live studio showroom preview.
- **10 Data-Driven Worlds + Weather Modifiers**: *Neon Sprawl*, *Moon Rim* (0.42G low gravity + Earth in the sky), *Downtown Rush*, *Pacific Coast*, *Red Canyon* (strata mesas, buttes, hoodoos, canyon walls, tumbleweeds & dust devils), *Frostbite Pass*, *Harbor Docks*, *Jungle Temple*, *Magma Rim*, and *Synthwave Grid*. Seeded per-race weather (`Clear` / `Night` / `Rain` / `Fog` / `Sandstorm` / `Snow`), persistent pooled tyre marks, LED countdown gantry, spectator grandstands, pit building, and sunset sun shafts.
- **Menus, Showroom & UX**: Live Attract Mode on the main menu (auto-paused when hidden), unified 4-tab Settings modal (Graphics / Audio / Controls / Accessibility), interactive key remapping, 5-page How to Play guide + contextual first-time HUD hints, studio showroom with drag-to-rotate, Free Race map card grid, 5 optional Run Mutators, Starter Perk Draft, Photo Mode (`P`) with DOF, filter presets & PNG export, and downloadable PNG Run Summary Card.
- **Race Presentation, Clarity & Feel**: Skippable 2.5s grid flyover with map title card & layout thumbnail, rank `+1` delta animation, race timer & live gaps ahead/behind, 60m rival nameplates with personality tags (`Aggressive`/`Clean`/`Showoff`/`Defensive`/`Gambler`), Nemesis tracking (+25 Scrap revenge bonus), Boss Finale (`APEX OVERLORD` with rechargeable Overdrive Shield), 80m ramp-type callouts, `PERFECT`/`GOOD`/`SLOPPY` landing grades, charge-colored drift sparks & drift-angle gauge, visible damage (smoke <50%, fire <25%, wheel wobble, respawn flicker), finish orbit camera with confetti, and an 8s skippable highlight replay.
- **Roguelike Gauntlet**: 10-race Gauntlet Run, 5-race Quick Run, or Free Race. Persistent chassis Integrity, Scrap economy, 30 Perk cards across 5 tags (`Speed`/`Stunt`/`Combat`/`Economy`/`Defense`) with 3-of-a-tag set bonuses, cursed perks (+25% Scrap), Pit Stop consumables (`Shield`, `Nitro Start`, `Reroll Token`, `Repair Patch`), seeded between-race events (1 in 3), deterministic seeds (Random / Daily / Copy), and copyable Run Codes.
- **Procedural WebAudio**: Zero audio files — per-car engine synthesis with 6-gear RPM steps & turbo flutter, nitro whoosh, wind, tyre squeal, gravel crunch, impulse-scaled impacts, climbing combo chimes, spatialized Doppler rival engines (up to 4), 3-layer adaptive per-map music (`base`/`drive`/`nitro`) ducked under SFX, menu/pit loops, win/lose stings, and Master/SFX/Music/Engine mixer sliders.
- **Input, Accessibility & Robustness**: Full keyboard remapping with conflict swap, gamepad menu navigation + rumble, touch controls with safe-area insets, tilt calibration & portrait landscape hint, Flash Intensity / HUD Scale / High Contrast / Colorblind palette options, Auto-Pause on tab blur, global error overlay with report copy, WebGL context-loss recovery, and Fullscreen (`F11`).

## Controls
- **Steer**: `A`/`D` or `Left`/`Right` Arrow (remappable; also Gamepad Left Stick / Touch buttons / Tilt mode)
- **Accelerate / Brake**: `W`/`S` or `Up`/`Down` Arrow (remappable; optional Auto-Accelerate)
- **Drift**: `Shift` / `Z` / `S` / `Down` (remappable; hold to slide & charge Nitro)
- **Nitro (3-Level + Perfect Nitro)**: Tap `Space` or `N` (remappable)
- **Switch Camera**: `C` (Chase, Close Chase, Bumper, Hood)
- **Showroom**: `Left`/`Right` Arrow (or `A`/`D`) to cycle cars, drag to rotate, `Esc` to return to menu
- **Pit Stop / Starter Draft**: `1` / `2` / `3` to pick a perk card
- **Pause / Fullscreen**: `Esc` (toggles pause / closes overlays) · `F11` (Fullscreen)
- **Photo Mode**: `P` (drag or WASD to orbit, scroll to zoom, `H` hide UI, DOF/filter/Save PNG)
- **Debug Overlay**: `F3` (hidden by default; HUD-only top-right readout)

## QA & Verification URL Flags
- `?carsheet=1` — 5×3 studio contact sheet of all 15 cars from one fixed camera
- `?density=1` — Prop counts per distance band overlay (defaults to `red-canyon`)
- `?pitstop=1` — Direct Pit Stop garage view
- `?bench=1` — Automated multi-map / multi-preset performance benchmark
- `?test=start`, `?test=landing`, `?test=roadclear`, `?test=ai`, `?test=leak`, `?test=all` — Automated verification suites

## Run Locally & Rebuild Bundle
`ApexAirborne` runs directly via `file://` (using the prebuilt `game.bundle.js`) or any static HTTP server. Run progress is intentionally unsaved ("zero saves"); only Settings & Key Bindings persist locally.

```bash
# Rebuild game.bundle.js after editing src/ (from repo root)
npm.cmd run bundle:apexairborne

# Or serve via HTTP
python -m http.server 8080
```

## Deploy to GitHub Pages
1. Push the `ApexAirborne` folder (including `vendor/`, `src/`, and `game.bundle.js`) to your GitHub repository.
2. Go to **Repository Settings → Pages**.
3. Under **Build and deployment**, set **Source** to **Deploy from a branch**, pick `main` and `/ (root)` (or `/docs` if placed there), and click **Save**.
4. Your static game is live with zero backend and zero external dependencies.
