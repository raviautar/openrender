// The lines a person pastes to add the hosted OpenRender to their agent.
export function commands(mcpUrl: string, token: string) {
  const claude = `claude mcp add --transport http openrender ${mcpUrl} \\\n  --header "Authorization: Bearer ${token}"`;
  const json = JSON.stringify({ mcpServers: { openrender: { type: "http", url: mcpUrl, headers: { Authorization: `Bearer ${token}` } } } }, null, 2);
  // Claude Desktop's config runs local commands, so mcp-remote bridges to the hosted server. The header goes through
  // an env var because Windows splits arguments with spaces.
  const desktop = JSON.stringify({
    mcpServers: {
      openrender: {
        command: "npx",
        args: ["-y", "mcp-remote", mcpUrl, "--header", "Authorization:${AUTH_HEADER}"],
        env: { AUTH_HEADER: `Bearer ${token}` },
      },
    },
  }, null, 2);
  return { claude, json, desktop };
}
