// Minimal client for the official Concordium Agent Registry MCP service.
// https://agent-registry-mcp.concordium.com/mcp (JSON-RPC 2.0)
const MCP_URL = 'https://agent-registry-mcp.concordium.com/mcp';

export async function mcpCall(name, args) {
  const res = await fetch(MCP_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  });
  if (!res.ok) throw new Error(`MCP ${name} HTTP ${res.status}`);
  const json = await res.json();
  if (json.error) throw new Error(`MCP ${name} error: ${JSON.stringify(json.error)}`);
  const text = json.result?.content?.[0]?.text;
  if (json.result?.isError) throw new Error(`MCP ${name} failed: ${text}`);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export const buildAgentCard = (args) => mcpCall('build_agent_card', { network: 'testnet', ...args });
export const buildRegister = (args) => mcpCall('build_register', { network: 'testnet', ...args });
export const buildSetAgentUri = (args) => mcpCall('build_set_agent_uri', { network: 'testnet', ...args });
export const buildSetMetadata = (args) => mcpCall('build_set_metadata', { network: 'testnet', ...args });
export const buildRevoke = (args) => mcpCall('build_revoke', { network: 'testnet', ...args });
export const checkBadge = (id) => mcpCall('check_badge', { id, network: 'testnet' });
export const agentsByOwner = (owner_account) => mcpCall('agents_by_owner', { owner_account, network: 'testnet' });
export const agentByTokenAddress = (token_address) =>
  mcpCall('agent_by_token_address', { token_address, network: 'testnet' });
export const getAgentWallet = (args) => mcpCall('get_agent_wallet', { network: 'testnet', ...args });
