/**
 * Pit Wall: Formula 1 on your desk.
 *
 * Front display: a countdown to the next session of the race weekend, in the bar's own time zone; the drivers' and
 * constructors' standings and the last race's result, two rows at a time in team colours. Back display: the same,
 * six rows at a time, for the room. Data: OpenF1 (https://openf1.org), its free historical data, no key.
 */
import { APP, readJson, readSettings, readText, Screen } from "./bar.ts";
import { nextTick, parseOffset } from "./clock.ts";
import { DEMO_DRIVERS, DEMO_RESULTS, DEMO_TEAMS, demoWeekend } from "./demo.ts";
import {
  csv,
  DURATION_MS,
  isoQuery,
  latestRace,
  parseDrivers,
  parseDriverStandings,
  parseResults,
  parseTeamStandings,
  parseWeekend,
  phase,
  pickMeeting,
  SHORT,
  type Results,
  type Standing,
  type Weekend,
} from "./f1.ts";
import { frame, LIGHT_MS, LIGHTS_TOTAL_MS, PAGES, type Animation, type Page } from "./ui.ts";

const API = "https://api.openf1.org/v1";
const H = 3_600_000;

/** The CSV columns read from each OpenF1 answer; the rest is skipped as it is read. */
const MEETING = ["meeting_key", "meeting_name", "circuit_short_name", "location", "date_start", "is_cancelled", "year"];
const SESSION = ["session_name", "date_start", "is_cancelled"];
const RACE = ["session_name", "session_key", "meeting_key", "date_start", "is_cancelled", "year"];
const DRIVER = ["driver_number", "name_acronym", "last_name", "team_name", "team_colour"];
const RESULT = ["position", "driver_number", "gap_to_leader", "duration", "dnf", "dns", "dsq"];
const CHAMP_DRIVER = ["driver_number", "position_current", "points_current"];
const CHAMP_TEAM = ["team_name", "position_current", "points_current"];

const str = (value: unknown): string => (typeof value === "string" ? value : "");
/** The weekend's timetable is asked for again this often; the last race is checked every third time. */
const REFRESH_MS = 30 * 60_000;
/** After a failed load, wait this long before the next try, a step longer each time. */
const RETRY_MS = [60_000, 2 * 60_000, 5 * 60_000, 10 * 60_000, 30 * 60_000];
/** Settings saved on the web page show up within this time, without a restart. */
const SETTINGS_CHECK_MS = 10_000;
/** The page's name stays this long after a page change. */
const TITLE_MS = 1200;
/** A start animation plays only for a session that began this recently: not when the app opens mid-session. */
const FRESH_START_MS = 90_000;
const FIRST_YEAR = 2025;

function report(err: unknown): void {
  console.log(`${APP}: ${String((err as Error)?.message ?? err)}`);
}

class App {
  private readonly screen = new Screen(report);

  private page: Page = "next";
  private index = 0;
  private titleUntil = 0;
  private anim: Animation | null = null;

  private weekend: Weekend | null = null;
  private drivers: readonly Standing[] = [];
  private teams: readonly Standing[] = [];
  private season = "";
  private results: Results | null = null;
  private demo = false;
  private loaded = false;

  private offset = 0;
  private hour24 = true;
  private fav = "";
  private alerts = "race";
  private settingsText = "";

  /** The weekend's state at the last redraw, to notice a session starting or ending. */
  private lastPhase = "";
  private refreshes = 0;
  private failures = 0;
  private stopped = false;

  private ticker: ReturnType<typeof setTimeout> | undefined;
  private loader: ReturnType<typeof setTimeout> | undefined;
  private readonly settingsCheck = setInterval(() => void this.readSettings().catch(report), SETTINGS_CHECK_MS);
  private readonly unbind = listen("input", (event) => this.onInput(event));

  start(): void {
    this.draw();
    void this.begin().catch(report);
  }

  private async begin(): Promise<void> {
    await this.readSettings();
    const tz = await readJson(`http://${__BUSY_ADDR__}/api/time/timezone`);
    if (tz && typeof tz === "object") this.offset = parseOffset((tz as { offset?: unknown }).offset);
    await this.load(true);
  }

  private async readSettings(): Promise<void> {
    if (this.stopped) return;
    const values = await readSettings();
    if (values === null || this.stopped) return;
    const text = JSON.stringify(values);
    if (text === this.settingsText) return;
    this.settingsText = text;
    this.fav = typeof values.favourite === "string" ? values.favourite : "";
    this.hour24 = values.hour24 !== false;
    this.alerts = typeof values.alerts === "string" ? values.alerts : "race";
    this.draw();
  }

