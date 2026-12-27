import { dayKey, dowLabel, mdLabel, minuteOfDay, zonedToEpochMin } from './tz';

export type Win = { start: number; end: number };
export type Day = { date: string; windows: Win[] };
export type Person = { id: string; name: string; tz: string; responded: boolean; slots: number[] };
export type Ev = { id: string; title: string; organizerName: string; tz: string; days: Day[]; slots: number[]; slotMinutes: number; finalSlot: number | null };
export const SLOT_LENGTHS = [15, 30, 45, 60, 90, 120];
export const lengthLabel = (m: number) => (m < 60 ? `${m} minutes` : m === 60 ? '1 hour' : m === 90 ? '1 hour 30 minutes' : `${m / 60} hours`);

/** The start of every time offered by the event, as epoch minutes. Each lasts `len` minutes and must fit inside its range. */
export function buildSlots(days: Day[], tz: string, len = 30) {
  const out = new Set<number>();
  for (const d of days) for (const w of d.windows) for (let m = w.start; m + len <= w.end; m += len) out.add(zonedToEpochMin(d.date, m, tz));
  return [...out].sort((a, b) => a - b);
}

export type Col = { key: string; dow: string; md: string; first: number; byMin: Map<number, number> };
export type Layout = { cols: Col[]; rows: { min: number; gap: boolean }[] };
/** Slots laid out for a viewer: one column per local day, one row per local time of day. */
export function layout(slots: number[], tz: string, len = 30): Layout {
  const cols = new Map<string, Col>();
  const mins = new Set<number>();
  for (const t of slots) {
    const key = dayKey(t, tz), min = minuteOfDay(t, tz);
    let c = cols.get(key);
    if (!c) { c = { key, dow: dowLabel(t, tz), md: mdLabel(t, tz), first: t, byMin: new Map() }; cols.set(key, c); }
    c.byMin.set(min, t);
    mins.add(min);
  }
  const sorted = [...mins].sort((a, b) => a - b);
  return { cols: [...cols.values()].sort((a, b) => a.first - b.first), rows: sorted.map((min, i) => ({ min, gap: i > 0 && min - sorted[i - 1] > len })) };
}

export function tally(people: Person[]) {
  const counts = new Map<number, number>();
  for (const p of people) if (p.responded) for (const s of p.slots) counts.set(s, (counts.get(s) || 0) + 1);
  return counts;
}
/** The earliest slot with the most people, plus how many other slots tie with it. */
export function bestOf(slots: number[], counts: Map<number, number>) {
  let best: number | null = null, max = 0, ties = 0;
  for (const s of slots) {
    const n = counts.get(s) || 0;
    if (n > max) { max = n; best = s; ties = 0; } else if (n === max && n > 0) ties++;
  }
  return { slot: best, count: max, ties };
}
/** 0 = nobody, 6 = everybody. */
export const level = (n: number, total: number) => (n <= 0 || total <= 0 ? 0 : Math.max(1, Math.min(6, Math.round((n / total) * 6))));

const AVATAR = ['#B8402E', '#1F6B8F', '#7A3E9D', '#2A7445', '#A3476F', '#8A5A12', '#3D4FB8', '#5B6470', '#0F6E6E', '#9C3D1B', '#5A4BA8', '#70601A'];
export const avatarColor = (i: number) => AVATAR[i % AVATAR.length];
export function initials(name: string) {
  const w = name.trim().split(/\s+/).filter(Boolean);
  const a = w[0]?.[0] || '?', b = w.length > 1 ? w[w.length - 1][0] : '';
  return (a + b).toUpperCase();
}
