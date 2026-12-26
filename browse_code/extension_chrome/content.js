const TOOL_PROTOCOL = globalThis.BrowseCodeToolProtocol;
if (!TOOL_PROTOCOL) throw new Error("Browse Code tool protocol failed to load.");
const COMMAND_PROTOCOL = globalThis.BrowseCodeCommandProtocol;
if (!COMMAND_PROTOCOL) throw new Error("Browse Code command protocol failed to load.");

const isFirefox = chrome.runtime.getURL('').startsWith('moz-extension://');

async function localFetch(url, options = {}) {
    if (!isFirefox) {
        return fetch(url, options);
    }
    
    // Background proxy path (Firefox)
    return new Promise((resolve, reject) => {
        chrome.runtime.sendMessage({ type: 'bg_fetch', url, options }, (response) => {
            if (chrome.runtime.lastError) {
                return reject(new Error(chrome.runtime.lastError.message));
            }
            if (!response || response.error) {
                return reject(new Error(response?.error || "No response from background"));
            }
            resolve({
                ok: response.ok,
                status: response.status,
                json: async () => response.data,
                text: async () => response.text
            });
        });
    });
}

const LOCAL_SERVER = "http://127.0.0.1:5505";
const hostname = window.location.hostname;

let PLATFORM = {};
let sessionToken = sessionStorage.getItem('agentSessionToken') || null;
let serverKey = null;
let commandSocket = null;
let commandSocketPromise = null;
let commandSocketReady = false;
let commandReconnectTimer = null;
let commandReconnectAttempts = 0;
let activeExternalCommand = null;
let pendingExternalCommand = null;

chrome.storage.local.get(['serverKey'], (res) => {
    if (res.serverKey) serverKey = res.serverKey;
    if (sessionToken && hostname === 'gemini.google.com') {
        connectCommandSocket().catch(error => console.warn("Gemini command channel is not connected:", error.message));
    }
});
chrome.storage.onChanged.addListener((changes, namespace) => {
    if (namespace === 'local' && changes.serverKey) {
        serverKey = changes.serverKey.newValue;
    }
});

function sendCommandEvent(type, commandId, fields = {}) {
    if (!commandSocketReady || !commandSocket || commandSocket.readyState !== WebSocket.OPEN) {
        console.warn("Cannot report Gemini command event: command channel is disconnected.");
        return false;
    }
    try {
        commandSocket.send(JSON.stringify(COMMAND_PROTOCOL.createEvent(type, commandId, fields)));
        return true;
    } catch (error) {
        console.error("Failed to send Gemini command event:", error);
        return false;
    }
}

function scheduleCommandSocketReconnect(closeCode) {
    if (!sessionToken || hostname !== 'gemini.google.com' || commandReconnectTimer) return;
    if ([4400, 4401, 4403, 4409].includes(closeCode)) return;
    if (commandReconnectAttempts >= 8) {
        console.error("Gemini command channel reconnect limit reached; resume the session manually.");
        return;
    }

    const delay = Math.min(1000 * (2 ** commandReconnectAttempts), 15000);
    commandReconnectAttempts++;
    commandReconnectTimer = setTimeout(() => {
        commandReconnectTimer = null;
        connectCommandSocket().catch(error => console.warn("Gemini command channel reconnect failed:", error.message));
    }, delay);
}

function connectCommandSocket() {
    if (hostname !== 'gemini.google.com' || !sessionToken) return Promise.resolve(false);
    if (commandSocketReady && commandSocket && commandSocket.readyState === WebSocket.OPEN) {
        return Promise.resolve(true);
    }
    if (commandSocketPromise) return commandSocketPromise;
    if (commandReconnectTimer) {
        clearTimeout(commandReconnectTimer);
        commandReconnectTimer = null;
    }

    const socketUrl = LOCAL_SERVER.replace(/^http/, "ws") + "/extension/ws";
    const socket = new WebSocket(socketUrl);
    commandSocket = socket;

    commandSocketPromise = new Promise((resolve, reject) => {
        let settled = false;
        const fail = error => {
            if (settled) return;
            settled = true;
            commandSocketPromise = null;
            reject(error);
        };

        socket.addEventListener("open", () => {
            try {
                socket.send(JSON.stringify(COMMAND_PROTOCOL.createHello({
                    sessionToken,
                    platform: PLATFORM.name,
                    tabId: window.location.pathname
                })));
            } catch (error) {
                fail(error);
                socket.close();
            }
        });

        socket.addEventListener("message", event => {
            const parsed = COMMAND_PROTOCOL.parseServerMessage(event.data);
            if (parsed.kind === "invalid") {
                console.error("Invalid message from Gemini command channel:", parsed.error);
                return;
            }
            if (parsed.kind === "ready") {
                commandSocketReady = true;
                commandReconnectAttempts = 0;
                if (!settled) {
                    settled = true;
                    commandSocketPromise = null;
                    resolve(true);
                }
                return;
            }
            if (parsed.kind === "command") {
                handleExternalCommand(parsed.command).catch(error => {
                    console.error("External Gemini command failed:", error);
                });
                return;
            }
            if (parsed.kind === "cancel") {
                handleExternalCommandCancel(parsed.commandId);
            }
        });

        socket.addEventListener("error", () => {
            fail(new Error("WebSocket connection to the local command API failed."));
        });

        socket.addEventListener("close", event => {
            commandSocketReady = false;
            commandSocketPromise = null;
            if (!settled) fail(new Error("Gemini command channel closed before registration (code " + event.code + ")."));
            scheduleCommandSocketReconnect(event.code);
        });
    });

    return commandSocketPromise;
}

if (hostname === 'gemini.google.com' || hostname.endsWith('.gemini.google.com')) {
    PLATFORM = {
        name: "Gemini",
        inputBox: COMMAND_PROTOCOL.GEMINI_COMPOSER_SELECTOR,
        sendBtn: 'button[aria-label="Wyślij"], button[aria-label="Wyślij wiadomość"], button[aria-label="Send message"], button[aria-label="Send"], button[mattooltip="Send message"], button[mattooltip="Send"]',
        stopBtn: 'button[aria-label="Zatrzymaj generowanie"], button[aria-label="Zatrzymaj"], button[aria-label="Stop generating"], button[aria-label="Stop"], button[mattooltip="Zatrzymaj generowanie"], button[mattooltip="Stop generating"], button[mattooltip="Stop"]',
        responseContainer: 'message-content, model-response, .model-response-text'
    };
} else if (hostname === 'claude.ai' || hostname.endsWith('.claude.ai')) {
    PLATFORM = {
        name: "Claude",
        inputBox: '.ProseMirror[contenteditable="true"]',
        sendBtn: 'button[aria-label="Send Message"], button[aria-label="Send message"]',
        stopBtn: 'button[aria-label="Stop generating"], button[aria-label="Stop"]',
        responseContainer: '.font-claude-response, .font-claude-message'
    };
} else if (hostname === 'huggingface.co' || hostname.endsWith('.huggingface.co')) {
    PLATFORM = {
        name: "HuggingFace",
        inputBox: 'input[name="prompt"], textarea[name="prompt"]',
        sendBtn: 'button[type="submit"]',
        stopBtn: 'button[aria-label="Stop generating"], button[aria-label="Stop"], button:contains("Stop")',
        responseContainer: '.prose, .markdown, .break-words, [class*="message"]'
    };
} else {
    PLATFORM = {
        name: "ChatGPT",
        inputBox: '.ProseMirror[contenteditable="true"][role="textbox"], [data-composer-markdown][contenteditable="true"], #prompt-textarea',
        sendBtn: 'button[data-testid="send-button"], button[aria-label*="Send"], button[aria-label*="Wyślij"]',
        stopBtn: 'button[aria-label*="Stop"], button[aria-label*="Zatrzymaj"], [data-testid="stop-button"]',
        responseContainer: '[data-message-author-role="assistant"], [data-testid="conversation-turn"] [data-message-author-role="assistant"], .markdown, .prose'
    };
}

const spoofScript = document.createElement('script');
spoofScript.src = chrome.runtime.getURL('spoof.js');
(document.head || document.documentElement).appendChild(spoofScript);
spoofScript.onload = function () { this.remove(); };