  /**
   * Asks OpenF1 for the weekend to show and, when `all`, the last race's result and the championship after it.
   * One request at a time: each answer is cut down to a few rows before the next arrives, so the heap stays small.
   */
  private async load(all: boolean): Promise<void> {
    if (this.stopped) return;
    const now = Date.now();
    let ok = true;
    // Weekends that ended less than 30 h ago still show, with their winner; testing is left out.
    const meetings = await readText(
      `${API}/meetings?date_end%3E=${isoQuery(now - 30 * H)}&date_start%3C=${isoQuery(now + 150 * 24 * H)}&csv=true`,
    );
    if (meetings === null) ok = false;
    else {
      const meeting = pickMeeting(csv(meetings, MEETING));
      const sessions = meeting ? await readText(`${API}/sessions?meeting_key=${str(meeting.meeting_key)}&csv=true`) : "";
      if (sessions === null) ok = false;
      else this.weekend = parseWeekend(meeting, csv(sessions, SESSION));
    }
    // The countdown can show before the slower result and standings arrive (HTTPS takes a second or two each).
    if (ok && !this.loaded) {
      this.loaded = true;
      this.draw();
    }
    if (ok && all) ok = await this.loadRace(now);
    if (this.stopped) return;
    if (ok) {
      this.failures = 0;
      this.demo = false;
      this.loaded = true;
    } else {
      this.failures += 1;
      // Nothing real yet: show the sample data, marked DEMO, rather than an empty screen.
      if (!this.loaded || this.demo) this.useDemo();
    }
    this.draw();
    this.scheduleLoad(ok);
  }

  /**
   * The latest race that ended at least 40 minutes ago (OpenF1 data is free once a session is 30 minutes over):
   * its drivers, result, and both championships after it.
   */
  private async loadRace(now: number): Promise<boolean> {
    const races = await readText(
      `${API}/sessions?session_name=Race&date_start%3E=${isoQuery(now - 200 * 24 * H)}&date_end%3C=${isoQuery(now - 40 * 60_000)}&csv=true`,
    );
    if (races === null) return false;
    const race = latestRace(csv(races, RACE));
    if (!race) return true;
    if (this.results && this.results.key === race.meeting && this.drivers.length > 0 && !this.demo) return true;
    const key = `session_key=${race.session}&csv=true`;
    const driverText = await readText(`${API}/drivers?${key}`);
    if (driverText === null) return false;
    const drivers = parseDrivers(csv(driverText, DRIVER));
    const result = await readText(`${API}/session_result?${key}`);
    if (result === null) return false;
    this.results = parseResults(csv(result, RESULT), drivers, race, "");
    const champ = await readText(`${API}/championship_drivers?${key}`);
    if (champ === null) return false;
    this.drivers = parseDriverStandings(csv(champ, CHAMP_DRIVER), drivers);
    const teams = await readText(`${API}/championship_teams?${key}`);
    if (teams === null) return false;
    this.teams = parseTeamStandings(csv(teams, CHAMP_TEAM), drivers);
    const meeting = await readText(`${API}/meetings?meeting_key=${race.meeting}&csv=true`);
    if (meeting === null) return false;
    const name = str(csv(meeting, ["meeting_name"])[0]?.meeting_name);
    if (this.results) this.results = { ...this.results, name };
    this.season = race.season;
    return true;
  }

  private useDemo(): void {
    this.demo = true;
    this.loaded = true;
    this.weekend = demoWeekend(Date.now());
    this.drivers = DEMO_DRIVERS;
    this.teams = DEMO_TEAMS;
    this.season = "2026";
    this.results = DEMO_RESULTS;
  }

  private scheduleLoad(ok: boolean): void {
    if (this.loader !== undefined) clearTimeout(this.loader);
    const wait = ok ? REFRESH_MS : RETRY_MS[Math.min(this.failures - 1, RETRY_MS.length - 1)];
    this.loader = setTimeout(() => {
      this.loader = undefined;
      this.refreshes += 1;
      void this.load(!ok || this.demo || this.refreshes % 3 === 0).catch(report);
    }, wait);
  }

  /** A race has just ended: its result and the new standings are worth asking for soon, not in 90 minutes. */
  private reloadSoon(): void {
    if (this.demo || this.stopped) return;
    if (this.loader !== undefined) clearTimeout(this.loader);
    this.loader = setTimeout(() => {
      this.loader = undefined;
      void this.load(true).catch(report);
    }, 45 * 60_000);
  }

