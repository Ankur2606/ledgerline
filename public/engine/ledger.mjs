// The ledger: ingest a statement once, then answer payment claims against it.
// No dependencies and no Node built-ins, so the same engine runs in the browser
// playground, in the HTTP API and inside the MCP server.
import { parseStatement } from './parse.mjs';
import { parseClaim } from './claim.mjs';
import { findCandidates, findReversals } from './match.mjs';
import { pickRule, refundDeadline, compensationFor } from './rules.mjs';
import { buildVerdict } from './verdict.mjs';
import { formatINR } from './normalize.mjs';

function fingerprint(text) {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = ((h1 ^ c) * 16777619) >>> 0;
    h2 = (h2 + c * (i + 7)) >>> 0;
  }
  return (h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0')).slice(0, 16);
}

export function ingest(text, opts = {}) {
  const parsed = parseStatement(text, opts);
  if (!parsed.ok) return { ok: false, error: parsed.error, warnings: parsed.warnings };
  const debits = parsed.rows.filter((r) => r.direction === 'debit');
  const credits = parsed.rows.filter((r) => r.direction === 'credit');
  const sum = (rows) => rows.reduce((a, r) => a + r.amount, 0);
  return {
    ok: true,
    id: 'stmt_' + fingerprint(text),
    format: parsed.format,
    rows: parsed.rows,
    coverage: parsed.coverage,
    warnings: parsed.warnings,
    stats: {
      rows: parsed.rows.length,
      debits: debits.length,
      credits: credits.length,
      debitTotal: sum(debits),
      creditTotal: sum(credits),
      debitTotalText: formatINR(sum(debits)),
      creditTotalText: formatINR(sum(credits)),
      firstRowDate: parsed.coverage?.from || null,
      lastRowDate: parsed.coverage?.to || null,
    },
    meta: { ingestedFrom: opts.source || 'inline', headerRow: parsed.headerRow },
  };
}

