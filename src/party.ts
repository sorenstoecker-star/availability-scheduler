import { reducedMotion } from './dom';
/** A short burst of confetti. Purely decorative: skipped entirely when reduced motion is on. */
export function party() {
  if (reducedMotion() || document.getElementById('party')) return;
  const c = document.createElement('canvas'); c.id = 'party';
  const dpr = Math.min(2, devicePixelRatio || 1), W = innerWidth, H = innerHeight;
  c.width = W * dpr; c.height = H * dpr; document.body.appendChild(c);
  const g = c.getContext('2d')!; g.scale(dpr, dpr);
  const colors = ['#F3A0BC', '#E8789F', '#3C66BC', '#93B0E8', '#FFFFFF', '#A98BCB'];
  const bits = Array.from({ length: 110 }, (_, i) => ({ x: W / 2 + (Math.random() - .5) * W * .4, y: H * .32, vx: (Math.random() - .5) * 15, vy: -Math.random() * 13 - 4, r: 4 + Math.random() * 6, a: Math.random() * 6, va: (Math.random() - .5) * .4, c: colors[i % colors.length], round: i % 3 === 0 }));
  const start = performance.now(), LIFE = 1500;
  (function tick(now: number) {
    const k = (now - start) / LIFE;
    if (k >= 1) { c.remove(); return; }
    g.clearRect(0, 0, W, H); g.globalAlpha = k > .7 ? (1 - k) / .3 : 1;
    for (const b of bits) {
      b.vy += .42; b.vx *= .985; b.x += b.vx; b.y += b.vy; b.a += b.va;
      g.save(); g.translate(b.x, b.y); g.rotate(b.a); g.fillStyle = b.c;
      if (b.round) { g.beginPath(); g.arc(0, 0, b.r / 1.6, 0, 7); g.fill(); } else g.fillRect(-b.r / 2, -b.r, b.r, b.r * 2);
      g.restore();
    }
    requestAnimationFrame(tick);
  })(start);
}
