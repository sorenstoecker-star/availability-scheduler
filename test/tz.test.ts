import { describe, it, expect } from 'vitest';
import { zonedToEpochMin, timeLabel, dayKey, tzShort, offsetMin } from '../src/tz';
import { buildSlots, layout, tally, bestOf, level, initials } from '../src/model';

describe('time zones', () => {
  it('converts a wall-clock time to the right instant', () => {
    const t = zonedToEpochMin('2027-01-13', 18 * 60 + 30, 'America/Los_Angeles');
    expect(new Date(t * 60000).toISOString()).toBe('2027-01-14T02:30:00.000Z');
    expect(timeLabel(t, 'America/New_York')).toBe('9:30 PM');
    expect(timeLabel(t, 'Europe/London')).toBe('2:30 AM');
    expect(dayKey(t, 'Europe/London')).toBe('2027-01-14');
  });
  it('handles daylight saving time', () => {
    const summer = zonedToEpochMin('2027-07-01', 12 * 60, 'America/New_York');
    expect(new Date(summer * 60000).toISOString()).toBe('2027-07-01T16:00:00.000Z');
    expect(offsetMin(summer, 'America/New_York')).toBe(-240);
    expect(offsetMin(zonedToEpochMin('2027-01-13', 0, 'Asia/Kolkata'), 'Asia/Kolkata')).toBe(330);
  });
  it('gives short zone labels', () => {
    expect(tzShort('America/Los_Angeles')).toBe('PT');
    expect(tzShort('UTC')).toBe('UTC');
  });
});

describe('slots', () => {
  const days = [{ date: '2027-01-13', windows: [{ start: 720, end: 810 }, { start: 1080, end: 1170 }] }];
  it('builds half-hour slots for several windows in one day', () => {
    const s = buildSlots(days, 'America/Los_Angeles');
    expect(s.map((t) => timeLabel(t, 'America/Los_Angeles'))).toEqual(['12:00 PM', '12:30 PM', '1:00 PM', '6:00 PM', '6:30 PM', '7:00 PM']);
  });
  it('lays slots out in the viewer\'s zone with a gap between windows', () => {
    const s = buildSlots(days, 'America/Los_Angeles');
    const pt = layout(s, 'America/Los_Angeles');
    expect(pt.cols).toHaveLength(1);
    expect(pt.rows.map((r) => r.gap)).toEqual([false, false, false, true, false, false]);
    expect(layout(s, 'Europe/London').cols.map((c) => c.key)).toEqual(['2027-01-13', '2027-01-14']);
  });
  it('finds the best time and colour level', () => {
    const s = buildSlots(days, 'America/Los_Angeles');
    const people = [{ id: 'a', name: 'A', tz: 'UTC', responded: true, slots: [s[4], s[5]] }, { id: 'b', name: 'B', tz: 'UTC', responded: true, slots: [s[4]] }, { id: 'c', name: 'C', tz: 'UTC', responded: false, slots: [] }];
    const b = bestOf(s, tally(people));
    expect(b).toEqual({ slot: s[4], count: 2, ties: 0 });
    expect(level(0, 8)).toBe(0); expect(level(1, 25)).toBe(1); expect(level(8, 8)).toBe(6);
    expect(initials('  maya   okafor ')).toBe('MO'); expect(initials('Cher')).toBe('C');
  });
});

describe('time length', () => {
  const days = [{ date: '2027-01-13', windows: [{ start: 720, end: 810 }, { start: 1080, end: 1170 }] }];
  const tz = 'America/Los_Angeles';
  it('splits each range into times of the chosen length', () => {
    expect(buildSlots(days, tz, 90).map((t) => timeLabel(t, tz))).toEqual(['12:00 PM', '6:00 PM']);
    expect(buildSlots(days, tz, 15)).toHaveLength(12);
    expect(buildSlots(days, tz, 45).map((t) => timeLabel(t, tz))).toEqual(['12:00 PM', '12:45 PM', '6:00 PM', '6:45 PM']);
  });
  it('drops a leftover that is too short, and offers nothing from a range that is too short', () => {
    expect(buildSlots(days, tz, 60).map((t) => timeLabel(t, tz))).toEqual(['12:00 PM', '6:00 PM']);
    expect(buildSlots(days, tz, 120)).toEqual([]);
  });
  it('only shows a gap between separate ranges', () => {
    expect(layout(buildSlots(days, tz, 45), tz, 45).rows.map((r) => r.gap)).toEqual([false, false, true, false]);
  });
});
