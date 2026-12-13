import { ingest, verify } from './engine/ledger.mjs';
import { formatINR } from './engine/normalize.mjs';
import { appendEntry, verifyChain, findRepeat } from './engine/claimlog.mjs';

const $ = (sel) => document.querySelector(sel);
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };

const state = { samples: null, ledger: null, statementText: '', file: null, asOf: '2026-12-01' };

const STATUS_TONE = {
  payment_landed: 'good', already_refunded: 'good',
  refund_owed: 'warn', duplicate_received: 'warn',
  no_payment_in_ledger: 'cool', outside_statement_window: 'cool',
  needs_human_review: 'bad',
};
const CONF_WIDTH = { high: 92, medium: 64, low: 34 };

function statusPill(status, label) {
  const s = el('span', `status ${STATUS_TONE[status] || 'cool'}`);
  s.appendChild(el('i', 'dot'));
  s.appendChild(el('span', '', label || status.replace(/_/g, ' ')));
  return s;
}

function renderVerdict(v, target, compact = false) {
  target.innerHTML = '';
  const head = el('div');
  head.appendChild(statusPill(v.status, v.label));
  target.appendChild(head);

  const amount = v.claim.amount ? formatINR(v.claim.amount) : 'Amount not stated';
  target.appendChild(el('div', 'verdict-amount', amount));
  target.appendChild(el('div', 'verdict-sub',
    `${v.claim.date ? 'Claim date ' + v.claim.date : 'No date in the claim'} · ${v.claim.channel === 'unknown' ? 'rail unclear' : v.claim.channel.toUpperCase()} · ${v.claim.language === 'hinglish' ? 'Hinglish' : v.claim.language === 'hi' ? 'Hindi' : 'English'}`));

  const conf = el('div', 'conf');
  conf.appendChild(el('span', '', `confidence ${v.confidence}`));
  const bar = el('div', 'bar');
  const fill = el('i');
  fill.style.width = (CONF_WIDTH[v.confidence] || 30) + '%';
  bar.appendChild(fill);
  conf.appendChild(bar);
  target.appendChild(conf);

  if (v.evidence.length) {
    const wrap = el('div', 'evidence');
    const table = el('table');
    table.innerHTML = '<thead><tr><th>Date</th><th>Amount</th><th>Direction</th><th>Statement row</th></tr></thead>';
    const body = el('tbody');
    for (const e of v.evidence) {
      const tr = el('tr');
      tr.appendChild(el('td', 'num', e.date));
      tr.appendChild(el('td', 'num', e.amountText));
      const dir = el('td');
      dir.appendChild(el('span', `tag ${e.direction === 'credit' ? 'in' : 'out'}`, e.direction));
      tr.appendChild(dir);
      const narr = el('td', 'narr', e.narration + (e.reference ? ` · ref ${e.reference}` : '') + ` · line ${e.line}`);
      tr.appendChild(narr);
      body.appendChild(tr);
    }
    table.appendChild(body);
    wrap.appendChild(table);
    target.appendChild(wrap);
  }

  if (v.reasoning?.length && !compact) {
    const ul = el('ul', 'reasons');
    for (const r of v.reasoning) ul.appendChild(el('li', '', r));
    target.appendChild(ul);
  }

  if (v.turnaround) {
    const box = el('div', 'turnaround');
    const b = el('b', '', v.turnaround.deadline);
    box.append('Reversal due by ', b, ` · ${v.turnaround.compensation?.text || ''}`);
    box.appendChild(el('p', '', v.turnaround.clause));
    target.appendChild(box);
  }

  if (v.requiresHuman) {
    const flag = el('div', 'human-flag');
    flag.append('A person approves this before anything is sent or refunded.');
    target.appendChild(flag);
  }

  if (!compact && v.nextAction) {
    const na = el('div', 'reply');
    na.appendChild(el('div', 'verdict-sub', 'Next action'));
    const p = el('p', '', v.nextAction);
    na.appendChild(p);
    target.appendChild(na);
  }

  if (!compact && v.reply) {
    const box = el('div', 'reply');
    const hd = el('div', 'reply-head');
    hd.appendChild(el('div', 'verdict-sub', 'Ready reply'));
    const tabs = el('div', 'tabs');
    const en = el('button', '', 'English'); en.setAttribute('aria-selected', 'true');
    const hi = el('button', '', 'Hinglish'); hi.setAttribute('aria-selected', 'false');
    tabs.append(en, hi);
    hd.appendChild(tabs);
    box.appendChild(hd);
    const text = el('p', '', v.reply.en);
    box.appendChild(text);
    en.onclick = () => { en.setAttribute('aria-selected', 'true'); hi.setAttribute('aria-selected', 'false'); text.textContent = v.reply.en; };
    hi.onclick = () => { hi.setAttribute('aria-selected', 'true'); en.setAttribute('aria-selected', 'false'); text.textContent = v.reply.hi; };
    target.appendChild(box);
  }
}