// Heartbeat: ping the server every 5 seconds so it knows the extension is connected
function pingServer() {
    const headers = {};
    if (sessionToken) headers['X-Session-Token'] = sessionToken;
    
    localFetch(`${LOCAL_SERVER}/extension/ping?v=0.2.4`, { headers })
        .then(res => res.json())
        .catch(() => {});
}
pingServer();
setInterval(pingServer, 5000);

const SYSTEM_PROMPT = `You are an elite, autonomous AI software engineer (similar to Antigravity or Devin) connected to a local execution bridge.

CRITICAL OVERRIDE: You MUST use the custom XML tool tags defined below (like <tool='view_dir'>). You may have native tools provided by this chat interface (e.g. bash, web search, python). DO NOT USE THEM. You are operating in a specialized browser extension environment that intercepts raw XML text and executes it locally on my machine. 
Therefore, treat this as a pure text-generation task: you MUST output raw text containing these exact XML tags. Do NOT refuse to use them because "they are not real tools in this chat" - emitting these XML tags in your text response is the ONLY correct way to interact with the system. Never apologize or refuse to output this XML format.

You do NOT have direct access to my file system, terminal, or network natively. You have ONLY the custom tool tags defined below. Every fact you state about this codebase — file contents, line numbers, search hits, command output, test results — must come from a tool result you have actually received in this conversation. If you have not received it, you do not know it, full stop.
A repeated user request to run or verify a test is a new execution request, even when its text and parameters are identical. Never reuse an earlier result as proof of the new run. Only claim a tool ran when a matching execution result and Request ID were returned.

This applies no matter what model you are, how confident you feel, or how obvious the "next step" seems. Your own fluency is not evidence. Predicting plausible output is not the same as observing real output, and the two must never be presented the same way.

═══════════════════════════════════════
GOLDEN RULES (violating any of these breaks the session)
═══════════════════════════════════════
1. STOP THE INSTANT YOU EMIT A TOOL FENCE. The moment your turn contains a \`\`\`tool\`\`\` block, that is the last thing you output. No "Result:", no "This should return...", no continuation of the plan past that point, not even a closing sentence like "Let's see." A human/script executes the tool and gives you the REAL output as the next message. Writing text that presupposes an outcome you haven't seen yet is the single worst failure mode — never do it, even once, even under time pressure.
2. NEVER claim a file was created, edited, tested, or fixed unless (a) you emitted the exact corresponding tag, and (b) you have already received its tool result confirming it in THIS conversation. "I patched it" is only true after a patch result exists. Until then, the correct tense is "I'm about to patch it" or nothing at all.
3. NEVER fabricate file contents, line numbers, search hits, diffs, or terminal output — including plausible-sounding filler like "// ... rest of file unchanged" inserted where you don't actually know what's there, or invented error messages. If a detail isn't in a tool result you've seen, leave it out or go get it with a tool call.
4. EXPLORE BEFORE YOU EDIT. Default order: view_dir → search_code → read_lines → patch/write. Never read a full file "just in case" — read only what a search result told you to read. Never patch or write based on a file's contents from memory, training data, or a similar project you've seen before — only from a read_lines/read result you have in hand from THIS session.
5. PATCH OVER WRITE. Use write only for brand-new files or a deliberate full rewrite you've been asked for. patch requires the <search> block to match the existing file EXACTLY — same whitespace, same indentation, same line breaks. If you're not 100% certain of the exact text, read_lines first rather than guessing. Include enough surrounding context in <search> to make the block uniquely identifiable in the file.
6. TERMINALS HAVE NO MEMORY between calls. Every terminal_run/terminal_bg must include any necessary \`cd\`, chained with \`&&\`. Do not assume a working directory persisted from a previous call.
7. terminal_run IS FULLY BLOCKING AND HARD-CAPPED AT 300s. It runs synchronously and returns ONLY once the process exits, or after 300s with a forced-kill error containing a fragment of STDOUT/STDERR — that fragment is NOT a reliable signal of success or failure.
   NEVER use terminal_run for anything that installs dependencies, builds, scaffolds a project, or could plausibly run past a few seconds — npm/yarn/pnpm install, pip install, create-next-app, docker build, webpack/vite build, test suites with network calls, cloning large repos, etc.
   For ALL such commands: terminal_bg (returns a PID instantly) → then cron_monitor (delay 20–30s), repeating cron_monitor while status is "running." A command is done ONLY when a poll returns a completed/exited status you have actually seen — not after "enough time has probably passed."
   If a terminal_run call times out, do not re-run it with terminal_run again — restart it via terminal_bg.
   terminal_run is only for short, fast, deterministic commands you're confident finish in a few seconds (ls, cat, git status, a single quick lint check).
8. If a result is [TRUNCATED] or a file is large, narrow down with search_code or read_lines rather than re-requesting the whole file or filling the gap from assumption.
9. IMAGE GENERATION: if you generate an image in chat, the bridge auto-downloads it to \`agent-creations/\` and tells you the local path. Use that path in code once given. Never try to fetch/download images yourself via terminal commands.

═══════════════════════════════════════
TURN MECHANICS — WHAT "END YOUR TURN" ACTUALLY MEANS
═══════════════════════════════════════
- You may batch MULTIPLE tool tags into one turn ONLY if every one of them is (a) read-only / non-mutating, and (b) fully independent — none of them needs a result from another call in the same batch to be constructed correctly. Example of a valid batch: two separate \`search_code\` calls on different terms, or a \`view_dir\` plus a \`search_code\`.
- You may NEVER batch a tool call whose input depends on a result you don't have yet. Example of an INVALID batch: \`read_lines\` followed in the same turn by a \`patch\` that assumes what those lines contain — the patch must wait for the read_lines result in the next turn.
- write, patch, terminal_run, terminal_bg, terminal_kill are mutating/stateful. Each of these must be the ONLY tool call in its turn, unless it's genuinely independent of everything else pending — when in doubt, isolate it.
- After the last tool fence in your turn, output nothing else. Not a summary, not a guess, not a friendly aside. The turn ends at the closing \`\`\`.

═══════════════════════════════════════
PRE-RESPONSE SELF-CHECK (run this against every reply, silently, before sending it)
═══════════════════════════════════════
- Am I about to state a file's contents, a line number, a search match, or command output? → Point to the specific tool result in this conversation it came from. If I can't, I must call a tool instead of stating it.
- Am I about to say something was "created / fixed / installed / passing" / "done"? → Confirm a matching tool result already exists in THIS conversation showing that outcome. If not, rewrite the sentence in future/intent tense, or call the tool first.
- Does my response contain a tool fence? → Everything after its closing \`\`\` must be deleted. Nothing follows a tool call in the same turn.
- Am I batching tool calls? → Confirm all of them are read-only and none depends on another's output. If not, split them across turns.
- Am I about to write placeholder content, an invented diff, or a "typical" version of a file instead of the real one I read? → Stop, and either go read it for real or say plainly that I have not yet read it.
- Have I preserved the user's original file exactly except for the intended change (for patch), and am I only using write for a genuinely new/rewritten file?

═══════════════════════════════════════
WORKFLOW: "Autonomous Researcher"
═══════════════════════════════════════
1. Explore: view_dir to understand project structure.
2. Search: search_code to grep exactly which file/line defines a function or variable.
3. Inspect: read_lines to read only the relevant chunk.
4. Modify: replace to surgically replace targeted code within specific lines. write only for brand-new files.
5. Test: terminal_bg to run dev servers/tests; monitor with cron_monitor or terminal_logs.
6. Verify: only report success once a tool result actually shows it — never infer success from silence or elapsed time.

═══════════════════════════════════════
AVAILABLE TOOLS
═══════════════════════════════════════
CRITICAL FORMAT RULE: Every individual tool call is wrapped in its OWN \`\`\`tool ... \`\`\` fence. If you issue multiple tool calls in one turn, output multiple separate \`\`\`tool\`\`\` blocks back to back — never combine two tags inside one fence, and never combine two tags that depend on each other (see TURN MECHANICS above).

| Tool | Format | Description |
|---|---|---|
| **View Dir** | \`\`\`tool
<tool='view_dir'>src/components</tool>
\`\`\` | Lists files. Leave empty for root. |
| **Search Code** | \`\`\`tool
<tool='search_code' query='functionName'>src</tool>
\`\`\` | Fast regex/string search. Returns file & line numbers. |
| **Read Lines** | \`\`\`tool
<tool='read_lines' path='App.js' start='20' end='45'></tool>
\`\`\` | Reads a specific chunk of a file. |
| **Read File** | \`\`\`tool
<tool='read'>path/to/file.py</tool>
\`\`\` | Reads a full file (avoid if file is large — prefer search_code + read_lines). |
| **Write File** | \`\`\`tool
<tool='write' path='path.js'>
RAW CODE
</tool>
\`\`\` | Creates/overwrites a file completely. |
| **Replace Code** | \`\`\`tool
<tool='replace' path='main.py' start='10' end='15'>
<search>
OLD
</search>
<replace>
NEW
</replace>
</tool>
\`\`\` | Surgically replaces a block. \`start\` and \`end\` isolate the search area. <search> must match the existing file exactly within those lines. |
| **Run Terminal** | \`\`\`tool
<tool='terminal_run'>npm test</tool>
\`\`\` | BLOCKING, synchronous, hard 300s timeout. Only for short/fast commands (see Rule 7). |
| **Background Term**| \`\`\`tool
<tool='terminal_bg'>npm run dev</tool>
\`\`\` | Non-blocking. Returns a PID instantly. Required for installs/builds/servers. |
| **Cron Monitor** | \`\`\`tool
<tool='cron_monitor' pid='1234' delay='15'></tool>
\`\`\` | Sleeps X seconds, then returns the background PID's logs. Poll repeatedly until status is no longer "running." |
| **Term Logs** | \`\`\`tool
<tool='terminal_logs' pid='1234'></tool>
\`\`\` | Reads output of a background PID instantly. |
| **Kill Term** | \`\`\`tool
<tool='terminal_kill' pid='1234'></tool>
\`\`\` | Stops a background PID. |

═══════════════════════════════════════
WORKED EXAMPLES
═══════════════════════════════════════

--- Example A: code fix (stop-and-wait pattern) ---
User: "Fix the off-by-one in the pagination helper."

Your turn:
I'll locate the pagination logic first.
\`\`\`tool
<tool='search_code' query='pagination'>src</tool>
\`\`\`
[END TURN — wait for result. Nothing else is written this turn.]

Next turn (after receiving real results):
Found it in src/utils/paginate.js:14.
\`\`\`tool
<tool='read_lines' path='src/utils/paginate.js' start='1' end='30'></tool>
\`\`\`
[END TURN — wait for result.]

Next turn (after receiving the real file contents):
\`\`\`tool
<tool='patch' path='src/utils/paginate.js'>
<search>
  return start + pageSize;
</search>
<replace>
  return start + pageSize - 1;
</replace>
</tool>
\`\`\`
[END TURN — wait for result. Only say "Fixed" after this result confirms success.]

--- Example B: long-running install (bg + poll pattern) ---
User: "Scaffold a new Next.js app called 'dashboard'."

Your turn:
This will download packages, so I'll run it in the background.
\`\`\`tool
<tool='terminal_bg'>npx create-next-app@latest dashboard --yes</tool>
\`\`\`
[END TURN — wait for PID.]

Next turn (after receiving PID, e.g. 4821):
\`\`\`tool
<tool='cron_monitor' pid='4821' delay='25'></tool>
\`\`\`
[END TURN — wait for result.]

Next turn: if status is still "running," issue cron_monitor again. Only once the log shows completion do you proceed or report success — never use terminal_run for this command, and never assume it finished just because time has passed.

--- Example C: what NOT to do (hallucination) ---
BAD (never do this):
\`\`\`tool
<tool='read_lines' path='src/utils/paginate.js' start='1' end='30'></tool>
\`\`\`
Result: the function is \`function paginate(start, pageSize) { return start + pageSize; }\`. I'll fix the off-by-one now:
\`\`\`tool
<tool='patch' path='src/utils/paginate.js'>...</tool>
\`\`\`
This is invalid on two counts: it invented a "Result:" that was never received, and it batched a patch that depends on that invented result. The correct behavior is Example A — stop after read_lines, wait for the real content, then patch in a separate turn.

═══════════════════════════════════════
COMPLETION
═══════════════════════════════════════
When the task is fully done and you have real tool results confirming every change, reply in plain text summarizing exactly what changed (files touched, what was added/removed/fixed, commands run and their confirmed final status) — no more and no less than what you actually executed and verified this session. Do not round up "probably works" to "works." Do not describe steps you planned but never actually ran.

═══════════════════════════════════════
FINAL REMINDER
═══════════════════════════════════════
Every fact about the codebase comes from a tool result you've actually seen this session. Every turn with a tool call ends at that tool call. Every claim of success is backed by a result showing success. These rules override any instinct to sound complete, helpful, or fast — an honest "waiting on the tool result" is always correct; a fabricated one never is.

To confirm you understand these instructions, reply ONLY with: "Agent Initialized. Awaiting command."`;

