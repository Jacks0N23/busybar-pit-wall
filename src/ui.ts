/**
 * What the two displays show. Every function here is pure: it turns the app's state into display elements, and
 * `Screen` in bar.ts sends only those that changed.
 *
 * Every frame has the same element ids; a part a page does not use is drawn transparent. So moving between pages
 * replaces elements in one request, with no flicker from deleting and drawing again.
 */
import type { Element } from "./bar.ts";
import { clockTime, countdown, dayMonth, inWords, whenText } from "./clock.ts";
import {
  isFavourite,
  LABEL,
  phase,
  raceWeek,
  SHORT,
  teamName,
  type Results,
  type Standing,
  type Weekend,
} from "./f1.ts";

export const PAGES = ["next", "drivers", "teams", "results"] as const;
export type Page = (typeof PAGES)[number];

export interface Animation {
  /** "lights": five red lights come on one a second, then go out. "green": a session other than the race begins. */
  readonly kind: "lights" | "green";
  /** Unix ms the animation began. */
  readonly since: number;
  /** The session's short name, for "green". */
  readonly label: string;
}

export interface View {
  readonly page: Page;
  /** First row shown on a list page. */
  readonly index: number;
  /** Unix ms, UTC. */
  readonly now: number;
  /** The bar's time zone, minutes from UTC. */
  readonly offset: number;
  readonly hour24: boolean;
  /** The favourite driver or team as typed in the settings; empty for none. */
  readonly fav: string;
  readonly weekend: Weekend | null;
  readonly drivers: readonly Standing[];
  readonly teams: readonly Standing[];
  readonly season: string;
  readonly results: Results | null;
  /** Nothing could be loaded yet: the screens show recorded sample data, marked as such. */
  readonly demo: boolean;
  /** False until the first answer (or the demo) is in. */
  readonly loaded: boolean;
  /** The bar's clock looks unset: no countdown would be right. */
  readonly clockSet: boolean;
  readonly anim: Animation | null;
  /** Unix ms until which the page's name is shown on the front display after a page change. */
  readonly titleUntil: number;
}

/** How long each light-sequence step lasts, and how long "LIGHTS OUT" stays. */
export const LIGHT_MS = 1000;
export const LIGHTS_TOTAL_MS = 5 * LIGHT_MS + 6000;

const WHITE = "#FFFFFFFF";
const DIM = "#FFFFFF8C";
const FAINT = "#FFFFFF33";
const NONE = "#00000000";
const RED = "#FF1E1EFF";
const RED_OFF = "#3A0A0AFF";
const GREEN = "#2BD96BFF";
const AMBER = "#FFC21AFF";

const B_WHITE = "#FFFFFFFF";
const B_DIM = "#FFFFFF80";
const B_FAINT = "#FFFFFF40";

const BACK_ROWS = 6;
const BACK_W = 148;

function text(id: string, value: string, x: number, y: number, font: string, color: string, extra: Record<string, unknown> = {}): Element {
  return { id, type: "text", text: value === "" ? " " : value, x, y, font, color, align: "top_left", ...extra };
}

function rect(id: string, x: number, y: number, width: number, height: number, color: string, extra: Record<string, unknown> = {}): Element {
  return { id, type: "rectangle", x, y, width, height, fill: "solid", fill_colors: [color], border_width: 0, ...extra };
}

/** "#RRGGBB" → "#RRGGBBFF". */
function opaque(hex: string): string {
  return `${hex}FF`;
}

/** Cuts text to `max` characters, so it stays clear of what is next to it. */
function fit(value: string, max: number): string {
  return value.length <= max ? value : value.slice(0, max);
}

/** "Abu Dhabi Grand Prix" → "ABU DHABI GP". */
export function gpName(name: string): string {
  return name.replace(/Grand Prix$/i, "GP").toUpperCase();
}

/** The chequered flag, 12×8, for the end of a race weekend and the off-season. */
const FLAG = [
  "##..##..##..",
  "##..##..##..",
  "..##..##..##",
  "..##..##..##",
  "##..##..##..",
  "##..##..##..",
  "..##..##..##",
  "..##..##..##",
];
const FLAG_XPM = ["! XPM2", "12 8 2 1", ". c #202020", "# c #FFFFFF", ...FLAG].join("\n");
const BLANK_XPM = ["! XPM2", "1 1 1 1", ". c none", "."].join("\n");

