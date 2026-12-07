# TrustGate — Accountable Agent Transaction Review on Concordium

TrustGate is a transaction-review gate for AI agents that pay and get paid
on Concordium. Before an agent moves money, TrustGate checks three things:

1. **Who is on the other side?** The counterparty agent's *Verified by
   Concordium* badge is checked live against the CIS-8004 Agent Registry
   through the official Agent Registry MCP service.
2. **Is this payment within policy?** Per-transaction and daily limits,
   an allowlist, and an evidence rule (at least two *distinct* evidence
   items) produce an `ALLOW` / `REVIEW` / `BLOCK` decision. `REVIEW`
   requires a signed approval from the accountable owner.
3. **Can we prove what happened later?** Every decision is written to a
   hash-chained audit log, and the log's root hash is anchored on-chain
   in the agent's CIS-8004 metadata — an EU AI Act Article 12 style
   record that anyone can verify.

Payments themselves run over **x402** with Concordium sponsored
transactions, so the end user never handles fees.

Built for the Encode Club *Concordium Trusted Agents* Hackathon.
Concordium testnet only; test CCD from the public faucet.

## Status

Work in progress — see `docs/` and the demo transcript for live testnet
evidence (agent registrations, badge checks, x402 settlements, audit
anchors).
