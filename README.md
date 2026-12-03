# Strike Zone

A tactical 5v5 first-person shooter that runs in the browser. Play against bots, or create a room and send friends a link (up to 10 players, bots fill empty slots). Original game: no third-party maps, models, textures or sounds.

**Play:** https://rajpootatif160-spec.github.io/strike-zone/

## Features
- **FPS controls:** pointer-lock mouse look, WASD, jump, crouch, sprint, walk, reload, weapon slots, scoreboard. Capsule-vs-grid collision with gravity, step-up, ramps and jumpable crates.
- **15 original maps** generated from data (`src/maps.js`): Dune Market (desert town), Depot 9 (warehouse), Frostline (snowy outpost), Skyline (city rooftops), Verdant Ruins (jungle temple), Underpass (metro station), Harbor Rust (dockyard), Highrise (office), Ironkeep (castle), Millbrook (village), Red Mesa (canyon), Neon Alley (night city). Each has two team spawns, lanes, two bomb-site areas (A/B), cover, raised platforms with ramps, a theme (sky, fog, sun, procedural textures, props) and an A* nav grid for bots. All maps are about 80×90 m.
- **Weapons:** knife, P9 and Hawk .50 pistols, Viper SMG, Breacher 12 shotgun, Falcon AR and Tempest rifles (full-auto with recoil patterns), Longbow sniper (scope), HE, flashbang and smoke grenades, Kevlar and helmet. Viewmodels, muzzle flash, tracers, bullet-hole decals, hit markers, 4× headshots, damage falloff, armor penetration, one synthesized sound per weapon.
- **Instant PLAY:** one button drops you into an FFA match against bots on a random map (load time is shown, maps are generated lazily).
- **Modes:** FFA, Kill Confirmed (collect dog tags), Hardpoint (rotating hill), Domination (3 flags), 2v2 duel preset, Elimination with the shop, Team Deathmatch, and a bomb plant/defuse option (E). Bots play the objectives and throw grenades.
- **Movement and feel:** slide (Ctrl/C while sprinting), slide-jump boost, air strafing, bunny-hop-lite, view bob and landing kick; hit sound, red X, headshot ding, kill-confirm sound, screen kick, ragdoll deaths, quick chat (Z radial), sprays (T), killstreak announcer.
- **Graphics (Auto / Low / Medium / High, Settings):** CC0 PBR texture sets (normal + roughness), HDRI image-based lighting, soft PCF sun shadows, fog, ACES tone mapping, bloom, colour grade, film grain, GTAO ambient occlusion (High), muzzle-flash light, smoke, ejected shells, bullet-hole decals and impact sparks/debris, CC0 GLB props (barrels, crates, covered cars, tyres, tanks, bags). Auto steps the tier by measured FPS; Low keeps the original fast Lambert path with no post-processing.
- **Economy and buy phase:** $800 start, kill rewards by weapon, round win $3250, loss $1400 (+$500 per loss streak), 15 s buy phase per round (B opens the shop). Purchases are validated by the host. Bots buy too.
- **Modes:** Elimination rounds (first to 3/5/8/13) or Team Deathmatch (respawn after 3 s with spawn protection, kill limit 25/40/60).
- **Bots:** Easy, Normal or Hard. A* navigation, field of view and line of sight (smoke blocks it), reaction delay, aim error that settles over time, recoil control, strafing, retreating to cover when hurt, investigating gunfire and damage, team callouts.
- **Online:** PeerJS WebRTC, host-authoritative. Clients send inputs at 60 Hz and the host simulates and sends snapshots at 20 Hz. Clients predict their own movement with server reconciliation, interpolate other players 100 ms behind, and the host lag-compensates hitscan. There's a lobby with team picking and a host-chosen map and mode, plus chat in the lobby and in game. Late joiners drop in, and the game shows a message when a player or the host leaves.
- **HUD:** health, armor, money, ammo, dynamic crosshair, kill feed, round timer, team scores with alive pips, minimap, damage direction, scoreboard (Tab), match-end screen (K/D, headshots, damage, MVP), local Elo rating.
- **Settings:** sensitivity, FOV, volume, shadows, resolution scale, FPS counter (F2). Phones get a "best on desktop" notice and basic touch controls.

