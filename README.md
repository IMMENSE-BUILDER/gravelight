# Gravelight

An original first-person horde survival game. A storm has cut off a coastal relay station, and each tide brings its drowned crew back. Built with TypeScript and Three.js.

All models, textures and sounds are generated in code. The only bundled asset is the Barlow Condensed font (SIL Open Font License).

## Winning a run

Find three glass fuses to restore the power, raise the aerial, call the relief cutter, light three beacons, and hold the jetty until it docks. Then board it and leave, or let it sail and keep fighting. Power also opens the two sea gates and runs the traps, which hurt you too.

## Run it

```sh
npm install
npm run dev      # development server
npm test         # simulation and balance tests
npm run build    # type check, then write a static site to dist/
npm run balance  # scripted player over many seeds: -- [seeds] [weapons] [last tide]
```

## Controls

| Action | Keyboard and mouse | Controller |
| --- | --- | --- |
| Move, look | WASD, mouse | Sticks |
| Fire, aim | Left click, right click | RT, LT |
| Use, buy, repair | E or F | A |
| Reload | R | X |
| Swap gun | Q, wheel, 1, 2 | Y |
| Strike | V | RB |
| Throw a fire flask | G | LB |
| Sprint | Shift | Press left stick |
| Pause | Esc | Start |

Touch controls appear on phones and tablets. Add `?touch` to the address to show them on a desktop.

## Layout

- `src/sim`: game rules. Fixed 60 Hz steps, seeded randomness, no browser or Three.js imports. All tuning numbers are in `balance.ts`. The station layout is in `map.ts`, objectives in `objectives.ts` and traps in `traps.ts`; both keep their progress in a plain `state` object.
- `src/render`: Three.js drawing. Reads the simulation and never changes it.
- `src/audio`, `src/input`, `src/ui`: sound, controls, HUD and menus.
- `tests`: rules tests, plus a scripted bot that plays whole runs to check balance.