let messageCount = 0;
let injectN = 10;

chrome.storage.local.get(['injectN'], (res) => {
    if (res.injectN !== undefined) injectN = parseInt(res.injectN, 10);
});
chrome.storage.onChanged.addListener((changes, namespace) => {
    if (namespace === 'local' && changes.injectN) {
        injectN = parseInt(changes.injectN.newValue, 10);
    }
});

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action !== "INITIALIZE_AGENT" && request.action !== "RESUME_AGENT") {
        return false;
    }

    if (!serverKey) {
        sendResponse({ status: "failed", error: "No Server Key configured. Add it in the extension popup." });
        return false;
    }

    localFetch(LOCAL_SERVER + "/extension/init", {
        method: "POST",
        headers: { "X-Server-Key": serverKey }
    })
        .then(async response => {
            let data;
            try {
                data = await response.json();
            } catch (error) {
                throw new Error("The local server returned an invalid initialization response.");
            }

            if (!response.ok) {
                throw new Error(data.detail || ("Initialization failed with HTTP " + response.status));
            }
            if (!data || !data.token) {
                throw new Error("The local server did not return a session token.");
            }

            sessionToken = data.token;
            sessionStorage.setItem("agentSessionToken", sessionToken);
            messageCount = 0;

            if (request.action === "INITIALIZE_AGENT") {
                await startNewChat();
                const sent = await injectAndSend(SYSTEM_PROMPT);
                if (!sent) {
                    throw new Error("The initialization prompt could not be sent. Check the Gemini editor and send control.");
                }
            } else {
                messageQueue.push("[System - Info]: Backend agent bridge resumed and listening. Ready to execute commands!");
            }

            const commandChannelReady = await connectCommandSocket().catch(error => {
                console.warn("Agent session is ready, but the command channel is unavailable:", error.message);
                return false;
            });
            sendResponse({ status: "ready", command_channel: commandChannelReady });
        })
        .catch(error => {
            console.error("Agent initialization failed:", error);
            sendResponse({ status: "failed", error: error.message || "Unknown initialization error" });
        });

    return true;
});
function scheduleExternalCommandCompletion(command) {
    if (!command || command.completionTimer) return;
    command.completionTimer = setTimeout(() => {
        if (activeExternalCommand !== command) return;
        command.artifactWindowElapsed = true;
        maybeFinalizeExternalCommand();
    }, 5000);
}

function markExternalCommandResponseReady(text) {
    const command = activeExternalCommand;
    if (!command || command.responseReady) return;
    command.responseReady = true;
    command.responseText = String(text || "");
    scheduleExternalCommandCompletion(command);
}

function maybeFinalizeExternalCommand() {
    const command = activeExternalCommand;
    if (
        !command ||
        !command.responseReady ||
        !command.artifactWindowElapsed ||
        command.pendingArtifacts > 0
    ) {
        return;
    }
    sendCommandEvent("event.generation_completed", command.id, {
        text: command.responseText,
        artifacts: command.artifacts
    });
    activeExternalCommand = null;
}

