// The lines a person pastes to add the hosted OpenRender to their agent.
export function commands(mcpUrl: string, token: string) {
  const claude = `claude mcp add --transport http openrender ${mcpUrl} \\\n  --header "Authorization: Bearer ${token}"`;
  const json = JSON.stringify({ mcpServers: { openrender: { type: "http", url: mcpUrl, headers: { Authorization: `Bearer ${token}` } } } }, null, 2);
  return { claude, json };
}
