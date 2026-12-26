# BC Gemini Command Channel Hardening — Implementation Plan

> **For agentic workers:** Implement task-by-task only after explicit user approval. This plan is a proposal; it does not authorize code changes, extension synchronization, reloads, restarts, commits, pushes, or deployment.

**Goal:** Make the existing BC → Chrome extension → Gemini Web command flow observable and reliable without replacing its current architecture.

**Architecture:** Preserve the FastAPI command manager, HTTP API, WebSocket protocol, existing Chrome extension and CLI. Harden the active extension/source alignment, add explicit submission evidence, improve Gemini adapter diagnostics and response correlation, then verify the full path with controlled E2E tests.

**Tech Stack:** Python, FastAPI, asyncio, JavaScript, Chrome Manifest V3, WebSocket, pytest, Node.js protocol tests.

**Spec:** `docs/research/2026-12-25-gemini-web-automation-and-bc-architecture.md`

## Global Constraints

- Preserve all existing user and agent work; do not reset, clean, stash, overwrite or revert unrelated changes.
- Work only in `/home/frs/Projekty/BC-F/engine` unless the user explicitly approves another target.
- Keep the existing Browse Code Chrome extension identity and configuration.
- Do not create a second extension, duplicate manifest, parallel content script or new server.
- Do not change system configuration, service configuration, permissions, browser settings or agent settings without separate approval.
- Do not install or remove software, packages, extensions, models or dependencies without separate approval.
- Do not restart BCS, Chrome, Gemini, OpenCode or other services/processes without separate approval.
- Do not synchronize or reload the active extension without explicit approval for that operation.
- Do not commit, push, publish or deploy without explicit approval.
- Do not automatically retry a prompt when submission status is unknown.
- Never expose server keys, session tokens, cookies or uploaded file contents in logs or documentation.
- Preserve the existing `/extension/run-tool` tool-execution path.
- Keep Gemini Web and Gemini API as distinct execution targets.
- Use tests before behavior changes; every task must have an independently checkable result.
- Treat external project code as reference material, not code to copy wholesale.

## Review Focus

- Heartbeat returns OK while the WebSocket may be disconnected or the session token invalid.
- `event.command_accepted` currently precedes attachment transfer and prompt submission.
- Gemini Send may be clicked without a verified new user turn.
- The stop-generation selector may stop matching after a Gemini UI change.
- A response container may be stale, hidden or unrelated to the active command.
- An image may arrive after the text response and must remain correlated to the correct task.
- The active extension may run older files than the repository source.
- Only one global Gemini WebSocket is currently supported.
- ChatGPT, Claude and Hugging Face have selectors but no remote command routing.
- The browser tab may be hidden, throttled, signed out, blocked by a quota/limit or disconnected.

---

## File Structure

### Existing files to inspect and potentially modify

- `browse_code/command_manager.py` — task state model and terminal states.
- `browse_code/server.py` — HTTP API, WebSocket handshake, event-to-state mapping and diagnostics.
- `browse_code/extension_chrome/command_protocol.js` — protocol version and event schema.
- `browse_code/extension_chrome/content.js` — connection, Gemini adapter, submission and response observation.
- `browse_code/extension_chrome/manifest.json` — extension version and content-script declarations.
- `browse_code/extension_chrome/tool_protocol.js` — response collection helpers.
- `tests/test_command_manager.py`, `tests/test_command_api.py`, `tests/command_protocol.test.cjs` — protocol and lifecycle tests.
- `API.md`, `docs/BC-CLI.md`, `CHANGELOG.md` — API and user-facing documentation.

### New files proposed

- `tests/fixtures/gemini/` — sanitized DOM fixtures for composer, send control, user turn, response, loading and error states.
- `tests/test_gemini_adapter_contract.py` or the repository's existing equivalent — adapter behavior tests.
- `docs/GEMINI-E2E-RESULTS.md` — evidence log for live E2E runs.

Do not create or modify any of these until the user approves implementation.

---

## Task 0: Establish and preserve the baseline

**Files:** none required for the initial inspection.

**Interfaces:**
- Consumes: current Git status, active extension directory, repository extension source.
- Produces: a baseline record with HEAD, branch, dirty paths, hashes and current E2E state.

- [ ] **Step 1: Record Git status and branch.**
  - Run `git status --short --branch`.
  - Record HEAD and the exact dirty paths.
  - Do not assume dirty files are disposable or belong to this task.

- [ ] **Step 2: Re-read the current source and active extension inventory.**
  - Compare file names and SHA-256 for every file declared in the manifest.
  - Include `manifest.json`, `content.js`, `command_protocol.js`, `tool_protocol.js`, `background.js`, popup assets and any declared resources.
  - Do not copy files yet.

