import { h, icon } from '../dom';
import { frame, setBar } from '../main';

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
  return () => {};
}
