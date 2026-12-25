(function attachBrowseCodeToolProtocol(root, factory) {
    const protocol = factory();
    if (typeof module !== "undefined" && module.exports) {
        module.exports = protocol;
    }
    root.BrowseCodeToolProtocol = protocol;
})(typeof globalThis !== "undefined" ? globalThis : this, function createBrowseCodeToolProtocol() {
    function createResponseCollector(options = {}) {
        const stableMs = Number.isFinite(options.stableMs) ? options.stableMs : 2500;
        const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : 120000;
        let startedAt = null;
        let lastChangeAt = null;
        let lastText = null;
        let terminalState = null;

        return {
            update({ text = "", isGenerating = false, now = Date.now() } = {}) {
                if (terminalState) return terminalState;

                const currentTime = Number.isFinite(now) ? now : Date.now();
                const currentText = String(text);

                if (startedAt === null) {
                    startedAt = currentTime;
                    lastChangeAt = currentTime;
                    lastText = currentText;
                } else if (currentText !== lastText) {
                    lastText = currentText;
                    lastChangeAt = currentTime;
                }

                if (currentTime - startedAt >= timeoutMs) {
                    terminalState = "timed_out";
                    return terminalState;
                }

                if (!isGenerating && currentTime - lastChangeAt >= stableMs) {
                    terminalState = "completed";
                    return terminalState;
                }

                return "collecting";
            }
        };
    }

    function classifyToolResponse(text) {
        const source = String(text || "");
        const starts = Array.from(source.matchAll(/<tool=/g));
        if (starts.length === 0) return { kind: "none", calls: [] };

        const matches = Array.from(source.matchAll(/<tool='[A-Za-z_][A-Za-z0-9_]*'(?:\s+[^>]*)?>[\s\S]*?<\/tool>/g));
        if (matches.length !== starts.length) return { kind: "malformed", calls: [] };

        const calls = matches.map(match => match[0]);
        const lastStart = starts[starts.length - 1].index;
        const lastClose = source.lastIndexOf("</tool>");
        if (lastClose < lastStart) return { kind: "malformed", calls: [] };

        return { kind: "calls", calls };
    }

    function isGeminiStopButton(button) {
        if (!button) return false;
        const labels = [
            button.ariaLabel,
            button.matTooltip,
            button.title,
            button.textContent,
            button.innerText
        ];
        return labels.some(value => {
            if (typeof value !== "string") return false;
            const normalized = value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
            return /\b(stop|zatrzymaj|przerwij)\b/.test(normalized);
        });
    }

    function classifyToolExecution({ httpOk, httpStatus, resultData } = {}) {
        const output = resultData && typeof resultData.output === "string"
            ? resultData.output
            : null;

        if (!httpOk) {
            const detail = output || (resultData && typeof resultData.detail === "string"
                ? resultData.detail
                : "Request failed");
            return { status: "failed", output: "HTTP " + (httpStatus || "error") + ": " + detail };
        }

        if (output === null) {
            return { status: "failed", output: "Invalid tool response: missing string output." };
        }

        // The output-level error marker is authoritative even if a server claims success.
        if (output.trimStart().startsWith("Error")) {
            return { status: "failed", output };
        }

        if (resultData.status !== undefined && resultData.status !== "succeeded") {
            return { status: "failed", output };
        }

        return { status: "succeeded", output };
    }

    async function executeToolCalls(calls, execute) {
        const outcomes = [];
        for (let index = 0; index < calls.length; index++) {
            let outcome;
            try {
                outcome = await execute(calls[index], index);
            } catch (error) {
                outcome = {
                    status: "unknown",
                    output: "The request may have reached the server, but no reliable response was received."
                };
            }

            if (!outcome || !["succeeded", "failed", "unknown"].includes(outcome.status)) {
                outcome = { status: "unknown", output: "Invalid or unknown tool execution result." };
            }
            outcomes.push(outcome);

            if (outcome.status !== "succeeded") {
                for (let remaining = index + 1; remaining < calls.length; remaining++) {
                    outcomes.push({
                        status: "not_executed",
                        output: outcome.status === "failed"
                            ? "A previous tool call failed."
                            : "A previous tool result was unknown."
                    });
                }
                break;
            }
        }
        return outcomes;
    }

    function shouldUsePasteFallback({ defaultPrevented = false, currentText = "" } = {}) {
        return !defaultPrevented && !String(currentText || "").trim();
    }

    function createSendAttemptGuard() {
        let guardedText = null;

        return {
            markQueued(text) {
                guardedText = String(text);
            },
            claimWatchdogSend(text, { queueBusy = false, generationActive = false } = {}) {
                const currentText = String(text || "");
                if (!currentText || queueBusy || generationActive || currentText === guardedText) {
                    return false;
                }
                guardedText = currentText;
                return true;
            },
            reset(text) {
                if (text === undefined || String(text) === guardedText) {
                    guardedText = null;
                }
            }
        };
    }

    return {
        createResponseCollector,
        classifyToolResponse,
        isGeminiStopButton,
        classifyToolExecution,
        executeToolCalls,
        shouldUsePasteFallback,
        createSendAttemptGuard
    };
});
