# OpenCode integration for Dechord

**Purpose:** add OpenCode as an additional, repository-aware coding agent in Dechord's engineering team. This is a developer-tool integration, not an OpenCode dependency inside the Dechord music-player application.

## What is integrated

- `AGENTS.md` gives OpenCode persistent project-wide instructions and points it to the authoritative Dechord handoff, room and lessons.
- `.opencode/agents/dechord-engineer.md` defines a scoped implementation agent.
- `.opencode/agents/dechord-reviewer.md` defines a read-only review subagent.
- GitHub branches, commits, pull requests, Actions and review comments remain the durable collaboration record shared with Arena and ChatGPT.

OpenCode supports project instruction files, project-scoped Markdown agents, multiple sessions, MCP servers and an SDK/ACP interface. The repository config intentionally does not pin a model or provider: select one in your own OpenCode installation and use only providers/accounts you are authorized to use.

## Local setup

1. Install OpenCode using the official instructions: https://opencode.ai/docs/
2. Clone or update `https://github.com/densan24/Dechord.git` and open the repository root in OpenCode.
3. Authenticate to a model provider you are entitled to use. OpenCode supports multiple providers; availability and subscription terms depend on the provider.
4. Connect GitHub using OpenCode's supported integration or an MCP server you trust. Grant only the repository permissions needed for the task. Never paste a personal access token into chat, source files, `opencode.jsonc`, or committed config.
5. Start with the Plan agent and ask it to read `AGENTS.md`, `ARENA_DECHORD_MASTER_HANDOFF.md`, `ROOM.md` and `LESSONS.md`, then report current blockers and active PR ownership. Do not begin implementation until it confirms there is no conflicting Arena task.
6. For an assigned implementation task, switch to `dechord-engineer`. Use `dechord-reviewer` as an independent read-only subagent before opening the PR.
7. Push a feature branch and open a PR. Include exact SHA, files changed, tests/builds run, logs or Actions links, and what has not been validated. Follow the existing ChatGPT review and merge process.

## Team responsibilities

| Agent | Responsibility |
|---|---|
| Danny | Product owner; priorities, product decisions, device acceptance and release/signing approval |
| Arena | Default implementation lead; owns its active task unless reassigned |
| OpenCode | Additional implementation capacity on separately assigned tasks; optional read-only review subagent |
| ChatGPT | Technical lead, independent reviewer, evidence checker and authorized routine-PR merge gate |

Only one agent should own implementation of a given task or overlapping files at a time. OpenCode must check open PRs before editing. It must not take over Arena's active playback/account fix unless Danny explicitly reassigns that task.

## Safety and merge policy

- Feature branches and PRs only. No direct commits to `main`.
- OpenCode does not merge, force-push, rewrite history, delete branches or publish releases.
- No changes to credentials, keystores, GitHub secrets, billing or CI security permissions.
- Never represent fixture/emulator results as live YouTube or real-device verification.
- Full TypeScript type-check must pass without suppressing or weakening errors.
- A green workflow is necessary evidence, not proof that songs play on Danny's phone or PC.
- Keep all durable handoffs in GitHub; do not assume Arena, OpenCode and ChatGPT share private session memory.

## Optional future orchestration

OpenCode exposes an Agent Client Protocol (ACP) mode and SDK for clients that want to start and manage OpenCode sessions programmatically. That is a possible future bridge for a central agent dashboard. This repository change does **not** deploy such a coordinator, grant ChatGPT direct access to a local OpenCode process, or automatically wake Arena. First establish reliable local OpenCode + GitHub PR operation; add a hosted ACP bridge only as a separately designed and secured project.

## Official references

- OpenCode project: https://github.com/anomalyco/opencode
- Installation and CLI: https://opencode.ai/docs/
- Project instructions: https://opencode.ai/docs/instructions
- Custom agents: https://opencode.ai/docs/agents
- Permissions: https://opencode.ai/docs/permissions
- ACP: https://opencode.ai/docs/cli/acp
