# Pit Wall

Formula 1 on your desk, for the [BUSY Bar](https://busy.app). A countdown to the next session, the drivers' and constructors' standings in team colours, the last race's result, and five red start lights at lights out.

![Front display: countdown to the race](screenshots/front-1@8x.png)

![Front display: the start lights](screenshots/front-2@8x.png)

![Back display: the weekend's timetable](screenshots/back-1@8x.png)

## What it shows

**Front display (72×16, colour)**

- **Next up:** the next session (FP1, FP2, FP3, SQ, SPRINT, QUALI, RACE) and the track, with the time left: `94d 09h`, `1h 12m`, and minutes and seconds in the last hour. In race week the label turns amber. In the race's last five minutes the five small lights on the left come on one a minute.
- **Lights out:** when the race starts while Pit Wall is open, five big red lights come on one a second and go out. Other sessions get a green flag, if you want them to.
- **During a session:** a blinking red dot, LIVE, and how long the session has run.
- **After the race:** a chequered flag and the winner, until the next weekend comes up.
- **Drivers, Teams, Last race:** two rows at a time, each in its team colour, with points or the gap to the winner.

**Back display (160×80, for the room)**

- The weekend's timetable in your bar's time zone ("Today 11:00", "Sat 15:00"), the next session marked, and "Race in 1h 13m" in big letters.
- Six rows of the standings or of the last result, following the front display.

## How to use

| Control | What it does |
|---|---|
| Wheel press (OK) | Next page: Next up → Drivers → Teams → Last race |
| Wheel turn | Scrolls the standings or the result |
| Start | Back to the countdown |
| Back | Back to the countdown; on the countdown, quits the app |

## Settings

On the BUSY Bar's web page, Apps → Pit Wall. Changes show within ten seconds, no restart needed.

- **Favourite driver or team:** a driver code (`NOR`), a family name (`Leclerc`) or a team (`McLaren`). Marked with a star and a wider colour bar.
- **24-hour clock:** session times as `15:00` or `3:00p`. The time zone is the one set on the bar.
- **Start animation:** race only (five red lights), every session (green flag for the others), or off.

The settings are stored on the bar in plain text, like every app's settings; they hold nothing private.

## Data

From [OpenF1](https://openf1.org), its free historical data, no account or key:

- `meetings` and `sessions`: the next race weekend's timetable (testing is skipped);
- `session_result`, `drivers`, `championship_drivers`, `championship_teams`: the latest race, about 40 minutes after it ends (OpenF1 data is free once a session has been over for 30 minutes).

**No live timing.** OpenF1 sells live data during sessions as a paid plan, so Pit Wall does not show live positions or gaps. The app asks for CSV and keeps only the columns it needs, so its heap stays near 80 KiB of 128. The timetable is refreshed every 30 minutes, the standings every 90 minutes and 45 minutes after a race.

Why not Jolpica (the Ergast successor)? The BUSY Bar's `fetch` sends a browser-like User-Agent, and Jolpica's firewall answers that with 403.

Without internet Pit Wall shows recorded sample data (the end of the 2026 season) marked **DEMO**, so the screens are never empty.

## Unofficial

Pit Wall is an unofficial fan app, not associated with Formula 1 companies. F1, FORMULA ONE, FORMULA 1 and related marks are trade marks of Formula One Licensing B.V. Team colours come from OpenF1 or are approximations; no logos are used.

## Development

```sh
npm install
npm test              # the pure modules on recorded OpenF1 answers (tests/fixtures)
npm run typecheck
npm run build         # dist/io.github.jacks0n23.pitwall.tgz
```

- `src/f1.ts`: OpenF1 CSV reader, weekend, phase, standings, results, team colours, favourite matching.
- `src/clock.ts`: time zone offset, local times, countdown text. `Date.now()` on the bar is UTC.
- `src/ui.ts`: the two displays' elements, the same ids in every frame so pages change without flicker.
- `src/main.ts`: loading, timers, buttons. `src/bar.ts`: the bar's API and `fetch`.

Checked in the BUSY Bar Emulator on firmware 1.5.1 (every screen, the race start, settings, Back) and 1.3.1 (installs, loads the data, draws the countdown). `api_version` is 27.14.0, so it installs from 1.3.1 on.

## License

MIT, see [LICENSE](LICENSE).
