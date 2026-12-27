// Time zone maths on "epoch minutes" (minutes since 1970 UTC). Every slot is one such number.
const cache = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string, key: string, opts: Intl.DateTimeFormatOptions) {
  const k = tz + '|' + key;
  let f = cache.get(k);
  if (!f) { f = new Intl.DateTimeFormat('en-US', { timeZone: tz, ...opts }); cache.set(k, f); }
  return f;
}
function parts(epochMin: number, tz: string) {
  const o: Record<string, string> = {};
  for (const p of fmt(tz, 'parts', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' }).formatToParts(new Date(epochMin * 60000))) o[p.type] = p.value;
  return o;
}
/** Minutes that local time in `tz` is ahead of UTC at this instant. */
export function offsetMin(epochMin: number, tz: string) {
  const p = parts(epochMin, tz);
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute) / 60000 - epochMin;
}
/** The instant when clocks in `tz` read `minutes` past midnight on `date` (YYYY-MM-DD). */
export function zonedToEpochMin(date: string, minutes: number, tz: string) {
  const [y, m, d] = date.split('-').map(Number);
  const local = Date.UTC(y, m - 1, d, 0, minutes) / 60000;
  const first = local - offsetMin(local, tz);
  return local - offsetMin(first, tz);
}
export const dayKey = (t: number, tz: string) => { const p = parts(t, tz); return `${p.year}-${p.month}-${p.day}`; };
export const minuteOfDay = (t: number, tz: string) => { const p = parts(t, tz); return (+p.hour % 24) * 60 + +p.minute; };
export const timeLabel = (t: number, tz: string) => fmt(tz, 'time', { hour: 'numeric', minute: '2-digit' }).format(new Date(t * 60000));
export const dowLabel = (t: number, tz: string) => fmt(tz, 'dow', { weekday: 'short' }).format(new Date(t * 60000));
export const mdLabel = (t: number, tz: string) => fmt(tz, 'md', { month: 'short', day: 'numeric' }).format(new Date(t * 60000));
export const dayLabel = (t: number, tz: string) => `${dowLabel(t, tz)}, ${mdLabel(t, tz)}`;
export const clock = (min: number) => { const h = Math.floor(min / 60) % 24, m = min % 60; return `${(h % 12) || 12}:${m < 10 ? '0' : ''}${m} ${h < 12 ? 'AM' : 'PM'}`; };

function zoneName(tz: string, style: 'shortGeneric' | 'longGeneric' | 'short' | 'shortOffset', at = Date.now()) {
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: style as any }).formatToParts(new Date(at)).find((p) => p.type === 'timeZoneName')?.value || tz;
  } catch { return tz; }
}
/** Short label such as PT, ET or GMT+1. */
export function tzShort(tz: string, at?: number) {
  const g = zoneName(tz, 'shortGeneric', at);
  const out = g.length <= 5 && !/^GMT[+-]/.test(g) ? g : zoneName(tz, 'short', at);
  return /^GMT[+-]0$/.test(out) ? 'GMT' : out;
}
const city = (tz: string) => tz.split('/').pop()!.replace(/_/g, ' ');
/** Readable label such as "Pacific Time (PT)" or "London (GMT)". */
export function tzName(tz: string, at?: number) {
  const long = zoneName(tz, 'longGeneric', at), short = tzShort(tz, at);
  const head = /^GMT[+-]|Time$/.test(long) && !/^GMT/.test(long) ? long : city(tz);
  return head === short ? head : `${head} (${short})`;
}
export const detectTz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; } };
let zones: { tz: string; label: string }[] | null = null;
export function tzOptions() {
  if (zones) return zones;
  let ids: string[] = [];
  try { ids = (Intl as any).supportedValuesOf('timeZone'); } catch { /* old browser */ }
  if (!ids.length) ids = ['Pacific/Honolulu', 'America/Anchorage', 'America/Los_Angeles', 'America/Denver', 'America/Chicago', 'America/New_York', 'America/Sao_Paulo', 'UTC', 'Europe/London', 'Europe/Paris', 'Europe/Athens', 'Asia/Dubai', 'Asia/Kolkata', 'Asia/Singapore', 'Asia/Tokyo', 'Australia/Sydney', 'Pacific/Auckland'];
  if (!ids.includes('UTC')) ids.push('UTC');
  const now = Math.floor(Date.now() / 60000);
  zones = ids.map((tz) => ({ tz, off: offsetMin(now, tz), label: `${city(tz)} · ${zoneName(tz, 'shortOffset').replace(/^GMT[+-]0$/, 'GMT')}` }))
    .sort((a, b) => a.off - b.off || a.label.localeCompare(b.label)).map(({ tz, label }) => ({ tz, label }));
  return zones;
}

/** A compact range of clock minutes, such as "6:00–6:45 PM" or "11:30 AM–12:15 PM". */
export function clockRange(start: number, len: number) {
  const a = clock(start), b = clock(start + len);
  return a.slice(-2) === b.slice(-2) ? `${a.slice(0, -3)}–${b}` : `${a}–${b}`;
}
/** The same for an instant, in a time zone. */
export const rangeLabel = (t: number, len: number, tz: string) => clockRange(minuteOfDay(t, tz), len);
