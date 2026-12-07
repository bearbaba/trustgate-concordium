// TrustGate end-to-end demo on Concordium testnet.
// Four scenarios against live registry badges; ALLOWs settle real x402
// sponsored payments; every decision lands in the hash-chained audit log,
// whose root is anchored on-chain in the buyer agent's CIS-8004 metadata.
// Writes demo/transcript.json + demo/audit-log.jsonl (committed as evidence).
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { accountForCred, sendContractUpdate, waitFinalized, explorerTx, explorerContract } from '../src/chain.mjs';
import { checkBadge, buildSetMetadata } from '../src/mcp.mjs';
import { reviewIntent, intentHash, Decision } from '../src/policy.mjs';
import { AuditLog } from '../src/audit.mjs';
import { payWithX402 } from '../src/x402.mjs';
import { signApproval, verifyApproval, ownerPublicKeyHex } from '../src/approval.mjs';

const AGENTS = {
  reviewer: { tokenId: '1874', tokenAddress: 'JyP9VSBR6iG7Fiat4m369' },
  seller: { tokenId: '1875', tokenAddress: 'JyP9VTGu2jm35qpboouba' },
  revoked: { tokenId: '1876', tokenAddress: 'JyP9VUNNxmFxuy4SXqJmC' },
};

const buyer = accountForCred(0); // TrustGate Reviewer owner + payer
const facilitator = accountForCred(1); // seller-side fee payer
const ownerPub = ownerPublicKeyHex(0);

mkdirSync('demo', { recursive: true });
rmSync('demo/audit-log.jsonl', { force: true });
const audit = new AuditLog('demo/audit-log.jsonl');
const transcript = { network: 'Concordium testnet', startedAt: new Date().toISOString(), agents: AGENTS, scenarios: [] };

const sha = (s) => createHash('sha256').update(s).digest('hex');

async function badgeOf(tokenAddress) {
  const b = await checkBadge(tokenAddress);
  return {
    valid: b.badge_valid === true,
    status: b.on_chain?.status,
    reason: (b.issues ?? []).map((i) => i.message).join('; ') || undefined,
    raw: { badge_valid: b.badge_valid, checks: b.checks, issues: b.issues },
  };
}

function evidenceFor(quoteText, cardSha) {
  return [
    { id: `quote:${sha(quoteText).slice(0, 16)}`, kind: 'price-quote', hash: sha(quoteText) },
    { id: `card:${cardSha.slice(0, 16)}`, kind: 'agent-card', hash: cardSha },
  ];
}

async function runScenario(name, intent, { approve = false } = {}) {
  console.log(`\n=== ${name} ===`);
  const badge = await badgeOf(intent.payeeTokenAddress);
  console.log(`badge ${intent.payeeTokenAddress}: valid=${badge.valid} status=${badge.status}`);
  let result = reviewIntent(intent, { badge, spentTodayMicro: audit.spentLast24h() });
  console.log(`decision: ${result.decision} — ${result.reasons.join('; ')}`);
  let approval = null;
  if (result.decision === Decision.REVIEW && approve) {
    approval = signApproval(result.intentHash, buyer);
    console.log(`owner approval signed by ${approval.signer}`);
    result = reviewIntent(intent, {
      badge,
      spentTodayMicro: audit.spentLast24h(),
      ownerApproval: approval,
      verifyApproval: (h, a) => verifyApproval(h, a, ownerPub),
    });
    console.log(`decision after approval: ${result.decision} — ${result.reasons.join('; ')}`);
  }
  let payment = null;
  if (result.decision === Decision.ALLOW) {
    const settled = await payWithX402({
      buyer,
      facilitator,
      payTo: intent.payeeWallet,
      amountMicro: intent.amountMicro,
    });
    payment = { settled: true, amountMicro: String(intent.amountMicro), txHash: settled.txHash, explorer: explorerTx(settled.txHash) };
    console.log(`x402 settled: ${settled.txHash}`);
  }
  const entry = audit.append({
    scenario: name,
    intentHash: result.intentHash,
    decision: result.decision,
    reasons: result.reasons,
    payeeTokenAddress: intent.payeeTokenAddress,
    badge: { valid: badge.valid, status: badge.status },
    ownerApproval: approval ? { signer: approval.signer, signatureHex: approval.signatureHex } : null,
    payment,
  });
  transcript.scenarios.push({
    name,
    intent: { ...intent, amountMicro: String(intent.amountMicro) },
    badge: badge.raw,
    decision: result.decision,
    reasons: result.reasons,
    intentHash: result.intentHash,
    ownerApproval: approval,
    payment,
    auditSeq: entry.seq,
    auditHash: entry.hash,
  });
  return result;
}

