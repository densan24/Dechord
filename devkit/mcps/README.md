# MCP capability registry

The registry is a portable reference, not proof that an MCP server is running or connected. Each agent must check its own client/runtime and permissions.

- Prefer native tools and explicitly connected integrations when available.
- Remote MCP entries are opt-in. Do not assume they are installed, authenticated or reachable.
- Keep secrets out of repository files and prompts; use the MCP client's environment/secret mechanism.
- Do not send private Dechord source, credentials, workspace paths or user information to public code-search/documentation services.
- If an MCP is unavailable, use a safe native equivalent and report the limitation. Do not claim the fallback is the same integration.
- Use the least privilege needed; MCP availability never grants permission to write, merge, publish or alter secrets.

OpenCode may import compatible remote entries from `mcp.json` into its own user/local config after reviewing the endpoint and current client syntax. This repo does not automatically configure or activate MCP servers for Arena, ChatGPT or other agents.
