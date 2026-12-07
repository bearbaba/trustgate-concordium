# TrustGate — Accountable Agent Transaction Review on Concordium

**AI agents can pay each other in seconds. Who checks the payment before the money moves?**

TrustGate is a transaction-review gate for AI agents on Concordium. Before an
agent pays another agent, TrustGate answers three questions:

1. **Who is on the other side?** The counterparty's *Verified by Concordium*
   badge is checked live against the CIS-8004 Agent Registry through the
   official Agent Registry MCP service — on-chain status, card hash, owner
   match, all 15 checks.
2. **Is this payment within policy?** Per-transaction auto-limit, hard limit,
   rolling daily limit, an optional counterparty allowlist, and an evidence
   rule (at least two *distinct* evidence items — presenting the same
   evidence twice is a BLOCK, not a pass) produce an `ALLOW` / `REVIEW` /
   `BLOCK` decision. `REVIEW` is not a soft yes: it requires an Ed25519
   approval signature from the accountable owner's Concordium account key
   over the intent hash.
3. **Can we prove what happened later?** Every decision — including BLOCKs —
   is written to a hash-chained audit log. The log's root hash is anchored
   on-chain in the agent's CIS-8004 metadata (`trustgate.auditRoot`), so any
   third party can verify the off-chain log is the one the agent committed
   to. This is the record-keeping pattern EU AI Act Article 12 asks for.

Payments that pass run over **x402** (Exact scheme) with Concordium
**sponsored transactions**: the buyer signs, the seller-side facilitator
co-signs and pays the network fee. The end user never handles fees.

Built for the Encode Club *Concordium Trusted Agents* Hackathon.
Concordium **testnet** only; test CCD from the public faucet. No real funds.

## Live testnet evidence