  /** Notices a session starting (for the start animation) and a race ending (for the result). */
  private watchPhase(now: number): void {
    if (!this.weekend) return;
    const p = phase(this.weekend, now);
    const key = `${this.weekend.key}:${p.state}:${p.session.kind}`;
    if (key === this.lastPhase) return;
    const first = this.lastPhase === "";
    this.lastPhase = key;
    if (first) return;
    if (p.state === "live" && now - p.session.start < FRESH_START_MS) {
      const race = p.session.kind === "RACE";
      if (this.alerts === "all" || (this.alerts === "race" && race)) {
        this.anim = { kind: race ? "lights" : "green", since: now, label: SHORT[p.session.kind] };
        this.page = "next";
      }
    }
    if (p.state === "done" && now - p.session.start < DURATION_MS.RACE + 10 * 60_000) this.reloadSoon();
  }

  private draw(): void {
    if (this.stopped) return;
    const now = Date.now();
    const clockSet = new Date(now).getUTCFullYear() >= FIRST_YEAR;
    if (clockSet && this.loaded) this.watchPhase(now);
    if (this.anim && now - this.anim.since >= (this.anim.kind === "lights" ? LIGHTS_TOTAL_MS : 6000)) this.anim = null;
    this.screen.show(
      frame({
        page: this.page,
        index: this.index,
        now,
        offset: this.offset,
        hour24: this.hour24,
        fav: this.fav,
        weekend: this.weekend,
        drivers: this.drivers,
        teams: this.teams,
        season: this.season,
        results: this.results,
        demo: this.demo,
        loaded: this.loaded,
        clockSet,
        anim: this.anim,
        titleUntil: this.titleUntil,
      }),
    );
    this.schedule(now);
  }

  /** The next redraw: each light step, the end of a page title, or as the countdown needs. */
  private schedule(now: number): void {
    if (this.ticker !== undefined) clearTimeout(this.ticker);
    let wait: number;
    if (this.anim) wait = LIGHT_MS - ((now - this.anim.since) % LIGHT_MS) + 10;
    else if (now < this.titleUntil) wait = this.titleUntil - now + 10;
    else {
      const p = this.weekend ? phase(this.weekend, now) : null;
      const left = p && p.state === "next" ? p.session.start - now : 0;
      // A live session blinks its red dot once a second while its page is shown.
      wait = p && p.state === "live" && this.page === "next" ? 1000 - (now % 1000) + 10 : nextTick(left, now);
    }
    this.ticker = setTimeout(() => {
      this.ticker = undefined;
      this.draw();
    }, wait);
  }

  private listLength(): number {
    if (this.page === "drivers") return this.drivers.length;
    if (this.page === "teams") return this.teams.length;
    if (this.page === "results") return this.results?.rows.length ?? 0;
    return 0;
  }

  private goTo(page: Page): void {
    this.page = page;
    this.index = 0;
    this.titleUntil = page === "next" ? 0 : Date.now() + TITLE_MS;
    this.draw();
  }

  private onInput(event: BusyInputEvent): void {
    if (this.stopped) return;
    if (event.key === "encoder") {
      if (this.anim) return;
      const max = Math.max(0, this.listLength() - 2);
      if (this.page === "next" || max === 0) return;
      const index = Math.max(0, Math.min(max, this.index + event.delta));
      if (index === this.index && this.titleUntil === 0) return;
      this.index = index;
      this.titleUntil = 0;
      this.draw();
      return;
    }
    if (event.action !== "short") return;
    switch (event.key) {
      case "ok": {
        this.anim = null;
        this.goTo(PAGES[(PAGES.indexOf(this.page) + 1) % PAGES.length]);
        break;
      }
      case "start":
        this.anim = null;
        this.goTo("next");
        break;
      case "back":
        // Firmware 1.3.1 clears the app's screen on a short Back: whatever stays, draw it whole again.
        this.screen.invalidate();
        if (this.anim || this.page !== "next") {
          this.anim = null;
          this.goTo("next");
        } else {
          this.stop();
        }
        break;
    }
  }

  /** Releases every timer and the input handler: with nothing left, the app ends and the BUSY Bar takes the screen. */
  private stop(): void {
    this.stopped = true;
    if (this.ticker !== undefined) clearTimeout(this.ticker);
    if (this.loader !== undefined) clearTimeout(this.loader);
    clearInterval(this.settingsCheck);
    this.screen.close();
    // Not from inside the handler that is running now: the app would end while it still runs.
    setTimeout(this.unbind, 0);
  }
}

new App().start();