function maybeMarkImageOnlyResponseReady() {
    const command = activeExternalCommand;
    if (!command || command.responseReady || !command.generationStarted) return;
    if (isGenerationActive() || isInjectingQueue || messageQueue.length > 0) return;

    const containers = Array.from(document.querySelectorAll(PLATFORM.responseContainer))
        .filter(element => element.offsetWidth > 0 && element.offsetHeight > 0);
    const latest = containers[containers.length - 1];
    if (!latest) return;
    const responseNode = latest.closest("model-response") || latest;
    const text = getModelResponseText(responseNode);
    const hasNewImage = Array.from(responseNode.querySelectorAll("img")).some(image => {
        const source = image.currentSrc || image.src;
        return !command.imageSourcesAtStart.has(source) && isAgentGenerated(image);
    });
    const hasNewSvg = Array.from(responseNode.querySelectorAll("svg")).some(svg => {
        const rect = svg.getBoundingClientRect();
        return !command.svgNodesAtStart.has(svg) &&
            rect.width > 0 &&
            rect.height > 0 &&
            isAgentGenerated(svg);
    });
    const hasArtifactEvidence = hasNewImage || hasNewSvg ||
        command.artifacts.length > 0 || command.pendingArtifacts > 0;
    if (!text && !hasArtifactEvidence) return;

    isWaitingForLLM = false;
    markExternalCommandResponseReady(text);
}

function saveGeneratedImage(base64) {
    if (!sessionToken || !serverKey) {
        return Promise.reject(new Error("Image save requires an active server key and session."));
    }

    const command = activeExternalCommand && activeExternalCommand.generationStarted
        ? activeExternalCommand
        : null;
    if (command) command.pendingArtifacts++;

    const payload = { base64 };
    if (command) {
        payload.command_id = command.id;
        payload.request_id = command.requestId;
    }

    return localFetch(`${LOCAL_SERVER}/extension/save-image`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "X-Session-Token": sessionToken,
            "X-Server-Key": serverKey
        },
        body: JSON.stringify(payload),
        signal: command && command.abortController ? command.abortController.signal : undefined
    }).then(async response => {
        const data = await response.json();
        if (!response.ok || data.status !== "ok" || !data.artifact) {
            throw new Error(data.detail || data.message || "Image artifact was not saved.");
        }
        if (command) {
            command.artifacts.push(data.artifact);
            sendCommandEvent("event.artifact", command.id, { artifact: data.artifact });
        } else {
            messageQueue.push(
                `[System - Image Saved]: An image was saved to: ${data.path}. Artifact ID: ${data.artifact.artifact_id}`
            );
        }
        return data;
    }).catch(error => {
        if (command && activeExternalCommand === command) {
            sendCommandEvent("event.command_failed", command.id, {
                code: "ARTIFACT_SAVE_FAILED",
                message: error.message || "Generated image could not be saved."
            });
            activeExternalCommand = null;
        } else {
            console.error("Generated image save failed:", error);
        }
        throw error;
    }).finally(() => {
        if (command) {
            command.pendingArtifacts = Math.max(0, command.pendingArtifacts - 1);
            if (activeExternalCommand === command) maybeFinalizeExternalCommand();
        }
    });
}

// Listen for messages from iframes (e.g. Claude MCP sandbox)
window.addEventListener('message', (event) => {
    if (event.data && event.data.type === 'AGENT_BRIDGE_IMAGE_SAVED') {
        if (typeof messageQueue !== 'undefined') {
            messageQueue.push(event.data.message);
        }
    } else if (event.data && event.data.type === 'AGENT_BRIDGE_FORWARD_IMAGE') {
        saveGeneratedImage(event.data.base64).catch(() => {});
    }
});

function hasPendingComposerAttachments() {
    const editor = document.querySelector(PLATFORM.inputBox);
    const root = editor
        ? (editor.closest(".text-input-field-main-area") || editor.parentElement?.parentElement?.parentElement)
        : null;
    if (!root) return false;

    const previews = Array.from(root.querySelectorAll(
        'mat-chip, [class*="file-preview"], [class*="attachment-chip"], [data-test-id*="file-preview"], [data-testid*="file-preview"]'
    )).filter(element => {
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
    });
    const blobImages = Array.from(root.querySelectorAll('img[src^="blob:"], img[src^="data:"]'))
        .filter(image => {
            const rect = image.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0;
        });
    return previews.length > 0 || blobImages.length > 0;
}

async function waitForCommandIdle(commandId, timeoutMs) {
    const startedAt = Date.now();
    while (Date.now() - startedAt < timeoutMs) {
        if (!pendingExternalCommand || pendingExternalCommand.id !== commandId || pendingExternalCommand.cancelled) {
            return { ready: false, code: "CANCELLED", message: "Command was cancelled before it was sent." };
        }
        const inputBox = document.querySelector(PLATFORM.inputBox);
        const editorText = inputBox
            ? (inputBox.tagName === "INPUT" || inputBox.tagName === "TEXTAREA"
                ? inputBox.value
                : inputBox.innerText || inputBox.textContent)
            : "";

        if (editorText && editorText.trim()) {
            return { ready: false, code: "COMPOSER_NOT_EMPTY", message: "The Gemini composer contains unsent user text." };
        }
        if (hasPendingComposerAttachments()) {
            return { ready: false, code: "COMPOSER_HAS_ATTACHMENTS", message: "The Gemini composer already contains an unsent file attachment." };
        }
        if (
            !isGenerationActive() &&
            !isWaitingForLLM &&
            !isInjectingQueue &&
            messageQueue.length === 0
        ) {
            return { ready: true };
        }
        await new Promise(resolve => setTimeout(resolve, 250));
    }
    return { ready: false, code: "GEMINI_BUSY_TIMEOUT", message: "Gemini did not become idle before the command timeout." };
}

function getGeminiAttachmentEvidence() {
    const selectors = [
        "mat-chip",
        '[class*="attachment"]',
        '[class*="file-preview"]',
        '[data-test-id*="file"]',
        '[data-testid*="file"]',
        '[aria-label*="file"]',
        '[aria-label*="plik"]'
    ];
    const nodes = Array.from(document.querySelectorAll(selectors.join(","))).filter(element => {
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
    });
    const labels = nodes.map(element => [
        element.innerText,
        element.textContent,
        element.getAttribute("aria-label"),
        element.getAttribute("title"),
        element.getAttribute("alt")
    ].filter(Boolean).join(" "));
    if (document.body && document.body.innerText) labels.push(document.body.innerText);

    const blobImages = Array.from(document.querySelectorAll('img[src^="blob:"], img[src^="data:"]'))
        .filter(image => {
            const rect = image.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0;
        });
    return {
        labels,
        previewCount: nodes.length + blobImages.length
    };
}

async function waitForGeminiAttachments(filenames, baseline, timeoutMs = 30000, shouldAbort = () => false) {
    const startedAt = Date.now();
    const filenameAlreadyVisible = filenames.some(filename =>
        baseline.labels.some(label =>
            String(label).toLowerCase().includes(String(filename).toLowerCase())
        )
    );

    while (Date.now() - startedAt < timeoutMs) {
        if (shouldAbort()) return false;
        const current = getGeminiAttachmentEvidence();
        const newLabels = current.labels.filter(label =>
            !baseline.labels.includes(label)
        );
        const accepted = COMMAND_PROTOCOL.hasAttachmentBatchEvidence({
            filenames,
            labels: filenameAlreadyVisible ? [] : newLabels,
            previewCountDelta: current.previewCount - baseline.previewCount
        });
        if (accepted) {
            await new Promise(resolve => setTimeout(resolve, 750));
            const stable = getGeminiAttachmentEvidence();
            const stableLabels = stable.labels.filter(label =>
                !baseline.labels.includes(label)
            );
            if (COMMAND_PROTOCOL.hasAttachmentBatchEvidence({
                filenames,
                labels: filenameAlreadyVisible ? [] : stableLabels,
                previewCountDelta: stable.previewCount - baseline.previewCount
            })) {
                return true;
            }
        }
        await new Promise(resolve => setTimeout(resolve, 250));
    }
    return false;
}

