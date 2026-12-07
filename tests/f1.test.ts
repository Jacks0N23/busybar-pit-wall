import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { clockTime, countdown, inWords, nextTick, parseOffset, whenText } from "../src/clock.ts";
import { demoWeekend } from "../src/demo.ts";
import {
  ascii,
  csv,
  isFavourite,
  isoQuery,
  isoTime,
  latestRace,
  parseDrivers,
  parseDriverStandings,
  parseResults,
  parseTeamStandings,
  parseWeekend,
  phase,
  pickMeeting,
  raceTime,
  raceWeek,
  teamColor,
} from "../src/f1.ts";
import { gpName, shortGap } from "../src/ui.ts";

const fixture = (name: string, columns: readonly string[]) =>
  csv(readFileSync(new URL(`./fixtures/${name}.csv`, import.meta.url), "utf8"), columns);

const MEETING = ["meeting_key", "meeting_name", "circuit_short_name", "location", "date_start", "is_cancelled", "year"];
const SESSION = ["session_name", "date_start", "is_cancelled"];
const RACE = ["session_name", "session_key", "meeting_key", "date_start", "is_cancelled", "year"];
const DRIVER = ["driver_number", "name_acronym", "last_name", "team_name", "team_colour"];
const RESULT = ["position", "driver_number", "gap_to_leader", "duration", "dnf", "dns", "dsq"];

const H = 3_600_000;

const meetings = () => fixture("meetings-window", MEETING);
const abuDhabi = () => parseWeekend(meetings()[0], fixture("sessions-abudhabi", SESSION))!;

test("isoTime() reads OpenF1 times with their offset", () => {
  assert.equal(isoTime("2026-12-06T13:00:00+00:00"), Date.UTC(2026, 11, 6, 13));
  assert.equal(isoTime("2026-12-06T17:00:00+04:00"), Date.UTC(2026, 11, 6, 13));
  assert.equal(isoTime("2026-12-06T13:00:00"), Date.UTC(2026, 11, 6, 13));
  assert.ok(Number.isNaN(isoTime("")));
  assert.equal(isoQuery(Date.UTC(2026, 11, 6, 13, 5, 9)), "2026-12-06T13:05:09");
});

test("a classic weekend: FP1-3, qualifying, race in order", () => {
  const w = abuDhabi();
  assert.equal(w.name, "Abu Dhabi Grand Prix");
  assert.equal(w.place, "Yas Marina");
  assert.equal(w.season, "2026");
  assert.deepEqual(
    w.sessions.map((s) => s.kind),
    ["FP1", "FP2", "FP3", "QUALI", "RACE"],
  );
  assert.equal(w.sessions[4].start, Date.UTC(2026, 11, 6, 13));
});

test("the next weekend skips testing: Bahrain 2027 is a sprint weekend", () => {
  const meeting = pickMeeting(meetings());
  assert.ok(meeting);
  assert.equal(meeting.meeting_name, "Abu Dhabi Grand Prix");
  const later = pickMeeting(meetings().slice(1));
  assert.equal(later?.meeting_name, "Bahrain Grand Prix");
  const w = parseWeekend(later, fixture("sessions-bahrain", SESSION))!;
  assert.deepEqual(
    w.sessions.map((s) => s.kind),
    ["FP1", "SQ", "SPR", "QUALI", "RACE"],
  );
  assert.equal(pickMeeting([]), null);
  assert.equal(parseWeekend(null, []), null);
  assert.equal(parseWeekend(later, []), null);
});

test("phase(): next, live, done", () => {
  const w = abuDhabi();
  const race = w.sessions[4].start;
  assert.deepEqual(phase(w, race - 1000), { state: "next", session: w.sessions[4] });
  assert.deepEqual(phase(w, race + 1000), { state: "live", session: w.sessions[4] });
  assert.equal(phase(w, race + 3 * H).state, "done");
  // Between FP1 (09:30) and FP2 (13:00) on Friday: FP2 is next.
  assert.equal(phase(w, Date.UTC(2026, 11, 4, 11)).session.kind, "FP2");
  assert.equal(phase(w, Date.UTC(2026, 11, 4, 10)).state, "live");
});

test("race week starts seven days before the race", () => {
  const w = abuDhabi();
  const race = w.sessions[4].start;
  assert.equal(raceWeek(w, race - 8 * 24 * H), false);
  assert.equal(raceWeek(w, race - 6 * 24 * H), true);
  assert.equal(raceWeek(w, race + 3 * H), false);
});

test("the latest race is found among race sessions", () => {
  const race = latestRace(fixture("races", RACE));
  assert.ok(race);
  assert.equal(race.session, 11436);
  assert.equal(race.start, Date.UTC(2026, 11, 6, 13));
  assert.equal(race.meeting, 1302);
  assert.equal(race.season, "2026");
  assert.equal(latestRace([]), null);
});

const drivers = () => parseDrivers(fixture("drivers", DRIVER));