- [ ] **Step 3: Capture the current task and socket state read-only.**
  - Check API reachability, heartbeat and active WebSocket diagnostics if available.
  - Do not send a new prompt as part of this baseline step.
  - Do not restart services or reload the browser.

- [ ] **Step 4: Record baseline test results.**
  - Run only tests explicitly approved for this implementation session.
  - Preserve the historical 59/65-pass results as historical evidence, not as fresh verification.

**Acceptance:** baseline report identifies exact dirty paths, active/source differences, current API state and which tests were freshly run.

## Task 1: Safely reconcile the active extension copy

**Files:**
- Source: `browse_code/extension_chrome/*`
- Target: `/home/frs/.browse_code/extension_chrome/*`
- New backup directory under the same user-owned parent, with a timestamped name.

**Interfaces:**
- Consumes: approved source directory and active extension directory.
- Produces: backup path, synchronized file inventory and hash comparison.

- [ ] **Step 1: Inventory target-only files and local configuration.**
  - Identify files present only in the active directory.
  - Do not delete them.
  - Identify possible keys or local state; never copy secrets into the repository.

- [ ] **Step 2: Create a complete backup of the active extension directory.**
  - Copy the directory to a new timestamped backup path.
  - Verify the backup contains all original files.
  - Do not remove any previous backup.

- [ ] **Step 3: Synchronize only after the user has explicitly approved this operation.**
  - Copy source files into the existing active extension directory.
  - Do not delete target-only files in this task.
  - Do not change extension ID, storage keys or local server configuration.

- [ ] **Step 4: Verify all manifest-declared files.**
  - Compare SHA-256 source and target.
  - Confirm `command_protocol.js` is present.
  - Confirm manifest references every required script.
  - Report any mismatch; do not silently ignore it.

- [ ] **Step 5: Stop before reload.**
  - Do not reload the extension or Gemini tab unless the user separately approves it.

**Acceptance:** complete backup exists; every required source file is present in the target with matching SHA-256; no target-only file was deleted.

## Task 2: Make command lifecycle states truthful

**Files:**
- Modify: `browse_code/command_manager.py`
- Modify: `browse_code/server.py`
- Modify: `browse_code/extension_chrome/command_protocol.js`
- Modify: `browse_code/extension_chrome/content.js`
- Tests: `tests/test_command_manager.py`, `tests/test_command_api.py`, `tests/command_protocol.test.cjs`

**Interfaces:**
- Consumes: existing `CommandManager` state model and event protocol version 1.
- Produces: explicit event/state mapping for composer readiness, prompt insertion, prompt submission and generation start.

- [ ] **Step 1: Write failing tests for the meaning of `accepted`.**
  - Verify `accepted` does not mean prompt submitted.
  - Verify task state does not become `generating` before a submission confirmation.
  - Verify unknown submission outcome does not become completed.

- [ ] **Step 2: Run the focused tests and verify failure.**

- [ ] **Step 3: Define explicit protocol events.**
  - Add event types for composer readiness, prompt inserted and prompt submitted.
  - Preserve existing event names for compatibility where feasible.
  - Decide whether protocol version must increment; document the compatibility rule.
  - Include `command_id` on every task event.

- [ ] **Step 4: Add state transitions.**
  - Keep `accepted` as “content script accepted responsibility”.
  - Map prompt-submitted only after observing a new user turn.
  - Add a non-retryable `submission_unknown` state if the event stream cannot prove whether Gemini accepted the prompt.
  - Ensure terminal states cannot be overwritten by late events.

- [ ] **Step 5: Add tests for invalid event ordering.**
  - generation-started before prompt-submitted;
  - duplicate events;
  - events for unknown command IDs;
  - late events after terminal state;
  - disconnect during each intermediate stage.

- [ ] **Step 6: Run focused Python and Node tests.**

**Acceptance:** API status distinguishes queue acceptance, extension acceptance, prompt submission and generation; no event ordering can falsely report that a prompt was sent.

## Task 3: Harden the Gemini composer and Send interaction

**Files:**
- Modify: `browse_code/extension_chrome/content.js`
- Potentially modify: `browse_code/extension_chrome/tool_protocol.js`
- Tests: new sanitized Gemini DOM fixtures and protocol tests.

**Interfaces:**
- Consumes: a command with Command ID, Request ID and prompt.
- Produces: explicit insertion result and submission result with evidence.

- [ ] **Step 1: Write failing tests for composer detection.**
  - composer missing;
  - composer hidden;
  - composer already contains user text;
  - composer contains attachment preview;
  - composer is replaced during an interaction.

