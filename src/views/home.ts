import { h, icon, toast } from '../dom';
import { frame, setBar } from '../main';
import { myEvents } from '../store';

// Chrome, Edge and Android offer an install prompt; it is kept here until the person asks for it.
let installPrompt: any = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; document.dispatchEvent(new Event('can-install')); });
addEventListener('appinstalled', () => { installPrompt = null; document.dispatchEvent(new Event('can-install')); });
const standalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;
const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isMacSafari = () => /Macintosh/.test(navigator.userAgent) && /Safari/.test(navigator.userAgent) && !/Chrome|Chromium|Edg/.test(navigator.userAgent);

const ART = [[1, 0, 1, 2, 1], [2, 1, 3, 2, 2], [3, 2, 6, 4, 2], [2, 4, 5, 4, 1], [1, 2, 3, 2, 1]];

export function home() {
  document.title = 'FPV Ventures · Find a time that works for everyone';
  const main = frame('');
  setBar(true);
  main.append(h('div', { class: 'homehero' },
    h('div', { class: 'stack', style: 'gap: var(--s5)' },
      h('h1', { class: 'big' }, 'Find a time that works for everyone'),
      h('p', { class: 'muted', style: 'font-size: 18px; max-width: 46ch' }, 'Pick some times, share one link, and watch the best time light up. Nobody needs an account.'),
      h('div', { class: 'actionbar pinned' }, h('a', { class: 'btn primary', href: '/new', 'data-link': true, style: 'align-self: flex-start; font-size: 19px; min-height: 60px; padding: 0 34px' }, icon('plus', 20, 2.6), 'Create an event')),
      h('ol', { class: 'numbered', 'aria-label': 'How it works' }, ['Name it', 'Choose times', 'Share the link'].map((t, i) => h('li', null, h('b', { 'aria-hidden': 'true' }, i + 1), t)))),
    h('div', { class: 'glass roomy', 'aria-hidden': 'true' },
      h('div', { class: 'art' }, ART.flat().map((n) => h('i', { style: `background: var(--l${n});${n === 6 ? ' box-shadow: var(--glow)' : ''}` },
        n === 6 && h('span', { class: 'badge', style: 'position: absolute; top: -12px; right: -10px' }, icon('star', 12), '6 of 8 available')))))));
  const events = myEvents();
  if (events.length) {
    main.classList.add('has-events');
    main.append(h('section', { class: 'stack', 'aria-labelledby': 'mine-h' }, h('h2', { id: 'mine-h' }, 'Your events'),
      h('div', { class: 'evlist' }, events.slice(0, 12).map(({ id, v }) => h('a', { class: 'glass evcard', href: `/e/${id}`, 'data-link': true },
        h('span', { class: 'head evtitle' }, v.title),
        h('span', { class: 'evmeta' }, v.admin ? 'You set this up' : 'You were invited', ' · ', v.final ? 'Final time chosen' : v.pid ? 'Open' : 'You haven\'t responded yet'),
        icon('right', 18, 2.6))))));
  }
  // Installing: a button where the browser supports it, otherwise the two taps it takes.
  const install = h('div', { class: 'install' });
  const paintInstall = () => {
    install.replaceChildren();
    if (standalone()) return;
    if (installPrompt) install.append(h('button', { class: 'btn ghost', type: 'button', onclick: async () => { const p = installPrompt; installPrompt = null; p.prompt(); const r = await p.userChoice.catch(() => null); if (r?.outcome === 'accepted') toast('Installed. Look for the Scheduler icon.'); paintInstall(); } }, icon('plus', 18, 2.6), 'Install as an app'));
    else if (isIos()) install.append(h('p', { class: 'muted' }, 'To use this like an app on iPhone or iPad: open it in Safari, tap Share, then "Add to Home Screen".'));
    else if (isMacSafari()) install.append(h('p', { class: 'muted' }, 'To use this like an app on a Mac: in Safari choose File, then "Add to Dock".'));
  };
  paintInstall();
  document.addEventListener('can-install', paintInstall);
  main.append(install);
  return () => document.removeEventListener('can-install', paintInstall);
}