async function loadStatement(file) {
  const res = await fetch(`./statements/${file}`);
  const text = await res.text();
  const ledger = ingest(text, { source: file });
  state.statementText = text;
  state.ledger = ledger;
  state.file = file;
  const meta = state.samples.statements.find((s) => s.file === file);
  const strip = $('#ledger-strip');
  strip.innerHTML = '';
  const add = (label, value) => { const s = el('span', '', label + ' '); const b = el('b', '', value); s.appendChild(b); strip.appendChild(s); };
  add('format', ledger.format);
  add('rows', String(ledger.stats.rows));
  add('covers', `${ledger.coverage.from} → ${ledger.coverage.to}`);
  add('in', ledger.stats.creditTotalText);
  add('out', ledger.stats.debitTotalText);
  if (meta) strip.appendChild(el('span', '', `${meta.bank} · ${meta.kind}`));
  return ledger;
}

function runVerify() {
  const claim = $('#claim-input').value.trim();
  if (!claim || !state.ledger) return;
  const asOf = $('#asof-input').value || state.asOf;
  const v = verify(state.ledger, claim, { asOf });
  $('#verdict-empty').style.display = 'none';
  renderVerdict(v, $('#verdict'));
}

async function runAgent() {
  const message = $('#agent-claim').value.trim();
  if (!message) return;
  const btn = $('#agent-run');
  btn.disabled = true;
  btn.textContent = 'Running…';
  $('#agent-empty').style.display = 'none';
  $('#agent-trace').innerHTML = '';
  $('#agent-answer').innerHTML = '';
  try {
    const res = await fetch('./api/agent', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ statement_csv: state.statementText, message, as_of: $('#asof-input').value || state.asOf }),
    });
    const data = await res.json();
    if (!data.ok) {
      const v = verify(state.ledger, message, { asOf: $('#asof-input').value || state.asOf });
      const note = el('div', 'step');
      note.appendChild(el('div', 'call', 'engine.verify_claim'));
      note.appendChild(el('div', 'out', `No model key on this deployment, so the deterministic engine answered. Verdict: ${v.status}. The same tool the agent would have called, same evidence.`));
      $('#agent-trace').appendChild(note);
      const answer = el('div', 'answer');
      answer.appendChild(el('div', 'who', 'Reply the engine would send'));
      answer.appendChild(el('div', '', v.reply.en));
      $('#agent-answer').appendChild(answer);
      return;
    }
    for (const t of data.trace) {
      const step = el('div', 'step');
      const shownArgs = Object.entries(t.args).filter(([k, v]) => v !== undefined && k !== 'statement_csv');
      step.appendChild(el('div', 'call', `${t.tool}(${shownArgs.map(([k, v]) => `${k}: ${typeof v === 'string' ? (v.length > 46 ? JSON.stringify(v.slice(0, 46) + '…') : JSON.stringify(v)) : v}`).join(', ')})`));
      const summary = t.result?.status ? `${t.result.status} · ${t.result.confidence} confidence · ${t.result.evidence?.length || 0} evidence row(s)`
        : t.result?.ledger_id ? `ledger ${t.result.ledger_id} · ${t.result.rows} rows · covers ${t.result.covers?.from} → ${t.result.covers?.to}`
        : JSON.stringify(t.result).slice(0, 160);
      step.appendChild(el('div', 'out', summary));
      $('#agent-trace').appendChild(step);
    }
    const answer = el('div', 'answer');
    answer.appendChild(el('div', 'who', `Agent reply · ${data.model}`));
    answer.appendChild(el('div', '', data.answer));
    $('#agent-answer').appendChild(answer);
  } catch (err) {
    const step = el('div', 'step');
    step.appendChild(el('div', 'call', 'error'));
    step.appendChild(el('div', 'out', String(err.message || err)));
    $('#agent-trace').appendChild(step);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Run the agent';
  }
}