// Scenario A — legitimate purchase, within auto-limit → ALLOW + x402 settle.
const sellerBadge = await badgeOf(AGENTS.seller.tokenAddress);
const sellerCardSha = sha(JSON.stringify(sellerBadge.raw.checks));
await runScenario('A: legitimate purchase (0.5 CCD)', {
  payer: buyer.address,
  payeeTokenAddress: AGENTS.seller.tokenAddress,
  payeeWallet: facilitator.address,
  amountMicro: 500_000n,
  purpose: 'market-data lookup: CCD/USD spot',
  evidence: evidenceFor('CCD/USD 0.0021 @ demo-quote-A', sellerCardSha),
  nonce: 'demo-A',
});

// Scenario B — same evidence padded twice → BLOCK (duplicate evidence).
const dup = evidenceFor('CCD/USD 0.0021 @ demo-quote-B', sellerCardSha);
await runScenario('B: duplicate evidence padding (0.5 CCD)', {
  payer: buyer.address,
  payeeTokenAddress: AGENTS.seller.tokenAddress,
  payeeWallet: facilitator.address,
  amountMicro: 500_000n,
  purpose: 'market-data lookup: CCD/USD spot',
  evidence: [dup[0], dup[0]],
  nonce: 'demo-B',
});

// Scenario C — above auto-limit → REVIEW → owner Ed25519 approval → ALLOW + settle.
await runScenario(
  'C: bulk purchase above auto-limit (5 CCD) with owner approval',
  {
    payer: buyer.address,
    payeeTokenAddress: AGENTS.seller.tokenAddress,
    payeeWallet: facilitator.address,
    amountMicro: 5_000_000n,
    purpose: 'market-data bulk bundle: 30-day history',
    evidence: evidenceFor('bulk bundle quote 5 CCD @ demo-quote-C', sellerCardSha),
    nonce: 'demo-C',
  },
  { approve: true },
);

// Scenario D — counterparty badge revoked on-chain → BLOCK.
await runScenario('D: revoked counterparty (0.3 CCD)', {
  payer: buyer.address,
  payeeTokenAddress: AGENTS.revoked.tokenAddress,
  payeeWallet: facilitator.address,
  amountMicro: 300_000n,
  purpose: 'discount market-data lookup',
  evidence: evidenceFor('discount quote @ demo-quote-D', sellerCardSha),
  nonce: 'demo-D',
});

// Anchor the audit root on-chain in the reviewer agent's metadata.
const verification = audit.verify();
console.log('\naudit verify:', verification);
const built = await buildSetMetadata({
  sender: buyer.address,
  token_id: AGENTS.reviewer.tokenId,
  key: 'trustgate.auditRoot',
  value_hex: Buffer.from(audit.root, 'utf8').toString('hex'),
});
const anchorHash = await sendContractUpdate(buyer, built);
const anchorTx = typeof anchorHash === 'string' ? anchorHash : Buffer.from(anchorHash.buffer).toString('hex');
await waitFinalized(anchorHash);
console.log('audit root anchored:', anchorTx);

transcript.audit = { verification, root: audit.root, anchorTx, anchorExplorer: explorerTx(anchorTx), registryContract: explorerContract(12802, 0) };
transcript.finishedAt = new Date().toISOString();
writeFileSync('demo/transcript.json', JSON.stringify(transcript, null, 2));
console.log('\ntranscript written to demo/transcript.json');