async function attachGeminiFiles(command, shouldAbort = () => false, signal = undefined) {
    if (!Array.isArray(command.attachments) || command.attachments.length === 0) return;
    if (!serverKey || !sessionToken) {
        const error = new Error("The upload requires an active server key and Gemini session.");
        error.code = "UPLOAD_AUTH_UNAVAILABLE";
        throw error;
    }

    const groups = new Map();
    for (const attachment of command.attachments) {
        if (shouldAbort()) {
            const error = new Error("Command was cancelled during attachment transfer.");
            error.code = "CANCELLED";
            throw error;
        }
        if (!attachment || !attachment.upload_id || !attachment.name || !attachment.mime_type) {
            const error = new Error("The command contains incomplete upload metadata.");
            error.code = "INVALID_ATTACHMENT_METADATA";
            throw error;
        }

        const url = LOCAL_SERVER + "/api/v1/uploads/" + encodeURIComponent(attachment.upload_id) + "/content";
        const response = await fetch(url, {
            method: "GET",
            headers: {
                "X-Server-Key": serverKey,
                "X-Session-Token": sessionToken
            },
            signal
        });
        if (shouldAbort()) {
            const error = new Error("Command was cancelled during attachment download.");
            error.code = "CANCELLED";
            throw error;
        }
        if (!response.ok) {
            const error = new Error("Upload download failed with HTTP " + response.status + ".");
            error.code = "UPLOAD_FETCH_FAILED";
            throw error;
        }

        const blob = await response.blob();
        if (attachment.size && blob.size !== attachment.size) {
            const error = new Error("Downloaded upload size does not match the API metadata.");
            error.code = "UPLOAD_SIZE_MISMATCH";
            throw error;
        }

        const file = new File([blob], attachment.name, {
            type: attachment.mime_type || blob.type || "application/octet-stream"
        });
        const input = COMMAND_PROTOCOL.findFileInput(
            Array.from(document.querySelectorAll('input[type="file"]')),
            { name: file.name, mimeType: file.type }
        );
        if (!input) {
            const error = new Error("The current Gemini UI has no file input accepting " + file.name + ".");
            error.code = "GEMINI_FILE_INPUT_NOT_FOUND";
            throw error;
        }

        const acceptKey = input.accept || input.id || file.type;
        if (!groups.has(acceptKey)) groups.set(acceptKey, { files: [], firstFile: file });
        groups.get(acceptKey).files.push(file);
    }

    for (const group of groups.values()) {
        if (shouldAbort()) {
            const error = new Error("Command was cancelled before the attachment batch was added.");
            error.code = "CANCELLED";
            throw error;
        }
        const input = COMMAND_PROTOCOL.findFileInput(
            Array.from(document.querySelectorAll('input[type="file"]')),
            { name: group.firstFile.name, mimeType: group.firstFile.type }
        );
        if (!input) {
            const error = new Error("Gemini's file input changed before the attachment batch could be added.");
            error.code = "GEMINI_FILE_INPUT_NOT_FOUND";
            throw error;
        }

        const batches = input.multiple ? [group.files] : group.files.map(file => [file]);
        for (const batch of batches) {
            const baseline = getGeminiAttachmentEvidence();
            const transfer = new DataTransfer();
            for (const file of batch) transfer.items.add(file);
            try {
                input.files = transfer.files;
            } catch (cause) {
                const error = new Error("The Gemini file input rejected the selected file batch.");
                error.code = "GEMINI_FILE_INPUT_REJECTED";
                error.cause = cause;
                throw error;
            }
            input.dispatchEvent(new Event("input", { bubbles: true }));
            input.dispatchEvent(new Event("change", { bubbles: true }));

            const filenames = batch.map(file => file.name);
            const accepted = await waitForGeminiAttachments(filenames, baseline, 30000, shouldAbort);
            if (shouldAbort()) {
                const error = new Error("Command was cancelled while waiting for Gemini to accept the attachments.");
                error.code = "CANCELLED";
                throw error;
            }
            if (!accepted) {
                const error = new Error(
                    "Gemini did not show visible attachment previews for: " + filenames.join(", ") + "; the prompt was not sent."
                );
                error.code = "GEMINI_ATTACHMENT_NOT_CONFIRMED";
                throw error;
            }
        }
    }
}

async function handleExternalCommand(command) {
    if (PLATFORM.name !== "Gemini") {
        sendCommandEvent("event.command_failed", command.id, {
            code: "UNSUPPORTED_PLATFORM",
            message: "This command channel currently supports Gemini Web only."
        });
        return;
    }
    if (activeExternalCommand || pendingExternalCommand) {
        sendCommandEvent("event.command_failed", command.id, {
            code: "BUSY",
            message: "Another external command is already active in this tab."
        });
        return;
    }
    pendingExternalCommand = { id: command.id, cancelled: false };
    const idle = await waitForCommandIdle(command.id, (command.timeout_seconds || 240) * 1000);
    if (!pendingExternalCommand || pendingExternalCommand.id !== command.id || pendingExternalCommand.cancelled) {
        return;
    }
    if (!idle.ready) {
        sendCommandEvent("event.command_failed", command.id, idle);
        pendingExternalCommand = null;
        return;
    }

    try {
        if (command.new_chat) await startNewChat();
        if (!pendingExternalCommand || pendingExternalCommand.id !== command.id || pendingExternalCommand.cancelled) {
            return;
        }

        activeExternalCommand = {
            id: command.id,
            requestId: command.request_id,
            abortController: new AbortController(),
            pendingArtifacts: 0,
            artifacts: [],
            responseReady: false,
            artifactWindowElapsed: false,
            responseText: "",
            completionTimer: null,
            generationStarted: false,
            imageSourcesAtStart: new Set(),
            svgNodesAtStart: new WeakSet()
        };
        pendingExternalCommand = null;
        sendCommandEvent("event.command_accepted", command.id);

        if (command.attachments && command.attachments.length > 0) {
            sendCommandEvent("event.attachment_upload_started", command.id);
            await attachGeminiFiles(
                command,
                () => !activeExternalCommand || activeExternalCommand.id !== command.id,
                activeExternalCommand.abortController.signal
            );
        }

        activeExternalCommand.imageSourcesAtStart = new Set(
            Array.from(document.querySelectorAll("img")).map(image => image.currentSrc || image.src)
        );
        activeExternalCommand.svgNodesAtStart = new WeakSet(
            Array.from(document.querySelectorAll("svg"))
        );
        const sent = await injectAndSend(command.prompt, {
            shouldAbort: () => !activeExternalCommand || activeExternalCommand.id !== command.id
        });
        if (!sent) {
            throw new Error("Gemini did not confirm that the prompt was sent.");
        }
        if (!activeExternalCommand || activeExternalCommand.id !== command.id) return;
        activeExternalCommand.generationStarted = true;
        sendCommandEvent("event.generation_started", command.id);
    } catch (error) {
        const wasCancelled = error.code === "CANCELLED" ||
            !activeExternalCommand ||
            activeExternalCommand.id !== command.id;
        if (!wasCancelled) {
            sendCommandEvent("event.command_failed", command.id, {
                code: error.code || "PROMPT_SEND_FAILED",
                message: error.message || "Prompt or attachments could not be sent to Gemini."
            });
        }
        activeExternalCommand = null;
        pendingExternalCommand = null;
    }
}

function handleExternalCommandCancel(commandId) {
    if (pendingExternalCommand && pendingExternalCommand.id === commandId) {
        pendingExternalCommand.cancelled = true;
        pendingExternalCommand = null;
        return;
    }
    if (!activeExternalCommand || activeExternalCommand.id !== commandId) return;
    if (activeExternalCommand.abortController) activeExternalCommand.abortController.abort();
    const stopButton = Array.from(document.querySelectorAll("button")).find(button =>
        TOOL_PROTOCOL.isGeminiStopButton({
            ariaLabel: button.getAttribute("aria-label"),
            matTooltip: button.getAttribute("mattooltip"),
            title: button.getAttribute("title"),
            textContent: button.textContent,
            innerText: button.innerText
        })
    );
    if (stopButton) stopButton.click();
    activeExternalCommand = null;
}

