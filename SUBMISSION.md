# Encode Club Submission — Concordium Trusted Agents Hackathon

## Project name
TrustGate — Accountable Agent Transaction Review on Concordium

## One-line description
A transaction-review gate that checks an AI agent's payment against the
counterparty's Concordium registry badge, owner policy (limits, distinct
evidence, signed owner approval) and a hash-chained audit trail before any
x402 payment moves.

## Description (paste into the submission form)

AI agents can pay each other in seconds — but who checks the payment before
the money moves? TrustGate is a transaction-review gate for agents on
Concordium. Before an agent pays another agent, TrustGate (1) verifies the
counterparty's "Verified by Concordium" badge live against the CIS-8004
Agent Registry via the official Agent Registry MCP (all 15 checks: on-chain
status, card hash, owner match); (2) applies owner policy — per-transaction
auto-limit, hard limit, rolling daily limit, allowlist, and an evidence rule
requiring at least two distinct evidence items (duplicate evidence is a
BLOCK) — producing ALLOW / REVIEW / BLOCK, where REVIEW requires an Ed25519
approval signature from the accountable owner's Concordium account key over
the intent hash; and (3) writes every decision, including BLOCKs, to a
hash-chained audit log whose root is anchored on-chain in the agent's
CIS-8004 metadata — an EU AI Act Article 12 style record anyone can verify.
Payments that pass settle over x402 (Exact scheme) with sponsored
transactions, so the end user never pays network fees.

Live testnet demo: three registered agents (Reviewer token 1874, Data
Seller token 1875, and a third agent whose badge we revoked on-chain),
four scenarios — legitimate purchase ALLOW + x402 settled; duplicate
evidence BLOCK; above-limit purchase REVIEW → owner approval → ALLOW + x402
settled; revoked counterparty BLOCK — and the audit root anchored on-chain.
Full transcript in demo/transcript.json.

## Concordium components used
- Concordium ID / identity accounts (testnet identity issuance flow)
- Agent Registry CIS-8004 + CIS-8 (register, badge verification, revoke, metadata anchoring)
- Agent Registry MCP (official service)
- x402 payments (@x402/concordium Exact scheme)
- Sponsored transactions (facilitator pays fees)

## Links
- Repository: https://github.com/bearbaba/trustgate-concordium
- Demo video (72s): demo-video.mp4 in the repo root — upload/link at submission
- CCDExplorer (testnet):
  - Reviewer register: https://ccdexplorer.io/testnet/transaction/c8f34781b75d5e3b418b7d470b56a512e9e727c7d500f5bda3e7202df1b504a9
  - Seller register: https://ccdexplorer.io/testnet/transaction/3f10ccce9ac4bd4858586c12d3ef023f2e6c977962f6edcbb08517f781be6d9c
  - Revoke: https://ccdexplorer.io/testnet/transaction/3256cc7e5bcf5dcdabb0556c78f77aff5d5ca579353fdf7d5d10a2d87e233d8d
  - x402 settle A: https://ccdexplorer.io/testnet/transaction/502806ecd4fcb057046dfc51098abe93a476f92016f60a8f06311b704b354fb6
  - x402 settle C: https://ccdexplorer.io/testnet/transaction/f2ec38641ab317e35b48a5c528024605a6177d6ba4faec3f15a42153d2f3d041
  - Audit anchor: https://ccdexplorer.io/testnet/transaction/a8dde8e19eba94d9bf09b197e66dae5f8143a8fc622fa896836fa34f7638ea51
  - Registry contract: https://ccdexplorer.io/testnet/contract/12802/0

## Mainnet plan
Production Concordium ID credentials; CIS-8004 agent-wallet binding;
hosted x402 facilitator service with per-agent sponsorship budgets and PLT
stablecoin settlement; owner-signed policy documents anchored on-chain;
signed compliance audit bundles for EU AI Act Article 12; grant application
to fund the facilitator service and an external security review. (Details in
README "Roadmap to mainnet".)

## Submission checklist
- [x] Public repo with English README
- [x] Demo video ≤ 3 min (72s) from live testnet evidence
- [x] CCDExplorer links
- [x] Mainnet plan
- [ ] Encode Club project page submitted (needs Encode account sign-in)
