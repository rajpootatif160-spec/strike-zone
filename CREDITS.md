# Strike Zone: credits and asset licenses

Strike Zone's code is original. Map textures are drawn procedurally or come from CC0 libraries, and all sounds are synthesized with WebAudio. The third-party 3D assets are listed below.

## Weapons (public/models/real)
These come pre-processed from **fc-weapons** by zees-games / TMC (https://github.com/zees-games/fc-weapons, MIT-licensed code; each model keeps its own license). Strike Zone re-compressed them with gltf-transform (meshopt geometry, 1024 px WebP textures).

| In game | File | Original author | Source | License |
| --- | --- | --- | --- | --- |
| P9 pistol | pistol_ph.glb | Mateusz Sadek / Poly Haven ("Service Pistol") | https://polyhaven.com/a/service_pistol | CC0 1.0 |
| Hawk pistol | pistol.glb | Styloo | via fc-weapons | CC0 1.0 |
| Viper SMG | smg.glb | **"MP5 Submachine Gun" by Rotuma** | https://sketchfab.com/3d-models/mp5-submachine-gun-a73b61932a0e4eecb5db5c63c158aa24 | **CC BY 4.0** (https://creativecommons.org/licenses/by/4.0/) |
| Breacher shotgun | pump_shotgun.glb | Styloo (sights by TMC) | via fc-weapons | CC0 1.0 |
| Falcon rifle | rifle.glb | Lamoot (OpenGameArt), reworked by TMC | https://opengameart.org/ | CC0 1.0 |
| Tempest carbine | carbine.glb | **"Classic M4" by SpatialNeglect** | https://sketchfab.com/3d-models/classic-m4-31a6d8c46eae4750bcf3458dee2d4b45 | **CC BY 4.0** (https://creativecommons.org/licenses/by/4.0/) |
| Longbow sniper | sniper_rifle.glb | Styloo | via fc-weapons | CC0 1.0 |
| Combat knife | knife.glb | Vinrax (OpenGameArt) | https://opengameart.org/ | CC0 1.0 |
| Grenades | ../guns/kenney_weapon-pack_grenade.glb | Kenney | https://kenney.nl/assets/weapon-pack | CC0 1.0 |

Changes to the CC BY models: they were re-compressed (meshopt, WebP), rescaled and recoloured by lighting only. No geometry was edited.

## Soldiers (public/models/real/Soldier.glb)
This is the "Soldier" character from the three.js examples (https://github.com/mrdoob/three.js/tree/dev/examples/models/gltf/Soldier.glb). It is an **Adobe Mixamo** character with Mixamo Idle/Walk/Run animations. It is **not** Creative Commons: Mixamo's terms let you use characters and animations royalty-free inside games and projects, but not redistribute them as standalone assets. Both teams use the same rig with different material tints and a team-coloured armband. Aim pose (two-bone IK), recoil, reload and death are procedural.

## First-person arms
The arms are procedural (sleeves, gloves, two-bone IK) and use the ambientCG Plaster normal map plus a canvas-drawn camo pattern.

## Textures, sky and props (all CC0 1.0)
| Files | Author | Source |
| --- | --- | --- |
| public/tex/*_n/_r/_c.jpg (Concrete034, Bricks059, Tiles074, Metal032, Planks021, Ground054, Gravel023, Asphalt025B, Rock030 ...) | ambientCG (Lennart Demes) | https://ambientcg.com/ |
| public/env/sky.hdr / sky.jpg (kloofendal_48d_partly_cloudy_puresky) | Greg Zaal / Poly Haven | https://polyhaven.com/ |
| public/props/*.glb (Barrel_01, concrete_road_barrier, old_tyre, covered_car, old_military_crate, cement_bag, propane_tank, utility_box_01) | Poly Haven artists | https://polyhaven.com/models |

## Libraries
Three.js (MIT), PeerJS (MIT), meshoptimizer decoder (MIT), Vite (MIT).