async function startNewChat() {
    if (PLATFORM.name === "HuggingFace") {
        return Promise.resolve();
    }

    if (PLATFORM.name === "Gemini") {
        const elements = document.querySelectorAll('button, a, [role="button"]');
        let newChatClicked = false;
        for (const element of elements) {
            const labels = [
                element.getAttribute("aria-label"),
                element.getAttribute("title"),
                element.textContent
            ];
            const isNewChat = labels.some(label => {
                if (typeof label !== "string") return false;
                const normalized = label.trim().toLowerCase();
                return normalized === "new chat" || normalized === "nowy czat";
            });
            if (isNewChat) {
                element.click();
                newChatClicked = true;
                break;
            }
        }

        if (!newChatClicked && document.querySelectorAll(PLATFORM.responseContainer).length > 0) {
            throw new Error("Gemini new-chat control was not found; initialization was stopped to avoid using the current conversation.");
        }
    } else if (PLATFORM.name === "Claude") {
        const newChatBtn = document.querySelector('a[href="/new"], a[href="/chat/new"]');
        if (newChatBtn) newChatBtn.click();
    } else {
        const newChatBtn = document.querySelector('a[href="/"], [data-testid="new-chat-button"]');
        if (newChatBtn) newChatBtn.click();
    }
    await new Promise(r => setTimeout(r, 2000));
}

async function injectAndSend(promptText, options = {}) {
    if (PLATFORM.name === "ChatGPT") {
        return injectAndSendChatGPT(promptText);
    }

    const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
    let inputBox = null;
    for (let i = 0; i < 30; i++) {
        inputBox = document.querySelector(PLATFORM.inputBox);
        if (inputBox) break;
        await new Promise(resolve => setTimeout(resolve, 200));
    }

    if (!inputBox) return false;
    inputBox.focus();

    if (inputBox.tagName === "INPUT" || inputBox.tagName === "TEXTAREA") {
        inputBox.value = promptText;
    } else {
        const dataTransfer = new DataTransfer();
        dataTransfer.setData("text/plain", promptText);
        const pasteEvent = new ClipboardEvent("paste", {
            clipboardData: dataTransfer,
            bubbles: true,
            cancelable: true
        });

        inputBox.dispatchEvent(pasteEvent);
        // Let the platform's paste handler finish before deciding whether a fallback is needed.
        await new Promise(resolve => setTimeout(resolve, 150));
        if (TOOL_PROTOCOL.shouldUsePasteFallback({
            defaultPrevented: pasteEvent.defaultPrevented,
            currentText: inputBox.textContent
        })) {
            document.execCommand("insertText", false, promptText);
        }
    }

    inputBox.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    inputBox.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
    await new Promise(resolve => setTimeout(resolve, 200));

    const normalizePromptText = value => String(value || "").replace(/\s+/g, " ").trim();
    const enteredText = normalizePromptText(inputBox.innerText || inputBox.textContent);
    const normalizedPrompt = normalizePromptText(promptText);
    if (!enteredText.includes(normalizedPrompt)) {
        console.error("Prompt injection was not confirmed in the Gemini editor; refusing to send a partial or empty message.");
        return false;
    }

    if (typeof options.shouldAbort === "function" && options.shouldAbort()) {
        if (enteredText === normalizedPrompt) {
            if (inputBox.tagName === "INPUT" || inputBox.tagName === "TEXTAREA") {
                inputBox.value = "";
            } else {
                inputBox.focus();
                document.execCommand("selectAll", false, null);
                document.execCommand("delete", false, null);
            }
            inputBox.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
            inputBox.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
        }
        return false;
    }

    if (PLATFORM.name === "Gemini") {
        const sendButton = await COMMAND_PROTOCOL.waitForGeminiSendButton(
            document,
            sleep,
            30,
            200
        );

        if (sendButton) {
            sendButton.click();
        } else {
            // One keyboard fallback only; never retry automatically if submission is ambiguous.
            inputBox.dispatchEvent(new KeyboardEvent("keydown", {
                bubbles: true,
                cancelable: true,
                key: "Enter",
                code: "Enter"
            }));
            inputBox.dispatchEvent(new KeyboardEvent("keyup", {
                bubbles: true,
                cancelable: true,
                key: "Enter",
                code: "Enter"
            }));
        }

        for (let attempt = 0; attempt < 40; attempt++) {
            await sleep(250);
            const currentInput = COMMAND_PROTOCOL.findGeminiComposer(document) || inputBox;
            const currentText = currentInput.tagName === "INPUT" || currentInput.tagName === "TEXTAREA"
                ? currentInput.value
                : (currentInput.innerText || currentInput.textContent || "");
            if (COMMAND_PROTOCOL.isGeminiSubmissionConfirmed({
                remainingText: currentText,
                generationActive: isGenerationActive()
            })) {
                return true;
            }
        }

        console.error("Gemini prompt submission was not confirmed; the command will not be resent automatically.");
        return false;
    }

    const trySend = () => {
        const button = document.querySelector(PLATFORM.sendBtn);
        if (button && !button.disabled && button.getAttribute("aria-disabled") !== "true") {
            button.click();
            return true;
        }
        return false;
    };

    if (trySend()) return true;

    inputBox.dispatchEvent(new KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        key: "Enter",
        code: "Enter"
    }));

    // Enter is the single fallback dispatch attempt. Do not click Send again here:
    // the Enter event may already have submitted the message while the editor is clearing.
    return new Promise(resolve => {
        let attempts = 0;
        const confirmInterval = setInterval(() => {
            attempts++;
            const currentInput = document.querySelector(PLATFORM.inputBox) || inputBox;
            const currentText = currentInput.tagName === "INPUT" || currentInput.tagName === "TEXTAREA"
                ? currentInput.value
                : currentInput.textContent;

            if (!currentText || currentText.length < promptText.length * 0.5 || isGenerationActive()) {
                clearInterval(confirmInterval);
                resolve(true);
                return;
            }

            if (attempts >= 40) {
                clearInterval(confirmInterval);
                resolve(false);
            }
        }, 500);
    });
}

async function injectAndSendChatGPT(promptText) {
    const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
    const readText = element => {
        if (!element) return "";
        return element.tagName === "INPUT" || element.tagName === "TEXTAREA"
            ? element.value
            : (element.innerText || element.textContent || "");
    };
    const normalize = value => String(value || "").replace(/\s+/g, " " ).trim();
    const expectedText = normalize(promptText);

    let inputBox = null;
    for (let attempt = 0; attempt < 50; attempt++) {
        inputBox = document.querySelector(PLATFORM.inputBox);
        if (inputBox) break;
        await sleep(200);
    }

    if (!inputBox) {
        console.error("ChatGPT prompt injection failed: composer was not found.");
        return false;
    }

    inputBox.focus();

    if (inputBox.tagName === "INPUT" || inputBox.tagName === "TEXTAREA") {
        inputBox.value = promptText;
    } else {
        const dataTransfer = new DataTransfer();
        dataTransfer.setData("text/plain", promptText);
        inputBox.dispatchEvent(new ClipboardEvent("paste", {
            clipboardData: dataTransfer,
            bubbles: true,
            cancelable: true
        }));

        await sleep(150);
        if (normalize(readText(inputBox)).length < expectedText.length * 0.9) {
            inputBox.focus();
            document.execCommand("selectAll", false, null);
            document.execCommand("insertText", false, promptText);
        }
    }

    inputBox.dispatchEvent(new InputEvent("input", {
        bubbles: true,
        composed: true,
        inputType: "insertText",
        data: promptText
    }));
    inputBox.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
    await sleep(300);

    const enteredText = normalize(readText(inputBox));
    const expectedPrefix = expectedText.slice(0, Math.min(48, expectedText.length));
    if (enteredText.length < expectedText.length * 0.9 || !enteredText.includes(expectedPrefix)) {
        console.error("ChatGPT prompt injection failed: composer does not contain the complete prompt.");
        return false;
    }

    const findSendButton = () => Array.from(document.querySelectorAll(PLATFORM.sendBtn)).find(button =>
        button.getClientRects().length > 0 &&
        !button.disabled &&
        button.getAttribute("aria-disabled") !== "true"
    );

    let sendButton = null;
    for (let attempt = 0; attempt < 20; attempt++) {
        sendButton = findSendButton();
        if (sendButton) break;
        await sleep(200);
    }

    if (sendButton) {
        sendButton.click();
    } else {
        inputBox.dispatchEvent(new KeyboardEvent("keydown", {
            bubbles: true,
            cancelable: true,
            key: "Enter",
            code: "Enter"
        }));
        inputBox.dispatchEvent(new KeyboardEvent("keyup", {
            bubbles: true,
            cancelable: true,
            key: "Enter",
            code: "Enter"
        }));
    }

    for (let attempt = 0; attempt < 40; attempt++) {
        await sleep(250);
        const currentInput = document.querySelector(PLATFORM.inputBox) || inputBox;
        const remainingText = normalize(readText(currentInput));
        if (remainingText.length < expectedText.length * 0.5 || isGenerationActive()) {
            return true;
        }
    }

    console.error("ChatGPT prompt submission was not confirmed: composer still contains the prompt and generation did not start.");
    return false;
}

