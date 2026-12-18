# ICM — Dechord project memory

ICM (Infinite Context Memory) is an optional local memory service for compatible AI coding tools. It stores and retrieves project knowledge in a SQLite database and can expose memory operations over MCP.

**Upstream:** https://github.com/rtk-ai/icm  
**Status:** optional integration; ICM is pre-1.0/beta. Pin a tested release before relying on it in a team workflow.

## What belongs where

- `ROOM.md` remains the collaboration contract: roles, guardrails and handoff protocol.
- `LESSONS.md` remains the reviewed, version-controlled record of verified engineering lessons.
- `docs/` holds detailed architecture and setup documentation.
- ICM is a local searchable memory aid for compatible developer tools. It is not the authoritative record and must not replace reviewed GitHub changes.

Use a project-local ICM database for Dechord. Do not use a global/shared personal database for this repository.

## Install ICM on the development machine

Use the official installation instructions for your operating system:

- **Windows PowerShell:** `irm https://raw.githubusercontent.com/rtk-ai/icm/main/install.ps1 | iex`
- **macOS / Linux:** `curl -fsSL https://raw.githubusercontent.com/rtk-ai/icm/main/install.sh | sh`
- **From source:** see the upstream repository.

The macOS/Linux installer verifies the release checksum. Review the upstream installer and release before running it; this is third-party software. Do not install ICM into the Android app, ship it with Dechord, or add it as a runtime/build dependency.

## Initialize an isolated Dechord memory store

From the Dechord Git working tree, run:

```sh
icm init --per-project
```

This creates a project-scoped configuration/database under `.icm/` and installs the standard instructions/hooks for supported tools it detects. Review every changed file and every tool configuration before accepting the generated changes. Do not run a global setup as a substitute for this project-local setup.

Then verify the active database path and available topics:

```sh
icm config
icm topics
icm stats
```

Keyword recall works without downloading an embedding model. Semantic search is optional; inspect `icm embeddings status` before downloading any model (the default model can be large).

## MCP setup for a compatible local client

ICM can expose its memory tools as an MCP server. The generic stdio server command is:

```sh
icm serve
```

A compatible MCP client can use this server definition (adapt the syntax to that client's configuration format):

```json
{
  "mcpServers": {
    "icm": {
      "command": "icm",
      "args": ["serve"]
    }
  }
}
```

Restart the client after changing its MCP configuration, then verify it can list/call ICM memory tools. Use the client-specific integration instructions in the upstream ICM documentation; do not assume every tool accepts the generic JSON shape.

## Memory topics and operating rules

Use a small, predictable topic set, for example:

- `dechord-architecture` — stable architecture and integration decisions.
- `dechord-builds` — verified CI/build behavior and packaging fixes.
- `dechord-bugs` — confirmed root causes and regression coverage.
- `dechord-workflow` — agent handoff and repository conventions.

Store concise, factual, reusable technical knowledge. Include evidence such as a file path, test name, PR or commit SHA. Mark uncertain observations as unverified. Prefer updating/consolidating an existing memory over creating duplicates.

Never store secrets, access tokens, signing material, private user data, credentials, or raw private conversation transcripts. Do not put the SQLite database, backups, vector indexes or other generated ICM state in Git. The repository ignores the complete `.icm/` directory; back it up separately if needed.

Before using an ICM memory to make a code change, verify it against the current source, tests and GitHub history. If an ICM memory conflicts with current code or reviewed project documents, trust the current verified evidence and correct the memory.

## Agent compatibility and limits

- **Local compatible coding tools:** can connect to the local ICM process through MCP if their host supports stdio MCP and they are configured on the same machine.
- **Arena GitHub App:** this repository's Arena integration is a hosted GitHub coding agent. A project-local SQLite file on Danny's computer is not automatically visible to it. Do not claim Arena is connected unless its own environment is explicitly configured and verified.
- **ChatGPT in this conversation:** cannot directly attach to a local stdio MCP process through this repository setup. Continue using GitHub as the shared handoff channel; paste/export relevant memory when needed.
- **CI / production:** do not install or start ICM in GitHub Actions, the Dechord app, or production infrastructure as part of this optional developer-memory integration.

## References

- ICM upstream README and setup: https://github.com/rtk-ai/icm
- ICM user guide: https://github.com/rtk-ai/icm/blob/main/docs/guide.md
- ICM integration guide: https://github.com/rtk-ai/icm/blob/main/docs/integrations.md
