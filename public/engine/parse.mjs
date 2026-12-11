// Statement parsing: turns a bank/customer-app export into normalised rows.
import { parseAmount, parseDate, extractRefs } from './normalize.mjs';

export function csvRows(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const src = String(text).replace(/\r\n?/g, '\n');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
      continue;
    }
    if (c === '"') { quoted = true; continue; }
    if (c === ',') { row.push(cell); cell = ''; continue; }
    if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; continue; }
    cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some((c) => c !== ''));
}

const H = {
  date: /^(date|txn\s*date|transaction\s*date|value\s*date|posting\s*date|tran\s*date)$/i,
  narration: /(narration|description|remarks|details|particulars|transaction\s*details|transaction\s*remarks)/i,
  debit: /^(debit|withdrawal|withdrawal\s*amt\.?|withdrawal\s*amount.*|debit\s*amount.*|dr)$/i,
  credit: /^(credit|deposit|deposit\s*amt\.?|deposit\s*amount.*|credit\s*amount.*|cr)$/i,
  amount: /^(amount|amt|transaction\s*amount)$/i,
  type: /^(type|dr\s*\/\s*cr|txn\s*type)$/i,
  balance: /^(balance|closing\s*balance|running\s*balance|balance.*)$/i,
  ref: /(ref|cheque|chq|utr|rrn)/i,
  status: /^(status|txn\s*status)$/i,
};

function classify(header) {
  const map = {};
  header.forEach((h, idx) => {
    const clean = h.replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim();
    if (map.date === undefined && H.date.test(clean)) { map.date = idx; return; }
    if (map.narration === undefined && H.narration.test(clean)) { map.narration = idx; return; }
    if (map.debit === undefined && H.debit.test(clean)) { map.debit = idx; return; }
    if (map.credit === undefined && H.credit.test(clean)) { map.credit = idx; return; }
    if (map.amount === undefined && H.amount.test(clean)) { map.amount = idx; return; }
    if (map.type === undefined && H.type.test(clean)) { map.type = idx; return; }
    if (map.balance === undefined && H.balance.test(clean)) { map.balance = idx; return; }
    if (map.ref === undefined && H.ref.test(clean)) { map.ref = idx; return; }
    if (map.status === undefined && H.status.test(clean)) { map.status = idx; return; }
  });
  return map;
}

function scoreHeader(map) {
  let s = 0;
  if (map.date !== undefined) s += 2;
  if (map.narration !== undefined) s += 2;
  if (map.debit !== undefined) s += 2;
  if (map.credit !== undefined) s += 2;
  if (map.amount !== undefined) s += 2;
  if (map.type !== undefined) s += 1;
  return s;
}

function detectFormat(headerLine, map) {
  const h = headerLine.join(' ').toLowerCase();
  if (/withdrawal amount/.test(h) && /transaction remarks/.test(h)) return 'icici';
  if (/narration/.test(h) && /(withdrawal amt|deposit amt)/.test(h)) return 'hdfc';
  if (/(txn date)/.test(h) && /debit/.test(h) && /credit/.test(h)) return 'sbi';
  if (/transaction details/.test(h) && /type/.test(h)) return 'phonepe';
  if (map.type !== undefined && map.amount !== undefined) return 'app-export';
  if (map.debit !== undefined && map.credit !== undefined) return 'bank-generic';
  return 'generic';
}

function directionFrom(row, map) {
  if (map.debit !== undefined && row[map.debit] && parseAmount(row[map.debit])) return { direction: 'debit', amount: parseAmount(row[map.debit]) };
  if (map.credit !== undefined && row[map.credit] && parseAmount(row[map.credit])) return { direction: 'credit', amount: parseAmount(row[map.credit]) };
  if (map.amount !== undefined) {
    const raw = parseAmount(row[map.amount]);
    if (raw === null) return null;
    let direction = raw < 0 ? 'debit' : 'credit';
    if (map.type !== undefined) {
      const t = String(row[map.type] || '').toLowerCase();
      if (/debit|paid|sent|dr|withdraw/.test(t)) direction = 'debit';
      else if (/credit|received|cr|refund|deposit/.test(t)) direction = 'credit';
      else if (raw > 0 && !/credit/.test(t)) direction = 'debit';
    }
    return { direction, amount: Math.abs(raw) };
  }
  return null;
}

export function parseStatement(text, opts = {}) {
  const rows = csvRows(text);
  const warnings = [];
  let headerIdx = -1;
  let map = null;
  let best = -1;
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const m = classify(rows[i]);
    const s = scoreHeader(m);
    if (s > best) { best = s; headerIdx = i; map = m; }
  }
  if (headerIdx === -1 || best < 5) {
    return { ok: false, error: 'no_statement_header', format: 'unknown', rows: [], warnings: ['Could not find a transaction header row.'] };
  }
  const format = detectFormat(rows[headerIdx], map);
  const parsed = [];
  let skipped = 0;
  for (let i = headerIdx + 1; i < rows.length; i++) {
    const row = rows[i];
    const joined = row.join(' ');
    if (/^[\s*=-]*$/.test(joined)) continue;
    if (/^(total|grand total|closing balance|opening balance|statement summary|generated on|page \d)/i.test(joined.trim())) continue;
    const dateRaw = row[map.date];
    const date = parseDate(dateRaw);
    const dir = directionFrom(row, map);
    if (!date || !dir || !dir.amount) { skipped++; continue; }
    const narration = map.narration !== undefined ? row[map.narration] : joined;
    const refCell = map.ref !== undefined ? row[map.ref] : '';
    const refs = extractRefs([narration, refCell].join(' '));
    parsed.push({
      i: parsed.length + 1,
      line: i + 1,
      date,
      dateRaw: dateRaw || '',
      direction: dir.direction,
      amount: dir.amount,
      narration: String(narration || '').replace(/\s+/g, ' ').trim(),
      ref: String(refCell || '').trim(),
      refs,
      balance: map.balance !== undefined ? parseAmount(row[map.balance]) : null,
      status: map.status !== undefined ? String(row[map.status] || '').trim() : '',
    });
  }
  if (skipped) warnings.push(`${skipped} row(s) skipped: no parseable date or amount.`);
  parsed.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.i - b.i));
  const dates = parsed.map((r) => r.date).sort();
  const coverage = dates.length ? { from: dates[0], to: dates[dates.length - 1], days: parsed.length } : null;
  if (!parsed.length) warnings.push('No transaction rows found after the header.');
  return { ok: parsed.length > 0, format, rows: parsed, warnings, coverage, headerRow: headerIdx + 1 };
}
