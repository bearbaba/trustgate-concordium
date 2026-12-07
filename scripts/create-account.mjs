// Creates a Concordium testnet identity + account for TrustGate.
// Testnet only. The testnet identity provider issues mock identities
// without real-world verification; attributes below are test data.
// Secrets (seed phrase, identity object) are stored OUTSIDE the repo
// in ~/.local/share/trustgate with 0600 permissions.
import { writeFileSync, readFileSync, existsSync, chmodSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import bip39 from 'bip39';
import {
  ConcordiumGRPCWebClient,
  ConcordiumHdWallet,
  TransactionExpiry,
  createIdentityRequestWithKeys,
  createCredentialPayloadNoSeed,
  signCredentialTransaction,
  serializeCredentialDeploymentPayload,
  getAccountAddress,
  AttributesKeys,
} from '@concordium/web-sdk';

const SECRET_DIR = join(homedir(), '.local/share/trustgate');
const NETWORK = 'Testnet';
const IDENTITY_INDEX = 0;
const CRED_NUMBER = Number(process.env.CRED_NUMBER ?? 0);
const REDIRECT_URI = 'https://localhost/confirm-identity';

const client = new ConcordiumGRPCWebClient('https://grpc.testnet.concordium.com', 20000);

function saveSecret(name, content) {
  const path = join(SECRET_DIR, name);
  writeFileSync(path, content, { mode: 0o600 });
  chmodSync(path, 0o600);
  return path;
}

function loadOrCreateSeed() {
  const path = join(SECRET_DIR, 'seed-phrase.txt');
  if (existsSync(path)) return readFileSync(path, 'utf8').trim();
  const phrase = bip39.generateMnemonic(256);
  saveSecret('seed-phrase.txt', phrase + '\n');
  return phrase;
}

async function getIdentityProviders() {
  const res = await fetch('https://wallet-proxy.testnet.concordium.com/v1/ip_info');
  if (!res.ok) throw new Error(`ip_info failed: ${res.status}`);
  return res.json();
}

function arThreshold(count) {
  return Math.min(count - 1, 255);
}

// Fill the mock IP attribute form generically: take every named input,
// give test values for known Concordium attribute fields.
const TEST_ATTRIBUTES = {
  firstName: 'TrustGate',
  lastName: 'Testagent',
  sex: '0',
  dob: '19900101',
  countryOfResidence: 'VN',
  nationality: 'VN',
  idDocType: '1',
  idDocNo: 'TEST-0001',
  idDocIssuer: 'VN',
  idDocIssuedAt: '20200101',
  idDocExpiresAt: '20300101',
  nationalIdNo: 'N-TEST-0001',
  taxIdNo: 'T-TEST-0001',
  failIdentity: 'false',
  secondsToDelayIdentityCreation: '0',
  failInitialAccountCreation: 'false',
  secondsToDelayInitialAccountCreation: '0',
  expiry: '2036-12',
  fail_delay: '0',
};

async function submitToIdentityProvider(idObjectRequest, issuanceStart) {
  const params = new URLSearchParams({
    scope: 'identity',
    response_type: 'code',
    redirect_uri: REDIRECT_URI,
    state: JSON.stringify({ idObjectRequest }),
  });
  let url = `${issuanceStart}?${params.toString()}`;
  console.log('GET issuance start...');
  let res = await fetch(url, { redirect: 'manual' });
  // Follow redirects manually until we either reach the attribute form
  // or the final redirect back to REDIRECT_URI with #code_uri=...
  for (let hop = 0; hop < 10; hop++) {
    const location = res.headers.get('location');
    if (location && location.startsWith(REDIRECT_URI)) {
      return extractCodeUri(location);
    }
    if (res.status >= 300 && res.status < 400 && location) {
      url = new URL(location, url).toString();
      res = await fetch(url, { redirect: 'manual' });
      continue;
    }
    break;
  }
  const html = await res.text();
  if (process.env.DEBUG_IP_FORM) {
    writeFileSync(join(SECRET_DIR, 'ip-form.html'), html);
    console.log(`Form page URL: ${url}\nForm HTML saved to ip-form.html (${html.length} bytes)`);
  }
  if (!html.includes('<form')) {
    throw new Error(`Unexpected IP response ${res.status}: ${html.slice(0, 500)}`);
  }
  // Parse form action + inputs.
  const actionMatch = html.match(/<form[^>]*action="([^"]*)"/i);
  const action = actionMatch ? new URL(actionMatch[1], url).toString() : url;
  const formData = new URLSearchParams();
  const inputRe = /<input[^>]*>/gi;
  for (const tag of html.match(inputRe) ?? []) {
    const name = tag.match(/name="([^"]*)"/i)?.[1];
    if (!name) continue;
    const type = (tag.match(/type="([^"]*)"/i)?.[1] ?? 'text').toLowerCase();
    const value = tag.match(/value="([^"]*)"/i)?.[1] ?? '';
    if (type === 'submit' || type === 'button') continue;
    if (type === 'checkbox' || type === 'radio') {
      if (/checked/i.test(tag)) formData.set(name, value || 'on');
      continue;
    }
    formData.set(name, TEST_ATTRIBUTES[name] ?? value);
  }
  // Select elements: pick first option value.
  for (const sel of html.match(/<select[^>]*>[\s\S]*?<\/select>/gi) ?? []) {
    const name = sel.match(/name="([^"]*)"/i)?.[1];
    const first = sel.match(/<option[^>]*value="([^"]*)"/i)?.[1];
    if (name) formData.set(name, TEST_ATTRIBUTES[name] ?? first ?? '');
  }
  console.log('POST attribute form to mock IP...');
  res = await fetch(action, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: formData.toString(),
    redirect: 'manual',
  });
  for (let hop = 0; hop < 10; hop++) {
    const location = res.headers.get('location');
    if (location && location.startsWith(REDIRECT_URI)) return extractCodeUri(location);
    if (res.status >= 300 && res.status < 400 && location) {
      url = new URL(location, action).toString();
      res = await fetch(url, { redirect: 'manual' });
      continue;
    }
    break;
  }
  const body = await res.text();
  throw new Error(`IP form submit did not redirect to code_uri. Status ${res.status}: ${body.slice(0, 800)}`);
}