test("drivers' standings: leader first, with code, name, team colour", () => {
  const d = parseDriverStandings(fixture("champ-drivers", ["driver_number", "position_current", "points_current"]), drivers());
  assert.ok(d.length >= 20);
  assert.deepEqual(d[0], { pos: 1, code: "ANT", name: "Antonelli", team: "Mercedes", color: d[0].color, points: "442" });
  assert.match(d[0].color, /^#[0-9A-F]{6}$/);
  assert.equal(d[1].code, "VER");
});

test("constructors' standings use short upper-case names and the drivers' colours", () => {
  const t = parseTeamStandings(fixture("champ-teams", ["team_name", "position_current", "points_current"]), drivers());
  assert.equal(t.length, 11);
  assert.equal(t[0].code, "MERCEDES");
  assert.equal(t[0].points, "736");
  assert.equal(t[2].code, "RED BULL");
  for (const team of t) assert.notEqual(team.color, "#C8C8C8", team.team);
});

test("results: winner's time, gaps, laps down and retirements", () => {
  const r = parseResults(fixture("result", RESULT), drivers(), { meeting: 1302, start: 0, season: "2026" }, "Abu Dhabi Grand Prix");
  assert.ok(r);
  assert.equal(r.rows[0].code, "VER");
  assert.equal(r.rows[0].gap, "1:27:36");
  assert.equal(r.rows[1].gap, "+1.672");
  assert.ok(r.rows.some((row) => row.gap === "+1 LAP"));
  assert.equal(r.rows[r.rows.length - 1].gap, "DNF");
  r.rows.forEach((row, i) => assert.equal(row.pos, i + 1));
  assert.equal(raceTime(5256.635), "1:27:36");
  assert.equal(shortGap("1:24:12.511"), "1:24:12");
  assert.equal(shortGap("+1.672"), "+1.672");
});

test("CSV: only the asked columns, quoted commas kept, empty answers empty", () => {
  const rows = csv('a,b,c\n1,"x, y",3\r\n4,,6\n', ["c", "b", "zz"]);
  assert.deepEqual(rows, [
    { c: "3", b: "x, y", zz: "" },
    { c: "6", b: "", zz: "" },
  ]);
  assert.deepEqual(csv("", ["a"]), []);
  assert.deepEqual(csv(null, ["a"]), []);
});

test("names fold to ASCII for the displays", () => {
  assert.equal(ascii("Montréal"), "Montreal");
  assert.equal(ascii("Hülkenberg"), "Hulkenberg");
  assert.equal(ascii("São Paulo"), "Sao Paulo");
  assert.equal(ascii("東京"), "??");
});

test("unknown teams fall back to grey", () => {
  assert.equal(teamColor("Some New Team"), "#C8C8C8");
  assert.equal(teamColor("Haas F1 Team"), "#B6BABD");
});

test("favourite matches a code, a family name or a team, any case", () => {
  const row = { code: "NOR", name: "Norris", team: "McLaren" };
  assert.ok(isFavourite("nor", row));
  assert.ok(isFavourite("Norris", row));
  assert.ok(isFavourite("McLaren", row));
  assert.ok(isFavourite("red bull", { code: "VER", name: "Verstappen", team: "Red Bull Racing" }));
  assert.ok(isFavourite("Racing Bulls", { code: "LAW", team: "Racing Bulls" }));
  assert.ok(isFavourite("Haas", { code: "OCO", team: "Haas F1 Team" }));
  assert.equal(isFavourite("", row), false);
  assert.equal(isFavourite("VE", row), false);
  assert.equal(isFavourite("Ferrari", row), false);
});

test("time zone offsets and local clock", () => {
  assert.equal(parseOffset("+05:30"), 330);
  assert.equal(parseOffset("-03:00"), -180);
  assert.equal(parseOffset("+00:00"), 0);
  assert.equal(parseOffset("garbage"), 0);
  const race = Date.UTC(2026, 11, 6, 13);
  assert.equal(clockTime(race, 240, true), "17:00");
  assert.equal(clockTime(race, 240, false), "5:00p");
  assert.equal(clockTime(race, -300, false), "8:00a");
  assert.equal(clockTime(Date.UTC(2026, 11, 6, 0, 5), 0, false), "12:05a");
});

test("session day in words, in the bar's zone", () => {
  const race = Date.UTC(2026, 11, 6, 13); // Sunday
  const now = Date.UTC(2026, 11, 5, 20); // Saturday evening UTC
  assert.equal(whenText(race, now, 0, true), "Tmrw 13:00");
  // In UTC+5 it is already Sunday 01:00: the race is today.
  assert.equal(whenText(race, now, 300, true), "Today 18:00");
  assert.equal(whenText(race, now - 3 * 24 * H, 0, true), "Sun 13:00");
  assert.equal(whenText(race, now - 10 * 24 * H, 0, true), "6 Dec");
});

test("countdown text for the front display", () => {
  assert.equal(countdown(12 * 24 * H + 4 * H), "12d 04h");
  assert.equal(countdown(2 * H + 13 * 60_000 + 59_000), "2h 13m");
  assert.equal(countdown(13 * 60_000 + 5000), "13:05");
  assert.equal(countdown(-5), "0:00");
  assert.equal(inWords(2 * H + 13 * 60_000), "in 2h 13m");
  assert.equal(inWords(5 * 60_000), "in 5 min");
  assert.equal(inWords(5 * 24 * H), "in 5 days");
  assert.equal(inWords(0), "now");
});

test("redraws every second only in the last hour", () => {
  const now = Date.UTC(2026, 11, 6, 12, 0, 0, 250);
  assert.equal(nextTick(30 * 60_000, now), 760);
  assert.equal(nextTick(3 * H, now), 60_000 - 250 + 10);
});

test("the demo weekend's race is 2h 13m away", () => {
  const now = Date.UTC(2026, 11, 6, 10, 47);
  const w = demoWeekend(now);
  const p = phase(w, now);
  assert.equal(p.state, "next");
  assert.equal(p.session.kind, "RACE");
  assert.equal(countdown(p.session.start - now), "2h 13m");
});

test("GP names shorten for the back display", () => {
  assert.equal(gpName("Abu Dhabi Grand Prix"), "ABU DHABI GP");
  assert.equal(gpName("Sprint"), "SPRINT");
});
