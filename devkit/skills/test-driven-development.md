# Skill: test-driven-development

**Use:** Before production code for a feature, bug fix, refactor or behavior change.

**Rule:** No production change without a meaningful failing test first, except when Danny explicitly authorizes an exception (for example, a throwaway prototype or generated/config-only change).

## Red → Green → Refactor
1. **RED:** Write the smallest test that expresses the required behavior.
2. Run it and confirm it fails for the expected reason. A syntax error or broken test harness is not a valid red result.
3. **GREEN:** Implement the smallest change that makes the test pass.
4. Run the test again, then run the relevant project suite/typecheck/build. Record unrelated failures honestly.
5. **REFACTOR:** Improve structure without changing behavior; keep tests green.

Use real code paths where practical. Do not add fake playback, fixture data presented as live data, or mocks that hide integration behavior. If a behavior cannot be tested automatically, state the limitation and define the manual/device check.

## Report
Record the test name, exact command, red evidence, green evidence, broader checks and any skips.
