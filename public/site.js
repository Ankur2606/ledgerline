// Ledgerline site: motion, nav state, mobile carousel.
// The playground itself lives in app.js.

const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- reveal on scroll, including nodes app.js adds later ---------- */
const reveal = (node) => {
  if (reduce) { node.classList.add('in'); return; }
  io.observe(node);
};
const io = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    e.target.classList.add('in');
    io.unobserve(e.target);
    countUp(e.target);
  }
}, { rootMargin: '0px 0px -10% 0px', threshold: 0.05 });

const seen = new WeakSet();
const scan = (root) => {
  for (const n of root.querySelectorAll('.reveal')) {
    if (seen.has(n)) continue;
    seen.add(n);
    if (n.getBoundingClientRect().top < window.innerHeight * 0.92) { n.classList.add('instant', 'in'); countUp(n); }
    else reveal(n);
  }
  for (const n of root.querySelectorAll('[data-count]')) {
    if (seen.has(n)) continue;
    seen.add(n);
    if (n.getBoundingClientRect().top < window.innerHeight * 0.92) countUp(n);
  }
};

/* ---------- number roll ---------- */
function countUp(node) {
  const targets = [];
  if (node.matches && node.matches('[data-count]')) targets.push(node);
  if (node.querySelectorAll) targets.push(...node.querySelectorAll('[data-count], .metric b'));
  for (const t of targets) {
    if (t.dataset.counted === '1') continue;
    const raw = t.textContent.trim();
    const m = raw.match(/^(\D*?)(\d+(?:\.\d+)?)(.*)$/);
    if (!m) continue;
    t.dataset.counted = '1';
    if (reduce) continue;
    const [, pre, num, post] = m;
    const decimals = (num.split('.')[1] || '').length;
    const end = parseFloat(num);
    if (!end) continue;
    const dur = 900;
    const t0 = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - t0) / dur);
      const eased = 1 - Math.pow(1 - p, 3);
      t.textContent = pre + (end * eased).toFixed(decimals) + post;
      if (p < 1) requestAnimationFrame(step);
      else t.textContent = raw;
    };
    requestAnimationFrame(step);
  }
}

scan(document);
new MutationObserver((muts) => {
  for (const m of muts) for (const n of m.addedNodes) if (n.nodeType === 1) scan(n);
}).observe(document.body, { childList: true, subtree: true });

/* ---------- nav ---------- */
const nav = document.getElementById('nav');
const bar = document.getElementById('progress');
const sections = [...document.querySelectorAll('main section[id]')];
const links = [...document.querySelectorAll('.nav-links a')];

const onScroll = () => {
  const y = window.scrollY;
  nav.classList.toggle('solid', y > 24);
  const max = document.documentElement.scrollHeight - window.innerHeight;
  bar.style.width = max > 0 ? `${Math.min(100, (y / max) * 100)}%` : '0%';

  let current = '';
  for (const s of sections) if (s.getBoundingClientRect().top <= 120) current = s.id;
  for (const a of links) a.classList.toggle('active', a.getAttribute('href') === `#${current}`);

  const mb = document.getElementById('mobile-bar');
  if (mb) mb.classList.toggle('on', y > window.innerHeight * 0.75);
};
let ticking = false;
window.addEventListener('scroll', () => {
  if (ticking) return;
  ticking = true;
  requestAnimationFrame(() => { onScroll(); ticking = false; });
}, { passive: true });
onScroll();

/* ---------- magnetic buttons (pointer devices only) ---------- */
if (!reduce && window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
  for (const btn of document.querySelectorAll('.btn')) {
    btn.addEventListener('pointermove', (e) => {
      const r = btn.getBoundingClientRect();
      const dx = (e.clientX - (r.left + r.width / 2)) / r.width;
      const dy = (e.clientY - (r.top + r.height / 2)) / r.height;
      btn.style.transform = `translate(${dx * 3}px, ${dy * 2 - 1}px)`;
    });
    btn.addEventListener('pointerleave', () => { btn.style.transform = ''; });
  }
}

/* ---------- mobile carousel dots ---------- */
const steps = document.getElementById('steps');
const dots = document.getElementById('step-dots');
if (steps && dots) {
  const cards = [...steps.querySelectorAll('.step-card')];
  cards.forEach(() => dots.appendChild(document.createElement('i')));
  const marks = [...dots.children];
  const sync = () => {
    const mid = steps.scrollLeft + steps.clientWidth / 2;
    let best = 0, bestD = Infinity;
    cards.forEach((c, i) => {
      const d = Math.abs(c.offsetLeft + c.offsetWidth / 2 - mid);
      if (d < bestD) { bestD = d; best = i; }
    });
    marks.forEach((m, i) => m.classList.toggle('on', i === best));
  };
  steps.addEventListener('scroll', sync, { passive: true });
  sync();
}
