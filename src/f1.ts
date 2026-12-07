/**
 * Formula 1 data from the OpenF1 API (https://openf1.org), cut down to what the screens show.
 * Pure functions only: no network and no BUSY Bar API, so the tests run them on recorded answers.
 *
 * Only OpenF1's free, historical data is used: the timetable, and a race's result and championship once the race
 * has been over for a while. Live timing during a session is a paid OpenF1 plan, so the app does not show it.
 */

export type SessionKind = "FP1" | "FP2" | "FP3" | "SQ" | "SPR" | "QUALI" | "RACE";

export interface Session {
  readonly kind: SessionKind;
  /** Unix ms, UTC. */
  readonly start: number;
}

export interface Weekend {
  readonly season: string;
  /** OpenF1's meeting key. */
  readonly key: number;
  /** "Abu Dhabi Grand Prix". */
  readonly name: string;
  readonly circuit: string;
  /** "Yas Marina", the place. */
  readonly place: string;
  /** In start order. The race is last when the timetable has one. */
  readonly sessions: readonly Session[];
}

export interface Standing {
  readonly pos: number;
  /** Three letters for a driver ("VER"); the team name, upper case, for a team. */
  readonly code: string;
  /** Family name for a driver ("Verstappen"); empty for a team. */
  readonly name: string;
  /** Team name as OpenF1 writes it ("Red Bull Racing"). */
  readonly team: string;
  /** "#RRGGBB". */
  readonly color: string;
  readonly points: string;
}

export interface ResultRow {
  readonly pos: number;
  readonly code: string;
  readonly team: string;
  readonly color: string;
  /** "1:27:36", "+1.672", "+1 LAP", "DNF". */
  readonly gap: string;
}

export interface Results {
  readonly season: string;
  /** The meeting the race belongs to. */
  readonly key: number;
  readonly name: string;
  /** Unix ms of the race start. */
  readonly start: number;
  readonly rows: readonly ResultRow[];
}

/** How long a session runs, to tell "on now" from "over". A red flag can stretch it; this is the plan. */
export const DURATION_MS: Record<SessionKind, number> = {
  FP1: 60 * 60_000,
  FP2: 60 * 60_000,
  FP3: 60 * 60_000,
  SQ: 45 * 60_000,
  SPR: 60 * 60_000,
  QUALI: 60 * 60_000,
  RACE: 120 * 60_000,
};

/** How each session is called on the back display. */
export const LABEL: Record<SessionKind, string> = {
  FP1: "Practice 1",
  FP2: "Practice 2",
  FP3: "Practice 3",
  SQ: "Sprint Quali",
  SPR: "Sprint",
  QUALI: "Qualifying",
  RACE: "Race",
};

/** Short form for the narrow front display. */
export const SHORT: Record<SessionKind, string> = {
  FP1: "FP1",
  FP2: "FP2",
  FP3: "FP3",
  SQ: "SQ",
  SPR: "SPRINT",
  QUALI: "QUALI",
  RACE: "RACE",
};

const KINDS: Record<string, SessionKind> = {
  "Practice 1": "FP1",
  "Practice 2": "FP2",
  "Practice 3": "FP3",
  "Sprint Qualifying": "SQ",
  "Sprint Shootout": "SQ",
  Sprint: "SPR",
  Qualifying: "QUALI",
  Race: "RACE",
};

type Obj = Record<string, unknown>;

function obj(value: unknown): Obj | null {
  return value !== null && typeof value === "object" ? (value as Obj) : null;
}