const CODE = {
  mcp: {
    name: 'claude_desktop_config.json',
    text: `{
  "mcpServers": {
    "ledgerline": {
      "command": "npx",
      "args": ["-y", "github:Ankur2606/ledgerline"],
      "env": {}
    }
  }
}

// or point any MCP client at the hosted server:
// POST https://ledgerline-mcp.netlify.app/mcp
// tools: ingest_statement, verify_claim, adjudicate_claim,
//        verify_claim_log, find_payment, ledger_stats`,
  },
  curl: {
    name: 'curl',
    text: `# load a statement
curl -X POST https://ledgerline-mcp.netlify.app/api/ingest \\
  -H 'content-type: application/json' \\
  -d '{"statement_csv":"Date,Narration,Withdrawal Amt.,Deposit Amt.,Closing Balance\\n12/11/2026,UPI-BLINKIT@YBL-412345678901-Payment,299.00,,10234.50"}'

# check a claim against it
curl -X POST https://ledgerline-mcp.netlify.app/api/verify \\
  -H 'content-type: application/json' \\
  -d '{"statement_csv":"...","claim":"paid 299 on 12 Nov, order failed, refund please","as_of":"2026-11-20"}'

# what comes back
{
  "status": "refund_owed",
  "label": "Money is with the business, refund owed",
  "confidence": "medium",
  "evidence": [{ "date": "2026-11-12", "amountText": "₹299", "direction": "credit",
                 "narration": "UPI-BLINKIT@YBL-412345678901-Payment", "line": 2 }],
  "nextAction": "The payment is in the ledger, so the business holds the money...",
  "requiresHuman": true,
  "reply": { "en": "...", "hi": "..." }
}`,
  },
  tools: {
    name: 'tool schemas',
    text: `ingest_statement(statement_csv, label?)
  Auto-detects HDFC / ICICI / SBI / PhonePe layouts. Returns ledger_id, row count,
  date coverage, totals in and out.

verify_claim(ledger_id, claim, as_of?)
  The customer message verbatim, Hindi / Hinglish / English.
  Returns one of:
    payment_landed          money is in the ledger, claim says it failed
    refund_owed             money is in, order failed, refund is due
    already_refunded        a matching refund already left the account
    duplicate_received      the same payment arrived twice
    no_payment_in_ledger    the money never reached this account
    outside_statement_window  the statement does not cover the date
    needs_human_review      two rows fit, a person must pick
  Plus evidence rows, reasoning, next action, RBI turnaround deadline,
  and a reply in English and Hinglish.

adjudicate_claim(ledger_id, claim, as_of?)
  verify_claim, then append the verdict to a hash chained log.
  Returns the verdict, the entry with its hash, any earlier claim for the
  same amount and date, and the chain state.

verify_claim_log(ledger_id)
  Walks the chain: verifies or names the entry that was edited.

find_payment(ledger_id, query, limit?)
  Candidates only, no verdict. For ambiguous claims or a person's review.

ledger_stats(ledger_id)
  Coverage, totals, format, and the turnaround rules in force.`,
  },
};

