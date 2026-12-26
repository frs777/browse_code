# Gemini composer and settings reliability

**Goal:** Make workspace persistence truthful and restore reliable prompt insertion/submission in the existing Gemini Web session.

**Architecture:** Keep the existing one-time `SYSTEM_PROMPT` at session initialization; `RESUME_AGENT` must not inject it again. Make popup settings synchronization await and validate the backend response. Harden the Gemini-only composer path to detect the current editor, wait for the dynamic Send control, and report success only after submission evidence.

**Tech Stack:** Chrome Manifest V3, JavaScript, Node.js built-in test runner.

## Scope and constraints

- Work only in `engine`.
- Preserve all pre-existing dirty and untracked files.
- Do not restart BCS, reload/synchronize the extension, refresh Gemini, or change system configuration.
- Do not install dependencies.
- Do not push, publish or deploy.
- Commit only the files created or changed for this task after reviewing the staged diff.
- Keep the single initial system prompt; do not resend it on Resume Session.

## Files

- Modify: `browse_code/extension_chrome/popup.js` — report local save and server synchronization separately.
- Modify: `browse_code/extension_chrome/content.js` — current Gemini editor/send selectors and submission confirmation.
- Extend: `tests/command_protocol.test.cjs` — behavioral tests for dynamic composer and send control.
- Create: `tests/popup_settings.test.cjs` — behavioral tests for successful and failed workspace synchronization.
- Create: `docs/reports/2026-12-26-gemini-composer-and-settings.md` — implementation and verification record.

## Test-first sequence

1. Add popup behavior tests; run and record expected RED.
2. Implement awaited storage and HTTP synchronization with explicit success/failure status; run focused GREEN.
3. Add Gemini composer tests covering the current editor selector, delayed Send control, disabled/missing Send control, and ambiguous submission.
4. Implement the smallest Gemini-only correction; keep the one-time initialization prompt behavior unchanged.
5. Run both focused Node test files, the existing Node protocol suite, and the full Python suite.
6. Review exact diff and stage only task-owned paths; commit only those paths.
7. Update the report with exact commands, counts, failures/warnings and commit hash.

## Acceptance

- Popup never displays a full success state before the backend confirms the exact workspace path.
- Backend rejection, network failure, malformed response and missing server key are visible to the user.
- Gemini prompt injection locates the current editor and waits for the Send control to appear after insertion.
- A click alone is not treated as proof of submission; no automatic duplicate send is attempted when outcome is ambiguous.
- Resume Session does not resend `SYSTEM_PROMPT`.
- Tests demonstrate RED before implementation and GREEN afterward.
- No existing user/agent changes are included in the commit.
