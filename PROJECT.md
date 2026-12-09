# Core Panic

Stage 1 is a solo first-person round in Station 07. The ground-floor loop connects Control, Cooling, Power, and Pressure around the observation chamber. The default round lasts 5:30. Settings offer 1:00 to 10:00, separate alarm and effects volumes, and reduced flashing.

## Run

Use Node 24 LTS, or Node 22.12+ on the Node 22 line.

```sh
npm ci
npm run dev
```

Open `http://localhost:3000/` on the machine running the server. For production, run `npm run build` and `npm start`. The server uses `PORT` when provided and defaults to 3000. Railway reads these commands and the health-check path from `railway.toml`.

## Play

| Control | Action |
| --- | --- |
| W A S D | Move |
| Shift | Sprint |
| Mouse, drag, or arrow keys | Look |
| E | Interact with the console or object in view |
| Esc or Pause | Pause, restart, or return to the main menu |
| Touch | Left thumbstick to move, drag the right side to look, tap Use to interact |

Use the wall map and status board in Control to get oriented. The first automatic power dip comes shortly after the start. At the Control status board, **Run fault drill** trips the pump on demand.

Follow the alert arrow and minimap to Cooling. Face the pump console, press E, match the target positions for breakers A, B, and C, then select **Reset pump**. Heat and pressure fall after the pump returns. A critical reactor gives you 20 seconds to finish. The round and emergency clocks keep running in the breaker panel. The crew wins at 0:00. A prior meltdown ends the round immediately.

Mobile controls default to on for touch devices and can be switched off or on in Settings.

## Checks

```sh
npm test
npx playwright install chromium
npm run test:browser
```

Run the browser check with the app server already running. Set `CHROMIUM_PATH` to use an installed Chromium or `TEST_URL` to check another URL. Browser captures are saved in the untracked `test-results/` directory.

The Stage 1 checks cover start, pause and restart, a scheduled power fault, the Control fault drill, following the HUD arrow to Cooling, full laps in both directions, a wrong breaker sequence, recovery from critical, and both endings. The Chromium walkthrough drives the rendered app with mouse and keyboard input and advances a virtual clock for countdowns. Mobile checks cover the layout and visibility of touch controls.

## Known limitations

- The renderer requires WebGL 2. If the browser denies pointer lock, mouse drag and arrow-key aiming are available.
- Touch controls are available. Phone performance and first-time player navigation have yet to be tested with real players.