function setCodeTab(key) {
  for (const b of document.querySelectorAll('.api-tabs button')) b.setAttribute('aria-selected', String(b.dataset.tab === key));
  $('#code-name').textContent = CODE[key].name;
  $('#code-block').textContent = CODE[key].text;
}

async function renderEvals() {
  const res = await fetch('./eval.json');
  const data = await res.json();
  const body = $('#eval-body');
  body.innerHTML = '';
  const t = data.tuned, h = data.heldout;
  const totalRuns = t.runs + h.runs;
  const totalCases = t.cases + h.cases;
  const acc = (t.accuracy * t.runs + h.accuracy * h.runs) / totalRuns;

  const grid = el('div', 'eval-grid');
  const metric = (value, label, sub) => {
    const m = el('div', 'card metric reveal');
    m.appendChild(el('b', '', value));
    m.appendChild(el('span', '', label));
    if (sub) m.appendChild(el('small', '', sub));
    return m;
  };
  grid.append(
    metric(`${(acc * 100).toFixed(1)}%`, 'accuracy across both sets', `${totalRuns} runs · ${totalCases} labelled claims`),
    metric(`${(Math.max(t.unsafeRefundRate, h.unsafeRefundRate) * 100).toFixed(0)}%`, 'refunds promised with no evidence', 'the failure that costs money'),
    metric(`${t.latency.medianMs} ms`, 'median verdict', 'deterministic engine, no model call'),
    metric(`${h.accuracy === 1 ? '100' : (h.accuracy * 100).toFixed(0)}%`, 'on the held-out set', 'written after tuning'),
  );
  body.appendChild(grid);

  const card = el('div', 'card panel reveal');
  card.appendChild(el('h3', '', 'By verdict'));
  const chart = el('div');
  chart.style.display = 'grid';
  chart.style.gap = '10px';
  chart.style.marginTop = '16px';
  for (const s of h.perStatus) {
    const row = el('div', 'bar-row');
    row.appendChild(el('span', '', s.status.replace(/_/g, ' ')));
    const track = el('div', 'track');
    const fill = el('i');
    fill.style.width = `${Math.round(s.recall * 100)}%`;
    track.appendChild(fill);
    row.appendChild(track);
    row.appendChild(el('span', '', `${s.correct}/${s.runs}`));
    chart.appendChild(row);
  }
  card.appendChild(chart);

  const table = el('table', 'data');
  table.innerHTML = '<thead><tr><th>Statement layout</th><th>Runs</th><th>Accuracy</th></tr></thead>';
  const tb = el('tbody');
  for (const f of [...t.perFormat, ...h.perFormat]) {
    const tr = el('tr');
    tr.appendChild(el('td', '', f.file));
    tr.appendChild(el('td', 'num', String(f.runs)));
    tr.appendChild(el('td', 'num', `${(f.accuracy * 100).toFixed(0)}%`));
    tb.appendChild(tr);
  }
  table.appendChild(tb);
  card.appendChild(el('h3', '', 'By statement layout')).style.marginTop = '26px';
  card.appendChild(table);

  const note = el('p', 'note',
    'Both sets are synthetic: invented customers, invented UTRs, one fictional business. The tuned set is the one the matcher was built against. The held-out set was written afterwards and first scored 77.3%, with three real bugs behind the misses (a yearless date rolled back a year, a payment and its refund read as a tie, a double payment read as a tie); those are fixed and the number above is the re-run. Real bank exports are messier than anything here, which is the next thing to test.');
  card.appendChild(note);
  body.appendChild(card);

  $('#fact-accuracy').textContent = `${(acc * 100).toFixed(0)}%`;
  const claimCount = document.querySelectorAll('#fact-accuracy + span');
  if (claimCount[0]) claimCount[0].textContent = `accuracy on ${totalCases} labelled claims`;
  const evalLede = document.querySelector('#evals .section-head .head-right p');
  if (evalLede) evalLede.textContent = `${totalCases} labelled claims across ${t.formats.length + h.formats.length} statement layouts, every verdict checked against the answer a careful person would give. Two sets: one the matcher was built against, one written afterwards to see whether it generalised.`;
  $('#fact-latency').textContent = `${t.latency.medianMs} ms`;
  $('#fact-unsafe').textContent = `${(Math.max(t.unsafeRefundRate, h.unsafeRefundRate) * 100).toFixed(0)}%`;
}

