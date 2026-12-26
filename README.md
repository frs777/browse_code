<p align="center">
  <img src="logo.svg" alt="Browse Code F (BCF)" width="200">
</p>

# Browse Code F (BCF)

**English** | [Polski](README_pl.md)

[![BCF Source Version](https://img.shields.io/badge/BCF-v0.2.57%2Bf-blue)](https://github.com/frs777/browse_code)
[![PyPI](https://img.shields.io/pypi/v/bcf-bridge)](https://pypi.org/project/bcf-bridge/)
[![Upstream PyPI Version](https://img.shields.io/badge/upstream-pypi%20v0.2.83-lightgrey)](https://pypi.org/project/browse-code/)
[![Upstream Downloads](https://static.pepy.tech/badge/browse-code)](https://pepy.tech/project/browse-code)
[![Python Version](https://img.shields.io/badge/python-3.8%2B-blue)](https://www.python.org/downloads/)
[![License](https://img.shields.io/badge/license-MIT-green)](https://opensource.org/licenses/MIT)

**Browse Code F (BCF)** is an independent fork of [Browse Code](https://github.com/Dedeep007/browse_code), combining a local Python server, a command-line client, and browser extensions. It connects web-based AI assistants to a selected local workspace so they can inspect and modify project files and run terminal commands through Browse Code tools.

Stop copy-pasting code back and forth. Browse Code bridges your browser and local terminal, allowing an AI assistant to read files, search source code, apply targeted edits, and run commands in your workspace.

<p align="center">
  <img src="example.svg" alt="Tool Formatting Example" width="800">
</p>

---

## Why Browse Code?

* **Local execution**: The server runs on your machine and exposes the configured workspace through a local API.
* **Browser-based AI integration**: The extension adds Browse Code tools to supported web chat interfaces.
* **Targeted project operations**: Inspect directories, read selected file ranges, search code, write files, and apply patches.
* **Command-line orchestration**: Use the `BC` client to submit Gemini tasks, attach files, track execution, cancel tasks, and retrieve generated artifacts.
* **Background process support**: Start and monitor long-running terminal processes.

## Platform support and current limitations

The browser extension contains adapters/content-script matches for ChatGPT, Gemini, Claude, and Hugging Face Chat. **The separate command channel used by `BC send` is currently implemented for Gemini Web only.** Other domains being listed in the extension does not mean that `BC send` can route commands to them.

The current command channel uses one active Gemini browser tab and one WebSocket connection. Live end-to-end verification in an active browser session may still be required after installing or updating the extension.

---

## How it works

Browse Code has two main components:

1. **Browse Code Server (`BCS`)** — a local Python/FastAPI service that exposes the configured workspace and terminal operations through an authenticated local API.
2. **Browse Code browser extension** — adds agent tools to supported web chat pages. The Gemini command channel also connects the active Gemini tab to the server over WebSocket.

The command-line client, **`BC`**, communicates with the same local API. It does not create a second browser extension or a separate Gemini session.

## How is this different from API-based coding agents?

Many coding agents communicate with model-provider APIs and require separate API keys and usage billing. Browse Code instead connects a browser-based AI session to a local execution service. You do not need a separate model-provider API key for the Browse Code bridge, but you still need access to the relevant AI web application and must comply with its account and subscription requirements.

---

## Quick setup

### Step 1: Get the project

Clone this repository and enter the project directory:

```bash
git clone https://github.com/frs777/browse_code.git
cd browse_code
```

### Step 2: Install the project

Install the published BCF package from PyPI:

```bash
pip install bcf-bridge
```

For development, install the checked-out source in editable mode:

```bash
pip install -e .
```

The `bcf-bridge` distribution is the independent PyPI package for this fork. The upstream `browse-code` badge refers to the separate upstream project.

### Step 3: Start the server

Run the CLI:

```bash
BC
```

If `BC` is not found, ensure your Python Scripts directory is on PATH, or run:

```bash
python -m browse_code.cli
```

The local server listens on `127.0.0.1:5505` by default.

### Step 4: Load the browser extension

On first run, `BC` prepares the extension files under `~/.browse_code/` and guides you through loading them.

**Chrome / Edge / Brave / Chromium:**

1. Open `chrome://extensions/`.
2. Enable **Developer mode**.
3. Choose **Load unpacked**.
4. Select `~/.browse_code/extension_chrome/`.

**Firefox / LibreWolf / Waterfox:**

1. Open `about:debugging`.
2. Select **This Firefox**.
3. Choose **Load Temporary Add-on...**.
4. Select the `manifest.json` file in `~/.browse_code/extension_firefox/`.

### Step 5: Connect the extension

1. Open Gemini Web for the current `BC send` command channel.
2. Click the **Browse Code Bridge** extension icon in the browser toolbar.
3. Enter the **Authentication Key** displayed by `BC`.
4. Set the workspace directory in the extension popup.
5. Save the settings and choose **Initialize Agent** or **Resume Session**.
6. Keep the Gemini tab open while using the command channel.

The extension also declares content-script support for other AI domains, but the `BC send` orchestration flow is currently Gemini-only.

---

## Sending prompts from the terminal

After starting `BC` and initializing the extension in Gemini Web, send a prompt from another terminal:

```bash
BC send "Summarize the current Gemini conversation"
BC send --file ./report.pdf "Analyze this document"
BC send --file ./one.pdf --file ./two.txt "Compare these files"
BC send --file ./diagram.png "Describe this image"
BC send --new-chat "Start a new analysis"
BC send --no-wait "Run a longer task"
BC status <task-id>
BC wait <task-id>
BC cancel <task-id>
BC artifacts list
BC artifacts list --task <task-id>
BC artifacts download <artifact-id>
```

`BC send` waits for the result by default. `--no-wait` returns the task ID after the task is accepted. The repeatable `--file` option uploads existing documents or images for Gemini to attach to the conversation. A prompt asking Gemini to generate an image can produce task-linked artifacts; use `BC artifacts list` and `BC artifacts download ID` to inspect and retrieve them.

Useful command groups:

* `BC send` — submit a prompt, optionally with files or in a new chat.
* `BC status`, `BC wait`, `BC cancel` — inspect, wait for, or cancel a task.
* `BC artifacts list`, `BC artifacts download` — list and retrieve generated artifacts.
* `BC --help` — show command help.

For full examples and options, see the [BC CLI guide](docs/BC-CLI.md), the [documentation index](docs/README.md), and the [API reference](API.md).

## Managing the local server

Server lifecycle management is separate from the `BC` API client. Use `BCS` to manage the user-level systemd service:

```bash
BCS start
BCS stop
BCS restart
BCS status
```

`BC` remains the client for agent/API operations; `BCS` controls the local service.

## Core tools

* **Directory exploration (`view_dir`)**: list the workspace directory structure.
* **File reading (`read`, `read_lines`)**: read text files or selected line ranges.
* **Code search (`search_code`)**: search for literal text in project files. The current implementation is not a regular-expression search.
* **File writing and patching (`write`, `patch`)**: create or overwrite files and apply targeted text replacements.
* **Terminal execution (`terminal_run`)**: run shell commands and capture output.
* **Background processes (`terminal_bg`, `terminal_logs`, `terminal_kill`, `cron_monitor`)**: start and monitor long-running processes.

Terminal tools can execute commands with the permissions of the local user. Use a dedicated workspace and review commands carefully.

---

## For developers

To work on this fork:

1. Clone the repository:
   ```bash
   git clone https://github.com/frs777/browse_code.git
   cd browse_code
   ```
2. Install in editable mode:
   ```bash
   pip install -e .
   ```
3. Run the automated tests from the repository root:
   ```bash
   node --test tests/*.test.cjs
   PYTHONPATH=. pytest -q
   ```

Contributions are welcome. Please review the project documentation and open a Pull Request with a focused change.

## Documentation

* [BC CLI usage](docs/BC-CLI.md)
* [API reference](API.md)
* [Documentation index](docs/README.md)
* [Changelog](CHANGELOG.md)
* [Security policy](SECURITY.md)
* [Contributing guide](CONTRIBUTING.md)
* [Code of Conduct](CODE_OF_CONDUCT.md)

## License

Distributed under the MIT License. See [LICENSE](LICENSE).
