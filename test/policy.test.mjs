import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reviewIntent, Decision } from '../src/policy.mjs';
import { AuditLog } from '../src/audit.mjs';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const goodBadge = { valid: true, status: 'Active' };
const baseIntent = {
  payer: '3pbyGsE3ZVGces3DriFRRtr1XFi1gWaujYDc4r1M5EfhCvMGh1',
  payeeTokenAddress: 'JyP9TestTokenAddress',
  payeeWallet: '47YdNHEyedNgy9VBtM757x7hTbAtDa91RfXroA7y68Y5FEThXu',
  amountMicro: 500_000n,
  purpose: 'market-data lookup',
  evidence: [
    { id: 'quote-1', kind: 'price-quote', hash: 'a'.repeat(64) },
    { id: 'card-1', kind: 'agent-card', hash: 'b'.repeat(64) },
  ],
  nonce: 'n1',
};

test('allows a small payment with valid badge and distinct evidence', () => {
  const r = reviewIntent(baseIntent, { badge: goodBadge, spentTodayMicro: 0n });
  assert.equal(r.decision, Decision.ALLOW);
});

test('blocks when the counterparty badge is invalid', () => {
  const r = reviewIntent(baseIntent, { badge: { valid: false, status: 'Revoked' }, spentTodayMicro: 0n });
  assert.equal(r.decision, Decision.BLOCK);
});

test('blocks duplicate evidence padding', () => {
  const intent = {
    ...baseIntent,
    evidence: [
      { id: 'quote-1', kind: 'price-quote', hash: 'a'.repeat(64) },
      { id: 'quote-1', kind: 'price-quote', hash: 'a'.repeat(64) },
    ],
  };
  const r = reviewIntent(intent, { badge: goodBadge, spentTodayMicro: 0n });
  assert.equal(r.decision, Decision.BLOCK);
  assert.match(r.reasons[0], /duplicate evidence/);
});

test('blocks when evidence is below the distinct minimum', () => {
  const intent = { ...baseIntent, evidence: [{ id: 'only', kind: 'quote', hash: 'a'.repeat(64) }] };
  const r = reviewIntent(intent, { badge: goodBadge, spentTodayMicro: 0n });
  assert.equal(r.decision, Decision.BLOCK);
});

test('requires owner approval above the auto-limit (REVIEW)', () => {
  const intent = { ...baseIntent, amountMicro: 5_000_000n };
  const r = reviewIntent(intent, { badge: goodBadge, spentTodayMicro: 0n });
  assert.equal(r.decision, Decision.REVIEW);
});

test('allows above auto-limit with a valid owner approval', () => {
  const intent = { ...baseIntent, amountMicro: 5_000_000n };
  const r = reviewIntent(intent, {
    badge: goodBadge,
    spentTodayMicro: 0n,
    ownerApproval: { signer: 'owner', signatureHex: 'ff' },
    verifyApproval: () => true,
  });
  assert.equal(r.decision, Decision.ALLOW);
});

test('blocks above auto-limit with an invalid owner approval', () => {
  const intent = { ...baseIntent, amountMicro: 5_000_000n };
  const r = reviewIntent(intent, {
    badge: goodBadge,
    spentTodayMicro: 0n,
    ownerApproval: { signer: 'owner', signatureHex: 'ff' },
    verifyApproval: () => false,
  });
  assert.equal(r.decision, Decision.BLOCK);
});

test('blocks above the hard limit even with approval', () => {
  const intent = { ...baseIntent, amountMicro: 100_000_000n };
  const r = reviewIntent(intent, {
    badge: goodBadge,
    spentTodayMicro: 0n,
    ownerApproval: { signer: 'owner', signatureHex: 'ff' },
    verifyApproval: () => true,
  });
  assert.equal(r.decision, Decision.BLOCK);
});

test('blocks when the daily limit would be exceeded', () => {
  const r = reviewIntent(baseIntent, { badge: goodBadge, spentTodayMicro: 19_800_000n });
  assert.equal(r.decision, Decision.BLOCK);
});

test('audit log hash chain verifies and detects tampering', () => {
  const dir = mkdtempSync(join(tmpdir(), 'trustgate-'));
  const log = new AuditLog(join(dir, 'audit.jsonl'));
  log.append({ decision: 'ALLOW', intentHash: 'x', payment: { settled: true, amountMicro: '500000' } });
  log.append({ decision: 'BLOCK', intentHash: 'y' });
  assert.equal(log.verify().ok, true);
  assert.equal(log.spentLast24h(), 500_000n);
  log.entries[0].decision = 'BLOCK';
  assert.equal(log.verify().ok, false);
});
