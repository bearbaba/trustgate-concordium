// Owner approval: the accountable human owner signs the intent hash with
// the Ed25519 key of their Concordium account. TrustGate verifies the
// signature against the owner's on-chain account public key before a
// REVIEW decision can become ALLOW.
import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { ConcordiumHdWallet } from '@concordium/web-sdk';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SECRET_DIR } from './chain.mjs';

function privateKeyFromSeedHex(seedHex) {
  const der = Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), Buffer.from(seedHex, 'hex')]);
  return createPrivateKey({ key: der, format: 'der', type: 'pkcs8' });
}

function publicKeyFromRawHex(rawHex) {
  const der = Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(rawHex, 'hex')]);
  return createPublicKey({ key: der, format: 'der', type: 'spki' });
}

export function ownerPublicKeyHex(credNumber = 0) {
  const seedPhrase = readFileSync(join(SECRET_DIR, 'seed-phrase.txt'), 'utf8').trim();
  const wallet = ConcordiumHdWallet.fromSeedPhrase(seedPhrase, 'Testnet');
  return wallet.getAccountPublicKey(0, 0, credNumber).toString('hex');
}

/** Sign an intent hash (hex) as the owner. Returns approval object. */
export function signApproval(intentHashHex, ownerAccount) {
  const key = privateKeyFromSeedHex(ownerAccount.signingKey);
  const signature = sign(null, Buffer.from(intentHashHex, 'hex'), key);
  return { signer: ownerAccount.address, signatureHex: signature.toString('hex') };
}

/** Verify an approval against the owner's public key (hex). */
export function verifyApproval(intentHashHex, approval, ownerPublicKey) {
  try {
    const key = publicKeyFromRawHex(ownerPublicKey);
    return verify(null, Buffer.from(intentHashHex, 'hex'), key, Buffer.from(approval.signatureHex, 'hex'));
  } catch {
    return false;
  }
}
