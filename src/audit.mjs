// Hash-chained audit log for TrustGate decisions.
//
// Each entry commits to the previous entry's hash, so removing or editing
// any historical decision breaks the chain. The chain root (latest entry
// hash) is anchored on-chain in the agent's CIS-8004 metadata under the
// key `trustgate.auditRoot`, which lets any third party verify that the
// log presented off-chain is the log the agent committed to — the
// record-keeping pattern EU AI Act Article 12 asks for.
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';

export const GENESIS = '0'.repeat(64);

function entryHash(entry) {
  const { hash, ...rest } = entry;
  return createHash('sha256').update(JSON.stringify(rest)).digest('hex');
}

export class AuditLog {
  constructor(path) {
    this.path = path;
    this.entries = existsSync(path)
      ? readFileSync(path, 'utf8')
          .split('\n')
          .filter(Boolean)
          .map((l) => JSON.parse(l))
      : [];
  }

  get root() {
    return this.entries.length ? this.entries[this.entries.length - 1].hash : GENESIS;
  }

  append(record) {
    const entry = {
      seq: this.entries.length,
      ts: new Date().toISOString(),
      prev: this.root,
      ...record,
    };
    entry.hash = entryHash(entry);
    this.entries.push(entry);
    appendFileSync(this.path, JSON.stringify(entry) + '\n');
    return entry;
  }

  /** Total microCCD of ALLOWed payments in the trailing 24h. */
  spentLast24h(now = Date.now()) {
    let total = 0n;
    for (const e of this.entries) {
      if (e.decision === 'ALLOW' && e.payment?.settled && now - Date.parse(e.ts) < 24 * 3600 * 1000) {
        total += BigInt(e.payment.amountMicro);
      }
    }
    return total;
  }

  verify() {
    let prev = GENESIS;
    for (const e of this.entries) {
      if (e.prev !== prev) return { ok: false, at: e.seq, reason: 'prev hash mismatch' };
      if (entryHash(e) !== e.hash) return { ok: false, at: e.seq, reason: 'entry hash mismatch' };
      prev = e.hash;
    }
    return { ok: true, entries: this.entries.length, root: prev };
  }
}