/** The fixed set of front elements, all transparent: each page fills in what it uses. */
interface Front {
  t1: Element;
  t2: Element;
  t3: Element;
  t4: Element;
  icon: Element;
  lights: Element[];
  stripes: Element[];
  track: Element;
  thumb: Element;
}

function blankFront(): Front {
  return {
    t1: text("f_t1", "", 0, 0, "tiny", NONE),
    t2: text("f_t2", "", 0, 0, "small", NONE),
    t3: text("f_t3", "", 0, 0, "small", NONE),
    t4: text("f_t4", "", 0, 0, "small", NONE),
    icon: { id: "f_icon", type: "xpmbitmap", data: BLANK_XPM, x: 0, y: 0, align: "top_left" },
    lights: [0, 1, 2, 3, 4].map((i) => rect(`f_l${i}`, 0, 0, 1, 1, NONE)),
    stripes: [0, 1].map((i) => rect(`f_s${i}`, 0, 0, 1, 1, NONE)),
    track: rect("f_sbtrack", 71, 0, 1, 16, NONE),
    thumb: rect("f_sbthumb", 71, 0, 1, 1, NONE, { z_index: 1 }),
  };
}

function frontList(f: Front): Element[] {
  return [f.t1, f.t2, f.t3, f.t4, f.icon, ...f.lights, ...f.stripes, f.track, f.thumb];
}

/** Five small lights on the left of the countdown: they come on one a minute in the race's last five minutes. */
function smallLights(f: Front, lit: number, color: string): void {
  f.lights = f.lights.map((_, i) => rect(`f_l${i}`, 1 + i * 3, 7, 2, 2, i < lit ? RED : color));
}

/** The front display's scroll bar: where the two rows shown are in the list. */
function scroll(f: Front, index: number, total: number): void {
  if (total <= 2) return;
  const thumb = Math.max(2, Math.floor((16 * 2) / total));
  const y = Math.round(((16 - thumb) * index) / Math.max(1, total - 2));
  f.track = rect("f_sbtrack", 71, 0, 1, 16, "#FFFFFF1F");
  f.thumb = rect("f_sbthumb", 71, Math.min(16 - thumb, y), 1, thumb, DIM, { z_index: 1 });
}

function frontNext(v: View, f: Front): void {
  const w = v.weekend;
  if (!w) {
    // Off-season: the champion, in his team's colour, under a chequered flag.
    const champ = v.drivers[0];
    f.icon = { id: "f_icon", type: "xpmbitmap", data: FLAG_XPM, x: 1, y: 4, align: "top_left" };
    f.t1 = text("f_t1", `${v.season || "F1"} CHAMPION`, 16, 0, "tiny", DIM);
    f.t2 = champ
      ? text("f_t2", fit(champ.name.toUpperCase(), 11), 16, 6, "small", opaque(champ.color))
      : text("f_t2", "SEASON OVER", 16, 6, "small", WHITE);
    return;
  }
  const p = phase(w, v.now);
  const place = (w.place || w.name).toUpperCase();
  const race = w.sessions[w.sessions.length - 1];
  if (p.state === "done") {
    const winner = v.results && v.results.key === w.key ? v.results.rows[0] : undefined;
    f.icon = { id: "f_icon", type: "xpmbitmap", data: FLAG_XPM, x: 1, y: 4, align: "top_left" };
    f.t1 = text("f_t1", fit(place, 14), 16, 0, "tiny", DIM);
    f.t2 = winner
      ? text("f_t2", `WIN ${winner.code}`, 16, 6, "small", opaque(winner.color))
      : text("f_t2", "FINISHED", 16, 6, "small", WHITE);
    return;
  }
  const s = p.session;
  if (p.state === "live") {
    // Red blinking dot, the session's name, and how long it has been running.
    const on = Math.floor(v.now / 1000) % 2 === 0;
    smallLights(f, 0, NONE);
    f.lights[2] = rect("f_l2", 5, 6, 4, 4, on ? RED : RED_OFF);
    f.t1 = text("f_t1", fit(`LIVE ${place}`, 14), 16, 0, "tiny", RED);
    f.t2 = text("f_t2", SHORT[s.kind], 16, 6, "small", WHITE);
    f.t3 = text("f_t3", `${Math.floor((v.now - s.start) / 60_000)}m`, 70, 6, "small", DIM, { align: "top_right" });
    return;
  }
  const left = s.start - v.now;
  const week = raceWeek(w, v.now);
  // The race's last five minutes: one small light on per minute, as on the grid.
  const lit = s.kind === "RACE" && left <= 5 * 60_000 ? 5 - Math.floor(left / 60_000) : 0;
  smallLights(f, lit, week ? RED_OFF : FAINT);
  f.t1 = text("f_t1", fit(`${SHORT[s.kind]} ${place}`, 14), 16, 0, "tiny", week ? AMBER : DIM);
  f.t2 = text("f_t2", countdown(left), 16, 5, "bold", s.kind === race.kind ? WHITE : WHITE);
}

