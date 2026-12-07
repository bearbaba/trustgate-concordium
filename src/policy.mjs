// TrustGate policy engine: decides ALLOW / REVIEW / BLOCK for an agent
// payment intent BEFORE any money moves.
//
// Design notes (original work for the Concordium Trusted Agents hackathon):
// - Counterparty trust comes from the CIS-8004 registry badge check, not
//   from self-reported claims.
// - Evidence must be *distinct*: the same evidence item presented twice
//   counts once. Duplicate-evidence padding is a BLOCK, not a pass.
// - Amounts are compared in microCCD integers to avoid float drift.
// - REVIEW is not a soft yes: it requires an Ed25519 approval signature
//   from the accountable owner's account key over the intent hash.
// - Every decision (including BLOCK) is meant to be written to the audit
//   log; see audit.mjs.
import { createHash } from 'node:crypto';

export const Decision = { ALLOW: 'ALLOW', REVIEW: 'REVIEW', BLOCK: 'BLOCK' };

export const DEFAULT_POLICY = {
  // Auto-allow ceiling per transaction (microCCD; 1 CCD = 1_000_000).
  autoLimitMicro: 2_000_000n, // 2 CCD
  // Hard ceiling: above this, even owner approval cannot allow.
  hardLimitMicro: 50_000_000n, // 50 CCD
  // Rolling 24h spend ceiling across ALLOWed payments.
  dailyLimitMicro: 20_000_000n, // 20 CCD
  // Minimum number of *distinct* evidence items.
  minDistinctEvidence: 2,
  // Counterparty must hold a valid, active Concordium badge.
  requireValidBadge: true,
  // Optional allowlist of counterparty token addresses (empty = any badged agent).
  allowlist: [],
};

export function intentHash(intent) {
  const canonical = JSON.stringify({
    payer: intent.payer,
    payeeTokenAddress: intent.payeeTokenAddress,
    payeeWallet: intent.payeeWallet,
    amountMicro: String(intent.amountMicro),
    purpose: intent.purpose,
    evidence: [...intent.evidence].map((e) => e.id).sort(),
    nonce: intent.nonce,
  });
  return createHash('sha256').update(canonical).digest('hex');
}

/**
 * @param intent {{payer:string, payeeTokenAddress:string, payeeWallet:string,
 *   amountMicro:bigint, purpose:string, evidence:Array<{id:string, kind:string, hash?:string}>, nonce:string}}
 * @param context {{badge:{valid:boolean, status?:string, reason?:string},
 *   spentTodayMicro:bigint, policy?:object, ownerApproval?:{signer:string, signatureHex:string}|null,
 *   verifyApproval?:(intentHashHex:string, approval:object)=>boolean}}
 */
export function reviewIntent(intent, context) {
  const policy = { ...DEFAULT_POLICY, ...(context.policy ?? {}) };
  const reasons = [];
  const hash = intentHash(intent);
  const amount = BigInt(intent.amountMicro);

  // 1. Counterparty badge.
  if (policy.requireValidBadge && !context.badge?.valid) {
    reasons.push(`counterparty badge invalid: ${context.badge?.reason ?? context.badge?.status ?? 'unknown'}`);
    return { decision: Decision.BLOCK, intentHash: hash, reasons };
  }
  if (policy.allowlist.length > 0 && !policy.allowlist.includes(intent.payeeTokenAddress)) {
    reasons.push('counterparty not on owner allowlist');
    return { decision: Decision.BLOCK, intentHash: hash, reasons };
  }

  // 2. Evidence: distinct ids, each with a content hash.
  const ids = intent.evidence.map((e) => e.id);
  const distinct = new Set(ids);
  if (distinct.size !== ids.length) {
    reasons.push(`duplicate evidence presented (${ids.length} items, ${distinct.size} distinct)`);
    return { decision: Decision.BLOCK, intentHash: hash, reasons };
  }
  if (distinct.size < policy.minDistinctEvidence) {
    reasons.push(`insufficient distinct evidence: ${distinct.size} < ${policy.minDistinctEvidence}`);
    return { decision: Decision.BLOCK, intentHash: hash, reasons };
  }
  if (intent.evidence.some((e) => !e.hash)) {
    reasons.push('evidence item missing content hash');
    return { decision: Decision.BLOCK, intentHash: hash, reasons };
  }

  // 3. Amount limits.
  if (amount <= 0n) {
    reasons.push('amount must be positive');
    return { decision: Decision.BLOCK, intentHash: hash, reasons };
  }
  if (amount > policy.hardLimitMicro) {
    reasons.push(`amount ${amount} exceeds hard limit ${policy.hardLimitMicro}`);
    return { decision: Decision.BLOCK, intentHash: hash, reasons };
  }
  const spentToday = BigInt(context.spentTodayMicro ?? 0n);
  if (spentToday + amount > policy.dailyLimitMicro) {
    reasons.push(`daily limit exceeded: spent ${spentToday} + ${amount} > ${policy.dailyLimitMicro}`);
    return { decision: Decision.BLOCK, intentHash: hash, reasons };
  }

  // 4. Above the auto-limit: owner approval required.
  if (amount > policy.autoLimitMicro) {
    if (!context.ownerApproval) {
      reasons.push(`amount ${amount} above auto-limit ${policy.autoLimitMicro}; owner approval required`);
      return { decision: Decision.REVIEW, intentHash: hash, reasons };
    }
    const ok = context.verifyApproval ? context.verifyApproval(hash, context.ownerApproval) : false;
    if (!ok) {
      reasons.push('owner approval signature invalid');
      return { decision: Decision.BLOCK, intentHash: hash, reasons };
    }
    reasons.push('owner approval verified');
    return { decision: Decision.ALLOW, intentHash: hash, reasons };
  }

  reasons.push('within policy: badge valid, evidence distinct, amount within auto-limit');
  return { decision: Decision.ALLOW, intentHash: hash, reasons };
}
