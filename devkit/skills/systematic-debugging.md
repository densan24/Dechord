# Skill: systematic-debugging

**Use:** Whenever something is broken or behaves unexpectedly.

## 1. Establish the facts
- Read the complete error and reproduce the behavior reliably.
- Inspect recent changes, diffs and history.
- Trace the data flow backward to the source of the bad value/state.
- Separate observed facts from hypotheses.

## 2. Compare patterns
- Find a working example in the same codebase and compare it.
- Read relevant reference implementations and documentation fully when copying a pattern.
- Check dependencies, configuration, environment assumptions and platform differences.

## 3. Test one hypothesis
- State one falsifiable root-cause hypothesis and the evidence behind it.
- Test the smallest possible change, changing one variable at a time.
- If it fails, discard or revise the hypothesis; do not pile speculative patches on top.

## 4. Fix the root cause
- Write a regression test that reproduces the bug before implementation.
- Make the smallest change that fixes the cause.
- Run the regression test and relevant full suite.
- If two fixes fail, escalate for an architectural review. After three failed attempts, stop and discuss the architecture with Danny before more patching.

Never guess, skip tests, hide errors, or claim a fix based only on changed code.
