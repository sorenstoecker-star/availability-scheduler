import { h, icon, toast, copyText } from '../dom';
import { frame, go, setBar } from '../main';
import { api } from '../api';
import { getDraft, setDraft, setIdentity } from '../store';
import { buildSlots, lengthLabel, SLOT_LENGTHS, type Win } from '../model';
import { clock, clockRange, detectTz, tzName, tzOptions } from '../tz';

type Draft = { step: number; len: number; title: string; name: string; tz: string; dates: string[]; windows: Win[]; perDay: boolean; dayWins: Record<string, Win[]>; month: string; created?: { id: string } };
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const LABELS = ['Name it', 'Choose times', 'Share the link'];

export function create() {
  document.title = 'Create an event · FPV Ventures';
  const today = new Date();
  const d: Draft = { step: 0, len: 30, title: '', name: '', tz: detectTz(), dates: [], windows: [{ start: 18 * 60, end: 19 * 60 + 30 }], perDay: false, dayWins: {}, month: iso(today).slice(0, 7), ...(getDraft() || {}) };
  let errors: Record<string, string> = {};
  let busy = false, failure = '';
  const save = () => setDraft(d);

  function stepper() {
    return h('ol', { class: 'steps', 'aria-label': `Step ${d.step + 1} of 3` }, LABELS.map((t, i) =>
      h('li', { class: i < d.step ? 'done' : '', 'aria-current': i === d.step ? 'step' : null },
        i < d.step && d.step < 2
          ? h('button', { type: 'button', 'aria-label': `Back to step ${i + 1}: ${t}`, onclick: () => { d.step = i; save(); render(); } }, icon('check', 16, 3), t)
          : [i < d.step ? icon('check', 16, 3) : h('span', null, i + 1), t])));
  }
  function field(id: string, label: string, key: 'title' | 'name', help?: string, max = 80) {
    const input = h('input', { class: 'input', id, value: d[key], maxlength: max, autocomplete: key === 'name' ? 'name' : 'off', 'aria-invalid': errors[key] ? 'true' : null, 'aria-describedby': errors[key] ? id + '-err' : null,
      oninput: (e: any) => { d[key] = e.target.value; save(); } });
    return h('div', { class: 'field' }, h('label', { for: id }, label), input,
      errors[key] ? h('div', { class: 'err', id: id + '-err' }, icon('alert', 16), errors[key]) : help && h('div', { class: 'help' }, help));
  }
  const bar = (...kids: any[]) => h('div', { class: 'actionbar pinned row' }, kids);

  function step1(main: HTMLElement) {
    const next = () => {
      errors = {};
      if (!d.title.trim()) errors.title = 'Give the event a name, such as "Team lunch".';
      if (!d.name.trim()) errors.name = 'Add your name so people know who is asking.';
      if (Object.keys(errors).length) { render(); (document.querySelector('[aria-invalid=true]') as HTMLElement)?.focus(); return; }
      d.step = 1; save(); render();
    };
    main.append(stepper(), h('h1', null, 'Name your event'),
      h('form', { class: 'glass roomy stack', novalidate: true, onsubmit: (e: Event) => { e.preventDefault(); next(); } },
        field('ev-title', 'Event name', 'title', undefined, 120),
        field('ev-name', 'Your name', 'name', 'People who open the link will see who set this up.'),
        h('button', { type: 'submit', class: 'sr', tabindex: '-1', 'aria-hidden': 'true' }, 'Next')),
      bar(h('button', { class: 'btn primary', type: 'button', onclick: next }, 'Next: choose times', icon('right', 18, 2.6)),
        h('a', { class: 'btn ghost', href: '/', 'data-link': true }, 'Cancel')));
  }

  function timeSelect(id: string, value: number, from: number, to: number, on: (v: number) => void) {
    const s = h('select', { class: 'input', id, onchange: (e: any) => on(+e.target.value) }) as HTMLSelectElement;
    const by = d.len % 30 ? 15 : 30;
    for (let m = from; m <= to; m += by) s.append(h('option', { value: m, selected: m === value }, m === 1440 ? '12:00 AM (midnight)' : clock(m)));
    if (!s.querySelector('option[selected]')) s.prepend(h('option', { value, selected: true }, clock(value)));
    return s;
  }
  /** Shows the organizer exactly which times a range turns into, such as 6:00–6:45 PM. */
  function offers(w: Win) {
    const all: string[] = [];
    for (let m = w.start; m + d.len <= w.end; m += d.len) all.push(clockRange(m, d.len));
    if (!all.length) return h('div', { class: 'offers none' }, icon('alert', 15), `Shorter than ${lengthLabel(d.len)}, so this range offers nothing.`);
    const shown = all.length > 5 ? [...all.slice(0, 3), `and ${all.length - 4} more`, all[all.length - 1]] : all;
    const left = (w.end - w.start) % d.len;
    return h('div', { class: 'offers' }, h('span', { class: 'lead' }, all.length === 1 ? 'People can choose:' : 'People choose from:'), shown.map((x) => h('span', { class: x.startsWith('and') ? 'etc' : 'pill' }, x)),
      left > 0 && h('span', { class: 'etc' }, `(last ${left} min unused)`));
  }
  function windowsEditor(list: Win[], key: string, changed: () => void) {
    const rows = list.map((w, i) => h('div', { class: 'win', role: 'group', 'aria-label': `Time range ${i + 1}` },
      h('div', { class: 'field' }, h('label', { for: `${key}s${i}` }, 'From'), timeSelect(`${key}s${i}`, w.start, 0, 1410, (v) => { w.start = v; if (w.end < v + d.len) w.end = Math.min(1440, v + Math.max(60, d.len)); changed(); })),
      h('div', { class: 'field' }, h('label', { for: `${key}e${i}` }, 'To'), timeSelect(`${key}e${i}`, w.end, w.start + (d.len % 30 ? 15 : 30), 1440, (v) => { w.end = v; changed(); })),
      h('button', { class: 'iconbtn', type: 'button', 'aria-label': `Remove time range ${i + 1}`, disabled: list.length === 1, title: list.length === 1 ? 'Each day needs at least one time range' : null, onclick: () => { list.splice(i, 1); changed(); } }, icon('x', 18, 2.6)),
      offers(w)));
    const add = h('button', { class: 'btn ghost', type: 'button', style: 'align-self: flex-start', onclick: () => {
      const last = list[list.length - 1];
      const start = Math.min(1380, last.end + 60 > 1380 ? 0 : last.end + 60);
      list.push({ start, end: Math.min(1440, start + Math.max(60, d.len)) }); changed();
    } }, icon('plus', 18, 2.6), 'Add another time range');
    return [rows, add];
  }
  const dayWindows = (date: string) => (d.perDay && d.dayWins[date]) || d.windows;
  const days = () => [...d.dates].sort().map((date) => ({ date, windows: dayWindows(date) }));

  function step2(main: HTMLElement) {
    const [y, m] = d.month.split('-').map(Number);
    const first = new Date(y, m - 1, 1), count = new Date(y, m, 0).getDate(), todayIso = iso(today);
    const monthName = first.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    const shift = (n: number) => { const x = new Date(y, m - 1 + n, 1); d.month = iso(x).slice(0, 7); save(); render(); };
    let paint: boolean | null = null;
    const setDay = (date: string, on: boolean, btn: HTMLElement) => {
      const has = d.dates.includes(date);
      if (on === has) return;
      d.dates = on ? [...d.dates, date] : d.dates.filter((x) => x !== date);
      btn.setAttribute('aria-pressed', String(on)); save(); summary();
    };
    const cal = h('div', { class: 'cal' }, ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((x) => h('div', { class: 'dow', 'aria-hidden': 'true' }, x)), Array.from({ length: first.getDay() }, () => h('div')));
    for (let n = 1; n <= count; n++) {
      const date = `${d.month}-${String(n).padStart(2, '0')}`;
      const label = new Date(y, m - 1, n).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
      const b = h('button', { type: 'button', 'aria-pressed': String(d.dates.includes(date)), 'aria-label': label, disabled: date < todayIso,
        onpointerdown: (e: PointerEvent) => { if (e.pointerType === 'mouse') { paint = !d.dates.includes(date); setDay(date, paint, b); } },
        onpointerenter: (e: PointerEvent) => { if (e.pointerType === 'mouse' && e.buttons === 1 && paint !== null) setDay(date, paint, b); },
        onclick: () => { if (paint !== null) { paint = null; if (d.perDay) render(); return; } setDay(date, !d.dates.includes(date), b); if (d.perDay) render(); } }, n);
      cal.append(b);
    }
    const sum = h('div', { class: 'help', style: 'font-weight: 600', 'aria-live': 'polite' });
    function summary() {
      const n = buildSlots(days(), d.tz, d.len).length, dn = d.dates.length;
      sum.textContent = dn === 0 ? 'No days chosen yet.' : `${dn} ${dn === 1 ? 'day' : 'days'}${d.perDay ? '' : `, ${d.windows.length} time ${d.windows.length === 1 ? 'range' : 'ranges'} a day`}: ${n} ${n === 1 ? 'time' : 'times'} of ${lengthLabel(d.len)} in total.${short() ? ' Some ranges are shorter than that, so they offer nothing.' : ''}`;
    }
    const changed = () => { save(); render(); };
    const short = () => days().some((x) => x.windows.some((w) => w.end - w.start < d.len));
    const lenSel = h('select', { class: 'input', id: 'slot-len', onchange: (e: any) => { d.len = +e.target.value; changed(); } }, SLOT_LENGTHS.map((m) => h('option', { value: m, selected: m === d.len }, lengthLabel(m))));
    const tzSel = h('select', { class: 'input', id: 'org-tz', onchange: (e: any) => { d.tz = e.target.value; changed(); } }, tzOptions().map((z) => h('option', { value: z.tz, selected: z.tz === d.tz }, z.label)));
    const perDay = d.perDay ? [...d.dates].sort().map((date) => {
      if (!d.dayWins[date]) d.dayWins[date] = d.windows.map((w) => ({ ...w }));
      const [yy, mm, dd] = date.split('-').map(Number);
      return h('div', { class: 'daywin' }, h('div', { class: 'label head', style: 'font-size: 17px' }, new Date(yy, mm - 1, dd).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })), windowsEditor(d.dayWins[date], 'd' + date, changed));
    }) : null;
    const next = async () => {
      failure = '';
      const ds = days(), slots = buildSlots(ds, d.tz, d.len);
      if (!ds.length) failure = 'Choose at least one day on the calendar.';
      else if (!slots.length) failure = `Every time range is shorter than ${lengthLabel(d.len)}. Make a range longer, or choose a shorter length.`;
      else if (slots.length > 1500) failure = `That is ${slots.length} times, and the most an event can offer is 1,500. Choose fewer days, shorter time ranges, or a longer length.`;
      if (failure) { render(); document.getElementById('create-err')?.focus(); return; }
      busy = true; render();
      try {
        const r = await api.create({ title: d.title, organizerName: d.name, tz: d.tz, days: ds, slots, slotMinutes: d.len });
        setIdentity(r.id, { pid: r.participant.id, token: r.participant.token, admin: r.adminToken, tz: d.tz, title: d.title.trim(), seen: Date.now() });
        d.created = { id: r.id }; d.step = 2; save();
      } catch (e: any) { failure = e.message; }
      busy = false; render();
      if (failure) document.getElementById('create-err')?.focus();
    };
    main.append(stepper(), h('h1', null, 'Choose the times to offer'),
      failure && h('div', { class: 'banner error', role: 'alert', id: 'create-err', tabindex: '-1' }, icon('alert', 22), h('div', null, h('strong', null, 'The event wasn\'t created'), failure)),
      h('div', { class: 'cols' },
        h('section', { class: 'glass main stack', style: 'flex: 1 1 320px', 'aria-label': 'Days' },
          h('div', { class: 'row', style: 'justify-content: space-between' },
            h('button', { class: 'iconbtn round', type: 'button', 'aria-label': 'Previous month', disabled: d.month <= iso(today).slice(0, 7), onclick: () => shift(-1) }, icon('left', 20, 2.6)),
            h('h2', { 'aria-live': 'polite' }, monthName),
            h('button', { class: 'iconbtn round', type: 'button', 'aria-label': 'Next month', onclick: () => shift(1) }, icon('right', 20, 2.6))),
          cal, h('div', { class: 'help' }, 'Tap the days you want. With a mouse you can also drag across several.')),
        h('section', { class: 'glass side stack', style: 'flex: 1 1 320px', 'aria-label': 'Times of day' },
          h('div', null, h('h2', null, 'Times of day'), h('div', { class: 'help', style: 'padding-top: 4px; font-size: 14px; color: var(--muted)' }, 'Offer one time range or several on the same day, such as lunch and early evening. People are only asked about these times.')),
          h('div', { class: 'field' }, h('label', { for: 'slot-len' }, 'Length of each time'), lenSel,
            h('div', { class: 'help' }, 'Each range is split into times of this length for people to choose from.')),
          d.perDay ? perDay : windowsEditor(d.windows, 'w', changed),
          h('button', { class: 'linkbtn', type: 'button', 'aria-pressed': String(d.perDay), onclick: () => { d.perDay = !d.perDay; changed(); } }, d.perDay ? 'Use the same times every day' : 'Use different times on some days'),
          h('div', { class: 'field', style: 'border-top: 2px dashed var(--line); padding-top: var(--s4)' }, h('label', { for: 'org-tz' }, 'Your time zone'), tzSel,
            h('div', { class: 'help' }, `You're choosing in ${tzName(d.tz)}. Each person sees these times in their own time zone.`)),
          sum)),
      bar(h('button', { class: 'btn ghost only-wide', type: 'button', onclick: () => { d.step = 0; save(); render(); } }, icon('left', 18, 2.6), 'Back'),
        h('button', { class: 'btn primary', type: 'button', disabled: busy, onclick: next }, busy ? [icon('spin', 18), 'Creating your event…'] : ['Create event and get the link', icon('right', 18, 2.6)]),
        h('button', { class: 'btn ghost only-phone', type: 'button', onclick: () => { d.step = 0; save(); render(); } }, icon('left', 18, 2.6), 'Back')));
    summary();
  }

  function step3(main: HTMLElement) {
    const id = d.created!.id, url = `${location.origin}/e/${id}`;
    const copy = async () => { toast((await copyText(url)) ? 'Link copied. Paste it wherever your group talks.' : 'Copying is blocked here. Select the link and copy it by hand.'); };
    main.append(stepper(), h('h1', null, 'Your event is ready to share'),
      h('p', { class: 'muted', style: 'font-size: 17px' }, `${d.title} · ${d.dates.length} ${d.dates.length === 1 ? 'day' : 'days'} · times set in ${tzName(d.tz)}`),
      h('div', { class: 'glass roomy stack' },
        h('div', { class: 'field' }, h('label', { for: 'share-link' }, 'Link to share'), h('input', { class: 'input', id: 'share-link', readonly: true, value: url, onfocus: (e: any) => e.target.select() })),
        h('div', { class: 'row', style: 'gap: 10px; align-items: flex-start; font-size: 14px; color: var(--muted)' }, icon('link', 18), h('span', { style: 'flex: 1; min-width: 0' }, 'Anyone with the link can add their times, shown in their own time zone. No sign-up needed. This browser remembers you as the organizer, so open the event here to finalize a time.'))),
      bar(h('button', { class: 'btn primary', type: 'button', onclick: copy }, icon('copy', 19), 'Copy link'),
        h('a', { class: 'btn ghost', href: `/e/${id}?view=mine`, 'data-link': true, onclick: () => setDraft(null) }, 'Add my availability')));
  }

  function render() {
    const main = frame(d.step === 1 ? 'mid' : 'narrow');
    setBar(true);
    if (d.step === 2 && d.created) step3(main); else if (d.step === 1) step2(main); else step1(main);
  }
  render();
  return () => { if (d.created) setDraft(null); };
}
