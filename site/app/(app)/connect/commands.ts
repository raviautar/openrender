// Something to ask an agent first, here and in an empty Your renders.
export const EXAMPLE = "Make a one-page plan for a street party in OpenRender: who does what, what to bring, and what if it rains.";

// The lines a person pastes to add the hosted OpenRender to their agent.
export function commands(mcpUrl: string, token: string) {
  const claude = `claude mcp add --scope user --transport http openrender ${mcpUrl} \\\n  --header "Authorization: Bearer ${token}"`;
  // Codex takes the token from an environment variable that its config names.
  const codex = `export OPENRENDER_TOKEN=${token}\ncodex mcp add openrender \\\n  --url ${mcpUrl} \\\n  --bearer-token-env-var OPENRENDER_TOKEN`;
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
  return { claude, codex, json, desktop };
}
