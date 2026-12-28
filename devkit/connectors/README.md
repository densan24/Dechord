# Connectors — optional external systems

Connectors are separate from local files and MCP servers. Never assume a connector is connected merely because it appears in documentation.

## Discovery and authorization
1. Discover the exact connected-app tools and schemas when an external app is relevant.
2. If disconnected or disabled, say so and ask the user to connect/enable it.
3. Use only discovered tool names and argument schemas. Never invent resource IDs.
4. Reads are the default. Creating, updating, deleting, sharing, merging or publishing requires explicit user authorization.
5. Read back important writes where practical and record returned IDs/results.

## Dechord map
- GitHub: issues, PRs, diffs, reviews and CI. GitHub is the source of truth.
- Other project systems (Linear, Notion, Drive): use only when Danny has connected them and the task needs them.
- Prefer the least-privileged native or connected capability that can complete the task.
- Never send credentials, private source code or personal information to public services without explicit approval.