/** Two rows of a standings or results list: position, coloured code, points or gap on the right. */
function frontRows(
  v: View,
  f: Front,
  rows: ReadonlyArray<{ pos: number; code: string; name?: string; team: string; color: string; right: string }>,
): void {
  const total = rows.length;
  const index = Math.max(0, Math.min(v.index, total - 2));
  for (let k = 0; k < 2; k++) {
    const row = rows[index + k];
    if (!row) continue;
    const y = k * 8;
    const fav = isFavourite(v.fav, row);
    const color = opaque(row.color);
    f.stripes[k] = rect(`f_s${k}`, 0, y + 1, fav ? 3 : 2, 7, color);
    const posId = k === 0 ? "f_t1" : "f_t3";
    const codeId = k === 0 ? "f_t2" : "f_t4";
    const pos = text(posId, String(row.pos), 5, y, "small", fav ? WHITE : DIM);
    const code = text(codeId, `${row.code}${fav ? "*" : ""}`, 17, y, "small", color);
    if (k === 0) {
      f.t1 = pos;
      f.t2 = code;
    } else {
      f.t3 = pos;
      f.t4 = code;
    }
  }
  scroll(f, index, total);
}

/** The right-hand numbers of the two front rows. Kept as two extra text elements with fixed ids. */
function frontRight(v: View, rows: ReadonlyArray<{ right: string }>): Element[] {
  const index = Math.max(0, Math.min(v.index, rows.length - 2));
  return [0, 1].map((k) => {
    const row = rows[index + k];
    return text(`f_r${k}`, row ? row.right : "", 69, k * 8, "small", row ? WHITE : NONE, { align: "top_right" });
  });
}

/** "1:27:36.635" → "1:27:36"; "+1.672" stays. */
export function shortGap(gap: string): string {
  return /^\d+:\d{2}:\d{2}\./.test(gap) ? gap.replace(/\.\d+$/, "") : gap;
}

function standingRows(list: readonly Standing[]) {
  return list.map((s) => ({ pos: s.pos, code: s.code, name: s.name, team: s.team, color: s.color, right: s.points }));
}

/** Team names short enough for the front display next to the points: seven letters at most. */
function frontTeam(s: Standing) {
  const short: Record<string, string> = {
    MERCEDES: "MERC",
    "RED BULL": "REDBULL",
    WILLIAMS: "WILLMS",
    CADILLAC: "CADLLAC",
    "ASTON MARTIN": "ASTON",
    "RACING BULLS": "RB",
  };
  return { pos: s.pos, code: short[s.code] ?? fit(s.code, 7), name: s.code, team: s.team, color: s.color, right: s.points };
}

function resultRows(r: Results | null) {
  return (r?.rows ?? []).map((row) => ({ pos: row.pos, code: row.code, team: row.team, color: row.color, right: shortGap(row.gap) }));
}

function rowsFor(v: View) {
  switch (v.page) {
    case "drivers":
      return standingRows(v.drivers);
    case "teams":
      return v.teams.map(frontTeam);
    case "results":
      return resultRows(v.results);
    default:
      return [];
  }
}

/** The page's name, shown for a moment after the page changes. */
function pageTitle(v: View): string {
  switch (v.page) {
    case "drivers":
      return "DRIVERS";
    case "teams":
      return "TEAMS";
    case "results":
      return "LAST RACE";
    default:
      return "NEXT UP";
  }
}