function list(value: unknown): Obj[] {
  return Array.isArray(value) ? (value.map(obj).filter(Boolean) as Obj[]) : [];
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

const FOLD: Record<string, string> = {
  a: "áàâäãå",
  c: "ç",
  e: "éèêë",
  i: "íìîï",
  n: "ñ",
  o: "óòôöõø",
  u: "úùûü",
  A: "ÁÀÂÄÃÅ",
  E: "ÉÈÊË",
  O: "ÓÒÔÖÕØ",
  U: "ÚÙÛÜ",
};

/** The displays draw ASCII only: "Montréal" → "Montreal", "Hülkenberg" → "Hulkenberg"; anything else becomes "?". */
export function ascii(text: string): string {
  let out = "";
  for (const c of text) {
    if (c.charCodeAt(0) < 128) {
      out += c;
      continue;
    }
    let plain = "?";
    for (const k in FOLD) if (FOLD[k].indexOf(c) >= 0) plain = k;
    out += plain;
  }
  return out;
}

function truthy(value: unknown): boolean {
  return value === true || value === "True" || value === "true";
}

/**
 * Reads an OpenF1 CSV answer (`csv=true`) into rows holding only the columns asked for, as strings. CSV instead of
 * JSON keeps the heap small: OpenF1's JSON carries long picture links the app never shows, and every one of them
 * would become an object field. Quoted fields with commas are read as one.
 */
export function csv(text: string | null, columns: readonly string[]): Obj[] {
  if (!text) return [];
  const out: Obj[] = [];
  let index: number[] = [];
  let pos = 0;
  let header = true;
  while (pos < text.length) {
    let end = text.indexOf("\n", pos);
    if (end < 0) end = text.length;
    const line = text.slice(pos, end).replace(/\r$/, "");
    pos = end + 1;
    if (line === "") continue;
    const fields = splitLine(line);
    if (header) {
      index = columns.map((c) => fields.indexOf(c));
      header = false;
      continue;
    }
    const row: Obj = {};
    columns.forEach((c, i) => {
      row[c] = index[i] >= 0 ? (fields[index[i]] ?? "") : "";
    });
    out.push(row);
  }
  return out;
}

function splitLine(line: string): string[] {
  if (line.indexOf('"') < 0) return line.split(",");
  const fields: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      fields.push(field);
      field = "";
    } else field += c;
  }
  fields.push(field);
  return fields;
}

/** "2026-12-06T13:00:00+00:00" (JSON) or "2026-12-06 13:00:00+00:00" (CSV) → Unix ms; NaN when broken. Written out, as `Date.parse` varies between runtimes. */
export function isoTime(value: unknown): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(Z|([+-])(\d{2}):?(\d{2}))?$/.exec(str(value));
  if (!m) return NaN;
  const utc = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6] ?? 0));
  if (!m[8]) return utc;
  const offset = (Number(m[9]) * 60 + Number(m[10])) * 60_000;
  return m[8] === "+" ? utc - offset : utc + offset;
}

/** "2026-12-06T13:00:00" for an OpenF1 date filter, in UTC. */
export function isoQuery(ms: number): string {
  return new Date(ms).toISOString().slice(0, 19);
}

/** The race weekend to show from a `meetings` answer: the first Grand Prix not cancelled, testing left out. */
export function pickMeeting(doc: unknown): Obj | null {
  const meetings = list(doc)
    .filter((m) => !truthy(m.is_cancelled) && !/testing/i.test(str(m.meeting_name)))
    .sort((a, b) => isoTime(a.date_start) - isoTime(b.date_start));
  return meetings[0] ?? null;
}

/** A weekend from its meeting and its `sessions?meeting_key=` answer; null when it has no session the app knows. */
export function parseWeekend(meeting: unknown, sessionsDoc: unknown): Weekend | null {
  const m = obj(meeting);
  if (!m) return null;
  const sessions: Session[] = [];
  for (const s of list(sessionsDoc)) {
    const kind = KINDS[str(s.session_name)];
    const start = isoTime(s.date_start);
    if (kind && !Number.isNaN(start) && !truthy(s.is_cancelled)) sessions.push({ kind, start });
  }
  if (sessions.length === 0) return null;
  sessions.sort((a, b) => a.start - b.start);
  return {
    season: str(m.year),
    key: Number(m.meeting_key) || 0,
    name: ascii(str(m.meeting_name)),
    circuit: ascii(str(m.circuit_short_name)),
    place: ascii(str(m.location)),
    sessions,
  };
}