| What | Evidence |
|---|---|
| TrustGate Reviewer agent (token 1874) | register tx [`c8f34781…a9`](https://ccdexplorer.io/testnet/transaction/c8f34781b75d5e3b418b7d470b56a512e9e727c7d500f5bda3e7202df1b504a9) · badge `JyP9VSBR6iG7Fiat4m369` → `badge_valid: true` (15/15 checks) |
| TrustGate Data Seller agent (token 1875) | register tx [`3f10ccce…c9`](https://ccdexplorer.io/testnet/transaction/3f10ccce9ac4bd4858586c12d3ef023f2e6c977962f6edcbb08517f781be6d9c) · badge `JyP9VTGu2jm35qpboouba` → valid |
| "QuickData Deals" agent (token 1876), revoked | revoke tx [`3256cc7e…8d`](https://ccdexplorer.io/testnet/transaction/3256cc7e5bcf5dcdabb0556c78f77aff5d5ca579353fdf7d5d10a2d87e233d8d) · status `Revoked` |
| Scenario A: 0.5 CCD purchase → ALLOW → x402 settled | [`502806ec…b6`](https://ccdexplorer.io/testnet/transaction/502806ecd4fcb057046dfc51098abe93a476f92016f60a8f06311b704b354fb6) |
| Scenario C: 5 CCD, owner-approved → ALLOW → x402 settled | [`f2ec3864…41`](https://ccdexplorer.io/testnet/transaction/f2ec38641ab317e35b48a5c528024605a6177d6ba4faec3f15a42153d2f3d041) |
| Audit root anchor (root `f2ce55cf…54`) | [`a8dde8e1…51`](https://ccdexplorer.io/testnet/transaction/a8dde8e19eba94d9bf09b197e66dae5f8143a8fc622fa896836fa34f7638ea51) |
| Registry contracts | CIS-8004 [`<12802,0>`](https://ccdexplorer.io/testnet/contract/12802/0) · CIS-8 [`<12801,0>`](https://ccdexplorer.io/testnet/contract/12801/0) |

Full machine-readable transcript: [`demo/transcript.json`](demo/transcript.json) ·
hash-chained log: [`demo/audit-log.jsonl`](demo/audit-log.jsonl)

Verify any badge yourself:
`https://agent-registry-mcp.concordium.com/v1/check-badge/<tokenAddress>?network=testnet`

## Demo scenarios (all run live on testnet)

| # | Scenario | Decision | Why |
|---|---|---|---|
| A | Buy market data, 0.5 CCD, 2 distinct evidence items | **ALLOW** → x402 settled | badge valid, within auto-limit |
| B | Same purchase, evidence padded with a duplicate | **BLOCK** | duplicate evidence (2 presented, 1 distinct) |
| C | Bulk purchase, 5 CCD (above 2 CCD auto-limit) | **REVIEW → ALLOW** → x402 settled | owner Ed25519 approval over intent hash verified |
| D | Cheap offer from "QuickData Deals" | **BLOCK** | counterparty badge revoked on-chain |

## How it works

```
buyer agent ──intent──▶ TrustGate ──check_badge──▶ Agent Registry MCP ──▶ CIS-8004 registry
                          │  policy: badge? evidence distinct? limits?
                          │  ALLOW ──▶ x402 Exact: buyer signs V1 sponsored tx,
                          │            facilitator verifies, co-signs, submits
                          │  REVIEW ─▶ owner signs intent hash (Ed25519) ─▶ ALLOW
                          │  BLOCK ──▶ no payment; decision still audited
                          └─▶ hash-chained audit log ─▶ root anchored in CIS-8004 metadata
```

### Concordium components used

- **Concordium ID / identity accounts** — testnet accounts created through
  the real identity-issuance flow (mock testnet identity provider), funded
  from the testnet faucet.
- **Agent Registry (CIS-8004 + CIS-8)** — three agents registered with
  A2A agent cards carrying the Concordium badge extension; live badge
  verification via the **Agent Registry MCP** (`check_badge`); on-chain
  **revoke**; audit-root anchoring via `setMetadata`.
- **x402 payments** — `@x402/concordium` Exact scheme: sponsored V1
  transactions, facilitator verify + settle with finalization.
- **Sponsored transactions** — the facilitator pays network fees; the buyer
  agent's key never needs a fee balance beyond the payment itself.

### Policy engine (`src/policy.mjs`)

- Amounts in microCCD integers (no float drift).
- Auto-limit 2 CCD · hard limit 50 CCD (owner approval cannot override) ·
  rolling 24h limit 20 CCD across settled ALLOWs.
- Evidence: ≥2 items, all with content hashes, all distinct ids.
- Badge required and must be Active; optional owner allowlist.
- Owner approval: Ed25519 signature over the SHA-256 intent hash, verified
  against the owner's account public key (`src/approval.mjs`).

### Audit trail (`src/audit.mjs`)

Append-only JSONL; each entry hashes the previous entry's hash. `verify()`
detects any edit, deletion or reordering. The root is anchored on-chain so
the log cannot be quietly rewritten after the fact.

## Run it

```bash
npm install
npm test                    # policy unit tests (10)
node scripts/demo.mjs       # full live demo: badge checks, decisions, x402 settles, anchor
```

Demo accounts live outside the repo (`~/.local/share/trustgate/`); see
`scripts/create-account.mjs` for the identity flow. `scripts/register-agent.mjs`
registers an agent end-to-end (card → register → setAgentURI → badge check).

## Roadmap to mainnet

1. **Identity hardening** — register agents under production Concordium ID
   credentials; bind the owner-approval key to a verified identity instead
   of a bare account key.
2. **Agent wallet binding** — use CIS-8004 `setAgentWallet` with its
   canonical signature so the paying wallet is provably the registered
   agent's wallet.
3. **Facilitator service** — run the x402 facilitator as a hosted service
   with fee sponsorship budgets per agent; settle in PLT stablecoins
   (e.g. EURR) as well as CCD.
4. **Policy as data** — owner-signed policy documents anchored like the
   audit root, so limits/evidence rules are themselves auditable.
5. **Compliance export** — signed audit bundles (log + anchor proofs +
   badge snapshots) formatted for EU AI Act Article 12 record-keeping.
6. **Grant path** — apply to the Concordium grant programme (75M CCD pool
   flagged for hackathon finalists) to fund the facilitator service and an
   external security review of the policy engine.

## Honest scope

Testnet prototype built during the hackathon. The buyer, seller and
facilitator run in one process for the demo; the policy, badge, approval,
x402 and anchoring paths are the production-shaped ones. The third demo
agent ("QuickData Deals") was registered and revoked by us to demonstrate
the revoked-counterparty path against real registry state.
