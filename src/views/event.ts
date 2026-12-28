import { h, icon, toast, copyText } from '../dom';
import { frame, setBar, statusChip } from '../main';
import { api, ApiError, type Snapshot } from '../api';
import { getIdentity, setIdentity, forgetEvent, celebrated, markCelebrated } from '../store';
import { layout, tally, bestOf, level, avatarColor, initials, lengthLabel, type Person, type Col } from '../model';
import { clockRange, rangeLabel, dayKey, dayLabel, detectTz, dowLabel, timeLabel, tzName, tzOptions, tzShort } from '../tz';
import { party } from '../party';

type View = 'mine' | 'everyone' | 'people';

export function eventPage(id: string) {
  // One day at a time is for phones only. A narrow window on a computer still shows every day side by side.
  const mq = matchMedia('(max-width: 479px), (max-width: 767px) and (hover: none)'), stackedMq = matchMedia('(max-width: 1023px)');
  const status = statusChip();
  let snap: Snapshot | null = null, loadErr: ApiError | null = null, slow = false;
  let me = getIdentity(id);
  let tz = me.tz || detectTz();
  let view = (new URLSearchParams(location.search).get('view') || '') as View | '';
  let draft = new Set<number>(), dirty = false, name = '', nameErr = '', saveErr = '', saving = false;
  let sel: number | null = null, dayPick: string | null = null, flash = '';
  let alive = true, sig = '';
  let refreshEveryone: (() => void) | null = null;
  let showDone = false;

  const people = () => snap!.participants;
  const mine = () => (me.pid ? people().find((p) => p.id === me.pid) : undefined);
  const isAdmin = () => !!me.admin;
  const remember = () => setIdentity(id, me);
  const url = () => `${location.origin}/e/${id}`;
  const copyLink = async () => toast((await copyText(url())) ? 'Link copied. Paste it wherever your group talks.' : `Copying is blocked here. The link is ${url()}`);

  async function load(first = false) {
    try {
      const next = await api.get(id);
      if (!alive) return;
      const s = JSON.stringify(next);
      const changed = s !== sig;
      sig = s; snap = next; loadErr = null;
      me = { ...me, title: next.event.title, seen: Date.now(), final: next.event.finalSlot != null }; remember();
      if (first) {
        const p = mine();
        if (me.pid && !p) { me = { admin: me.admin, tz: me.tz }; remember(); }
        if (p) { draft = new Set(p.slots); name = p.name; if (!me.tz) tz = p.tz; }
        if (!view) view = (p && p.responded) || snap.event.finalSlot != null ? 'everyone' : 'mine';
        render();
      } else if (changed) {
        const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName || '');
        if (view === 'everyone' && refreshEveryone && snap.event.finalSlot == null) refreshEveryone();
        else if (view === 'mine' ? snap.event.finalSlot != null : !typing) render();
      }
    } catch (e: any) {
      if (!alive || !first) return;
      if (e instanceof ApiError && e.status === 404) forgetEvent(id);
      loadErr = e instanceof ApiError ? e : new ApiError(0, 'offline', 'You seem to be offline. Check your connection, then try again.');
      render();
    }
  }

  function setView(v: View) {
    view = v; history.replaceState(null, '', `/e/${id}?view=${v}`); render();
    document.getElementById('main')?.focus({ preventScroll: true }); scrollTo(0, 0);
  }
  function setTz(v: string) {
    tz = v; me.tz = v; remember(); dayPick = null;
    if (me.pid && me.token) api.update(id, me.pid, { tz: v }, me.token).then((s) => { snap = s; sig = JSON.stringify(s); }).catch(() => {});
    render();
  }
  function tzSelect(idAttr: string, value: string, onchange: (v: string) => void, label?: string) {
    const opts = tzOptions();
    const list = opts.some((z) => z.tz === value) ? opts : [{ tz: value, label: value }, ...opts];
    return h('select', { id: idAttr, class: label ? null : 'input', 'aria-label': label, onchange: (e: any) => onchange(e.target.value) }, list.map((z) => h('option', { value: z.tz, selected: z.tz === value }, z.label)));
  }
  function updateStatus() {
    const wide = !mq.matches, p = snap && mine();
    if (snap?.event.finalSlot != null) status.set('final', 'Final time chosen');
    else if (saving) status.set('saving', 'Saving…');
    else if (saveErr) status.set('error', 'Not saved');
    else if (dirty) status.set('dirty', 'Not saved yet');
    else if (p?.responded) status.set('saved', wide ? 'Your availability is saved' : 'Saved');
    else status.set('idle', wide ? 'You haven\'t responded yet' : 'No response yet');
  }

  // ---------- shared pieces
  const avatar = (p: Person, lg = false) => h('span', { class: 'avatar' + (p.responded ? '' : ' ghost') + (lg ? ' lg' : ''), style: `background: ${avatarColor(people().indexOf(p))}`, 'aria-hidden': 'true' }, initials(p.name));
  const localTime = (p: Person, t: number) => `${timeLabel(t, p.tz)} ${tzShort(p.tz, t * 60000)}${dayKey(t, p.tz) !== dayKey(t, tz) ? `, ${dowLabel(t, p.tz)}` : ''}`;
  const personEl = (p: Person, t?: number | null) => h('div', { class: 'person' }, avatar(p), h('span', { class: 'n' }, p.name, t != null && h('small', null, localTime(p, t))));
  function groups(t: number, words: [string, string, string]) {
    const yes = people().filter((p) => p.responded && p.slots.includes(t)), no = people().filter((p) => p.responded && !p.slots.includes(t)), wait = people().filter((p) => !p.responded);
    const g = (cls: string, ic: string, label: string, list: Person[]) => list.length > 0 && h('section', { class: 'group ' + cls }, h('h3', null, icon(ic, 18, ic === 'clock' ? 2.4 : 3), `${label} · ${list.length}`), h('div', { class: 'plist' }, list.map((p) => personEl(p, t))));
    return [g('yes', 'check', words[0], yes), g('no', 'x', words[1], no), g('wait', 'clock', words[2], wait)];
  }
  const len = () => snap!.event.slotMinutes || 30;
  const rowLabel = (t: number) => rangeLabel(t, len(), tz);
  const range = (t: number) => `${timeLabel(t, tz)} to ${timeLabel(t + len(), tz)}`;
  function tabs() {
    const tab = (v: View, label: string) => h('a', { href: `/e/${id}?view=${v}`, 'aria-current': view === v ? 'page' : null, onclick: (e: Event) => { e.preventDefault(); if (view !== v) setView(v); } }, label);
    return h('nav', { class: 'tabs', 'aria-label': 'Event views' }, tab('mine', 'My availability'), tab('everyone', 'Everyone\'s availability'));
  }
  function currentCol(cols: Col[], prefer?: number | null) {
    return cols.find((c) => c.key === dayPick) || (prefer != null && cols.find((c) => c.key === dayKey(prefer, tz))) || cols[0];
  }
  function dayChips(cols: Col[], cur: Col, extra: (c: Col) => { sub: string; star?: boolean; tick?: boolean; say?: string }) {
    return cue(h('div', { class: 'daychips', role: 'group', 'aria-label': 'Choose a day' }, cols.map((c) => {
      const x = extra(c);
      return h('button', { type: 'button', 'aria-pressed': String(c === cur), 'aria-label': `${c.dow}, ${c.md}${x.say ? ', ' + x.say : ''}${x.star ? ', has the best time' : ''}`, onclick: () => { dayPick = c.key; if (view === 'everyone') sel = null; render(); (document.querySelector('.daychips [aria-pressed=true]') as HTMLElement)?.focus(); } },
        h('b', null, c.dow), h('span', null, x.sub), x.star && h('span', { class: 'star' }, icon('star', 11)), h('span', { class: 'tick', hidden: !x.tick }, icon('check', 11, 3.4)));
    })));
  }
  /** Shows a fade on the right edge while there is more to scroll to, and brings the chosen day into view. */
  function cue(el: HTMLElement) {
    const paint = () => { el.classList.toggle('more', el.scrollWidth - el.clientWidth - el.scrollLeft > 4); el.classList.toggle('scrolls', el.scrollWidth - el.clientWidth > 4); };
    el.addEventListener('scroll', paint, { passive: true });
    requestAnimationFrame(() => {
      const on = el.querySelector('[aria-pressed=true]') as HTMLElement | null;
      if (on && el.classList.contains('daychips')) el.scrollLeft = on.offsetLeft - (el.clientWidth - on.offsetWidth) / 2;
      paint();
    });
    return el;
  }
  /** One grid for both layouts: every day side by side, or (on phones) a single day as a list. */
  function grid(cols: Col[], rows: { min: number; gap: boolean }[], one: boolean, label: string, cell: (t: number, r: number, c: number) => HTMLElement) {
    const g = h('div', { class: 'grid' + (one ? ' one' : ''), style: `--n: ${cols.length}`, role: 'group', 'aria-label': label });
    if (!one) g.append(h('div', { class: 'time' }), ...cols.map((c) => h('div', { class: 'colhead' }, h('b', null, c.dow), h('span', null, c.md))));
    let prev: number | null = null;
    rows.forEach((row, r) => {
      if (one && !cols[0].byMin.has(row.min)) return;
      if (prev != null && row.min - prev > len()) g.append(h('div', { class: 'gap', 'aria-hidden': 'true' }));
      prev = row.min;
      if (!one) g.append(h('div', { class: 'time' }, clockRange(row.min, len())));
      cols.forEach((col, c) => { const t = col.byMin.get(row.min); g.append(t == null ? h('div', { class: 'none', 'aria-hidden': 'true' }) : cell(t, r, c)); });
    });
    return g;
  }
  function neighbour(from: HTMLElement, key: string): HTMLElement | null {
    const g = from.closest('.grid')!;
    if (g.classList.contains('one')) {
      const all = [...g.querySelectorAll<HTMLElement>('.slot')], i = all.indexOf(from);
      return key === 'ArrowDown' ? all[i + 1] : key === 'ArrowUp' ? all[i - 1] : null;
    }
    let r = +from.dataset.r!, c = +from.dataset.c!;
    const dr = key === 'ArrowDown' ? 1 : key === 'ArrowUp' ? -1 : 0, dc = key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : 0;
    for (let i = 0; i < 80; i++) { r += dr; c += dc; if (r < 0 || c < 0 || r > 200 || c > 80) return null; const n = g.querySelector<HTMLElement>(`.slot[data-r="${r}"][data-c="${c}"]`); if (n) return n; }
    return null;
  }

  /** On wide screens, whichever column is shorter stays in view while the longer one scrolls. */
  function balance() {
    requestAnimationFrame(() => {
      const m = document.querySelector('.cols > .main') as HTMLElement | null, s = document.querySelector('.cols > .side') as HTMLElement | null;
      if (!m || !s) return;
      m.classList.remove('stick'); s.classList.remove('stick');
      if (stackedMq.matches) return;
      const room = innerHeight - 100, short = m.offsetHeight < s.offsetHeight ? m : s;
      if (short.offsetHeight <= room && Math.abs(m.offsetHeight - s.offsetHeight) > 40) short.classList.add('stick');
    });
  }

  // ---------- my availability
  function mineView(main: HTMLElement) {
    const { event } = snap!, lay = layout(event.slots, tz, len()), one = mq.matches;
    const cur = currentCol(lay.cols);
    const count = h('span', { class: 'head', style: 'font-size: 20px' }), state = h('span', { class: 'muted' });
    const paintMeta = () => { const n = draft.size; count.textContent = `${n} ${n === 1 ? 'time' : 'times'} selected`; state.textContent = saving ? 'Saving…' : dirty ? 'Not saved yet' : mine()?.responded ? 'Saved' : 'Not saved yet'; updateStatus(); };
    let chips: HTMLElement | null = null;
    const set = (t: number, on: boolean, btn?: HTMLElement | null) => {
      if (draft.has(t) === on) return;
      on ? draft.add(t) : draft.delete(t); dirty = true; saveErr = '';
      const b = btn || main.querySelector<HTMLElement>(`.slot[data-t="${t}"]`);
      if (b) { b.setAttribute('aria-pressed', String(on)); b.classList.add('tap'); setTimeout(() => b.classList.remove('tap'), 130); }
      if (chips) { const k = dayKey(t, tz), i = lay.cols.findIndex((c) => c.key === k), tick = chips.children[i]?.querySelector('.tick') as HTMLElement | null; if (tick) { tick.hidden = freeIn(lay.cols[i]) === 0; chips.children[i].setAttribute('aria-label', chipSay(lay.cols[i])); } }
      if (dayHead) dayHead.textContent = headText();
      paintMeta();
    };
    const freeIn = (c: Col) => [...c.byMin.values()].filter((t) => draft.has(t)).length;
    const chipSay = (c: Col) => `${c.dow}, ${c.md}, ${freeIn(c)} selected`;
    const headText = () => { const n = freeIn(cur); return `${dayLabel(cur.first, tz)} · ${n} of ${cur.byMin.size} selected`; };
    const dayHead = one ? h('h2', { class: 'dayhead' }) : null;
    if (dayHead) dayHead.textContent = headText();
    let mouseMode: boolean | null = null, painted = -1e9;
    const cell = (t: number, r: number, c: number) => h('button', { class: 'slot mine', type: 'button', 'data-t': t, 'data-r': r, 'data-c': c, 'aria-pressed': String(draft.has(t)), 'aria-label': `${dayLabel(t, tz)}, ${range(t)}` },
      h('span', { class: 't' }, rowLabel(t)), h('span', { class: 'on' }, icon('check', 16, 3), h('span', { class: 'word' }, 'Available')), h('span', { class: 'off' }, h('span', { class: 'plus' }, icon('plus', 15, 2.4)), h('span', { class: 'word' }, 'Tap to add')));
    const g = grid(one ? [cur] : lay.cols, lay.rows, one, 'Your availability. Press Space to mark a time as free.', cell);
    const slotAt = (x: number, y: number) => (document.elementFromPoint(x, y) as HTMLElement | null)?.closest?.('.slot.mine') as HTMLElement | null;
    // Mouse and pen: press and drag paints straight away.
    g.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch' || e.button !== 0) return;
      const b = (e.target as HTMLElement).closest('.slot.mine') as HTMLElement | null; if (!b) return;
      mouseMode = !draft.has(+b.dataset.t!); set(+b.dataset.t!, mouseMode, b); painted = performance.now();
    });
    g.addEventListener('pointermove', (e) => { if (mouseMode === null || e.pointerType === 'touch') return; if (e.buttons !== 1) { mouseMode = null; return; } const b = slotAt(e.clientX, e.clientY); if (b) set(+b.dataset.t!, mouseMode, b); });
    const endMouse = () => { if (mouseMode !== null) painted = performance.now(); mouseMode = null; };
    addEventListener('pointerup', endMouse);
    // Touch: a tap toggles one time. Press and hold, then drag, paints several. A plain swipe still scrolls the page.
    let hold: any = null, touchMode: boolean | null = null, sx = 0, sy = 0;
    g.addEventListener('touchstart', (e) => {
      const b = (e.target as HTMLElement).closest('.slot.mine') as HTMLElement | null; if (!b || e.touches.length > 1) return;
      sx = e.touches[0].clientX; sy = e.touches[0].clientY;
      hold = setTimeout(() => { touchMode = !draft.has(+b.dataset.t!); set(+b.dataset.t!, touchMode, b); painted = performance.now(); navigator.vibrate?.(8); }, 260);
    }, { passive: true });
    g.addEventListener('touchmove', (e) => {
      const p = e.touches[0];
      if (touchMode === null) { if (Math.abs(p.clientX - sx) > 8 || Math.abs(p.clientY - sy) > 8) clearTimeout(hold); return; }
      e.preventDefault();
      const b = slotAt(p.clientX, p.clientY); if (b) set(+b.dataset.t!, touchMode, b);
    }, { passive: false });
    const endTouch = () => { clearTimeout(hold); hold = null; if (touchMode !== null) painted = performance.now(); touchMode = null; };
    g.addEventListener('touchend', endTouch); g.addEventListener('touchcancel', endTouch);
    g.addEventListener('contextmenu', (e) => { if (touchMode !== null || hold) e.preventDefault(); });
    g.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('.slot.mine') as HTMLElement | null; if (!b) return;
      // A click made by the keyboard (detail 0) always counts. One that only ends a press or drag does not.
      if (e.detail > 0 && performance.now() - painted < 450) return;
      set(+b.dataset.t!, !draft.has(+b.dataset.t!), b);
    });
    g.addEventListener('keydown', (e) => {
      const b = (e.target as HTMLElement).closest('.slot') as HTMLElement | null; if (!b || !e.key.startsWith('Arrow')) return;
      const n = neighbour(b, e.key); if (!n) return;
      e.preventDefault(); n.focus();
      if (e.shiftKey) set(+n.dataset.t!, draft.has(+b.dataset.t!), n);
    });

    const save = async () => {
      nameErr = name.trim() ? '' : 'Add your name so people know whose times these are.';
      if (nameErr) { render(); document.getElementById('who')?.focus(); return; }
      saving = true; saveErr = ''; render();
      try {
        const slots = [...draft];
        if (me.pid && me.token) snap = await api.update(id, me.pid, { name, tz, slots }, me.token);
        else { const r = await api.join(id, { name, tz, slots }); me = { ...me, pid: r.id, token: r.token, tz }; remember(); snap = { event: r.event, participants: r.participants }; }
        sig = JSON.stringify(snap); dirty = false; saving = false;
        flash = 'Saved. Here\'s how everyone lines up.'; sel = null; dayPick = null;
        setView('everyone');
      } catch (e: any) {
        saving = false; saveErr = e.message; render();
        document.getElementById('save-err')?.focus();
      }
    };
    const who = h('div', { class: 'glass stack' },
      h('div', { class: 'field' }, h('label', { for: 'who' }, 'Your name'),
        h('input', { class: 'input', id: 'who', value: name, maxlength: 80, autocomplete: 'name', placeholder: 'For example, Sam Rivera', 'aria-invalid': nameErr ? 'true' : null, 'aria-describedby': nameErr ? 'who-err' : null, oninput: (e: any) => { name = e.target.value; if (nameErr && name.trim()) { nameErr = ''; e.target.removeAttribute('aria-invalid'); document.getElementById('who-err')?.remove(); } if (mine() && name !== mine()!.name) { dirty = true; paintMeta(); } }, onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') save(); } }),
        nameErr && h('div', { class: 'err', id: 'who-err' }, icon('alert', 16), nameErr)),
      h('div', { class: 'help', style: 'font-size: 14px; color: var(--muted)' }, `Times are shown in ${tzName(tz)}. To change that, use the time zone menu at the top.`));
    const actions = h('div', { class: 'actionbar pinned' }, h('div', { class: 'meta', style: 'align-items: baseline' }, count, state),
      h('button', { class: 'btn primary wide', type: 'button', id: 'save', disabled: saving, onclick: save }, saving ? [icon('spin', 18), 'Saving…'] : 'Save my availability'),
      h('div', { class: 'help only-wide', style: 'font-size: 14px; color: var(--muted)' }, 'After saving you\'ll see how your times line up with everyone else\'s.'));
    chips = one && lay.cols.length > 1 ? dayChips(lay.cols, cur, (c) => ({ sub: c.md, tick: freeIn(c) > 0, say: `${freeIn(c)} selected` })) : null;
    main.append(
      saveErr && h('div', { class: 'banner error', role: 'alert', id: 'save-err', tabindex: '-1' }, icon('alert', 22), h('div', null, h('strong', null, 'Your availability wasn\'t saved'), `${saveErr} Your selections are still here.`)),
      h('div', { class: 'cols' },
        h('div', { class: 'main stack' }, stackedMq.matches && who, chips,
          h('div', { class: 'glass gridcard' }, dayHead, cue(h('div', { class: 'gridscroll' }, g)),
            h('div', { class: 'legend' }, one ? 'Tap a time, or press and hold, then drag across several. Scrolling still works.' : [h('span', null, 'Click a time, or drag across several. Click again to clear it. With the keyboard, move with the arrow keys and press Space.'), h('span', { class: 'morehint' }, 'Scroll sideways for more days', icon('right', 14, 2.6))]))),
        h('div', { class: 'side' }, !stackedMq.matches && who, actions)));
    paintMeta(); balance();
    return () => removeEventListener('pointerup', endMouse);
  }

  // ---------- everyone's availability
  function everyoneView(main: HTMLElement) {
    const { event } = snap!, one = mq.matches;
    const lay = layout(event.slots, tz, len());
    let counts = tally(people()), best = bestOf(event.slots, counts);
    if (sel == null || !event.slots.includes(sel)) sel = dayPick ? null : best.slot;
    const cur = currentCol(lay.cols, sel ?? best.slot);
    if (one && (sel == null || dayKey(sel, tz) !== cur.key)) { const here = [...cur.byMin.values()]; sel = here.includes(best.slot as number) ? best.slot : here.reduce((a, b) => ((counts.get(b) || 0) > (counts.get(a) || 0) ? b : a), here[0]); }
    if (sel == null) sel = event.slots[0];
    const total = () => people().length;
    const paint = (b: HTMLElement) => {
      const t = +b.dataset.t!, n = counts.get(t) || 0, isBest = t === best.slot;
      b.dataset.l = String(level(n, total()));
      b.classList.toggle('best', isBest); b.classList.toggle('sel', t === sel); b.setAttribute('aria-pressed', String(t === sel));
      b.setAttribute('aria-label', `${dayLabel(t, tz)}, ${range(t)}, ${n} of ${total()} available${isBest ? ', best time' : ''}`);
      b.querySelector('.c')!.textContent = String(n); b.querySelector('.of')!.textContent = ` of ${total()}`;
      const badge = b.querySelector('.badge');
      if (isBest && !badge) b.querySelector('.r')!.prepend(h('span', { class: 'badge' }, icon('star', 12), 'Best'));
      if (!isBest && badge) badge.remove();
    };
    const cell = (t: number, r: number, c: number) => {
      const b = h('button', { class: 'slot', type: 'button', 'data-t': t, 'data-r': r, 'data-c': c }, h('span', { class: 't' }, rowLabel(t)), h('span', { class: 'r' }, h('span', null, h('span', { class: 'c' }), h('span', { class: 'of' }))), h('span', { class: 'selmark' }, icon('check', 11, 3.6)));
      paint(b); return b;
    };
    const g = grid(one ? [cur] : lay.cols, lay.rows, one, 'Everyone\'s availability. Choose a time to see who can make it.', cell);
    const side = h('div', { class: 'side' });
    const paintAll = () => g.querySelectorAll<HTMLElement>('.slot').forEach(paint);
    g.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest('.slot') as HTMLElement | null; if (!b) return; sel = +b.dataset.t!; b.classList.add('tap'); setTimeout(() => b.classList.remove('tap'), 130); paintAll(); paintSide(); });
    g.addEventListener('keydown', (e) => { const b = (e.target as HTMLElement).closest('.slot') as HTMLElement | null; if (!b || !e.key.startsWith('Arrow')) return; const n = neighbour(b, e.key); if (n) { e.preventDefault(); n.focus(); } });
    const finalize = async (t: number) => {
      try { snap = await api.finalize(id, t, me.admin!); sig = JSON.stringify(snap); render(); document.getElementById('main')?.focus({ preventScroll: true }); scrollTo(0, 0); }
      catch (e: any) { toast(e.message); }
    };
    /** Who has answered and who hasn't, for the whole event (not just the selected time). */
    function responses() {
      const wait = people().filter((p) => !p.responded), done = people().filter((p) => p.responded);
      const list = (ps: Person[]) => h('div', { class: 'plist' }, ps.map((p) => h('div', { class: 'person' }, avatar(p), h('span', { class: 'n' }, p.name, p.id === me.pid && h('small', null, 'You')))));
      return h('section', { class: 'glass stack', id: 'responses', 'aria-label': 'Who has responded' },
        h('h2', null, wait.length ? `Waiting on ${wait.length} of ${total()}` : total() === 1 ? 'One response so far' : `All ${total()} have responded`),
        wait.length > 0 && h('div', { class: 'group wait' }, h('h3', null, icon('clock', 18, 2.4), `No response yet · ${wait.length}`), list(wait)),
        done.length > 0 && h('details', { class: 'group yes', open: showDone, ontoggle: (e: any) => { showDone = e.target.open; balance(); } }, h('summary', null, icon('check', 18, 3), `Responded · ${done.length}`), list(done)),
        isAdmin() && h('p', { class: 'help', style: 'font-size: 14px; color: var(--muted)' }, 'Only people who are on the list can show as waiting. ',
          h('button', { class: 'linkbtn', type: 'button', style: 'min-height: 0; display: inline; font-size: 14px', onclick: () => setView('people') }, 'Add the people you invited'), ' to see who still needs to respond.'));
    }
    function paintSide() {
      const answered = people().filter((p) => p.responded).length, t = sel as number;
      const kids: any[] = [];
      if (answered === 0) {
        kids.push(h('div', { class: 'glass stack', style: 'text-align: center; align-items: center' }, h('span', { class: 'orb', style: 'display: inline-flex; width: 52px; height: 52px; border-radius: 50%; background: var(--l1); align-items: center; justify-content: center' }, icon('users', 24)),
          h('h2', null, 'No responses yet'), h('p', { class: 'muted' }, 'Share the link. Each person\'s times will show up here as soon as they save.')));
      } else {
        const b = best.slot as number;
        kids.push(h('div', { class: 'hero' }, h('div', { class: 'k' }, icon('star', 16), answered === 1 ? 'Only one response so far' : answered < total() ? 'Best time so far' : 'Best time'),
          h('div', { class: 'when' }, h('span', null, dayLabel(b, tz)), ' ', h('span', null, range(b))),
          h('div', { style: 'font-weight: 600' }, `${best.count} of ${total()} available${best.ties && answered > 1 ? ` · ${best.ties} other ${best.ties === 1 ? 'time ties' : 'times tie'}` : ''}`)));
        kids.push(h('section', { class: 'glass stack', 'aria-live': 'polite', 'aria-label': 'Who can make the selected time' },
          h('div', null, h('div', { class: 'eyebrow' }, h('span', { class: 'selmark on' }, icon('check', 11, 3.6)), 'Selected time'), h('h2', null, dayLabel(t, tz)), h('div', { class: 'muted', style: 'font-size: 15px' }, `${range(t)} · ${counts.get(t) || 0} of ${total()} available`)),
          groups(t, ['Available', 'Not available', 'No response yet'])));
      }
      kids.splice(1, 0, responses());
      const bar = h('div', { class: 'actionbar pinned' });
      if (isAdmin() && answered > 0) bar.append(h('button', { class: 'btn primary wide', type: 'button', id: 'finalize', onclick: () => finalize(t) }, `Finalize ${dowLabel(t, tz)}, ${timeLabel(t, tz)}`));
      else if (isAdmin() && mine()?.responded) bar.append(h('button', { class: 'btn primary wide', type: 'button', onclick: copyLink }, icon('copy', 19), 'Copy link'));
      else bar.append(h('button', { class: 'btn primary wide', type: 'button', onclick: () => setView('mine') }, mine()?.responded ? 'Change my availability' : 'Add my availability'));
      kids.push(bar);
      side.replaceChildren(...kids.filter(Boolean));
      balance();
    }
    const legend = h('div', { class: 'legend' }, h('span', null, 'People available'), h('span', { style: 'display: inline-flex; gap: 4px', role: 'img', 'aria-label': 'Darker means more people' }, [0, 1, 2, 3, 4, 5, 6].map((l) => h('i', { style: `background: var(--l${l}); color: ${l > 3 ? '#fff' : 'var(--muted)'}` }, l === 0 ? '0' : l === 6 ? 'all' : ''))),
      h('span', { class: 'morehint' }, 'Scroll sideways for more days', icon('right', 14, 2.6)), h('span', { style: 'margin-left: auto' }, 'Choose a time to see who can make it'));
    const chips = one && lay.cols.length > 1 ? dayChips(lay.cols, cur, (c) => ({ sub: c.md, star: best.slot != null && dayKey(best.slot, tz) === c.key })) : null;
    main.append(h('div', { class: 'cols' }, h('div', { class: 'main stack' }, chips, h('div', { class: 'glass gridcard' }, one && h('h2', { class: 'dayhead' }, dayLabel(cur.first, tz)), cue(h('div', { class: 'gridscroll' }, g)), legend)), side));
    paintSide();
    const shape = JSON.stringify([event.slots.length, tz, one]);
    refreshEveryone = () => {
      if (JSON.stringify([snap!.event.slots.length, tz, mq.matches]) !== shape) return render();
      counts = tally(people()); best = bestOf(snap!.event.slots, counts);
      paintAll(); paintSide(); paintHead();
    };
  }

  // ---------- finalized
  function finalView(main: HTMLElement) {
    const { event } = snap!, t = event.finalSlot as number, n = people().filter((p) => p.responded && p.slots.includes(t)).length;
    if (!celebrated(id, t)) { markCelebrated(id, t); party(); }
    const details = `${event.title}\n${dayLabel(t, tz)}, ${range(t)} (${tzName(tz, t * 60000)})\n${url()}`;
    const ics = () => {
      const z = (m: number) => new Date(m * 60000).toISOString().replace(/[-:]|\.\d{3}/g, '');
      const esc = (s: string) => s.replace(/([\\;,])/g, '\\$1').replace(/\n/g, '\\n');
      const body = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//availability-scheduler//EN', 'BEGIN:VEVENT', `UID:${id}@${location.host}`, `DTSTAMP:${z(Math.floor(Date.now() / 60000))}`, `DTSTART:${z(t)}`, `DTEND:${z(t + len())}`, `SUMMARY:${esc(event.title)}`, `URL:${url()}`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
      const a = h('a', { href: URL.createObjectURL(new Blob([body], { type: 'text/calendar' })), download: 'event.ics' }) as HTMLAnchorElement;
      document.body.append(a); a.click(); a.remove();
      toast('Calendar file downloaded. Open it to add the event.');
    };
    main.append(
      h('div', { class: 'hero final' }, h('div', { class: 'k' }, icon('okc', 20, 2.4), 'It\'s set'), h('div', { class: 'when' }, h('span', null, dayLabel(t, tz)), ' ', h('span', null, range(t))),
        h('div', { style: 'font-weight: 600; font-size: 17px' }, `${tzName(tz, t * 60000)} · ${n} of ${people().length} available`)),
      h('div', { class: 'glass roomy stack' }, groups(t, ['Available', 'Not available', 'No response yet'])),
      h('div', { class: 'actionbar pinned row' }, h('button', { class: 'btn primary', type: 'button', onclick: ics }, icon('cal', 19), 'Add to my calendar'),
        h('button', { class: 'btn ghost', type: 'button', onclick: async () => toast((await copyText(details)) ? 'Details copied.' : 'Copying is blocked here.') }, icon('copy', 18), 'Copy the details')),
      isAdmin() && h('button', { class: 'linkbtn', type: 'button', style: 'align-self: flex-start', onclick: async () => { try { snap = await api.finalize(id, null, me.admin!); sig = JSON.stringify(snap); view = 'everyone'; render(); } catch (e: any) { toast(e.message); } } }, 'Reopen and choose a different time'));
  }

  // ---------- people and time zones (organizer)
  function peopleView(main: HTMLElement) {
    if (!isAdmin()) {
      main.append(h('div', { class: 'glass stack' }, h('h2', null, 'Only the organizer can manage people'), h('p', { class: 'muted' }, 'Open this event in the browser where it was created. You can still change your own time zone from the menu at the top.'),
        h('button', { class: 'btn primary', type: 'button', style: 'align-self: flex-start', onclick: () => setView('everyone') }, 'Back to everyone\'s availability')));
      return;
    }
    let addErr = '';
    const run = async (work: Promise<Snapshot>, ok: string) => { try { snap = await work; sig = JSON.stringify(snap); toast(ok); render(); } catch (e: any) { toast(e.message); render(); } };
    const rows = people().map((p) => {
      const selId = 'tz-' + p.id;
      let armed = false;
      const rm = h('button', { class: 'iconbtn', type: 'button', 'aria-label': `Remove ${p.name}`, disabled: p.id === me.pid, title: p.id === me.pid ? 'You can\'t remove yourself' : null, onclick: () => {
        if (!armed) { armed = true; rm.replaceChildren('Remove?'); rm.style.width = 'auto'; rm.style.padding = '0 12px'; rm.style.fontWeight = '700'; rm.setAttribute('aria-label', `Press again to remove ${p.name} and their answers`); setTimeout(() => { if (armed && rm.isConnected) { armed = false; rm.replaceChildren(icon('trash', 18)); rm.style.width = ''; rm.style.padding = ''; rm.setAttribute('aria-label', `Remove ${p.name}`); } }, 4000); return; }
        run(api.remove(id, p.id, me.admin!), `${p.name} was removed.`);
      } }, icon('trash', 18));
      return h('div', { class: 'prow' }, h('div', { class: 'person' }, avatar(p),
        h('span', { class: 'n' }, h('label', { for: selId }, p.name), h('small', null, p.id === me.pid ? 'You, organizer' : p.responded ? 'Responded' : 'No response yet'))),
        tzSelect(selId, p.tz, (v) => { if (p.id === me.pid) { tz = v; me.tz = v; remember(); } run(api.update(id, p.id, { tz: v }, me.admin!), `Time zone saved for ${p.name}.`); }), rm);
    });
    let newName = '', newTz = tz;
    const add = async () => {
      if (!newName.trim()) { addErr = 'Type the person\'s name first.'; errEl.replaceChildren(icon('alert', 16), addErr); errEl.hidden = false; document.getElementById('add-name')?.focus(); return; }
      await run(api.join(id, { name: newName, tz: newTz, placeholder: true }, me.admin!), `${newName.trim()} was added. When they open the link and enter this name, their answer fills this spot.`);
    };
    const errEl = h('div', { class: 'err', id: 'add-err', hidden: true });
    main.append(h('button', { class: 'linkbtn', type: 'button', style: 'align-self: flex-start', onclick: () => setView('everyone') }, icon('left', 16, 2.6), 'Back to everyone\'s availability'),
      h('h2', { style: 'font-size: 26px' }, 'People and time zones'),
      h('p', { class: 'muted', style: 'font-size: 17px; max-width: 60ch' }, 'Each person sees times in their own zone. It is detected when they open the link. They can change it, and as the organizer so can you.'),
      h('div', { class: 'glass roomy' }, rows),
      h('form', { class: 'glass roomy stack', onsubmit: (e: Event) => { e.preventDefault(); add(); } }, h('h2', null, 'Add someone before they respond'),
        h('div', { class: 'row', style: 'align-items: flex-end' },
          h('div', { class: 'field', style: 'flex: 1 1 200px' }, h('label', { for: 'add-name' }, 'Name'), h('input', { class: 'input', id: 'add-name', maxlength: 80, 'aria-describedby': 'add-err', oninput: (e: any) => { newName = e.target.value; } }), errEl),
          h('div', { class: 'field', style: 'flex: 1 1 200px' }, h('label', { for: 'add-tz' }, 'Their time zone'), tzSelect('add-tz', newTz, (v) => { newTz = v; }))),
        h('button', { class: 'btn ghost', type: 'submit', style: 'align-self: flex-start' }, icon('plus', 18, 2.6), 'Add person')),
      h('div', { class: 'actionbar pinned row' }, h('button', { class: 'btn primary', type: 'button', onclick: () => setView('everyone') }, 'Back to everyone\'s availability')));
  }

  // ---------- frame
  let headSub: HTMLElement | null = null;
  function paintHead() {
    if (!headSub || !snap) return;
    const answered = people().filter((p) => p.responded).length;
    headSub.replaceChildren(h('span', null, `Set up by ${snap.event.organizerName} · ${lengthLabel(len())} each · ${answered} of ${people().length} ${people().length === 1 ? 'person has' : 'people have'} responded`),
      h('button', { class: 'linkbtn', type: 'button', onclick: copyLink }, icon('link', 16), 'Copy link'),
      ...(isAdmin() && view !== 'people' ? [h('button', { class: 'linkbtn', type: 'button', id: 'people-link', onclick: () => setView('people') }, icon('globe', 16), 'People and time zones')] : []));
    updateStatus();
  }
  let viewCleanup: (() => void) | void;
  function render() {
    if (!alive) return;
    if (viewCleanup) viewCleanup(); viewCleanup = undefined; refreshEveryone = null;
    if (!snap) return renderState();
    const { event } = snap, final = event.finalSlot != null && view !== 'people';
    document.title = `${event.title} · FPV Ventures`;
    const zone = h('label', { class: 'chip zone' }, icon('globe', 17), h('span', { class: 'zl', 'aria-hidden': 'true' }, h('span', { class: 'long' }, tzName(tz)), h('span', { class: 'short' }, tzShort(tz))), icon('down', 15, 2.6), tzSelect('view-tz', tz, setTz, 'Time zone for the times shown'));
    const main = frame(final || view === 'people' ? 'narrow' : '', [zone, status.el], event.title);
    setBar(true);
    headSub = h('div', { class: 'sub' });
    main.append(flash && h('div', { class: 'banner ok', role: 'status' }, icon('okc', 22, 2.4), flash),
      h('div', { class: 'stack', style: 'gap: 6px' }, h('h1', null, event.title), headSub));
    flash = '';
    paintHead();
    if (final) finalView(main);
    else if (view === 'people') peopleView(main);
    else { main.append(tabs()); viewCleanup = view === 'mine' ? mineView(main) : everyoneView(main); }
  }
  function renderState() {
    const main = frame('narrow');
    if (loadErr?.status === 404 || !id) {
      document.title = 'Event not found · FPV Ventures';
      setBar(true);
      main.append(h('div', { class: 'center' }, h('span', { class: 'orb' }, icon('search', 32)), h('h1', null, 'We can\'t find this event'),
        h('p', { class: 'muted', style: 'max-width: 44ch; font-size: 17px' }, 'The link may be mistyped, or the event no longer exists. Ask the organizer for a fresh link, or start your own.'),
        h('div', { class: 'actionbar pinned' }, h('a', { class: 'btn primary', href: '/new', 'data-link': true }, icon('plus', 20, 2.6), 'Create an event'))));
    } else if (loadErr || slow) {
      setBar(true);
      main.append(h('div', { class: 'center' }, h('span', { class: 'orb' }, icon('alert', 32)), h('h1', null, 'This event didn\'t load'),
        h('p', { class: 'muted', style: 'max-width: 44ch; font-size: 17px' }, loadErr ? loadErr.message : 'This is taking longer than it should. Check your connection, then try again.'),
        h('div', { class: 'actionbar pinned' }, h('button', { class: 'btn primary', type: 'button', onclick: () => { loadErr = null; slow = false; render(); start(); } }, 'Try again'))));
    } else {
      const sk = (w: string, hh: number, r = 14) => h('div', { class: 'skel', style: `width: ${w}; height: ${hh}px; border-radius: ${r}px` });
      main.append(h('div', { class: 'stack', role: 'status', 'aria-busy': 'true' }, h('div', { class: 'muted', style: 'font-weight: 600' }, 'Loading the event…'), sk('70%', 38), sk('45%', 16, 8), sk('100%', 54, 27),
        h('div', { class: 'glass stack', style: 'gap: 6px' }, Array.from({ length: 6 }, () => sk('100%', 48)))));
    }
  }
  let slowTimer: any;
  function start() {
    clearTimeout(slowTimer);
    slowTimer = setTimeout(() => { if (!snap && !loadErr) { slow = true; render(); } }, 10000);
    load(true).finally(() => clearTimeout(slowTimer));
  }
  const onMq = () => { dayPick = null; render(); };
  mq.addEventListener('change', onMq); stackedMq.addEventListener('change', onMq);
  const poll = setInterval(() => { if (snap && !document.hidden && !saving) load(); }, 5000);
  const warn = (e: BeforeUnloadEvent) => { if (dirty) e.preventDefault(); };
  addEventListener('beforeunload', warn);
  render();
  if (id) start(); else { loadErr = new ApiError(404, 'not_found', ''); render(); }
  return () => { alive = false; clearInterval(poll); clearTimeout(slowTimer); mq.removeEventListener('change', onMq); stackedMq.removeEventListener('change', onMq); removeEventListener('beforeunload', warn); if (viewCleanup) viewCleanup(); };
}