export type Phase =
  /** The session is coming up. */
  | { readonly state: "next"; readonly session: Session }
  /** The session is running now, by the timetable. */
  | { readonly state: "live"; readonly session: Session }
  /** Every session of the weekend is over. */
  | { readonly state: "done"; readonly session: Session };

/** Where the weekend stands at `now`: the session on now, or the next one, or that it is all over. */
export function phase(weekend: Weekend, now: number): Phase {
  for (const session of weekend.sessions) {
    if (now < session.start) return { state: "next", session };
    if (now < session.start + DURATION_MS[session.kind]) return { state: "live", session };
  }
  return { state: "done", session: weekend.sessions[weekend.sessions.length - 1] };
}

/** The race is less than a week away (or on): the screens dress up for it. */
export function raceWeek(weekend: Weekend, now: number): boolean {
  const last = weekend.sessions[weekend.sessions.length - 1];
  return last.start - now <= 7 * 24 * 3_600_000 && now < last.start + DURATION_MS[last.kind];
}

/** The latest race in a `sessions?session_name=Race` answer: its session and meeting keys. */
export function latestRace(doc: unknown): { session: number; meeting: number; start: number; season: string } | null {
  let best: Obj | null = null;
  for (const s of list(doc)) {
    if (str(s.session_name) !== "Race" || truthy(s.is_cancelled)) continue;
    if (!best || isoTime(s.date_start) > isoTime(best.date_start)) best = s;
  }
  if (!best) return null;
  return {
    session: Number(best.session_key) || 0,
    meeting: Number(best.meeting_key) || 0,
    start: isoTime(best.date_start),
    season: str(best.year),
  };
}

export interface Driver {
  readonly code: string;
  readonly name: string;
  readonly team: string;
  readonly color: string;
}

/** Driver number → who they are, from a `drivers?session_key=` answer. */
export function parseDrivers(doc: unknown): Map<number, Driver> {
  const out = new Map<number, Driver>();
  for (const d of list(doc)) {
    const last = ascii(str(d.last_name));
    const team = str(d.team_name);
    out.set(Number(d.driver_number), {
      code: str(d.name_acronym) || last.slice(0, 3).toUpperCase(),
      name: last,
      team,
      color: hexColor(d.team_colour, team),
    });
  }
  return out;
}

function points(value: unknown): string {
  const n = Number(value);
  return Number.isFinite(n) ? String(Math.round(n * 10) / 10) : "";
}

const UNKNOWN: Driver = { code: "???", name: "", team: "", color: "#C8C8C8" };

/** Drivers' championship after a race, leader first. */
export function parseDriverStandings(doc: unknown, drivers: Map<number, Driver>): Standing[] {
  return list(doc)
    .map((row) => {
      const number = Number(row.driver_number);
      const d = drivers.get(number) ?? { ...UNKNOWN, code: `#${number}` };
      return {
        pos: Number(row.position_current) || 0,
        code: d.code,
        name: d.name,
        team: d.team,
        color: d.color,
        points: points(row.points_current),
      };
    })
    .filter((s) => s.pos > 0)
    .sort((a, b) => a.pos - b.pos);
}

/** Constructors' championship after a race, leader first. Colours come from the drivers of the same race. */
export function parseTeamStandings(doc: unknown, drivers: Map<number, Driver>): Standing[] {
  const colors = new Map<string, string>();
  for (const d of drivers.values()) colors.set(d.team, d.color);
  return list(doc)
    .map((row) => {
      const team = str(row.team_name);
      return {
        pos: Number(row.position_current) || 0,
        code: teamName(team),
        name: "",
        team,
        color: colors.get(team) ?? teamColor(team),
        points: points(row.points_current),
      };
    })
    .filter((s) => s.pos > 0)
    .sort((a, b) => a.pos - b.pos);
}