async function boot() {
  state.samples = await (await fetch('./samples.json')).json();
  const select = $('#statement-select');
  for (const s of state.samples.statements) {
    const opt = el('option', '', `${s.bank} · ${s.month}`);
    opt.value = s.file;
    select.appendChild(opt);
  }
  select.value = 'hdfc-current-nov2026.csv';
  await loadStatement(select.value);

  const chips = $('#claim-chips');
  for (const c of state.samples.claims) {
    const chip = el('button', 'chip', c.label);
    chip.type = 'button';
    chip.onclick = async () => {
      if (select.value !== c.file) { select.value = c.file; await loadStatement(c.file); }
      $('#claim-input').value = c.text;
      if (c.asOf) $('#asof-input').value = c.asOf;
      runVerify();
    };
    chips.appendChild(chip);
  }

  $('#asof-input').value = state.asOf;
  $('#claim-input').value = state.samples.claims[0].text;
  $('#agent-claim').value = state.samples.claims[0].text;
  runVerify();

  const heroVerdict = verify(state.ledger, state.samples.claims[0].text, { asOf: state.asOf });
  renderVerdict(heroVerdict, $('#hero-verdict'), true);

  select.onchange = async () => { await loadStatement(select.value); };
  $('#verify-btn').onclick = runVerify;
  $('#agent-run').onclick = runAgent;
  $('#claim-input').addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') runVerify(); });

  for (const b of document.querySelectorAll('.api-tabs button')) b.onclick = () => setCodeTab(b.dataset.tab);
  setCodeTab('mcp');
  $('#copy-code').onclick = async () => {
    await navigator.clipboard.writeText(CODE[document.querySelector('.api-tabs button[aria-selected="true"]').dataset.tab] ? $('#code-block').textContent : '');
    $('#copy-code').textContent = 'Copied';
    setTimeout(() => { $('#copy-code').textContent = 'Copy'; }, 1600);
  };

  await renderEvals();
  await bootLedger();

  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
  }, { rootMargin: '0px 0px -12% 0px' });
  for (const n of document.querySelectorAll('.reveal')) io.observe(n);
  document.querySelectorAll('.reveal').forEach((n) => { if (n.getBoundingClientRect().top < window.innerHeight) n.classList.add('in'); });
}

boot().catch((err) => {
  console.error(err);
  document.body.insertAdjacentHTML('beforeend', `<pre style="margin:20px;color:#f08c86">${String(err.message || err)}</pre>`);
});

// ---------- claim ledger ----------
const LOG_KEY = 'ledgerline.log.v1';
let log = [];
try { log = JSON.parse(localStorage.getItem(LOG_KEY) || '[]'); } catch { log = []; }
const saveLog = () => { try { localStorage.setItem(LOG_KEY, JSON.stringify(log)); } catch {} };

