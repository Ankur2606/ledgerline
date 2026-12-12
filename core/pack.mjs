// Evidence pack: the bundle a merchant attaches to a bank dispute or an
// Ombudsman complaint. Markdown for a person, JSON for a system, both carrying
// the chain hash so the pack can be checked against the log later.
import { formatINR } from './normalize.mjs';
import { RBI_CIRCULAR } from './rules.mjs';

export function buildPack({ verdict, entry, chain, merchant = {} }) {
  const claim = verdict.claim || {};
  const lines = [];
  lines.push(`# Payment claim ${entry ? '#' + entry.index : ''} — ${verdict.label}`);
  lines.push('');
  lines.push(`**Recorded:** ${entry ? entry.at : new Date().toISOString()}`);
  lines.push(`**Business:** ${merchant.name || 'Kettle & Co'}${merchant.account ? ` · account ${merchant.account}` : ''}`);
  lines.push(`**Statement:** ${verdict.statement?.id || 'n/a'} · ${verdict.statement?.rows || 0} rows · covers ${verdict.statement?.coverage?.from || '?'} to ${verdict.statement?.coverage?.to || '?'}`);
  lines.push('');
  lines.push('## What the customer said');
  lines.push('');
  lines.push(`> ${claim.text || '(no text)'}`);
  lines.push('');
  if (claim.amount) lines.push(`Amount claimed: **${formatINR(claim.amount)}**${claim.date ? ` · date ${claim.date}` : ''}`);
  lines.push('');
  lines.push('## Verdict');
  lines.push('');
  lines.push(`**${verdict.status}** — ${verdict.label} · confidence ${verdict.confidence}`);
  lines.push('');
  if (verdict.reasoning?.length) {
    for (const r of verdict.reasoning) lines.push(`- ${r}`);
    lines.push('');
  }
  if (verdict.evidence?.length) {
    lines.push('## Statement rows relied on');
    lines.push('');
    lines.push('| Date | Amount | Direction | Reference | Narration | Line |');
    lines.push('| --- | --- | --- | --- | --- | --- |');
    for (const e of verdict.evidence) {
      lines.push(`| ${e.date} | ${e.amountText} | ${e.direction} | ${e.reference || '-'} | ${String(e.narration).replace(/\|/g, '/')} | ${e.line} |`);
    }
    lines.push('');
  }
  if (verdict.liability) {
    lines.push('## Who owes what');
    lines.push('');
    lines.push(`- Owed by: **${verdict.liability.party}**`);
    lines.push(`- Amount: **${formatINR(verdict.liability.amount)}**`);
    lines.push(`- Action: ${verdict.liability.action}`);
    if (verdict.liability.deadline) lines.push(`- Deadline: **${verdict.liability.deadline}**`);
    lines.push(`- Basis: ${verdict.liability.basis}`);
    lines.push('');
  }
  if (verdict.turnaround) {
    lines.push('## Turnaround rule');
    lines.push('');
    lines.push(`${verdict.turnaround.clause}. Deadline ${verdict.turnaround.deadline}.`);
    lines.push(`Compensation: ${verdict.turnaround.compensation?.text || 'none'}.`);
    lines.push('');
    lines.push(`Source: ${RBI_CIRCULAR.id} (${RBI_CIRCULAR.ref}) dated ${RBI_CIRCULAR.date}, effective ${RBI_CIRCULAR.effective}: ${RBI_CIRCULAR.title}.`);
    lines.push('');
  }
  if (verdict.nextAction) {
    lines.push('## Next action');
    lines.push('');
    lines.push(verdict.nextAction);
    lines.push('');
  }
  if (entry) {
    lines.push('## Integrity');
    lines.push('');
    lines.push('This case is one entry in a hash chain. Each entry commits to the hash of the one before it, so any later edit breaks the chain and is detectable without trusting this document.');
    lines.push('');
    lines.push('```');
    lines.push(`entry      ${entry.index}`);
    lines.push(`hash       ${entry.hash}`);
    lines.push(`previous   ${entry.prev}`);
    if (chain) lines.push(`chain head ${chain.head} (${chain.entries} entries, ${chain.ok ? 'verified' : 'BROKEN'})`);
    lines.push('```');
  }
  const json = { version: 1, generatedAt: new Date().toISOString(), merchant, verdict, entry, chain };
  return { markdown: lines.join('\n'), json };
}
