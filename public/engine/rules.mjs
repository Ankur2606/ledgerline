// Turnaround-time rules for failed payments, from the RBI circular that governs
// auto-reversal in India. Numbers here are quoted from the circular's annex.
import { addDays, daysBetween, formatINR } from './normalize.mjs';

export const RBI_CIRCULAR = {
  id: 'RBI/2019-20/67',
  ref: 'DPSS.CO.PD No.629/02.01.014/2019-20',
  date: '2019-09-20',
  effective: '2019-10-15',
  title: 'Harmonisation of Turn Around Time (TAT) and customer compensation for failed transactions using authorised Payment Systems',
  url: 'https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=11740&Mode=0',
};

// T is the transaction date. "days" is the outer limit for the auto-reversal (R).
export const TAT = {
  upi_p2m: { days: 5, label: 'UPI payment to a merchant, confirmation not received', clause: 'Annex 4(b): auto-reversal within T+5' },
  upi_p2p: { days: 1, label: 'UPI transfer of funds, beneficiary account not credited', clause: 'Annex 4(a): auto-reversal by the beneficiary bank latest on T+1' },
  imps: { days: 1, label: 'IMPS, beneficiary account not credited', clause: 'Annex 3(a): auto-reversal latest on T+1' },
  atm: { days: 5, label: 'ATM cash not dispensed', clause: 'Annex 1(a): pro-active reversal within T+5' },
  card_pos: { days: 5, label: 'Card present at a merchant, no confirmation', clause: 'Annex 2(b): auto-reversal within T+5' },
  card_c2c: { days: 1, label: 'Card to card transfer not credited', clause: 'Annex 2(a): reversal latest on T+1' },
};

export const COMPENSATION_PER_DAY = 10000; // ₹100 a day, in paise

export function pickRule(claim, row) {
  const text = `${claim.raw || ''} ${row?.narration || ''}`.toLowerCase();
  if (/atm|withdraw|cash|dispens/.test(text)) return { key: 'atm', ...TAT.atm };
  if (/imps/.test(text)) return { key: 'imps', ...TAT.imps };
  if (/card to card|c2c/.test(text)) return { key: 'card_c2c', ...TAT.card_c2c };
  if (/pos|swipe|terminal|card/.test(text)) return { key: 'card_pos', ...TAT.card_pos };
  if (/upi|vpa|@ybl|@ok|@paytm|gpay|phonepe/.test(text)) return { key: 'upi_p2m', ...TAT.upi_p2m };
  if (/neft|rtgs|transfer to account|beneficiary/.test(text)) return { key: 'upi_p2p', ...TAT.upi_p2p };
  return { key: 'upi_p2m', ...TAT.upi_p2m };
}

export function refundDeadline(txnDate, rule) {
  return addDays(txnDate, rule.days);
}

export function compensationFor(deadline, asOf) {
  const late = daysBetween(deadline, asOf);
  if (late <= 0) return { days: 0, amount: 0 };
  return { days: late, amount: late * COMPENSATION_PER_DAY };
}

export function describeRule(rule) {
  return `${rule.clause} (${RBI_CIRCULAR.ref} dated ${RBI_CIRCULAR.date})`;
}

export { formatINR };
