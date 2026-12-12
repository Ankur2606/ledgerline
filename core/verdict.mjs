// Turning a matched claim into something an agent can act on and a person can read.
// The ledger is the business's own statement: a customer's payment arrives as a
// credit, and a refund the business sends out appears as a debit.
import { formatINR } from './normalize.mjs';
import { describeRule, compensationFor } from './rules.mjs';

const LABELS = {
  payment_landed: 'Payment landed in the ledger',
  refund_owed: 'Money is with the business, refund owed',
  already_refunded: 'Refund already sent',
  no_payment_in_ledger: 'Payment never reached this ledger',
  duplicate_received: 'Same payment received twice',
  outside_statement_window: 'Outside this statement',
  needs_human_review: 'Two entries fit',
};

const NEXT_ACTION = {
  payment_landed: 'Tell the customer the payment reached the account, quoting the date, amount and reference. If the order really did fail, the money is yours to refund, so refund it.',
  refund_owed: 'The payment is in the ledger, so the business holds the money. Refund it and quote the original reference. A person approves any refund before it is sent.',
  already_refunded: 'Do not refund again. Give the customer the refund date and its reference.',
  no_payment_in_ledger: 'Do not refund: the money never reached this account, so a refund would pay out money the business never received. Tell the customer their bank auto-reverses a failed UPI merchant payment, quote the date it is due, and ask for the UTR if it does not arrive.',
  duplicate_received: 'The same payment arrived twice, so one of them is the customer\'s money. Refund the duplicate and quote both references. A person approves the refund.',
  outside_statement_window: 'The statement does not reach the claim date. Pull the newer statement before answering.',
  needs_human_review: 'Two entries fit the claim. A person picks the right one before anyone answers the customer.',
};

// Who owes what, if anyone. A matcher says "a row exists"; a support team needs
// "the business owes 1,499 rupees" or "nobody owes anything yet".
function liabilityFor(status, claim, evidence, deadline, rule) {
  const amount = evidence?.[0]?.amount ?? claim.amount ?? 0;
  switch (status) {
    case 'refund_owed':
      return { party: 'the business', amount, action: 'Refund the customer and quote the original reference.', deadline: null, basis: 'The payment is in the business account and the order did not complete.' };
    case 'duplicate_received':
      return { party: 'the business', amount, action: 'Refund one of the two payments.', deadline: null, basis: 'Two payments of the same amount arrived for one order.' };
    case 'already_refunded':
      return { party: 'nobody', amount: 0, action: 'Nothing owed. Share the refund date and reference.', deadline: null, basis: 'A matching refund already left the account.' };
    case 'payment_landed':
      return { party: 'nobody', amount: 0, action: 'Nothing owed. Confirm the payment landed.', deadline: null, basis: 'The payment reached the business account and no failure was claimed.' };
    case 'no_payment_in_ledger':
      return { party: "the customer's bank", amount: claim.amount || 0, action: 'Auto-reverse the failed payment to the customer.', deadline: deadline || null, basis: rule ? `${rule.label}: ${rule.clause}` : 'The payment never reached this account, so the sending bank owes the reversal.' };
    default:
      return { party: 'unknown', amount: 0, action: 'A person decides before anyone is told what is owed.', deadline: null, basis: 'The evidence does not settle the claim.' };
  }
}

export function buildVerdict({ status, claim, ledger, evidence = [], reasoning = [], confidence = 'low', rule, deadline, compensation, extra = {} }) {
  const requiresHuman = ['refund_owed', 'duplicate_received', 'needs_human_review'].includes(status);
  const v = {
    status,
    label: LABELS[status] || status,
    confidence,
    claim: {
      text: claim.raw,
      amount: claim.amount,
      amountText: claim.amount ? formatINR(claim.amount) : null,
      date: claim.dateHint,
      channel: claim.channel,
      language: claim.language,
    },
    evidence: evidence.map((e) => ({
      date: e.row.date,
      amount: e.row.amount,
      amountText: formatINR(e.row.amount),
      direction: e.row.direction,
      narration: e.row.narration,
      reference: (e.row.refs?.utr || [])[0] || e.row.ref || null,
      line: e.row.line,
      why: e.reasons || e.why || [],
      score: e.score,
    })),
    reasoning,
    nextAction: NEXT_ACTION[status],
    requiresHuman,
    statement: ledger ? { id: ledger.id, format: ledger.format, rows: ledger.rows.length, coverage: ledger.coverage } : null,
    ...extra,
  };
  if (rule && deadline) {
    v.turnaround = {
      rule: rule.label,
      clause: describeRule(rule),
      deadline,
      compensation: compensation ? {
        days: compensation.days,
        amount: compensation.amount,
        text: compensation.days > 0 ? `${formatINR(compensation.amount)} at ₹100 a day for ${compensation.days} day(s), payable by the customer's bank` : 'none yet',
      } : null,
    };
  }
  v.liability = liabilityFor(status, claim, v.evidence, deadline, rule);
  v.reply = replyFor(v);
  return v;
}

export function replyFor(v) {
  const ev = v.evidence[0];
  const amt = v.claim.amount ? formatINR(v.claim.amount) : 'the amount';
  const when = ev ? ev.date : 'the date shown';
  const ref = ev && ev.reference ? ` (ref ${ev.reference})` : '';
  const en = {
    payment_landed: `We have your payment of ${amt} on ${when}${ref}. If your order did not go through, we are refunding it.`,
    refund_owed: `Your payment of ${amt} on ${when}${ref} reached us, so we are refunding it now.`,
    already_refunded: `The refund of ${amt} was sent on ${when}${ref}. Please check your statement; it can take a day to show.`,
    no_payment_in_ledger: `That payment did not reach us, so it will be reversed by your bank automatically. For a UPI merchant payment the reversal is due by ${v.turnaround?.deadline || 'the date set by RBI rules'}. If it does not arrive, share the UTR and we will trace it with the payment network.`,
    duplicate_received: `${amt} reached us twice${ref}. One payment is being refunded to you.`,
    outside_statement_window: `We are checking the statement that covers ${v.claim.date || 'that date'} and will come back to you.`,
    needs_human_review: `We are checking your case and will come back shortly.`,
  }[v.status];
  const hi = {
    payment_landed: `Aapka ${amt} ka payment ${when} ko humein mil gaya${ref}. Agar order complete nahi hua to hum refund kar rahe hain.`,
    refund_owed: `Aapka ${amt} ${when} ko hum tak pahuncha${ref}, hum abhi refund kar rahe hain.`,
    already_refunded: `${amt} ka refund ${when} ko bhej diya gaya tha${ref}. Kripya statement check karein.`,
    no_payment_in_ledger: `Ye payment hum tak nahi pahuncha, isliye bank ise apne aap reverse karega. UPI merchant payment ka reversal ${v.turnaround?.deadline || 'RBI ke niyam ke hisaab se'} tak aa jata hai. Na aaye to UTR bhejein.`,
    duplicate_received: `${amt} do baar hum tak pahuncha${ref}. Ek payment ka refund kar rahe hain.`,
    outside_statement_window: `Hum ${v.claim.date || 'usi date'} ka statement check kar rahe hain aur jaldi batayenge.`,
    needs_human_review: `Hum aapka case check kar rahe hain aur jaldi reply karenge.`,
  }[v.status];
  return { en, hi };
}