- [ ] **Step 2: Write failing tests for insertion.**
  - full prompt inserted;
  - partial prompt rejected;
  - paste event handled by page;
  - paste fallback used only when appropriate;
  - cancellation before submission clears only text inserted by this command.

- [ ] **Step 3: Inspect current Gemini DOM and selectors in a real browser session.**
  - Verify the current host element for Send.
  - Do not assume the selectors in README or old source remain valid.
  - Record observed attributes and visible state.

- [ ] **Step 4: Implement a narrow Gemini adapter helper.**
  - Prefer semantic attributes and stable host elements.
  - If Quill instance access is considered, guard it and test it against the current UI.
  - Keep the existing clipboard path as a controlled fallback unless tests show it is invalid.
  - Never click a microphone, model picker or unrelated control as a fallback.

- [ ] **Step 5: Confirm the new user turn.**
  - Capture a baseline before submission.
  - After Send, wait for a new user-turn node matching the normalized prompt.
  - Require evidence that the new turn belongs to this command.
  - If no evidence appears, return a failure or `submission_unknown`; do not automatically resend.

- [ ] **Step 6: Run adapter tests and protocol tests.**

**Acceptance:** a successful send means a new Gemini user turn matching the prompt was observed; button click alone is insufficient.

## Task 4: Correlate response completion to the active command

**Files:**
- Modify: `browse_code/extension_chrome/content.js`
- Modify only if necessary: `browse_code/extension_chrome/tool_protocol.js`
- Tests: response collector tests and DOM fixtures.

**Interfaces:**
- Consumes: submitted prompt baseline and active Command ID/Request ID.
- Produces: a response completion event with correlated text and artifacts.

- [ ] **Step 1: Write failing tests for response identity.**
  - old response remains last in DOM;
  - new response appears after the prompt;
  - hidden carousel response;
  - multiple message-content nodes;
  - response node removed during generation.

- [ ] **Step 2: Write failing tests for completion.**
  - response text changes while generating;
  - stop button appears/disappears;
  - stop selector is missing;
  - stable text while generation is still active;
  - empty response;
  - timeout;
  - delayed image after text.

- [ ] **Step 3: Capture response baseline before send.**
  - Record visible user-turn and response identity.
  - Do not infer identity from array position alone.

- [ ] **Step 4: Require correlated response evidence.**
  - Pair the response with the user turn for the active prompt.
  - Use generation state and text stability together.
  - Treat missing or contradictory signals as unknown/failure, not success.

- [ ] **Step 5: Preserve the artifact grace window.**
  - Keep the current 5-second post-response window unless E2E evidence justifies a change.
  - Continue waiting while pending artifact writes remain.
  - Verify Command ID and Request ID for every artifact.

- [ ] **Step 6: Run focused response and artifact tests.**

**Acceptance:** only the response associated with the submitted prompt can complete the command; late artifacts remain attached to the same command.

## Task 5: Add connection and version diagnostics

**Files:**
- Modify: `browse_code/server.py`
- Modify: `browse_code/extension_chrome/command_protocol.js`
- Modify: `browse_code/extension_chrome/content.js`
- Modify: `browse_code/cli.py` and `docs/BC-CLI.md` only if a CLI diagnostic is required.
- Tests: `tests/test_command_api.py`, `tests/command_protocol.test.cjs`, `tests/test_cli.py`.

**Interfaces:**
- Consumes: extension hello and heartbeat.
- Produces: truthful connection health, protocol version, extension version, platform, tab ID and last error.

- [ ] **Step 1: Write failing tests for heartbeat vs WebSocket distinction.**
  - heartbeat OK while socket disconnected;
  - invalid token;
  - incompatible protocol;
  - duplicate tab;
  - reconnect pending.

- [ ] **Step 2: Add extension build/content version to hello.**
  - Keep the session token out of logs.
  - Version values must come from the packaged source, not a manually duplicated string where avoidable.

- [ ] **Step 3: Expose connection health separately from heartbeat.**
  - Report last heartbeat and active WebSocket independently.
  - Report handshake failures and close codes.
  - Do not expose server key or session token.

- [ ] **Step 4: Add CLI status output if needed.**
  - Clearly distinguish API reachability, heartbeat and active command socket.

- [ ] **Step 5: Run focused tests.**

**Acceptance:** a successful heartbeat can never be presented as proof of a registered command socket.

## Task 6: Controlled E2E verification

**Files:**
- Create: `docs/GEMINI-E2E-RESULTS.md`
- Modify only test files if a reproducible regression is found.

**Interfaces:**
- Consumes: approved active extension, running BCS, active Gemini session.
- Produces: test evidence with IDs, timestamps, state transitions and outputs.

