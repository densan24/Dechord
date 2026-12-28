# Shared Agent Devkit

This is Dechord's shared engineering operating kit, adapted from the supplied devkit bundle. It is part of the repository's instructions for Arena, OpenCode, ChatGPT and any other coding agent.

## Entry point
Read [ACTIVATE.md](ACTIVATE.md) before every development task. Then load only the relevant skill cards and role playbooks.

## Workflow
Brainstorm when intent or design is unclear → plan small verifiable tasks → isolate on a branch/worktree → execute with TDD → verify using fresh command output → obtain an independent review → finish with a durable PR handoff.

## Skills
- [Systematic debugging](skills/systematic-debugging.md)
- [Test-driven development](skills/test-driven-development.md)
- [Verification before completion](skills/verification-before-completion.md)
- [Parallel agents](skills/dispatching-parallel-agents.md)
- [Using skills](skills/using-superpowers.md)

## Roles
- [Orchestrator](agents/orchestrator.md)

## MCP and connector policy
See [mcps/README.md](mcps/README.md) and [connectors/README.md](connectors/README.md). A registry entry is not an active connection. Use native tools or connected integrations where available; never claim an MCP/connector is active unless discovered and usable.

## Dechord-specific precedence
The root [AGENTS.md](../AGENTS.md), [ROOM.md](../ROOM.md), product-owner instructions, security rules and existing agent ownership rules remain authoritative. This kit supplements them; it does not override them.
