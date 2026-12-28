# Skill: verification-before-completion

**Use:** Before claiming work is complete, fixed or passing, and before opening a PR.

**Iron rule:** No completion claim without fresh verification evidence.

1. **Identify:** Choose the exact command or authoritative workflow that proves the claim.
2. **Run:** Execute the full relevant command on the current change.
3. **Read:** Inspect the output, exit code, failures and warnings.
4. **Compare:** Confirm that the evidence actually proves the stated claim.
5. **Report:** Give the exact command, result and limitations.

Examples:
- Tests pass → full relevant test output with zero failures.
- Typecheck passes → the real typecheck command completed successfully, with no suppressed errors.
- Build succeeds → actual build exit code is zero.
- Bug fixed → regression test reproduces the old behavior and passes with the fix.
- Agent completed → inspect the VCS diff and verification, not only its summary.
- Android/Windows works → distinguish CI build from real device/installer smoke testing.

Previous results, plausible reasoning, an agent's assertion, or a partial command are not fresh proof. Revalidate after any subsequent edit.
