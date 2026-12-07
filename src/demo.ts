/**
 * Sample data for when the BUSY Bar cannot reach the F1 data: no Wi-Fi yet, or the catalog's offline run.
 * Recorded from the end of the 2026 season, with a made-up weekend placed around "now" so the countdown has something
 * to count. Every screen marks it DEMO.
 */
import type { Results, Standing, Weekend } from "./f1.ts";

const H = 3_600_000;

/** A weekend whose race starts 2 h 13 min after `now`. */
export function demoWeekend(now: number): Weekend {
  const race = Math.floor(now / 60_000) * 60_000 + 2 * H + 13 * 60_000;
  return {
    season: "2026",
    key: 1302,
    name: "Abu Dhabi Grand Prix",
    circuit: "Yas Marina Circuit",
    place: "Yas Marina",
    sessions: [
      { kind: "FP1", start: race - 51.5 * H },
      { kind: "FP2", start: race - 48 * H },
      { kind: "FP3", start: race - 26.5 * H },
      { kind: "QUALI", start: race - 23 * H },
      { kind: "RACE", start: race },
    ],
  };
}

const COLORS: Record<string, string> = {
  Mercedes: "#00D7B6",
  "Red Bull Racing": "#4781D7",
  Ferrari: "#ED1131",
  McLaren: "#F47600",
  Alpine: "#00A1E8",
  "Racing Bulls": "#6C98FF",
};

const d = (pos: number, code: string, name: string, team: string, points: number): Standing => ({
  pos,
  code,
  name,
  team,
  color: COLORS[team] ?? "#C8C8C8",
  points: String(points),
});

const r = (pos: number, code: string, team: string, gap: string) => ({ pos, code, team, color: COLORS[team] ?? "#C8C8C8", gap });

export const DEMO_DRIVERS: readonly Standing[] = [
  d(1, "ANT", "Antonelli", "Mercedes", 442),
  d(2, "VER", "Verstappen", "Red Bull Racing", 341),
  d(3, "RUS", "Russell", "Mercedes", 294),
  d(4, "LEC", "Leclerc", "Ferrari", 281),
  d(5, "HAM", "Hamilton", "Ferrari", 264),
  d(6, "NOR", "Norris", "McLaren", 247),
  d(7, "PIA", "Piastri", "McLaren", 238),
  d(8, "GAS", "Gasly", "Alpine", 96),
];

export const DEMO_TEAMS: readonly Standing[] = [
  d(1, "MERCEDES", "", "Mercedes", 736),
  d(2, "FERRARI", "", "Ferrari", 545),
  d(3, "MCLAREN", "", "McLaren", 485),
  d(4, "RED BULL", "", "Red Bull Racing", 402),
  d(5, "RACING BULLS", "", "Racing Bulls", 112),
  d(6, "ALPINE", "", "Alpine", 104),
];

export const DEMO_RESULTS: Results = {
  season: "2026",
  key: 1301,
  name: "Qatar Grand Prix",
  start: Date.UTC(2026, 10, 29, 16, 0, 0),
  rows: [
    r(1, "VER", "Red Bull Racing", "1:24:12.511"),
    r(2, "PIA", "McLaren", "+1.672"),
    r(3, "ANT", "Mercedes", "+2.315"),
    r(4, "LEC", "Ferrari", "+8.904"),
    r(5, "NOR", "McLaren", "+12.330"),
    r(6, "RUS", "Mercedes", "+15.006"),
  ],
};
