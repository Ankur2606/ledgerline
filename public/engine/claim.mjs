// Claim parsing: what a customer says happened, turned into fields a matcher can use.
import { parseAmount, parseDate, extractRefs, addDays, tokens } from './normalize.mjs';

const FAILED = [
  /fail(ed|ure|s)?/i, /declin/i, /not\s+(successful|complet|credited|received|confirm)/i,
  /never\s+(confirm|complet|arriv|reach|receiv)/i, /didn.?t\s+(go\s+through|complete|arrive|confirm|work)/i,
  /did\s+not\s+(go\s+through|complet|confirm|work|arrive)/i, /pending/i, /stuck/i, /deduct(ed)?/i,
  /charged\s+(twice|again)/i, /was\s+charged/i, /no\s+order/i, /order\s+(never|not)\s+(came|arrived|confirm)/i,
  /never\s+came/i, /not\s+(delivered|received|credited)/i, /cut\s+from/i, /deducted/i, /went\s+wrong/i,
  /kat\s*(gay|gaye|gaya)/i, /kaat/i, /nahi\s*(aaya|aya|mila|hua)/i, /fail\s*ho/i,
  /cut\s+(ho|gaya)/i, /not\s+dispensed/i, /no\s+cash/i, /debited\s+but/i,
];
const CREDITED_WORDS = [/received/i, /credited/i, /aa\s*gaya/i, /mil\s*gaya/i, /landed/i, /success/i];

const CHANNELS = [
  ['atm', /atm|withdraw|cash|dispens/i],
  ['upi', /upi|vpa|gpay|phonepe|paytm|bhim|@ybl|@ok|\butr\b|\brrn\b/i],
  ['card', /card|pos|swipe|visa|master/i],
  ['neft', /neft|imps|rtgs|bank\s+transfer/i],
];

export function parseClaim(text, opts = {}) {
  const raw = String(text || '').trim();
  const lower = raw.toLowerCase();
  const refs = extractRefs(raw);
  const amounts = [];
  for (const m of raw.matchAll(/(?:₹|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)/gi)) {
    const v = parseAmount(m[1]);
    if (v) amounts.push(v);
  }
  for (const m of raw.matchAll(/([\d,]+(?:\.\d{1,2})?)\s*(?:rupees|rupaye|rs|inr|bucks)/gi)) {
    const v = parseAmount(m[1]);
    if (v) amounts.push(v);
  }
  if (!amounts.length) {
    for (const m of raw.matchAll(/(?<![\d.])(\d{2,7}(?:\.\d{1,2})?)(?![\d])/g)) {
      const before = raw.slice(Math.max(0, m.index - 14), m.index).toLowerCase();
      // "order 8841" or "ref 40231..." is a reference, not money.
      if (/(^|\s)(order|ref|utr|txn|no\.?|#|id)\s*[:#-]?\s*$/.test(before)) continue;
      const v = parseAmount(m[1]);
      if (v && v >= 1000) amounts.push(v);
    }
  }
  const amount = amounts.length ? amounts.sort((a, b) => b - a)[0] : null;

  let dateHint = null;
  let dateWindow = null;
  const asOf = opts.asOf || new Date().toISOString().slice(0, 10);
  if (/\b(today|aaj)\b/i.test(lower)) { dateHint = asOf; dateWindow = [asOf, asOf]; }
  else if (/\b(yesterday|kal)\b/i.test(lower)) { dateHint = addDays(asOf, -1); dateWindow = [addDays(asOf, -2), asOf]; }
  else {
    const explicit = raw.match(/\b(\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4}|\d{1,2}\s*(?:st|nd|rd|th)?\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s*\d{0,4}|\d{4}-\d{2}-\d{2})\b/i);
    if (explicit) {
      let d = parseDate(explicit[1], { defaultYear: Number(asOf.slice(0, 4)) });
      if (d && !/\d{4}/.test(explicit[1])) {
        // A yearless date is read as the current year unless that lands well in
        // the future, which means the customer meant last year.
        const ahead = (new Date(d) - new Date(asOf)) / 86400000;
        if (ahead > 45) d = String(Number(d.slice(0, 4)) - 1) + d.slice(4);
      }
      dateHint = d;
      if (d) dateWindow = [addDays(d, -2), addDays(d, 2)];
    }
  }
  if (!dateWindow && /\b(last\s+week|pichle\s+hafte)\b/i.test(lower)) dateWindow = [addDays(asOf, -9), addDays(asOf, -1)];

  let channel = 'unknown';
  for (const [id, re] of CHANNELS) if (re.test(lower)) { channel = id; break; }

  const isFailure = FAILED.some((re) => re.test(lower));
  const allegesDuplicate = /(twice|two\s+times|2\s+times|double|duplicate|do\s+baar|do\s+bar|dono\s+baar)/i.test(lower);
  const saysCredited = CREDITED_WORDS.some((re) => re.test(lower)) && !isFailure;

  const language = /[\u0900-\u097F]/.test(raw) ? 'hi' : /\b(kal|aaj|paisa|paise|nahi|hua|gaya|bhai|wapas|kat)\b/i.test(lower) ? 'hinglish' : 'en';

  const merchantTokens = tokens(raw).filter((t) => !/^\d+$/.test(t)).slice(0, 12);

  return {
    raw,
    amount,
    amountRaw: amount ? amounts.map((a) => a) : [],
    dateHint,
    dateWindow,
    refs,
    channel,
    claimsFailure: isFailure,
    allegesDuplicate,
    saysCredited,
    language,
    merchantTokens,
    asOf,
  };
}