## Controls
WASD move · Space jump · Ctrl/C while sprinting = slide · E plant/defuse · Z quick chat · T spray · C crouch · Shift sprint · X walk · Mouse aim · Left click fire · Right click scope or heavy stab · R reload · 1/2/3 primary, pistol, knife · 4 or G grenades (press again to cycle) · Q last weapon · Wheel switch · B shop · Tab scores · Enter chat · Esc menu · F2 FPS

## Run locally
```bash
npm install
npm run dev                        # http://localhost:5173
npm run build && npx vite preview  # production build
node tests/maps.mjs                # validates all maps (spawns, sites, nav reachability)
node tests/sim.mjs                 # headless 5v5 bot matches on every map
URL=http://localhost:4173/ node tests/e2e.mjs   # Playwright + SwiftShader end-to-end (solo + 2-player online)
```

## Code layout
`world.js` grid world, collision, ray casts, A* · `maps.js` map generator, themes, map list · `movement.js` shared player movement · `sim.js` authoritative game simulation (rounds, economy, weapons, grenades, lag compensation) · `bots.js` bot AI · `game.js` client and host loop, prediction, interpolation, events · `render.js` Three.js scene, models, viewmodel, effects · `hud.js` HUD · `net.js` PeerJS · `main.js` menus and lobby · `sound.js` WebAudio synth · `textures.js` procedural canvas textures

## Assets and licenses
Textures are drawn procedurally on canvas and all sounds are synthesized with WebAudio. The 3D characters and weapon models below are third-party and all **CC0 (public domain)**; no attribution is required, credit is given anyway.

| File (public/models) | Author | Source | License |
| --- | --- | --- | --- |
| Soldier_Male.glb, BlueSoldier_Male.glb (rigged, 17 clips: Idle, Walk, Run, Shoot, Death...) | Quaternius | https://quaternius.com/ (CC0 copies: https://app.cinevva.com/game-assets/free-3d-character-models) | CC0 1.0 |
| guns/quaternius_zombie-apocalypse-kit_Rifle.glb | Quaternius | https://quaternius.com/packs/zombieapocalypsekit.html | CC0 1.0 |
| guns/quaternius_toon-shooter-kit_Pistol.glb | Quaternius | https://quaternius.com/ (Toon Shooter Game Kit) | CC0 1.0 |
| guns/kenney_weapon-pack_{pistol,shotgun,sniper,knife_sharp,grenade}.glb | Kenney | https://kenney.nl/assets/weapon-pack | CC0 1.0 |
| guns/kenney_space-kit_weapon_rifle.glb | Kenney | https://kenney.nl/assets/space-kit | CC0 1.0 |

The team looks are the same CC0 rigs recoloured at load time (Raiders tan/orange, Guardians blue). Characters are cloned with `SkeletonUtils.clone` and share geometry and materials per team.

### Realism-pass assets (all CC0)
| Files | Author | Source | License |
| --- | --- | --- | --- |
| public/tex/*_n.jpg, *_r.jpg, *_c.jpg (Concrete034, Bricks059, Tiles074, Metal032, Planks021, Ground054, Gravel023, Asphalt025B, Rock030; resized to 512 px) | ambientCG (Lennart Demes) | https://ambientcg.com/ | CC0 1.0 |
| public/env/sky.hdr (kloofendal_48d_partly_cloudy_puresky, resized to 512x256) | Greg Zaal / Poly Haven | https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky | CC0 1.0 |
| public/props/{Barrel_01, concrete_road_barrier, old_tyre, covered_car, old_military_crate, cement_bag, propane_tank, utility_box_01}.glb (decimated, 512 px WebP textures via gltf-transform) | Poly Haven artists | https://polyhaven.com/models | CC0 1.0 |
