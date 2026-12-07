// Revoke an agent badge (owner only). Usage: node scripts/revoke-agent.mjs --cred 1 --token 1876
import { accountForCred, sendContractUpdate, explorerTx } from '../src/chain.mjs';
import { buildRevoke } from '../src/mcp.mjs';

const args = process.argv.slice(2);
const get = (f) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : undefined; };
const account = accountForCred(Number(get('--cred') ?? 1));
const tokenId = get('--token');
const built = await buildRevoke({ sender: account.address, token_id: tokenId });
const tx = await sendContractUpdate(account, built);
console.log('revoke tx:', tx);
console.log(explorerTx(tx));
