<h1 align="center">Orion Home 3D</h1>

<p align="center"><b>A live 3D floor plan of your home, right inside Home Assistant.</b><br>
Draw it over a photo of your plan, and every light, door, curtain, heater and sensor shows up where it really is.</p>

Orion Home 3D is an independent project that grew out of [Home Twin](https://github.com/Alex-2t/home-twin) by Alex-2t, from its version 0.9.4 and the work after it, and keeps its whole history. It is not affiliated with Home Twin or supported by its author: please report problems with Orion Home 3D [here](https://github.com/santonoreg/orion-home-3d/issues).

<img alt="A two-storey house in 3D in Home Assistant, its lamps and doors live" src="docs/images/hero.webp">

## What is different from Home Twin

- **Nothing leaves your Home Assistant.** The AI build, models made from photos, problem reports and usage statistics, which went to Home Twin's server, are not part of Orion Home 3D.
- It has its own name inside Home Assistant (`orion_home_3d`), so it can run beside Home Twin.
- The first time it starts, it copies the home you drew in Home Twin, with the photos of its floors. Home Twin's own files are left as they are.

## Install

1. In Home Assistant: Marketplace → **Add from link** (before 2026.11: HACS → ⋮ → **Custom repositories**, type **Integration**) → `https://github.com/santonoreg/orion-home-3d`. **Download** it, then restart Home Assistant.
2. **Settings → Devices & services → Add integration → Orion Home 3D**.
3. The editor is **Orion Home 3D** in the sidebar. The card on any dashboard is `type: custom:orion-home-3d-card`; with several floors, `floor: Upstairs` (the floor's name) opens it on that floor.

Home Assistant 2024.7 or newer, and a browser with WebGL. How each part works: the [manual](docs/manual/README.md).

## Coming from Home Twin

Add Orion Home 3D while Home Twin is still installed and look at your home in it. On your dashboards, change `custom:home-twin-card` to `custom:orion-home-3d-card`. Then remove Home Twin. After the first copy the two homes are separate: a change in one is not seen in the other.

## How it works

```
Editor (admins)  →  plan in Home Assistant  →  dashboard, cards (everyone)
draw, furnish        .storage, backed up        live 3D, control, scenes
```

Everything runs in your Home Assistant, and every computer and browser sees the same plan. Neither the integration, the editor's panel nor the card calls any server of ours. The editor's source still holds the screens of the AI build, unused in Home Assistant.

<!-- sync-check: server calls account-plan builds estimate feedback health models plan-pages problems uploads visits whats-new; statistics 602edc941e51 -->

<details><summary>Where your data is</summary>

- `.storage/orion_home_3d.plan` and `orion_home_3d.photo*`: the plan and the photos of its floors.
- `orion_home_3d.previous*`: the home before you started over or opened another one.
- `orion_home_3d.plan.format<N>`: the plan as it was before an update changed its format.

Removing the integration keeps them, so reinstalling brings your home back; delete them to remove everything.

</details>

## Development

- [Editor](editor/README.md): how to build, run and test it
- [Home Assistant integration](integration/README.md): how it works, releasing a version
- [Plan format](docs/plan-format.md): the plan file and its versions
- [Code style](docs/code-style.md)

## License

[GPL-3.0](LICENSE), as Home Twin. Copyright of the original work: Alex-2t and Home Twin's contributors; of the changes since the split (December 2026): Spyros Antonopoulos. The commit history says who wrote what.
