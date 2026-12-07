/**
 * Time on the screens. `Date.now()` on the BUSY Bar is UTC whatever its time zone, so every local time here is
 * UTC plus the bar's offset in minutes, read from the bar. Pure functions, tested on Node.
 */

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const pad = (n: number) => String(n).padStart(2, "0");

/** "+05:30" → 330, "-03:00" → -180; 0 for anything else. */
export function parseOffset(text: unknown): number {
  const m = /^([+-])(\d{1,2}):?(\d{2})$/.exec(typeof text === "string" ? text.trim() : "");
  if (!m) return 0;
  const minutes = Number(m[2]) * 60 + Number(m[3]);
  return m[1] === "-" ? -minutes : minutes;
}

/** "15:00" or "3:00p" for a moment, in the zone `offset` minutes from UTC. */
export function clockTime(ms: number, offset: number, hour24: boolean): string {
  const d = new Date(ms + offset * 60_000);
  const h = d.getUTCHours();
  const m = pad(d.getUTCMinutes());
  if (hour24) return `${pad(h)}:${m}`;
  return `${h % 12 === 0 ? 12 : h % 12}:${m}${h < 12 ? "a" : "p"}`;
}

/** "Sun" for a moment, in the zone `offset` minutes from UTC. */
export function weekday(ms: number, offset: number): string {
  return DAYS[new Date(ms + offset * 60_000).getUTCDay()];
}

/** "6 Dec" for a moment, in the zone `offset` minutes from UTC. */
export function dayMonth(ms: number, offset: number): string {
  const d = new Date(ms + offset * 60_000);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** Midnight of the local day, as a count of days, to compare "today" and "tomorrow". */
function dayNumber(ms: number, offset: number): number {
  return Math.floor((ms + offset * 60_000) / 86_400_000);
}

/** "Today 15:00", "Tmrw 15:00", "Sun 15:00" within a week, "14 Mar" further out. */
export function whenText(ms: number, now: number, offset: number, hour24: boolean): string {
  const days = dayNumber(ms, offset) - dayNumber(now, offset);
  const time = clockTime(ms, offset, hour24);
  if (days === 0) return `Today ${time}`;
  if (days === 1) return `Tmrw ${time}`;
  if (days > 1 && days < 7) return `${weekday(ms, offset)} ${time}`;
  return dayMonth(ms, offset);
}

/**
 * Time left, as short as the front display needs: "12d 4h", "2d 04h", "4h 13m", "13:05" (minutes and seconds in the
 * last hour), "0:00" once it is reached.
 */
export function countdown(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86_400);
  const h = Math.floor((s % 86_400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${pad(h)}h`;
  if (h > 0) return `${h}h ${pad(m)}m`;
  return `${m}:${pad(s % 60)}`;
}

/** "in 2h 13m" in words for the back display: "in 3 days", "in 2h 13m", "in 13 min", "now". */
export function inWords(ms: number): string {
  const min = Math.ceil(ms / 60_000);
  if (min <= 0) return "now";
  if (min < 60) return `in ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 48) return `in ${h}h ${pad(min % 60)}m`;
  return `in ${Math.floor(h / 24)} days`;
}

/** The redraw the countdown needs next: every second in its last hour, else on the next whole minute. */
export function nextTick(left: number, now: number): number {
  if (left > 0 && left <= 3_600_000) return 1000 - (now % 1000) + 10;
  return 60_000 - (now % 60_000) + 10;
}
