// Candidate search: which statement rows could the customer be talking about.
import { similarity, tokens } from './normalize.mjs';

const VPA_LOCAL = (v) => String(v).split('@')[0].replace(/^(upi|neft|imps)[-_]?/, '').replace(/[-_.]/g, '');

export function amountClose(a, b, tolerancePaise = 100) {
  return Math.abs(a - b) <= tolerancePaise;
}

export function findCandidates(rows, claim, opts = {}) {
  const scored = [];
  const claimVpas = (claim.refs?.vpa || []).map(VPA_LOCAL);
  const claimUtrs = new Set(claim.refs?.utr || []);
  const merchantText = (claim.merchantTokens || []).join(' ');

  for (const row of rows) {
    const reasons = [];
    let score = 0;
    let hasAmount = false;
    let hasDescription = false;
    const rowUtrs = row.refs?.utr || [];
    const utrHit = rowUtrs.find((u) => claimUtrs.has(u));
    if (utrHit) { score += 0.95; reasons.push(`UTR ${utrHit} appears in both the claim and this row`); }

    if (claim.amount) {
      if (row.amount === claim.amount) { score += 0.45; hasAmount = true; reasons.push('amount matches exactly'); }
      else if (amountClose(row.amount, claim.amount, Math.max(100, Math.round(claim.amount * 0.01)))) {
        score += 0.28; hasAmount = true; reasons.push('amount matches within 1%');
      }
    } else if (utrHit) {
      score += 0.0;
    }

    if (claim.dateHint && row.date === claim.dateHint) { score += 0.35; reasons.push('same date as the claim'); }
    else if (claim.dateWindow && row.date >= claim.dateWindow[0] && row.date <= claim.dateWindow[1]) {
      score += 0.25; reasons.push('inside the date range the customer described');
    }

    const sim = merchantText ? similarity(merchantText, row.narration) : 0;
    if (sim >= 0.5) { score += Math.min(0.3, 0.3 * sim + 0.08); hasDescription = true; reasons.push('merchant/description words overlap'); }

    const rowVpas = (row.refs?.vpa || []).map(VPA_LOCAL);
    if (claimVpas.length && rowVpas.some((v) => claimVpas.includes(v))) {
      score += 0.3; reasons.push('same UPI handle');
    }

    if (claim.claimsFailure && row.direction === 'debit') { score += 0.08; reasons.push('a debit, which is what a failed payment leaves behind'); }
    if (claim.saysCredited && row.direction === 'credit') { score += 0.08; reasons.push('a credit, which is what a received payment leaves behind'); }
    if (row.status && /fail|declin|revers|return/i.test(row.status)) { score += 0.2; reasons.push(`row status says "${row.status}"`); }

    // A row that only shares a date with the claim is not evidence: require the
    // amount, the reference or the description to line up before scoring it.
    if (!utrHit && !hasAmount && !hasDescription) continue;
    if (score <= 0) continue;
    scored.push({ row, score: Math.min(1, +score.toFixed(3)), reasons });
  }
  scored.sort((a, b) => b.score - a.score || (a.row.date < b.row.date ? 1 : -1));
  return scored;
}

// A reversal is a credit that gives back a debit: same amount, later date,
// and a narration that reads like a return, or the same reference number.
export function findReversals(rows, debitRow, opts = {}) {
  const maxDays = opts.maxDays ?? 14;
  const opposite = debitRow.direction === 'credit' ? 'debit' : 'credit';
  const out = [];
  for (const row of rows) {
    if (row.direction !== opposite) continue;
    if (row.date < debitRow.date) continue;
    const gap = (new Date(row.date) - new Date(debitRow.date)) / 86400000;
    if (gap > maxDays) continue;
    const sameAmount = row.amount === debitRow.amount;
    const sharedUtr = (row.refs?.utr || []).some((u) => (debitRow.refs?.utr || []).includes(u));
    const readsLikeReturn = /revers|refund|return|failed|declin|chargeback|reversal/i.test(row.narration);
    if (sharedUtr || (sameAmount && readsLikeReturn)) {
      out.push({ row, gapDays: Math.round(gap), why: sharedUtr ? 'same reference number on a credit' : 'same amount credited back with a reversal narration' });
    }
  }
  return out.sort((a, b) => a.gapDays - b.gapDays);
}

// Two debits of the same amount to the same place within a day look like a
// double charge rather than a normal repeat purchase.
export function findDuplicates(rows, row) {
  return rows.filter((r) => r.i !== row.i && r.direction === 'debit' && r.amount === row.amount &&
    Math.abs((new Date(r.date) - new Date(row.date)) / 86400000) <= 1 &&
    similarity(r.narration, row.narration) >= 0.3);
}

export function narrationKeywords(row) {
  return tokens(row.narration).slice(0, 6).join(' ');
}
