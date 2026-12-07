// Concordium testnet chain helpers: HD account derivation from the local
// seed (stored outside the repo), contract updates, transaction polling.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import {
  ConcordiumGRPCWebClient,
  ConcordiumHdWallet,
  AccountAddress,
  ContractAddress,
  ReceiveName,
  Parameter,
  CcdAmount,
  Energy,
  Transaction,
  TransactionExpiry,
  buildBasicAccountSigner,
} from '@concordium/web-sdk';

export const SECRET_DIR = join(homedir(), '.local/share/trustgate');
export const client = new ConcordiumGRPCWebClient('https://grpc.testnet.concordium.com', 20000);
const IP_IDENTITY = 0;
const IDENTITY_INDEX = 0;

export function accountForCred(credNumber) {
  const seedPhrase = readFileSync(join(SECRET_DIR, 'seed-phrase.txt'), 'utf8').trim();
  const wallet = ConcordiumHdWallet.fromSeedPhrase(seedPhrase, 'Testnet');
  const signingKey = wallet.getAccountSigningKey(IP_IDENTITY, IDENTITY_INDEX, credNumber).toString('hex');
  const stored = JSON.parse(readFileSync(join(SECRET_DIR, `account-${credNumber}.json`), 'utf8'));
  return {
    credNumber,
    address: stored.address,
    accountAddress: AccountAddress.fromBase58(stored.address),
    signingKey,
    signer: buildBasicAccountSigner(signingKey),
  };
}

export function expiry() {
  return TransactionExpiry.fromDate(new Date(Date.now() + 3600000));
}

/** Send a contract update built by an MCP builder tool ({contract_address, receive_name, parameter_hex, suggested_energy}). */
export async function sendContractUpdate(account, built, energyOverride) {
  const nonce = (await client.getNextAccountNonce(account.accountAddress)).nonce;
  const payload = {
    address: ContractAddress.create(BigInt(built.contract_address.index), BigInt(built.contract_address.subindex)),
    receiveName: ReceiveName.fromString(built.receive_name),
    message: Parameter.fromHexString(built.parameter_hex),
    amount: CcdAmount.zero(),
  };
  const energy = Energy.create(BigInt(energyOverride ?? built.suggested_energy ?? 30000));
  const tx = Transaction.updateContract(payload, energy)
    .addMetadata({ sender: account.accountAddress, nonce, expiry: expiry() })
    .build();
  const signed = await Transaction.signAndFinalize(tx, account.signer);
  const hash = await client.sendTransaction(signed);
  return hash;
}

export async function waitFinalized(hash, timeoutMs = 180000) {
  const summary = await client.waitForTransactionFinalization(hash, timeoutMs);
  const outcome = summary?.details?.outcome ?? summary?.outcome;
  if (outcome === 'reject') {
    throw new Error(`Transaction rejected: ${JSON.stringify(summary?.details ?? summary).slice(0, 600)}`);
  }
  return { summary };
}

export async function getBalanceCcd(address) {
  const info = await client.getAccountInfo(AccountAddress.fromBase58(address));
  return Number(info.accountAmount.microCcdAmount) / 1e6;
}

export function explorerTx(hash) {
  return `https://ccdexplorer.io/testnet/transaction/${hash}`;
}
export function explorerAccount(address) {
  return `https://ccdexplorer.io/testnet/account/${address}`;
}
export function explorerContract(index, subindex = 0) {
  return `https://ccdexplorer.io/testnet/contract/${index}/${subindex}`;
}