const orderOf = (row) => {
  const m = String(row.narration || '').match(/ORDER\s*#?\s*(\d{3,8})/i);
  return m ? m[1] : null;
};
const sameOrder = (a, b) => { const x = orderOf(a); return x && x === orderOf(b); };

function confidenceOf(top, second) {
  if (!top) return 'low';
  const margin = second ? top.score - second.score : 1;
  if (top.score >= 0.9 && margin >= 0.05) return 'high';
  if (top.score >= 0.72 && margin >= 0.1) return 'medium';
  return 'low';
}

export function verify(ledger, input, opts = {}) {
  const asOf = opts.asOf || new Date().toISOString().slice(0, 10);
  const claim = typeof input === 'string'
    ? parseClaim(input, { asOf })
    : { ...parseClaim(input.text || '', { asOf }), ...input };
  const rows = ledger.rows || [];
  const cov = ledger.coverage;
  const base = { claim, ledger };
  const candidates = findCandidates(rows, claim, opts);
  const claimUtrs = claim.refs?.utr || [];
  const utrInLedger = claimUtrs.length
    ? rows.some((r) => (r.refs?.utr || []).some((u) => claimUtrs.includes(u)) || claimUtrs.includes(r.ref))
    : null;
  const credits = candidates.filter((c) => c.row.direction === 'credit');
  const debits = candidates.filter((c) => c.row.direction === 'debit');
  const topCredit = credits[0];
  const topDebit = debits[0];
  const top = candidates[0];
  const claimEnd = claim.dateHint || claim.dateWindow?.[1];

  // The claim sits past the end of this statement: we simply cannot answer it.
  if (cov && claimEnd && claimEnd > cov.to) {
    return buildVerdict({ ...base, status: 'outside_statement_window', confidence: 'high', evidence: [],
      reasoning: [`The claim points at ${claimEnd}, but this statement runs only to ${cov.to}.`,
        'A matching entry could sit in a newer statement that is not in hand.'],
      extra: { suggestedQuestion: 'Share the statement that covers this date, or the UTR, so the entry can be traced.' } });
  }

  // A reference the customer quotes that appears nowhere in the statement is the
  // strongest single signal that the money never reached this account.
  if (claimUtrs.length && utrInLedger === false) {
    const rule = pickRule(claim, null);
    const deadline = claim.dateHint ? refundDeadline(claim.dateHint, rule) : null;
    const compensation = deadline ? compensationFor(deadline, asOf) : null;
    return buildVerdict({ ...base, status: 'no_payment_in_ledger', confidence: 'high', evidence: [],
      reasoning: [`The customer quotes reference ${claimUtrs.join(', ')}, which appears in none of the ${rows.length} entries.`,
        'A reference that is absent from the statement is stronger evidence than a rough amount and date match.',
        deadline ? `A failed UPI merchant payment is auto-reversed within ${rule.days} days, so the customer's money is due back by ${deadline}.` : 'No date was given, so the auto-reversal date cannot be computed.'],
      rule, deadline, compensation,
      extra: { suggestedQuestion: 'Ask the customer to confirm the UTR from their bank app; a mistyped reference looks the same as a payment that never arrived.' } });
  }

  // Nothing matched at all.
  if (!top || top.score < 0.4) {
    const rule = pickRule(claim, null);
    const deadline = claim.dateHint ? refundDeadline(claim.dateHint, rule) : null;
    const compensation = deadline ? compensationFor(deadline, asOf) : null;
    return buildVerdict({ ...base, status: 'no_payment_in_ledger', confidence: 'medium', evidence: [],
      reasoning: [`No row among ${rows.length} entries matches the amount, date and description closely enough.`,
        'The money did not arrive in this ledger, so a refund here would pay out money the business never received.',
        deadline ? `A failed UPI merchant payment carries an auto-reversal window of ${rule.days} days, so the customer's bank owes them the money by ${deadline}.` : 'No date was given, so the auto-reversal date cannot be computed.'],
      rule, deadline, compensation,
      extra: { suggestedQuestion: 'Ask for the UTR, the exact time, or a screenshot of the debit.' } });
  }

  // Two entries fit about equally well. Before asking for a person, check whether
  // the tie is itself the answer: a payment and its refund, or a double payment.
  const tie = candidates[1] && top.score - candidates[1].score < 0.1 && top.score < 0.92;
  if (tie) {
    const a = candidates[0].row;
    const b = candidates[1].row;
    const gap = Math.abs((new Date(a.date) - new Date(b.date)) / 86400000);
    const pair = a.amount === b.amount && a.direction !== b.direction && gap <= 14;
    const doubleCredit = a.amount === b.amount && a.direction === 'credit' && b.direction === 'credit' && gap <= 1 &&
      (claim.allegesDuplicate || sameOrder(a, b));
    if (pair) {
      const credit = a.direction === 'credit' ? candidates[0] : candidates[1];
      const refund = a.direction === 'credit' ? candidates[1] : candidates[0];
      return buildVerdict({ ...base, status: 'already_refunded', confidence: 'medium',
        evidence: [{ ...credit, reasons: [...credit.reasons, 'money in'] },
          { ...refund, reasons: [...refund.reasons, 'the same amount going back out'] }],
        reasoning: ['The two entries are a payment and its refund, so the money has already gone back to the customer.'] });
    }
    if (doubleCredit) {
      return buildVerdict({ ...base, status: 'duplicate_received', confidence: 'medium',
        evidence: [candidates[0], candidates[1]],
        reasoning: ['Two payments of the same amount arrived within a day of each other, which reads as a double payment.'] });
    }
    return buildVerdict({ ...base, status: 'needs_human_review', confidence: 'low',
      evidence: [top, candidates[1]],
      reasoning: ['Two entries fit the claim about equally well and the money answer depends on which one is right.'] });
  }

  const rule = pickRule(claim, top.row);

  // The customer's money arrived: the business holds it.
  if (topCredit && (!topDebit || topCredit.score >= topDebit.score - 0.05)) {
    const credit = topCredit;
    const refunds = findReversals(rows, credit.row).filter((r) => r.row.direction === 'debit');
    if (refunds.length) {
      const rev = refunds[0];
      return buildVerdict({ ...base, status: 'already_refunded', confidence: confidenceOf(topCredit, candidates[1]),
        evidence: [{ ...credit, reasons: [...credit.reasons, 'money in, so the business received it'] },
          { row: rev.row, why: [rev.why, `sent ${rev.gapDays} day(s) after the payment`] }],
        reasoning: ['The payment is in the ledger and a matching refund went out after it, so the customer already has the money back.'] });
    }
    const sameDayCredits = credits.filter((c) => c.row.i !== credit.row.i && c.row.amount === credit.row.amount &&
      Math.abs((new Date(c.row.date) - new Date(credit.row.date)) / 86400000) <= 1 && c.score >= 0.75 &&
      (claim.allegesDuplicate || sameOrder(c.row, credit.row)));
    if (sameDayCredits.length) {
      return buildVerdict({ ...base, status: 'duplicate_received', confidence: 'medium',
        evidence: [credit, ...sameDayCredits.map((c) => ({ row: c.row, reasons: ['same amount, same day, same description'] }))],
        reasoning: ['Two credits of the same amount arrived within a day of each other, which reads as a double payment.'] });
    }
    const status = claim.claimsFailure ? 'refund_owed' : 'payment_landed';
    return buildVerdict({ ...base, status, confidence: confidenceOf(topCredit, candidates[1]), evidence: [credit],
      reasoning: [...credit.reasons,
        'the matching row is a credit, so the money reached the business account',
        claim.claimsFailure ? 'the customer says the order did not complete, so the money held here is refundable' : 'the customer\'s claim that the payment failed is not supported by the ledger'] });
  }

  // A debit matched but no credit did: either a refund already went out, or the
  // payment never arrived.
  if (topDebit) {
    const looksLikeRefund = /refund|revers|return|credit back|credit adjustment/i.test(topDebit.row.narration);
    if (looksLikeRefund) {
      return buildVerdict({ ...base, status: 'already_refunded', confidence: confidenceOf(topDebit, candidates[1]),
        evidence: [topDebit],
        reasoning: [...topDebit.reasons, 'this is a refund leaving the account, so the customer has already been paid back'] });
    }
  }

  const deadline = claim.dateHint ? refundDeadline(claim.dateHint, rule) : null;
  const compensation = deadline ? compensationFor(deadline, asOf) : null;
  return buildVerdict({ ...base, status: 'no_payment_in_ledger', confidence: 'medium',
    evidence: top ? [top] : [],
    reasoning: ['The closest rows are not payments in; no credit matches the amount and date the customer describes.',
      deadline ? `A failed UPI merchant payment is auto-reversed by the beneficiary bank within ${rule.days} days, so the customer's money is due back by ${deadline}.` : 'No date was given, so the auto-reversal date cannot be computed.'],
    rule, deadline, compensation,
    extra: { suggestedQuestion: 'Ask for the UTR, the exact time, or a screenshot of the debit.' } });
}

export function findPayment(ledger, query, opts = {}) {
  const claim = typeof query === 'string' ? parseClaim(query, opts) : query;
  return findCandidates(ledger.rows || [], claim, opts).slice(0, opts.limit || 5).map((c) => ({
    date: c.row.date,
    amount: c.row.amount,
    amountText: formatINR(c.row.amount),
    direction: c.row.direction,
    narration: c.row.narration,
    reference: (c.row.refs?.utr || [])[0] || c.row.ref || null,
    score: c.score,
    why: c.reasons,
  }));
}

export { parseClaim, formatINR };
