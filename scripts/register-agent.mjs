// Registers a TrustGate agent in the CIS-8004 Agent Registry on testnet:
//   1. build_agent_card (MCP) -> write card JSON into the repo, push
//   2. build_register (MCP) -> sign + submit contract update, wait finalized
//   3. resolve token_id via agents_by_owner, rebuild card with token_id,
//      push, pin new hash with build_set_agent_uri
//   4. check_badge verification
// Usage: node scripts/register-agent.mjs --cred 0 --name "TrustGate Reviewer" \
//          --card agent-card.json --description "..." --skill-id transaction-review ...
import { writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { accountForCred, sendContractUpdate, waitFinalized, explorerTx } from '../src/chain.mjs';
import { buildAgentCard, buildRegister, buildSetAgentUri, agentsByOwner, checkBadge } from '../src/mcp.mjs';

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
}

const cred = Number(arg('cred', '0'));
const name = arg('name', 'TrustGate Reviewer');
const cardFile = arg('card', 'agent-card.json');
const description = arg('description', '');
const skillId = arg('skill-id', 'transaction-review');
const skillName = arg('skill-name', 'Agent transaction review');
const skillDescription = arg('skill-description', description);
const agentUri = `https://raw.githubusercontent.com/bearbaba/trustgate-concordium/master/${cardFile}`;

const account = accountForCred(cred);
console.log(`Owner account (cred ${cred}): ${account.address}`);

function gitPush(message) {
  execFileSync('git', ['add', cardFile], { stdio: 'inherit' });
  const staged = execFileSync('git', ['diff', '--cached', '--name-only']).toString().trim();
  if (staged) {
    execFileSync(
      'git',
      ['-c', 'user.name=bearbaba', '-c', 'user.email=bearbaba@users.noreply.github.com', 'commit', '-qm', message],
      { stdio: 'inherit' }
    );
    execFileSync('git', ['push', '-q'], { stdio: 'inherit' });
  }
}

async function makeCard(tokenId) {
  const out = await buildAgentCard({
    name,
    description,
    agent_uri: agentUri,
    owner_account: account.address,
    agent_wallet: account.address,
    token_id: tokenId ?? null,
    skills: [{ id: skillId, name: skillName, description: skillDescription, tags: ['payments', 'compliance', 'audit'] }],
    provider: { organization: 'Bear Builds', url: 'https://github.com/bearbaba/trustgate-concordium' },
    documentation_url: 'https://github.com/bearbaba/trustgate-concordium',
  });
  writeFileSync(cardFile, out.agent_card_json);
  return out;
}

// 1. Pre-mint card.
let card = await makeCard(null);
console.log(`Pre-mint card hash: ${card.metadata_hash_hex}`);
gitPush(`${name}: pre-mint agent card`);

// 2. Register (idempotent: skip if this owner already has an agent with this URI).
async function findAgent() {
  const res = await agentsByOwner(account.address).catch(() => null);
  const list = res?.agents ?? res ?? [];
  return (Array.isArray(list) ? list : []).find((a) => a.agent_uri === agentUri) ?? null;
}
let agent = await findAgent();
let hash = arg('register-tx', null);
if (agent) {
  console.log(`Agent already registered (token ${agent.token_id}); skipping register.`);
} else {
  if (!hash) {
    const built = await buildRegister({
      sender: account.address,
      agent_uri: agentUri,
      metadata_hash_hex: card.metadata_hash_hex,
      initial_metadata: [
        { key: 'trustgate.policyVersion', value_hex: Buffer.from('v1', 'utf8').toString('hex') },
        { key: 'trustgate.role', value_hex: Buffer.from(skillId, 'utf8').toString('hex') },
      ],
    });
    hash = await sendContractUpdate(account, built);
  }
  console.log(`Register tx: ${hash}\n${explorerTx(hash)}`);
  await waitFinalized(hash);
  console.log('Register tx finalized.');
  for (let i = 0; i < 30 && !agent; i++) {
    agent = await findAgent();
    if (!agent) await new Promise((r) => setTimeout(r, 5000));
  }
}
if (!agent) throw new Error('Could not resolve token_id via agents_by_owner');
const tokenId = String(agent.token_id);
console.log(`Token id: ${tokenId}, token address: ${agent.token_address}`);

// 4. Rebuild card with token id, push, pin hash.
card = await makeCard(tokenId);
console.log(`Final card hash: ${card.metadata_hash_hex}, token address: ${card.token_address}`);
gitPush(`${name}: agent card with token ${tokenId}`);
const setUri = await buildSetAgentUri({
  sender: account.address,
  token_id: tokenId,
  agent_uri: agentUri,
  metadata_hash_hex: card.metadata_hash_hex,
});
const hash2 = await sendContractUpdate(account, setUri);
console.log(`setAgentURI tx: ${hash2}\n${explorerTx(hash2)}`);
await waitFinalized(hash2);

// 5. Verify badge.
const badge = await checkBadge(card.token_address);
console.log('Badge check:', JSON.stringify(badge, null, 1).slice(0, 2000));
console.log(
  JSON.stringify(
    {
      name,
      cred,
      owner: account.address,
      token_id: tokenId,
      token_address: card.token_address,
      agent_uri: agentUri,
      register_tx: hash,
      set_uri_tx: hash2,
      badge_valid: badge?.badge_valid ?? badge?.valid ?? null,
    },
    null,
    2
  )
);