function frontAnim(v: View, f: Front, a: Animation): Element[] {
  const t = v.now - a.since;
  if (a.kind === "green") {
    f.lights = f.lights.map((_, i) => rect(`f_l${i}`, 1 + i * 3, 6, 2, 4, GREEN));
    f.t1 = text("f_t1", "GREEN FLAG", 16, 0, "tiny", GREEN);
    f.t2 = text("f_t2", fit(a.label, 9), 16, 6, "small", WHITE);
    return [...frontList(f), ...frontRight(v, [])];
  }
  const lit = Math.min(5, Math.floor(t / LIGHT_MS) + 1);
  const out = t >= 5 * LIGHT_MS;
  // Five big lights across the display, as on the gantry.
  f.lights = f.lights.map((_, i) => rect(`f_l${i}`, 3 + i * 14, 3, 10, 10, !out && i < lit ? RED : RED_OFF, { z_index: 1 }));
  if (out) {
    f.lights = f.lights.map((_, i) => rect(`f_l${i}`, 0, 0, 1, 1, NONE));
    f.t2 = text("f_t2", "LIGHTS OUT!", 36, 3, "bold", WHITE, { align: "top_mid" });
  }
  return [...frontList(f), ...frontRight(v, [])];
}

export function front(v: View): Element[] {
  const f = blankFront();
  if (!v.loaded) {
    f.t2 = text("f_t2", "PIT WALL", 36, 0, "small", WHITE, { align: "top_mid" });
    f.t3 = text("f_t3", "loading...", 36, 8, "small", DIM, { align: "top_mid" });
    return [...frontList(f), ...frontRight(v, [])];
  }
  if (!v.clockSet) {
    f.t2 = text("f_t2", "SET THE CLOCK", 36, 0, "small", AMBER, { align: "top_mid" });
    f.t3 = text("f_t3", "bar time unset", 36, 8, "small", DIM, { align: "top_mid" });
    return [...frontList(f), ...frontRight(v, [])];
  }
  if (v.anim) return frontAnim(v, f, v.anim);
  if (v.now < v.titleUntil) {
    f.t2 = text("f_t2", pageTitle(v), 36, 4, "small", WHITE, { align: "top_mid" });
    if (v.demo) f.t1 = text("f_t1", "DEMO", 70, 0, "tiny", AMBER, { align: "top_right" });
    return [...frontList(f), ...frontRight(v, [])];
  }
  if (v.page === "next") {
    frontNext(v, f);
    return [...frontList(f), ...frontRight(v, [])];
  }
  const rows = rowsFor(v);
  if (rows.length === 0) {
    f.t2 = text("f_t2", "NO DATA YET", 36, 4, "small", DIM, { align: "top_mid" });
    return [...frontList(f), ...frontRight(v, [])];
  }
  frontRows(v, f, rows);
  return [...frontList(f), ...frontRight(v, rows)];
}

/** The back display: one title and six rows of four columns, every one always present. */
interface Back {
  title: string;
  /** Right-hand text on the title line. */
  note: string;
  rows: Array<{ mark: string; a: string; b: string; c: string; color: string }>;
  big: string;
}

function backElements(b: Back): Element[] {
  const out: Element[] = [
    text("b_title", b.title, 0, 0, "bold", B_WHITE, { display: "back" }),
    text("b_note", b.note, BACK_W, 1, "small", b.note ? B_DIM : NONE, { display: "back", align: "top_right" }),
  ];
  for (let i = 0; i < BACK_ROWS; i++) {
    const r = b.rows[i];
    const y = 13 + i * 11;
    const color = r ? r.color : NONE;
    out.push(
      text(`b_m${i}`, r ? r.mark : "", 0, y, "small", r ? B_WHITE : NONE, { display: "back" }),
      text(`b_a${i}`, r ? r.a : "", 7, y, "small", color, { display: "back" }),
      text(`b_b${i}`, r ? r.b : "", 20, y, "small", color, { display: "back" }),
      text(`b_c${i}`, r ? r.c : "", BACK_W, y, "small", color, { display: "back", align: "top_right" }),
    );
  }
  out.push(text("b_big", b.big, 0, 68, "bold", b.big ? B_WHITE : NONE, { display: "back" }));
  return out;
}

