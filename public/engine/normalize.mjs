// Value normalisation: money to paise, dates to ISO, references out of narrations.

export function parseAmount(input) {
  if (input === null || input === undefined) return null;
  let s = String(input).trim();
  if (!s) return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) { negative = true; s = s.slice(1, -1); }
  s = s.replace(/[₹$]|Rs\.?|INR/gi, '').replace(/,/g, '').replace(/\s+/g, '').trim();
  if (/dr$/i.test(s)) { negative = true; s = s.replace(/dr$/i, ''); }
  if (/cr$/i.test(s)) s = s.replace(/cr$/i, '');
  if (s.startsWith('-')) { negative = true; s = s.slice(1); }
  if (s === '' || !/^\d*\.?\d+$/.test(s)) return null;
  const paise = Math.round(parseFloat(s) * 100);
  return negative ? -paise : paise;
}

export function formatINR(paise) {
  const v = (Math.abs(paise) / 100).toFixed(2);
  const [whole, frac] = v.split('.');
  const last3 = whole.slice(-3);
  const rest = whole.slice(0, -3);
  const grouped = rest ? rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3 : last3;
  return (paise < 0 ? '-' : '') + '\u20b9' + grouped + (frac === '00' ? '' : '.' + frac);
}

const MONTHS = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
  may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9,
  september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};

function iso(y, m, d) {
  if (!(y >= 1990 && y <= 2100) || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCDate() !== d || dt.getUTCMonth() !== m - 1) return null;
  return dt.toISOString().slice(0, 10);
}

export function parseDate(input, opts = {}) {
  if (!input) return null;
  const raw = String(input).trim().replace(/[.,]/g, ' ');
  let m;
  if ((m = raw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/))) return iso(+m[1], +m[2], +m[3]);
  if ((m = raw.match(/^(\d{1,2})[-/ ]([A-Za-z]{3,9})(?:[-/ ](\d{2,4}))?$/))) {
    if (!m[3] && opts.defaultYear) return iso(opts.defaultYear, MONTHS[m[2].toLowerCase()] || 0, +m[1]);
    const mo = MONTHS[m[2].toLowerCase()];
    if (!mo) return null;
    let y = +m[3];
    if (y < 100) y += y > 70 ? 1900 : 2000;
    return iso(y, mo, +m[1]);
  }
  if ((m = raw.match(/^([A-Za-z]{3,9})[-/ ](\d{1,2})[-,/ ]+(\d{2,4})/))) {
    const mo = MONTHS[m[1].toLowerCase()];
    if (!mo) return null;
    let y = +m[3];
    if (y < 100) y += y > 70 ? 1900 : 2000;
    return iso(y, mo, +m[2]);
  }
  if ((m = raw.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})/))) {
    const a = +m[1], b = +m[2];
    let y = +m[3];
    if (y < 100) y += y > 70 ? 1900 : 2000;
    if (opts.monthFirst) return iso(y, a, b);
    if (a > 12 && b <= 12) return iso(y, b, a);
    if (b > 12 && a <= 12) return iso(y, a, b);
    return iso(y, b, a);
  }
  return null;
}

export function addDays(isoDate, n) {
  const d = new Date(isoDate + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(a, b) {
  return Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000);
}

export function extractRefs(text) {
  const t = String(text || '');
  const refs = { utr: [], vpa: [], phone: [], card: [], cheque: [] };
  for (const m of t.matchAll(/(?<!\d)(\d{12})(?!\d)/g)) refs.utr.push(m[1]);
  for (const m of t.matchAll(/(?<!\d)(\d{16})(?!\d)/g)) refs.utr.push(m[1]);
  for (const m of t.matchAll(/([A-Za-z0-9._-]{2,})@([A-Za-z]{2,})/g)) {
    // Bank narrations prefix the handle with the rail, e.g. UPI-sneha.17@ybl.
    const local = m[1].replace(/^(upi|neft|imps|rtgs|pos|atm|dr|cr)[-_]?/i, '');
    if (local.length >= 2) refs.vpa.push((local + '@' + m[2]).toLowerCase());
  }
  for (const m of t.matchAll(/(?<!\d)([6-9]\d{9})(?!\d)/g)) refs.phone.push(m[1]);
  for (const m of t.matchAll(/(?:XX|xx|\*{2,})(\d{4})\b/g)) refs.card.push(m[1]);
  for (const m of t.matchAll(/\b(?:chq|cheque)[\s:#-]*(\d{6})\b/gi)) refs.cheque.push(m[1]);
  refs.utr = [...new Set(refs.utr)];
  refs.vpa = [...new Set(refs.vpa)];
  refs.phone = [...new Set(refs.phone)];
  refs.card = [...new Set(refs.card)];
  return refs;
}

export function tokens(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP.has(w));
}

const STOP = new Set([
  'upi', 'neft', 'imps', 'rtgs', 'atm', 'pos', 'the', 'and', 'for', 'from', 'payment',
  'paid', 'received', 'transfer', 'transferred', 'ref', 'refno', 'txn', 'transaction',
  'bank', 'ltd', 'limited', 'india', 'private', 'pvt', 'via', 'towards', 'to', 'of',
  'not', 'has', 'have', 'was', 'were', 'did', 'does', 'money', 'amount', 'rs', 'inr',
  'debited', 'credited', 'debit', 'credit', 'gaya', 'gayi', 'hua', 'nahi', 'mera',
  'order', 'orders', 'refund', 'refunded', 'failed', 'fail', 'please', 'kindly', 'utr',
  'handy', 'status', 'shows', 'checking', 'charged', 'twice', 'again', 'wrong', 'item',
  'cancelled', 'cancel', 'stock', 'damaged', 'transit', 'customer', 'request', 'bought',
  'buy', 'sent', 'arrived', 'came', 'confirm', 'confirmed', 'never', 'karo', 'kya',
  'kab', 'aayega', 'chahiye', 'diye', 'tha', 'ko', 'ka', 'ki', 'ke', 'bhai', 'sir',
  'madam', 'jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov',
  'dec', 'january', 'february', 'march', 'april', 'june', 'july', 'august', 'september',
  'october', 'november', 'december', 'today', 'yesterday', 'kal', 'aaj', 'paisa', 'paise',
  'rupaye', 'rupees', 'look', 'into', 'work', 'worked', 'go', 'went', 'through',
]);

export function similarity(a, b) {
  const A = new Set(tokens(a));
  const B = new Set(tokens(b));
  if (!A.size || !B.size) return 0;
  let shared = 0;
  for (const w of A) if (B.has(w)) shared++;
  return shared / Math.min(A.size, B.size);
}