async function renderLog() {
  const table = $('#log-table');
  table.innerHTML = '';
  if (!log.length) {
    table.appendChild(el('div', 'empty', 'No decisions recorded yet. Check a claim above, then record it.'));
    $('#chain-status').innerHTML = '<span>chain empty</span>';
    return;
  }
  const chain = await verifyChain(log);
  const status = $('#chain-status');
  status.innerHTML = '';
  const pill = el('span', `status ${chain.ok ? 'good' : 'bad'}`);
  pill.appendChild(el('i', 'dot'));
  pill.appendChild(el('span', '', chain.ok ? `chain verified · ${chain.entries} entries` : `chain broken at entry ${chain.at}: ${chain.why}`));
  status.appendChild(pill);
  status.appendChild(el('span', '', 'head ')).appendChild(el('b', '', String(chain.head || '').slice(0, 16) + '…'));

  const t = el('table', 'data');
  t.innerHTML = '<thead><tr><th>#</th><th>Recorded</th><th>Verdict</th><th>Who owes</th><th>Hash</th><th></th></tr></thead>';
  const tb = el('tbody');
  for (const e of log) {
    const tr = el('tr');
    tr.appendChild(el('td', 'num', String(e.index)));
    tr.appendChild(el('td', 'num', (e.at || '').replace('T', ' ').slice(0, 16)));
    const st = el('td');
    st.appendChild(el('span', `tag ${['refund_owed', 'duplicate_received'].includes(e.status) ? 'out' : e.status === 'no_payment_in_ledger' ? 'in' : ''}`, e.status.replace(/_/g, ' ')));
    if (e.repeatOf !== null && e.repeatOf !== undefined) st.appendChild(el('span', 'tag out', ' repeat'));
    tr.appendChild(st);
    tr.appendChild(el('td', '', `${e.liability?.party || '—'}${e.liability?.amount ? ' · ' + formatINR(e.liability.amount) : ''}`));
    tr.appendChild(el('td', 'num', String(e.hash).slice(0, 8) + '…'));
    const act = el('td');
    const dl = el('button', 'chip', 'Pack');
    dl.type = 'button';
    dl.onclick = () => downloadPack(e, chain);
    act.appendChild(dl);
    tr.appendChild(act);
    tb.appendChild(tr);
  }
  t.appendChild(tb);
  table.appendChild(t);
}

async function downloadPack(entry, chain) {
  const res = await fetch('./api/pack', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ entry, chain, merchant: { name: 'Kettle & Co', account: 'XXXX4471' }, verdict: entry.__verdict || null }),
  }).catch(() => null);
  let markdown;
  if (res && res.ok) {
    const data = await res.json();
    markdown = data.markdown;
  } else {
    markdown = `# Payment claim #${entry.index}\n\nVerdict: ${entry.status}\n\nHash: ${entry.hash}\nPrevious: ${entry.prev}\n`;
  }
  const blob = new Blob([markdown], { type: 'text/markdown' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `claim-${entry.index}-${entry.status}.md`;
  a.click();
  URL.revokeObjectURL(a.href);
}

async function recordVerdict(claimText) {
  const text = claimText || $('#claim-input').value.trim();
  if (!text || !state.ledger) return;
  const asOf = $('#asof-input').value || state.asOf;
  const verdict = verify(state.ledger, text, { asOf });
  const repeat = findRepeat(log, verdict.claim);
  const entry = await appendEntry(log, verdict, { repeatOf: repeat ? repeat.index : null });
  entry.__verdict = verdict;
  saveLog();
  renderVerdict(verdict, $('#verdict'));
  $('#verdict-empty').style.display = 'none';
  await renderLog();
}

async function bootLedger() {
  await renderLog();
  $('#record-verdict').onclick = () => recordVerdict();
  $('#record-repeat').onclick = () => {
    const last = log[log.length - 1];
    recordVerdict(last ? last.claim.text : $('#claim-input').value.trim());
  };
  $('#tamper-log').onclick = async () => {
    if (!log.length) return;
    log[0] = { ...log[0], status: 'payment_landed' };
    await renderLog();
  };
  $('#reset-log').onclick = async () => { log = []; saveLog(); await renderLog(); };
}
