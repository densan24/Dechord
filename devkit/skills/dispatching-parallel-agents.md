# Skill: dispatching-parallel-agents

**Use:** When two or more tasks are independent and have no shared state or sequential dependency.

1. Identify independent problem domains and write scopes.
2. Give each agent a self-contained brief: goal, context, exact boundaries, constraints, expected report and validation.
3. Dispatch concurrently only when the tasks can safely proceed at the same time.
4. Keep one implementation owner per subsystem/file set. Arena and OpenCode must not edit overlapping files concurrently.
5. Reconcile every result: inspect diffs, compare assumptions, resolve conflicts and run the integrated checks.
6. Attribute each change to its branch/commit and preserve the evidence.

Do not parallelize exploratory debugging with unknown shared state, tightly coupled tasks, or work that requires one result before another. A reviewer should be independent from the implementation lane.
