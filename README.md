# Ledgerline

**Payment-claim verification for AI agents.** An MCP server and HTTP API that let an agent check what a customer says happened against the merchant's own bank statement, and answer with the row that proves it.

Built for [Agent Stack 48](https://lablab.build/ai-hackathons/agent-stack-48-ai-agents-hackathon) (Track 02: Tools & Toolkits for AI Agents).

- Live playground: https://ledgerline-mcp.netlify.app
- Demo video (52s, narrated): https://ledgerline-mcp.netlify.app/ledgerline-demo.mp4
- Hosted MCP endpoint: https://ledgerline-mcp.netlify.app/mcp

```
customer:  "I paid ₹1,499 on 14 Nov but the order failed, please refund. UTR 402318765401"
ledgerline: refund_owed · confidence medium
            evidence: 2026-11-14 credit ₹1,499 "UPI-sneha.17@ybl-402318765401-KETTLE AND CO-ORDER 8841"
            next:     the business holds the money, refund it; a person approves first
```

---

## The problem

Every support inbox in India has the same message: *"paisa kat gaya, order nahi aaya"*. The agent answering it has two options today. It can believe the customer and refund, which pays out money the business may never have received. Or it can refuse, which is what actually happens, and the customer escalates.

The fact that settles it exists. It is a row in the merchant's bank statement. Support agents, human or AI, cannot see it: it lives in a CSV that someone downloads from net banking, and it has never been exposed to an agent as a tool.

Ledgerline is that tool. It answers one question properly and refuses to answer it without evidence.

## What it does

Six MCP tools:

| Tool | What it returns |
| --- | --- |
| `ingest_statement(statement_csv)` | Detects the layout (HDFC, ICICI, SBI, PhonePe), normalises dates, amounts and references, returns a ledger id with coverage and totals |
| `verify_claim(ledger_id, claim)` | One of seven verdicts, the statement rows behind it, the reasoning, the next action, an RBI turnaround deadline where it applies, and a reply in English and Hinglish |
| `find_payment(ledger_id, query)` | Candidate rows only, no verdict, for ambiguous claims or a human review |
| `adjudicate_claim(ledger_id, claim)` | The same decision as `verify_claim`, then records it in a hash-chained log and flags a repeat claim |
| `verify_claim_log(ledger_id)` | Walks the chain and says whether the record has been edited |
| `ledger_stats(ledger_id)` | What the ledger can and cannot answer |

The verdicts:

| Verdict | Meaning | Money implication |
| --- | --- | --- |
| `payment_landed` | The money is in the ledger; the claim that it failed is not supported | no refund |
| `refund_owed` | The money is in the ledger and the order failed | refund, human approves |
| `already_refunded` | A matching refund already left the account | no refund |
| `duplicate_received` | The same payment arrived twice | refund one, human approves |
| `no_payment_in_ledger` | The money never reached this account | no refund; the customer's bank auto-reverses |
| `outside_statement_window` | The statement does not cover the claim date | pull a newer statement |
| `needs_human_review` | Two rows fit about equally well | a person picks |

Every verdict also carries **liability**: who owes what, how much, by when, and on what basis. A matcher tells you a row exists. A support team needs to know whether the business owes the customer 1,499 rupees or whether nobody owes anything and the customer's bank does.

### The claim ledger

A decision that cannot be audited is an opinion. `adjudicate_claim` appends each verdict to a hash chain: the entry hashes its own content plus the hash of the entry before it. Edit any past entry and the chain stops verifying, without anyone having to trust the tool that wrote it. `verify_claim_log` walks it. The same log makes repeat claims visible: the same customer claiming the same amount for the same date twice is obvious in a log and invisible to a stateless matcher.

### Evidence packs

One export per case: the verdict, the statement rows relied on, their references, the liability, the rule cited, and the chain hash. Markdown for a person filing a bank dispute or an Ombudsman complaint, JSON for a system.

The important negative is `no_payment_in_ledger`. A failed UPI merchant payment is auto-reversed by the beneficiary bank under the RBI's turnaround-time framework, so refunding it pays out money the business never received, and the customer gets paid twice. Ledgerline refuses to do that, quotes the date the money is due back, and asks for the UTR instead.

## Run it

Nothing to install: no dependencies, Node 20+.

```bash
node --test tests/*.test.mjs     # 19 tests
node scripts/eval.mjs            # rebuild public/eval.json
node scripts/dev-server.mjs      # http://localhost:8888
node mcp/server.mjs              # MCP server on stdio
```

### MCP

The server speaks JSON-RPC 2.0 over stdio and over HTTP. Checked with the official MCP TypeScript SDK client: handshake, `tools/list`, and tool calls for both a positive and a negative verdict (`docs/mcp-client-check.md`, `scripts/mcp-check.mjs`).

```json
{
  "mcpServers": {
    "ledgerline": {
      "command": "npx",
      "args": ["-y", "github:Ankur2606/ledgerline"]
    }
  }
}
```

Or point a client at the hosted endpoint: `POST https://<site>/mcp` (streamable HTTP, JSON responses).

### HTTP

```bash
curl -X POST https://<site>/api/verify \
  -H 'content-type: application/json' \
  -d '{"statement_csv":"<csv text>","claim":"paid 1499 on 14 Nov, order failed","as_of":"2026-12-01"}'
```

Endpoints: `/api/ingest`, `/api/verify`, `/api/agent`, `/api/health`, `/mcp`. The API is stateless: the statement travels with the request, nothing is stored server-side.

`/api/agent` runs a real tool-use loop on Gemini's free tier and returns the tool calls it made. Set `GEMINI_API_KEY` to enable it; without a key the app falls back to the deterministic engine and says so.

## How it works

```
statement export ──► parse (layout detect) ──► normalise (paise, ISO dates, UTR/VPA)
                                                        │
customer message ──► claim parse (amount, date window, reference, rail, failure language)
                                                        │
                                        match (UTR exact → amount+date → description)
                                                        │
                                   pair (payment ↔ refund, payment ↔ duplicate)
                                                        │
                                        verdict + evidence + RBI deadline + reply
```

Matching, reversal pairing and turnaround dates are rules in code. The model writes language; it does not decide whether money moved. That is deliberate: a hallucinated "yes, refund it" costs real money, and a rule engine can be tested.

The engine is dependency-free and isomorphic: the same files run in the browser playground, the Netlify functions and the MCP server.

## Where this sits next to what already exists

The space is not empty, and pretending otherwise would be dishonest.

- Pruvz, Postcept and CertNode verify what an agent says it did against a billing or CRM system, and produce evidence packets. They assume an API to a system of record.
- reconcile-mcp, payment-reconciliation-mcp and payments-ops-mcp reconcile a ledger against a bank or PSP export. They match rows.
- Talvo and Phacet do PSP-to-bank reconciliation for companies with a payments stack.

Ledgerline is aimed at the case none of them take: the customer's claim, not the agent's action; a bank statement export, not a processor API; and a market where a regulator, not the merchant, decides who owes the money and by when. An Indian SME running on a current account and a CSV export has no Stripe to read and no reconciliation pipeline, but it has UPI disputes, an RBI turnaround rule and a real liability.

## Evals

89 labelled claims, six statement layouts, every verdict compared against the answer a careful person would give.

| Set | Runs | Accuracy | Refund promised with no evidence | Money case missed |
| --- | --- | --- | --- | --- |
| Tuned (67 claims x 4 layouts) | 268 | 100% | 0% | 0% |
| Held out (22 claims x 2 layouts) | 44 | 100% | 0% | 0% |

Median verdict: 0.22 ms. It is a rule engine, so the number is boring and that is the point.

What the ledger and pack layers are tested for, in `tests/ledger.test.mjs`:

| Property | Test |
| --- | --- |
| Each entry commits to the one before it | chain links, head hash, entry count |
| Editing a recorded verdict breaks the chain | flip one field, `verifyChain` reports the index and the reason |
| The same claim twice is flagged | repeat index and identical flag |
| A different amount is not a repeat | no false positive |
| Liability names the right party | business owes on refund_owed, customer's bank owes on no_payment_in_ledger with the RBI deadline, nobody owes when already refunded |
| The evidence pack carries the hash and the rule | markdown contains the reference, the row and the chain hash |

Honest notes:

- Both sets are synthetic. Invented customers, invented UTRs, one fictional business. They test the matcher and the parsers, not real-world statement mess.
- The tuned set was built alongside the matcher, so its 100% means the rules do what I designed, not that the tool is done.
- The held-out set was written afterwards, with a different month and different phrasing. On its first run it scored **77.3%** with 28.6% of money cases missed. It exposed three real bugs: a yearless date ("20 dec") rolled back a year, a payment and its refund read as a tie, and a double payment read as a tie. All three are fixed and the re-run is the 100% above.
- Real bank exports are the next test. The parser handles four layouts; Indian banks have dozens.

`node scripts/eval.mjs` regenerates `public/eval.json`, which the site reads.

## Layout

```
core/          engine: normalize, parse, claim, match, rules, verdict, ledger, agent
mcp/           MCP tool definitions and the stdio JSON-RPC server
netlify/       HTTP API and MCP-over-HTTP functions
public/        playground, evals page, and a copy of the engine for the browser
data/          synthetic statements and labelled eval sets
scripts/       data generation, eval, dev server, build
tests/         node:test suite
```

## Rules cited

Turnaround times come from RBI/2019-20/67, DPSS.CO.PD No.629/02.01.014/2019-20 dated 20 September 2019, *Harmonisation of Turn Around Time (TAT) and customer compensation for failed transactions using authorised Payment Systems*, effective 15 October 2019: UPI merchant payment not confirmed T+5, UPI funds transfer not credited T+1, IMPS T+1, ATM cash not dispensed T+5, ₹100 a day of compensation beyond the deadline.

## What a submission needs, and where it is

| Part | Where |
| --- | --- |
| Working project | https://ledgerline-mcp.netlify.app |
| Public repo | https://github.com/Ankur2606/ledgerline |
| Demo video | https://ledgerline-mcp.netlify.app/ledgerline-demo.mp4 |
| Cover image | https://ledgerline-mcp.netlify.app/cover.png (`press/cover-1200x630.png`) |
| Presentation deck | https://ledgerline-mcp.netlify.app/ledgerline-deck.pdf (eight slides) |
| Architecture | the section above, plus `core/` which is small enough to read |

## Limitations

- CSV and text exports only. No PDF statements, no live bank or PSP API.
- One statement per ledger. Multi-account reconciliation is not built.
- No writes. Ledgerline never refunds, disputes or messages anyone; it produces the verdict, the evidence and the draft reply, and a person or another tool acts.
- Refund initiation is outside the tool: `refund_owed` means the money is there and the business should pay it back, not that anything was paid.
- The Hindi and Hinglish reply drafts are templates, not fluent writing. A model should polish them for tone.

## Licence

Apache-2.0.