- [ ] **Step 1: Obtain explicit approval for live E2E and any required extension reload.**
  - Confirm that the active extension is synchronized and the user accepts reloading it.
  - Do not restart BCS unless a separate reason and approval exist.

- [ ] **Step 2: Run a single non-destructive text prompt.**
  - Use a unique marker string.
  - Capture Command ID and Request ID.
  - Do not send another command while this one is ambiguous or active.

- [ ] **Step 3: Verify every state transition.**
  - queued;
  - dispatched;
  - accepted;
  - composer_ready;
  - prompt_inserted;
  - prompt_submitted;
  - generating;
  - completed.

- [ ] **Step 4: Verify the exact returned text.**
  - Confirm it contains the unique marker expected from Gemini.
  - Do not infer success from a cleared composer alone.

- [ ] **Step 5: Run attachment and artifact tests only after the basic text E2E passes.**

- [ ] **Step 6: Run negative tests.**
  - disconnect;
  - stale extension;
  - occupied composer;
  - Gemini busy;
  - cancellation;
  - ambiguous submission.

- [ ] **Step 7: Write results and remaining failures.**
  - Record exact evidence.
  - A failed test remains failed; do not suppress it or convert it to a warning.

**Acceptance:** the end-to-end command is proven by a correlated Gemini user turn and response, not by HTTP 202 or heartbeat.

## Task 7: Extract platform adapter contract (later phase)

**Files:**
- New: `browse_code/platforms/base.py` or the project-appropriate adapter module.
- Modify: `browse_code/extension_chrome/content.js` only after the Gemini implementation is covered by tests.
- New tests for each platform adapter.

**Interfaces:**
- Consumes: shared command context and adapter registry.
- Produces: one platform-specific implementation for Gemini, ChatGPT, Claude and Hugging Face.

- [ ] **Step 1: Write an adapter contract test using Gemini as the reference implementation.**
- [ ] **Step 2: Extract Gemini behavior without changing selectors or timing.**
- [ ] **Step 3: Add platform detection and explicit unsupported-platform errors.**
- [ ] **Step 4: Add ChatGPT adapter tests.**
- [ ] **Step 5: Add Claude adapter tests.**
- [ ] **Step 6: Add Hugging Face adapter tests.**
- [ ] **Step 7: Design multi-tab routing separately from adapter extraction.**

**Acceptance:** each adapter passes the same behavioral contract; unsupported platforms fail explicitly instead of falling through to ChatGPT.

## Task 8: Evaluate optional CDP and official API adapters (separate decision)

**Files:** none until the user approves a separate design.

- [ ] Compare an isolated CDP profile with the extension approach.
- [ ] Document required permissions, profile boundaries and failure modes.
- [ ] Evaluate official Gemini API as a separate execution target.
- [ ] Keep unofficial internal endpoints out of scope unless the user explicitly approves a risk review.

**Acceptance:** a separate decision document exists before any CDP process, new profile, API key setup or alternate backend is created.

---

## Global verification commands

The exact commands must be checked against the repository's current test configuration before execution. Expected categories:

- Python tests: `PYTHONPATH=. pytest -q`
- Focused manager/API tests: `PYTHONPATH=. pytest -q tests/test_command_manager.py tests/test_command_api.py`
- Node protocol tests: `node --test tests/command_protocol.test.cjs tests/tool_protocol.test.cjs`
- CLI tests: `PYTHONPATH=. pytest -q tests/test_cli.py`
- Wrapper tests: `PYTHONPATH=. pytest -q tests/test_command_wrappers.py`

No test result should be claimed without a fresh command output from the current worktree.

## Out of scope

- Replacing the existing BC server or command manager.
- Creating a second Chrome extension.
- Switching the primary path to unofficial Gemini endpoints.
- Taking over the user's default Chrome profile through CDP.
- Implementing all other platforms before Gemini E2E passes.
- Changing systemd configuration or service names.
- Installing dependencies or extensions.
- Committing, pushing, publishing or deploying without separate approval.

## Self-review

- **Spec coverage:** current architecture, existing features, actual gaps, adapter design, status semantics, external references, E2E evidence and optional future paths are covered.
- **Step scan:** each task starts with a failing test where behavior changes, then a narrow implementation and verification.
- **Type consistency:** command IDs, request IDs, protocol events and state transitions remain shared across extension and backend.
- **Review focus:** heartbeat/socket split, stale extension, hidden tabs, send confirmation, response correlation and delayed artifacts have explicit tests.
- **Proportion:** tasks are separated into independent milestones; CDP and other platforms are deferred until the Gemini path is proven.

## Handoff

This plan is not execution approval. Review the report and this plan first. After approval, execute only the agreed task range. Do not commit, push, publish, restart, reload or deploy unless separately authorized.
