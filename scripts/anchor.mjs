// Anchor the existing audit-log root on-chain and write the transcript
// (rebuilt from the audit log) without re-running payments.
import { writeFileSync } from 'node:fs';
import { accountForCred, sendContractUpdate, waitFinalized, explorerTx, explorerContract } from '../src/chain.mjs';
import { buildSetMetadata } from '../src/mcp.mjs';
import { AuditLog } from '../src/audit.mjs';

const buyer = accountForCred(0);
const audit = new AuditLog('demo/audit-log.jsonl');
const verification = audit.verify();
console.log('audit verify:', verification);
if (!verification.ok) throw new Error('audit chain broken');

const built = await buildSetMetadata({
  sender: buyer.address,
  token_id: '1874',
  key: 'trustgate.auditRoot',
  value_hex: Buffer.from(audit.root, 'utf8').toString('hex'),
});
const anchorHash = await sendContractUpdate(buyer, built);
const anchorTx = typeof anchorHash === 'string' ? anchorHash : Buffer.from(anchorHash.buffer).toString('hex');
await waitFinalized(anchorHash);
console.log('audit root anchored:', anchorTx, explorerTx(anchorTx));

const transcript = {
  network: 'Concordium testnet',
  agents: {
    reviewer: { tokenId: '1874', tokenAddress: 'JyP9VSBR6iG7Fiat4m369', owner: buyer.address },
    seller: { tokenId: '1875', tokenAddress: 'JyP9VTGu2jm35qpboouba' },
    revoked: { tokenId: '1876', tokenAddress: 'JyP9VUNNxmFxuy4SXqJmC' },
  },
  scenarios: audit.entries.map((e) => ({
    name: e.scenario,
    decision: e.decision,
    reasons: e.reasons,
    intentHash: e.intentHash,
    payeeTokenAddress: e.payeeTokenAddress,
    badge: e.badge,
    ownerApproval: e.ownerApproval,
    payment: e.payment,
    auditSeq: e.seq,
    auditHash: e.hash,
    ts: e.ts,
  })),
  audit: { verification, root: audit.root, anchorTx, anchorExplorer: explorerTx(anchorTx), registryContract: explorerContract(12802, 0) },
  finishedAt: new Date().toISOString(),
};
writeFileSync('demo/transcript.json', JSON.stringify(transcript, null, 2));
console.log('transcript written');