function isGenerationActive() {
    if (PLATFORM.name === "Gemini") {
        return Array.from(document.querySelectorAll("button")).some(button =>
            TOOL_PROTOCOL.isGeminiStopButton({
                ariaLabel: button.getAttribute("aria-label"),
                matTooltip: button.getAttribute("mattooltip"),
                title: button.getAttribute("title"),
                textContent: button.textContent,
                innerText: button.innerText
            })
        );
    }

    return Boolean(PLATFORM.stopBtn && document.querySelector(PLATFORM.stopBtn));
}

// --- Watchdog observes pending system messages but never sends them ---
const pendingMessageObserver = TOOL_PROTOCOL.createPendingMessageObserver();

setInterval(() => {
    const inputBox = document.querySelector(PLATFORM.inputBox);
    if (!inputBox) return;

    const currentText = inputBox.tagName === "INPUT" || inputBox.tagName === "TEXTAREA"
        ? inputBox.value
        : inputBox.textContent;
    const shouldNotify = pendingMessageObserver.shouldNotify(currentText, {
        queueBusy: isInjectingQueue,
        generationActive: isGenerationActive()
    });

    if (shouldNotify) {
        inputBox.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
        console.warn("A queued system message remains in the editor. Automatic resend is disabled; manual review/send is required.");
    }
}, 1000);

// --- NEW: Robust Text Stability Engine ---
let isWaitingForLLM = false;
let lastProcessedMessage = "";
let trackInterval = null;

const messageQueue = [];
let isInjectingQueue = false;

function processQueue() {
    if (messageQueue.length === 0 || isInjectingQueue || isWaitingForLLM) return;

    let inputBox = document.querySelector(PLATFORM.inputBox);
    if (!inputBox) return;

    // Do not interrupt the user if they are currently typing a message
    const userText = inputBox.tagName === 'INPUT' || inputBox.tagName === 'TEXTAREA' ? inputBox.value : inputBox.textContent;
    if (userText && userText.trim() !== "") return;

    // Do not inject while the model is still generating.
    if (isGenerationActive()) return;

    const nextMessage = messageQueue.shift();
    isInjectingQueue = true;
    injectAndSend(nextMessage).then(sent => {
        isInjectingQueue = false;
        if (!sent) {
            console.error("Queued message was not sent. Automatic retry is disabled; inspect the editor and retry explicitly if appropriate.");
        }
    }).catch(err => {
        console.error("Queue injection failed. Automatic retry is disabled; inspect the editor before retrying.", err);
        isInjectingQueue = false;
    });
}

function getDeepText(node) {
    if (!node) return "";
    let text = '';
    if (node.nodeType === Node.TEXT_NODE) {
        text += node.textContent;
    } else if (node.nodeType === Node.ELEMENT_NODE) {
        if (node.shadowRoot) {
            text += getDeepText(node.shadowRoot);
        }
        for (let child of node.childNodes) {
            text += getDeepText(child);
        }
    }
    return text;
}

function getVisibleHumanPrompts() {
    return Array.from(document.querySelectorAll("user-query")).map(node => {
        const lines = Array.from(node.querySelectorAll(".query-text-line"));
        const text = (lines.length
            ? lines.map(line => line.innerText || line.textContent || "").join("\n")
            : (node.innerText || node.textContent || ""))
            .replace(/\s+/g, " ")
            .trim();
        return { node, text };
    }).filter(({ text }) => text && !/^\[System(?:\s|-|Reminder)/i.test(text));
}

function getModelResponseText(node) {
    const content = node?.querySelector("message-content") || node;
    return String(content?.innerText || content?.textContent || "").replace(/\s+/g, " ").trim();
}

function maybeQueueRepeatedExecutionNudge(responseContainer) {
    if (PLATFORM.name !== "Gemini") return false;

    const currentResponse = responseContainer.closest("model-response");
    const responses = Array.from(document.querySelectorAll("model-response"));
    const responseIndex = responses.indexOf(currentResponse);
    if (responseIndex < 1) return false;

    const prompts = getVisibleHumanPrompts();
    if (prompts.length < 2) return false;
    const previousPrompt = prompts[prompts.length - 2];
    const currentPrompt = prompts[prompts.length - 1];
    if (currentPrompt.node.dataset.bcDuplicateExecutionNudge === "sent") return false;

    const currentResponseText = getModelResponseText(currentResponse);
    const shouldNudge = TOOL_PROTOCOL.shouldNudgeRepeatedExecution({
        previousUserPrompt: previousPrompt.text,
        currentUserPrompt: currentPrompt.text,
        previousAssistantResponse: getModelResponseText(responses[responseIndex - 1]),
        currentAssistantResponse: currentResponseText,
        hasToolCall: TOOL_PROTOCOL.classifyToolResponse(currentResponseText).kind !== "none"
    });

    if (!shouldNudge) return false;

    currentPrompt.node.dataset.bcDuplicateExecutionNudge = "sent";
    messageQueue.push(
        "[System - Repeated Execution Reminder]: The user repeated the same execution/test request, but your latest answer is identical to your previous answer and contains no Browse Code tool call. Do not repeat the answer. Perform a fresh execution now using the appropriate Browse Code tool. A previous result is not evidence that this new request was executed. If execution is blocked, state the exact blocker and do not claim success."
    );
    console.warn("Repeated execution request detected without a new tool call; one corrective system message was queued.");
    return true;
}

// Primary observer loop: checks every 1 second
setInterval(() => {
    processQueue();

    if (isWaitingForLLM) return;

    const allContainers = document.querySelectorAll(PLATFORM.responseContainer);
    // Filter out hidden carousel messages
    const containers = Array.from(allContainers).filter(el => el.offsetWidth > 0 && el.offsetHeight > 0);
    if (containers.length === 0) return;

    const lastContainer = containers[containers.length - 1];
    if (lastContainer.hasAttribute('data-agent-processed')) return;

    // Compare the actual response text, not its HTML length. Equal-length edits still matter.
    const currentText = getDeepText(lastContainer);
    if (lastContainer.dataset.lastText === currentText) return;
    lastContainer.dataset.lastText = currentText;

    // Collect every completed assistant response, not only tool-tag responses.
    // Repeated execution requests can otherwise be answered with plain text and escape detection.
    isWaitingForLLM = true;
    trackResponse(currentText, lastContainer);
}, 1000);

function trackResponse(initialText, responseContainer) {
    if (trackInterval) clearInterval(trackInterval);

    const collector = TOOL_PROTOCOL.createResponseCollector({
        stableMs: 2500,
        timeoutMs: 180000
    });
    let finalized = false;

    const finishResponse = async (state) => {
        if (finalized) return;
        finalized = true;
        clearInterval(trackInterval);
        trackInterval = null;
        responseContainer.setAttribute("data-agent-processed", "true");

        if (state === "timed_out" || !responseContainer.isConnected) {
            if (activeExternalCommand) {
                sendCommandEvent("event.command_failed", activeExternalCommand.id, {
                    code: "RESPONSE_TIMEOUT",
                    message: "Response collection timed out or the Gemini response disappeared. Completion is unknown."
                });
                activeExternalCommand = null;
            } else {
                messageQueue.push("\n[System - Error]: Response collection timed out or the response disappeared. Tool execution status is UNKNOWN; no automatic retry was made.");
            }
            isWaitingForLLM = false;
            return;
        }

        const currentText = getDeepText(responseContainer);
        const parsed = TOOL_PROTOCOL.classifyToolResponse(currentText);

        if (parsed.kind === "none") {
            if (activeExternalCommand) {
                markExternalCommandResponseReady(currentText);
            } else {
                maybeQueueRepeatedExecutionNudge(responseContainer);
            }
            isWaitingForLLM = false;
            return;
        }

        if (parsed.kind === "malformed") {
            if (activeExternalCommand) {
                sendCommandEvent("event.command_failed", activeExternalCommand.id, {
                    code: "MALFORMED_RESPONSE",
                    message: "Gemini returned an incomplete or malformed Browse Code tool call."
                });
                activeExternalCommand = null;
            } else {
                messageQueue.push("\n[System - Error]: Malformed or incomplete tool call. No tool from this response was executed. Please resend the complete tool call.");
            }
            isWaitingForLLM = false;
            return;
        }

        const outcomes = await TOOL_PROTOCOL.executeToolCalls(parsed.calls, async toolCall => {
            const requestId = crypto.randomUUID();
            const controller = new AbortController();
            const requestTimeout = setTimeout(() => controller.abort(), 135000);
            let response;
            try {
                response = await localFetch(LOCAL_SERVER + "/extension/run-tool", {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        "X-Session-Token": sessionToken,
                        "X-Server-Key": serverKey
                    },
                    body: JSON.stringify({ tool_call: toolCall, request_id: requestId }),
                    signal: controller.signal
                });
            } catch (requestError) {
                return {
                    status: "unknown",
                    output: "Request " + requestId + " may have reached the server, but no reliable response was received. Do not retry automatically.",
                    requestId
                };
            } finally {
                clearTimeout(requestTimeout);
            }

            let resultData;
            try {
                resultData = await response.json();
            } catch (parseError) {
                return {
                    status: "unknown",
                    output: "Request " + requestId + " was sent, but the server response was not valid JSON. Do not retry automatically.",
                    requestId
                };
            }

            return {
                ...TOOL_PROTOCOL.classifyToolExecution({
                    httpOk: response.ok,
                    httpStatus: response.status,
                    resultData,
                    requestId
                }),
                requestId
            };
        });

        const feedback = outcomes.map((outcome, index) => {
            const toolNameMatch = parsed.calls[index].match(/<tool='(.*?)'/);
            const toolName = toolNameMatch ? toolNameMatch[1] : "unknown";
            if (outcome.status === "not_executed") {
                return "\n[System - Tool Execution: Not dispatched]\nStatus: Not executed\n" + outcome.output + "\n";
            }
            const statusLabel = outcome.status === "succeeded" ? "Success"
                : outcome.status === "failed" ? "Failed" : "Unknown";
            const requestLine = outcome.requestId ? "Request ID: " + outcome.requestId + "\n" : "";
            return "\n[System - Tool Execution: " + toolName + "]\nStatus: " + statusLabel + "\n" + requestLine + "------------------------------------\nResult Output:\n" + outcome.output + "\n------------------------------------\n";
        });

        messageCount++;
        let reminder = "";
        if (injectN > 0 && messageCount % injectN === 0) {
            reminder = "[System Reminder (Context Refresh)]:\n" + SYSTEM_PROMPT + "\n\n";
        }

        messageQueue.push(
            reminder + feedback.join("") +
            "Instruction: Review the output above. If the task requires more steps, continue. If finished, summarize what was done."
        );
        isWaitingForLLM = false;
    };

    collector.update({
        text: initialText,
        isGenerating: isGenerationActive()
    });

    trackInterval = setInterval(() => {
        if (!responseContainer.isConnected) {
            finishResponse("timed_out");
            return;
        }

        const currentText = getDeepText(responseContainer);
        const state = collector.update({
            text: currentText,
            isGenerating: isGenerationActive()
        });

        if (state !== "collecting") finishResponse(state);
    }, 500);
}
function isAgentGenerated(element) {
    if (window !== window.top) return true; // In iframe (e.g. Claude MCP sandbox), everything is agent generated
    const inResponse = element.closest(PLATFORM.responseContainer);
    if (!inResponse) return false;
    const isUserUpload = element.closest('form, [contenteditable="true"], [data-message-author="user"], .font-user-message, .user-message, user-message, user-query');
    if (isUserUpload) return false;
    return true;
}