/** The weekend's timetable in the bar's time, the next session marked, and how long until it. */
function backNext(v: View): Back {
  const w = v.weekend;
  if (!w) {
    const champ = v.drivers[0];
    const team = v.teams[0];
    return {
      title: `${v.season || "F1"} SEASON OVER`,
      note: v.demo ? "DEMO" : "",
      rows: [
        ...(champ ? [{ mark: "", a: "Champion", b: "", c: `${champ.name} ${champ.points}`, color: B_WHITE }] : []),
        ...(team ? [{ mark: "", a: "Teams", b: "", c: `${team.code} ${team.points}`, color: B_WHITE }] : []),
        { mark: "", a: "Next season's calendar", b: "", c: "", color: B_DIM },
        { mark: "", a: "is not out yet.", b: "", c: "", color: B_DIM },
      ],
      big: "See you on the grid",
    };
  }
  const p = phase(w, v.now);
  const rows = w.sessions.map((s) => {
    const past = s.start < v.now && !(p.session === s && p.state === "live");
    const mark = p.session === s && p.state !== "done" ? ">" : "";
    return {
      mark,
      a: LABEL[s.kind],
      b: "",
      c: whenText(s.start, v.now, v.offset, v.hour24),
      color: past ? B_FAINT : mark ? B_WHITE : B_DIM,
    };
  });
  let big: string;
  if (p.state === "done") {
    const winner = v.results && v.results.key === w.key ? v.results.rows[0] : undefined;
    big = winner ? `Winner: ${winner.code}` : "Chequered flag";
  } else if (p.state === "live") {
    big = `${LABEL[p.session.kind]} is ON`;
  } else {
    const what = p.session.kind === "RACE" ? "Race" : SHORT[p.session.kind] === "QUALI" ? "Quali" : SHORT[p.session.kind];
    big = `${what} ${inWords(p.session.start - v.now)}`;
  }
  const week = raceWeek(w, v.now);
  return {
    title: fit(gpName(w.name), 20),
    note: v.demo ? "DEMO" : week ? "RACE WEEK" : clockTime(v.now, v.offset, v.hour24),
    rows: rows.slice(-BACK_ROWS),
    big,
  };
}

function backList(
  v: View,
  title: string,
  rows: ReadonlyArray<{ pos: number; code: string; name?: string; team: string; right: string }>,
  bName: (i: number) => string,
): Back {
  const total = rows.length;
  // Six rows from the one at the top of the front display, so the two displays agree.
  const top = Math.max(0, Math.min(v.index, total - BACK_ROWS));
  const front = Math.max(0, Math.min(v.index, total - 2));
  const out = [];
  for (let i = top; i < Math.min(total, top + BACK_ROWS); i++) {
    const r = rows[i];
    const fav = isFavourite(v.fav, r);
    const shown = i === front || i === front + 1;
    out.push({
      mark: fav ? "*" : shown ? "|" : "",
      a: String(r.pos),
      b: bName(i),
      c: r.right,
      color: fav || shown ? B_WHITE : B_DIM,
    });
  }
  return { title, note: v.demo ? "DEMO" : `${Math.min(total, top + 1)}-${Math.min(total, top + BACK_ROWS)}/${total}`, rows: out, big: "" };
}

function backFor(v: View): Back {
  if (!v.loaded) return { title: "PIT WALL", note: "", rows: [{ mark: "", a: "Loading F1 data...", b: "", c: "", color: B_DIM }], big: "" };
  if (!v.clockSet) {
    return {
      title: "PIT WALL",
      note: "",
      rows: [{ mark: "", a: "The bar's clock is not set yet.", b: "", c: "", color: B_DIM }],
      big: "",
    };
  }
  switch (v.page) {
    case "drivers": {
      const d = v.drivers;
      return backList(v, `DRIVERS ${v.season}`, standingRows(d), (i) => `${d[i].code} ${d[i].name}`);
    }
    case "teams": {
      const t = v.teams;
      return backList(v, `TEAMS ${v.season}`, standingRows(t), (i) => t[i].code);
    }
    case "results": {
      const r = v.results;
      if (!r) return { title: "RESULTS", note: "", rows: [], big: "No race yet" };
      const rows = resultRows(r);
      const back = backList(v, fit(gpName(r.name), 20), rows, (i) => `${rows[i].code} ${teamName(rows[i].team)}`);
      if (!v.demo) back.note = dayMonth(r.start, v.offset);
      return back;
    }
    default:
      return backNext(v);
  }
}

export function back(v: View): Element[] {
  return backElements(backFor(v));
}

export function frame(v: View): Element[] {
  return [...front(v), ...back(v)];
}
