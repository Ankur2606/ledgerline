# Agent Stack 48 submission copy

**Title:** Ledgerline — payment claims, settled with evidence

**Tagline (one line):** An MCP server that lets an AI agent check a customer's payment claim against the merchant's own bank statement, and answer with the row that proves it.

**Track:** 02 Tools & Toolkits for AI Agents

**Tech tags:** MCP, Node.js, JavaScript, REST API, Gemini, Netlify, fintech

**Links**
- Live: https://ledgerline-mcp.netlify.app
- MCP endpoint: https://ledgerline-mcp.netlify.app/mcp
- Repo: https://github.com/Ankur2606/ledgerline
- Video: https://ledgerline-mcp.netlify.app/ledgerline-demo.mp4

**Short description (about 60 words)**

Every Indian support inbox has the same message: paisa kat gaya, order nahi aaya. The agent answering cannot see the merchant's bank statement, so it either refunds and hopes or refuses and escalates. Ledgerline is an MCP server that exposes the ledger as four tools. It returns one of seven verdicts with the statement row behind it, and refuses to promise a refund it cannot evidence.

**Long description**

The problem. A customer says their UPI payment failed and the money left their account. The fact that settles it is a row in the merchant's bank statement, which no support agent, human or AI, can see. So support guesses: refund and pay out money the business may never have received, or refuse and lose the customer. In India the second failure mode is worse than it looks, because a failed UPI merchant payment is auto-reversed by the beneficiary bank under the RBI turnaround-time framework. Refund it as well and the customer is paid twice.

What it does. Ledgerline is an MCP server and HTTP API with four tools:

- ingest_statement: detects HDFC, ICICI, SBI and PhonePe export layouts, normalises amounts to paise, dates to ISO, and pulls UTRs and UPI handles out of the narration
- verify_claim: takes the customer message verbatim, in English, Hindi or Hinglish, and returns one of seven verdicts with the statement rows used as evidence, the reasoning, the next action, the RBI turnaround deadline where it applies, and a reply in English and Hinglish
- find_payment: candidates only, no verdict, for ambiguous claims or a human review
- ledger_stats: what the ledger can and cannot answer

The seven verdicts: payment_landed, refund_owed, already_refunded, duplicate_received, no_payment_in_ledger, outside_statement_window, needs_human_review. Three of them promise money and are flagged as needing a person.

How it works. Matching, reversal pairing, duplicate detection and turnaround dates are rules in code. A row that only shares a date with the claim is not treated as evidence. A reference the customer quotes that appears nowhere in the statement outranks a rough amount and date match. The model writes language; it does not decide whether money moved. That is deliberate: a hallucinated refund costs real money, and a rule engine can be tested.

Evidence. 89 labelled claims across six statement layouts, 312 runs. 100% accuracy on both the tuning set and a held-out set written afterwards, 0% of refunds promised without evidence, 0.22 ms median verdict. The held-out set first scored 77.3% and exposed three real bugs, which are fixed and documented in the README rather than hidden.

What is deliberately not built. No live bank or PSP connection, CSV and text exports only, no refunds or messages sent by the tool, and the Hinglish replies are templates a model should polish. Ledgerline produces the verdict, the evidence and the draft; a person or another tool acts.