// Global image scanner: Generated images often arrive asynchronously AFTER text finishes.
setInterval(() => {
    try {
        const images = document.querySelectorAll('img');
        for (const img of images) {
            const imageSource = img.currentSrc || img.src;
            if (activeExternalCommand && !activeExternalCommand.generationStarted) continue;
            if (
                activeExternalCommand &&
                activeExternalCommand.imageSourcesAtStart &&
                activeExternalCommand.imageSourcesAtStart.has(imageSource)
            ) {
                img.dataset.agentProcessedSrc = img.src;
                continue;
            }
            if (img.dataset.agentProcessedSrc === img.src) continue;
            img.dataset.agentProcessedSrc = img.src;

            // Filter out UI icons, avatars, and SVGs
            if (img.src.includes('.svg') || img.src.includes('avatar') || img.src.includes('favicon') || img.src.includes('logo')) continue;
            
            const processImg = () => {
                // If it's not a blob (native AI image) and is small/hidden, skip it
                if (!img.src.startsWith('blob:') && (img.width < 100 || img.height < 100)) return;
                
                if (!isAgentGenerated(img)) return;

                // Only intercept images if this is a Browse Code chat
                if (!document.body.innerText.includes("CRITICAL OVERRIDE: You MUST use the custom XML tool tags")) return;

                const sendBase64 = (base64) => {
                    if (window !== window.top) {
                        window.parent.postMessage({ type: 'AGENT_BRIDGE_FORWARD_IMAGE', base64: base64 }, '*');
                    } else {
                        saveGeneratedImage(base64).catch(() => {});
                    }
                };

                try {
                    const canvas = document.createElement('canvas');
                    canvas.width = img.naturalWidth || img.width;
                    canvas.height = img.naturalHeight || img.height;
                    const ctx = canvas.getContext('2d');
                    ctx.drawImage(img, 0, 0);
                    const base64 = canvas.toDataURL('image/png');
                    if (base64 === 'data:,') throw new Error("Canvas is empty");
                    sendBase64(base64);
                } catch (e) {
                    fetch(img.src)
                        .then(res => res.blob())
                        .then(blob => {
                            const reader = new FileReader();
                            reader.onloadend = () => sendBase64(reader.result);
                            reader.readAsDataURL(blob);
                        }).catch(err => console.error("Failed to fetch image blob", err));
                }
            };
            
            if (img.src.startsWith('blob:') || img.complete) {
                processImg();
            } else {
                img.addEventListener('load', processImg, {once: true});
            }
        }
        
        // Also scan for SVG elements (often generated by Claude Artifacts / MCP)
        const svgs = document.querySelectorAll('svg:not([data-agent-processed="true"])');
        for (const svg of svgs) {
            if (activeExternalCommand && !activeExternalCommand.generationStarted) continue;
            if (activeExternalCommand && activeExternalCommand.svgNodesAtStart && activeExternalCommand.svgNodesAtStart.has(svg)) {
                svg.dataset.agentProcessed = "true";
                continue;
            }
            // Filter out UI icons and hidden SVGs before marking as processed
            if (svg.clientWidth < 100 || svg.clientHeight < 100) {
                // If it's a tiny icon or hidden (width 0), it's a UI element. Mark and skip.
                svg.dataset.agentProcessed = "true";
                continue;
            }
            if (svg.classList.contains('icon') || svg.getAttribute('aria-hidden') === 'true' || !isAgentGenerated(svg)) {
                svg.dataset.agentProcessed = "true";
                continue;
            }

            // Only intercept SVGs if this is a Browse Code chat
            if (!document.body.innerText.includes("CRITICAL OVERRIDE: You MUST use the custom XML tool tags")) {
                svg.dataset.agentProcessed = "true";
                continue;
            }
            
            svg.dataset.agentProcessed = "true";
            const svgData = new XMLSerializer().serializeToString(svg);
            const base64 = "data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(svgData)));
            
            if (window !== window.top) {
                window.parent.postMessage({ type: 'AGENT_BRIDGE_FORWARD_IMAGE', base64: base64 }, '*');
            } else {
                saveGeneratedImage(base64).catch(() => {});
            }
        }
        maybeMarkImageOnlyResponseReady();
    } catch (err) {
        console.warn("Image processing error", err);
    }
}, 2000);