/** "5256.635" seconds → "1:27:36". */
export function raceTime(seconds: number): string {
  const s = Math.floor(seconds);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${Math.floor(s / 3600)}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}

/** A race's classification from a `session_result?session_key=` answer. */
export function parseResults(
  doc: unknown,
  drivers: Map<number, Driver>,
  race: { meeting: number; start: number; season: string },
  name: string,
): Results | null {
  const rows: ResultRow[] = [];
  const unplaced: ResultRow[] = [];
  for (const r of list(doc)) {
    const d = drivers.get(Number(r.driver_number)) ?? UNKNOWN;
    const raw = str(r.gap_to_leader);
    const gapValue = raw !== "" && Number.isFinite(Number(raw)) ? Number(raw) : null;
    const duration = Number(str(r.duration) || NaN);
    let gap: string;
    if (truthy(r.dsq)) gap = "DSQ";
    else if (truthy(r.dns)) gap = "DNS";
    else if (truthy(r.dnf)) gap = "DNF";
    else if (gapValue === 0) gap = Number.isFinite(duration) ? raceTime(duration) : "WIN";
    else if (gapValue !== null) gap = `+${gapValue.toFixed(3)}`;
    else gap = raw;
    const pos = Number(r.position) || 0;
    const row = { pos, code: d.code, team: d.team, color: d.color, gap };
    (pos > 0 ? rows : unplaced).push(row);
  }
  if (rows.length === 0) return null;
  rows.sort((a, b) => a.pos - b.pos);
  // Retirements have no position: they go last, numbered on from the classified.
  for (const row of unplaced) rows.push({ ...row, pos: rows.length + 1 });
  return { season: race.season, key: race.meeting, name, start: race.start, rows };
}

/** Team colours for when OpenF1 does not give one. Not official: an approximation for a small LED display. */
const TEAMS: Record<string, readonly [string, string]> = {
  mercedes: ["#27F4D2", "MERCEDES"],
  ferrari: ["#E8002D", "FERRARI"],
  redbullracing: ["#3671C6", "RED BULL"],
  mclaren: ["#FF8000", "MCLAREN"],
  astonmartin: ["#229971", "ASTON MARTIN"],
  alpine: ["#FF87BC", "ALPINE"],
  williams: ["#64C4FF", "WILLIAMS"],
  racingbulls: ["#6692FF", "RACING BULLS"],
  haasfteam: ["#B6BABD", "HAAS"],
  kicksauber: ["#52E252", "SAUBER"],
  audi: ["#F50537", "AUDI"],
  cadillac: ["#C9B37E", "CADILLAC"],
};

const key = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");

/** "#RRGGBB" for a team name; a neutral grey for a team the app does not know. */
export function teamColor(team: string): string {
  return TEAMS[key(team)]?.[0] ?? "#C8C8C8";
}

/** Short upper-case team name for the screens: "Red Bull Racing" → "RED BULL". */
export function teamName(team: string): string {
  return TEAMS[key(team)]?.[1] ?? team.toUpperCase();
}

function hexColor(value: unknown, team: string): string {
  const v = str(value).replace(/^#/, "");
  return /^[0-9A-Fa-f]{6}$/.test(v) ? `#${v.toUpperCase()}` : teamColor(team);
}

/**
 * Whether a row is the person's favourite. `fav` is what they typed: a driver code ("NOR"), a family name
 * ("Norris") or a team ("McLaren", "red bull"). Case and spaces do not matter.
 */
export function isFavourite(fav: string, row: { code: string; name?: string; team: string }): boolean {
  const f = key(fav);
  if (f.length < 3) return false;
  return key(row.code) === f || (row.name !== undefined && key(row.name) === f) || key(row.team) === f || key(teamName(row.team)) === f || (f.length >= 4 && key(row.team).startsWith(f));
}
