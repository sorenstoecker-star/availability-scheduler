import './styles/app.css';
import { h, icon } from './dom';
import { home } from './views/home';
import { create } from './views/create';
import { eventPage } from './views/event';

const app = document.getElementById('app')!;
let cleanup: (() => void) | void;

/** Rebuilds the page frame: brand, the chips on the right (time zone, saved status), then the content. */
export function frame(width: '' | 'narrow' | 'mid', chips: (HTMLElement | null | false)[] = [], title = '') {
  const main = h('main', { id: 'main', class: 'wrap ' + width, tabindex: '-1' });
  app.replaceChildren(
    h('header', { class: 'top' + (title ? ' pinned' : '') }, h('div', { class: 'topin' },
      h('a', { class: 'brand', href: '/', 'data-link': true, 'aria-label': 'FPV Ventures, home' }, h('img', { src: '/logo.png', alt: '' }), h('span', { class: 'bname' }, 'FPV Ventures')),
      title && h('div', { class: 'toptitle', 'aria-hidden': 'true' }, title),
      h('div', { class: 'chips' }, chips.filter(Boolean) as HTMLElement[]))),
    main);
  return main;
}
export type StatusKind = 'saved' | 'dirty' | 'saving' | 'error' | 'final' | 'idle';
/** The always-visible "are my changes saved" indicator: an icon plus words, never colour alone. */
export function statusChip() {
  const el = h('span', { class: 'chip', role: 'status', 'aria-live': 'polite', id: 'save-status' });
  const set = (kind: StatusKind, text: string) => {
    el.className = 'chip ' + kind;
    el.replaceChildren(icon(kind === 'saving' ? 'spin' : kind === 'idle' ? 'clock' : kind === 'dirty' || kind === 'error' ? 'alert' : 'okc', 17), text);
  };
  return { el, set };
}
/** Leaves room at the end of the page for the pinned button bar, whatever its height. */
export function setBar(on: boolean) {
  const set = (px: number) => document.documentElement.style.setProperty('--bar', px + 'px');
  if (!on) return set(0);
  const measure = () => { const b = document.querySelector('.actionbar.pinned') as HTMLElement | null; set(b && getComputedStyle(b).position === 'fixed' ? b.offsetHeight + 8 : 0); };
  measure(); requestAnimationFrame(measure);
}
addEventListener('resize', () => setBar(true));

export function go(path: string, replace = false) {
  if (replace) history.replaceState(null, '', path); else history.pushState(null, '', path);
  route();
}
function route() {
  if (cleanup) cleanup();
  cleanup = undefined;
  setBar(false);
  const path = location.pathname.replace(/\/+$/, '') || '/';
  const m = path.match(/^\/e\/([a-z0-9]+)$/i);
  if (path === '/') cleanup = home();
  else if (path === '/new') cleanup = create();
  else if (m) cleanup = eventPage(m[1]);
  else cleanup = eventPage('');
  window.scrollTo(0, 0);
}
addEventListener('popstate', route);
document.addEventListener('click', (e) => {
  const a = (e.target as HTMLElement).closest?.('a[data-link]') as HTMLAnchorElement | null;
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
  e.preventDefault();
  go(a.getAttribute('href')!);
});
route();
