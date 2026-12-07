/**
 * The network calls the app makes, with plain `fetch`: the bar's own settings, time zone and displays, and the F1
 * data. The app sends one display request at a time and only the elements that changed since the last one: the
 * BUSY Bar handles requests one by one.
 */
import manifest from "./appmeta/manifest.json";

export const APP = manifest.id;

const API = `http://${__BUSY_ADDR__}/api`;

/** A display element as the draw API takes it. `id` is the key the BUSY Bar replaces elements by. */
export type Element = { readonly id: string; readonly type: string } & Record<string, unknown>;

function json(method: string, body: unknown): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

async function call(path: string, init: RequestInit): Promise<void> {
  const res = await fetch(`${API}${path}`, init);
  if (!res.ok) throw new Error(`${path} answered ${res.status}`);
}

/** GETs a JSON document; null on any failure (no network, a non-2xx answer, broken JSON). */
export async function readJson(url: string): Promise<unknown> {
  try {
    const res = await fetch(url);
    if (!res.ok) {
      console.log(`${APP}: ${url} answered ${res.status}`);
      return null;
    }
    return await res.json();
  } catch (err) {
    console.log(`${APP}: ${url}: ${String((err as Error)?.message ?? err)}`);
    return null;
  }
}

/**
 * GETs a text document; null on a failure. OpenF1 answers "no results" with a 404: that is an empty answer, "".
 */
export async function readText(url: string): Promise<string | null> {
  try {
    const res = await fetch(url);
    if (res.status === 404) return "";
    if (!res.ok) {
      console.log(`${APP}: ${url} answered ${res.status}`);
      return null;
    }
    return await res.text();
  } catch (err) {
    console.log(`${APP}: ${url}: ${String((err as Error)?.message ?? err)}`);
    return null;
  }
}

/** Reads the app's settings: field id → value, groups as nested objects. Null when the BUSY Bar has none. */
export async function readSettings(): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetch(`${API}/apps/settings?app_id=${encodeURIComponent(APP)}`);
    if (!res.ok) return null;
    const doc = (await res.json()) as { values?: unknown };
    return doc.values !== null && typeof doc.values === "object" ? (doc.values as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * Keeps the screens in step with the frame the app wants, one request at a time.
 * `show()` may be called as often as the state changes; frames that arrive while a request is out are merged into
 * the next one.
 */
export class Screen {
  private sent = new Map<string, string>();
  private wanted = new Map<string, Element>();
  private busy = false;
  private dirty = false;
  private closed = false;

  private readonly report: (err: unknown) => void;

  constructor(report: (err: unknown) => void) {
    this.report = report;
  }

  /** The whole frame: every element that should be on the two displays now. */
  show(elements: readonly Element[]): void {
    if (this.closed) return;
    this.wanted = new Map(elements.map((e) => [e.id, e]));
    this.dirty = true;
    void this.flush();
  }

  /** Forgets what was sent, so the next frame is drawn whole: firmware 1.3.1 clears the app's screen on Back. */
  invalidate(): void {
    this.sent = new Map();
  }

  /** Stops drawing. The BUSY Bar removes the app's elements itself once the app ends. */
  close(): void {
    this.closed = true;
  }

  private async flush(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      while (this.dirty && !this.closed) {
        this.dirty = false;
        const changed: Element[] = [];
        const next = new Map<string, string>();
        for (const [id, element] of this.wanted) {
          const text = JSON.stringify(element);
          next.set(id, text);
          if (this.sent.get(id) !== text) changed.push(element);
        }
        const gone: string[] = [];
        for (const id of this.sent.keys()) if (!next.has(id)) gone.push(id);

        try {
          if (gone.length > 0) {
            await call("/display/draw", json("DELETE", { application_name: APP, element_ids: gone }));
          }
          if (changed.length > 0) {
            await call("/display/draw", json("POST", { application_name: APP, priority: 50, elements: changed }));
          }
          this.sent = next;
        } catch (err) {
          // Draw everything again next time: the BUSY Bar may have kept only part of it.
          this.sent = new Map();
          this.report(err);
        }
      }
    } finally {
      this.busy = false;
    }
  }
}