function extractCodeUri(location) {
  const part = location.split('#code_uri=')[1];
  if (!part) throw new Error(`No code_uri in redirect: ${location}`);
  return decodeURIComponent(part);
}

async function pollIdentityObject(codeUri) {
  for (let i = 0; i < 60; i++) {
    const res = await fetch(codeUri);
    const json = await res.json().catch(() => null);
    if (json?.status === 'done') return json.token.identityObject.value;
    if (json?.status === 'error') throw new Error(`IP rejected identity: ${JSON.stringify(json.detail)}`);
    await new Promise((r) => setTimeout(r, 3000));
  }
  throw new Error('Timed out waiting for identity object');
}

function mapRecord(rec, fn) {
  return Object.fromEntries(Object.entries(rec).map(([k, v]) => [k, fn(v, k)]));
}

async function main() {
  const seedPhrase = loadOrCreateSeed();
  const providers = await getIdentityProviders();
  const provider = providers.find((p) => p.ipInfo.ipIdentity === 0) ?? providers[0];
  const ipIdentity = provider.ipInfo.ipIdentity;
  console.log(`Identity provider: ${provider.ipInfo.ipDescription.name} (id ${ipIdentity})`);
  const globalContext = await client.getCryptographicParameters();

  const idObjectPath = join(SECRET_DIR, 'identity-object.json');
  let identityObject;
  if (existsSync(idObjectPath)) {
    identityObject = JSON.parse(readFileSync(idObjectPath, 'utf8'));
    console.log('Reusing stored identity object.');
  } else {
    const wallet = ConcordiumHdWallet.fromSeedPhrase(seedPhrase, NETWORK);
    const idCredSec = wallet.getIdCredSec(ipIdentity, IDENTITY_INDEX).toString('hex');
    const prfKey = wallet.getPrfKey(ipIdentity, IDENTITY_INDEX).toString('hex');
    const blindingRandomness = wallet.getSignatureBlindingRandomness(ipIdentity, IDENTITY_INDEX).toString('hex');
    const requestPath = join(SECRET_DIR, 'identity-request.json');
    let idObjectRequest;
    if (existsSync(requestPath)) {
      idObjectRequest = JSON.parse(readFileSync(requestPath, 'utf8'));
      console.log('Reusing stored identity request.');
    } else {
      console.log('Generating identity request (WASM proofs, may take a minute)...');
      idObjectRequest = createIdentityRequestWithKeys({
        arsInfos: provider.arsInfos,
        arThreshold: arThreshold(Object.keys(provider.arsInfos).length),
        ipInfo: provider.ipInfo,
        globalContext,
        idCredSec,
        prfKey,
        blindingRandomness,
      });
      saveSecret('identity-request.json', JSON.stringify(idObjectRequest));
    }
    const codeUri = await submitToIdentityProvider(idObjectRequest, provider.metadata.issuanceStart);
    console.log('Polling for identity object...');
    identityObject = await pollIdentityObject(codeUri);
    saveSecret('identity-object.json', JSON.stringify(identityObject, null, 2));
    console.log('Identity object received and stored.');
  }

  // Create account credential.
  const wallet = ConcordiumHdWallet.fromSeedPhrase(seedPhrase, NETWORK);
  const publicKey = wallet.getAccountPublicKey(ipIdentity, IDENTITY_INDEX, CRED_NUMBER).toString('hex');
  const attributeRandomness = mapRecord(
    Object.fromEntries(Object.entries(AttributesKeys).filter(([k]) => isNaN(Number(k)))),
    (attr) => wallet.getAttributeCommitmentRandomness(ipIdentity, IDENTITY_INDEX, CRED_NUMBER, attr).toString('hex')
  );
  const credentialInput = {
    revealedAttributes: [],
    idObject: identityObject,
    globalContext,
    credNumber: CRED_NUMBER,
    ipInfo: provider.ipInfo,
    arsInfos: provider.arsInfos,
    attributeRandomness,
    credentialPublicKeys: { keys: { 0: { schemeId: 'Ed25519', verifyKey: publicKey } }, threshold: 1 },
    idCredSec: wallet.getIdCredSec(ipIdentity, IDENTITY_INDEX).toString('hex'),
    prfKey: wallet.getPrfKey(ipIdentity, IDENTITY_INDEX).toString('hex'),
    sigRetrievelRandomness: wallet.getSignatureBlindingRandomness(ipIdentity, IDENTITY_INDEX).toString('hex'),
  };
  const expiry = TransactionExpiry.fromDate(new Date(Date.now() + 3600000));
  console.log('Creating credential payload (WASM proofs)...');
  const payload = createCredentialPayloadNoSeed(credentialInput, expiry);
  const signingKey = wallet.getAccountSigningKey(ipIdentity, IDENTITY_INDEX, CRED_NUMBER).toString('hex');
  const signature = await signCredentialTransaction(payload, signingKey);
  const serialized = serializeCredentialDeploymentPayload([signature], payload);
  const hash = await client.sendCredentialDeploymentTransaction(serialized, expiry);
  const address = getAccountAddress(payload.unsignedCdi.credId);
  console.log(`Credential deployment submitted: ${hash}`);
  console.log(`Account address: ${address.address}`);
  saveSecret(
    `account-${CRED_NUMBER}.json`,
    JSON.stringify({ address: address.address, credNumber: CRED_NUMBER, ipIdentity, deploymentHash: hash }, null, 2)
  );
  // Poll account info.
  for (let i = 0; i < 40; i++) {
    try {
      const info = await client.getAccountInfo(address);
      console.log(`Account live. Balance (microCCD): ${info.accountAmount.microCcdAmount}`);
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
  console.log('Account not visible yet; check explorer with the deployment hash.');
}

main().catch((e) => {
  console.error('FAILED:', e.message);
  process.exit(1);
});
