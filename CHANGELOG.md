# Changelog

All notable changes to this project will be documented in this file.

## [v0.2.57+f] - 2026-12-26
### Packaging
- Prepared an independent PyPI distribution named `bcf-bridge` at public version `0.2.57`; the source/runtime fork identifier remains `0.2.57+f` because PyPI does not accept PEP 440 local version identifiers.

### Changed
- Renamed the local backend service identity to `BCS — Browse Code Server`; kept `BC` as the CLI name and retained `browse-code.service` as a compatibility alias.
- Separated the local command wrappers: `BC` invokes the Browse Code API client, while `BCS start|stop|restart|status` controls only `bcs.service`. The previous `~/.local/bin/BC` service-management script was preserved as `~/.local/bin/BCS.legacy-backup` before installing the new commands.

### Added
- Added a bounded, process-local command lifecycle manager with queue limits, idempotent client request IDs, terminal states, cancellation, and explicit disconnect failure handling.
- Added authenticated HTTP endpoints to create, inspect, and cancel Gemini command tasks, plus a versioned WebSocket endpoint for registering the active Gemini extension and dispatching commands.
- Added per-command timeouts, one-extension connection enforcement, disconnect failure reporting, and artifact metadata correlation in the task lifecycle.
- Connected the existing Chrome content script to the versioned command WebSocket; commands wait for Gemini to become idle, refuse to overwrite unsent user text, and report accepted, generating, completed, failed, and cancelled states.
- Added the uppercase `BC` CLI entry point and `send/status/wait/cancel` commands as HTTP API clients. `BC send` waits for the task result by default; `--no-wait` returns the task ID.
- Expanded `BC --help` with practical command examples and clear Gemini-only routing status; added the full CLI guide at `docs/BC-CLI.md` and linked it from the README.
- Added authenticated raw-body upload for files up to 25 MiB, content-based MIME validation, private temporary storage, one-hour retention, and session-authenticated file delivery to the existing Chrome extension. No multipart parser dependency is required.
- Added repeated `BC send --file PATH` options and Gemini UI attachment transfer with visible-preview confirmation; prompts are not sent when the attachment cannot be confirmed.
- Added persistent generated-image artifact metadata, command/request correlation, authenticated artifact listing and download endpoints, and `BC artifacts list/download` commands.
- Correlated newly generated images with the active external command while excluding pre-existing images and user-supplied image attachments; command completion waits for the bounded artifact-capture window and pending image saves.
- Serialized dispatch so only one external command is active in the Gemini tab at a time; added bounded reconnect attempts without automatic replay of uncertain commands.

### Reliability
- Fixed Gemini prompt submission for the current custom-element UI: click the `gem-icon-button.send-button` host (not its inert inner button), wait for it to become visible/enabled, and leave the prompt unsent with an explicit error if no valid send control appears.
- Disabled watchdog-driven automatic sends after failed or uncertain prompt injection. The watchdog now only notifies; an unsent system message remains for manual review.
- Added a one-shot corrective prompt when Gemini receives the same human execution request twice and produces the same plain-text answer without a new Browse Code tool call.
- Added per-execution request IDs, response correlation checks, and a bounded process-local replay cache. Reusing the same request ID cannot execute the same tool twice; an identical command with a new request ID remains a new execution.
- Preserved FastAPI HTTP error status codes from workspace/path validation instead of converting expected client errors into HTTP 500 responses.
- Updated the system prompt to require a fresh execution for every repeated test request and prohibit claiming execution without a matching result and request ID.

### Tests
- Added regression coverage for the Gemini custom send host, disabled-state handling, and dynamic host appearance, alongside watchdog notification-only behavior, repeated execution-answer detection, request/response correlation, request replay protection, request-ID reuse conflicts, and HTTP exception classification.

## [v0.2.56] - 2026-07-19
### Performance
- **Massive UI Optimization**: Completely eliminated browser freezing and lag during LLM generation. The extension now uses lightweight `innerHTML.length` caching to detect typing and only runs the heavy Shadow DOM recursive parser (`getDeepText`) *once* when generation completes.

## [v0.2.55] - 2026-07-19
### Fixed
- **Stuck Injection Fix**: Added a global background watchdog interval. If the AI finishes generating an automated system message and React suspends the "Send" button due to focus loss, the extension will now forcefully bypass the suspension and hit send.

## [v0.2.54] - 2026-07-19
### Added
- **Antigravity-Style Editing**: Replaced the brittle `<tool='patch'>` string replacement with a highly robust `<tool='replace'>` implementation. It now requires exact `start` and `end` bounds to eliminate hallucination and context-matching failures.
- **True Regex Search**: Upgraded the backend `search_code` tool to compile and execute true Python regex (`re.compile`), rather than relying on basic case-sensitive substring matching.

## [v0.2.53] - 2026-07-19
### Fixed
- **RLHF Override**: Added a massive critical directive to the `SYSTEM_PROMPT` to prevent Claude 3.5 Sonnet and Gemini 1.5 Pro from refusing to emit custom XML tool tags (bypassing their safety fine-tuning against "fabricating" unrecognized tool execution).

## [v0.2.52] - 2026-07-19
### Fixed
- **Malformed Tool Handling**: The primary observer loop now intercepts malformed/unclosed XML tool tags (caused by token limits or hallucination) and injects a real-time error back to the AI prompting it to self-correct.

## [Earlier Versions]
- **Extension & Python Backend**: Built and released the foundational bridge between web AI UIs and the local execution environment, bringing autonomous workflow execution to ChatGPT, Claude, Gemini, and HuggingFace Chat.
