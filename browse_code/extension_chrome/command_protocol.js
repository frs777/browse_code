(function (root) {
    "use strict";

    const VERSION = 1;
    const SERVER_MESSAGE_TYPES = new Set([
        "extension.ready",
        "command.send",
        "command.cancel"
    ]);
    const CLIENT_EVENT_TYPES = new Set([
        "event.command_accepted",
        "event.attachment_upload_started",
        "event.generation_started",
        "event.generation_completed",
        "event.artifact",
        "event.command_failed"
    ]);

    function createHello({ sessionToken, platform, tabId }) {
        if (!sessionToken || !platform) {
            throw new TypeError("sessionToken and platform are required");
        }
        return {
            type: "extension.hello",
            protocol_version: VERSION,
            session_token: sessionToken,
            platform,
            tab_id: String(tabId || "active-tab")
        };
    }

    function parseServerMessage(raw) {
        let message;
        try {
            message = typeof raw === "string" ? JSON.parse(raw) : raw;
        } catch (error) {
            return { kind: "invalid", error: "INVALID_JSON" };
        }

        if (!message || typeof message !== "object" || Array.isArray(message)) {
            return { kind: "invalid", error: "INVALID_MESSAGE" };
        }
        if (message.protocol_version !== undefined && message.protocol_version !== VERSION) {
            return { kind: "invalid", error: "UNSUPPORTED_PROTOCOL_VERSION" };
        }
        if (!SERVER_MESSAGE_TYPES.has(message.type)) {
            return { kind: "ignored", message };
        }
        if (message.type === "extension.ready") {
            return { kind: "ready", message };
        }
        if (message.type === "command.send") {
            const command = message.command;
            if (
                !command ||
                typeof command.id !== "string" ||
                typeof command.request_id !== "string" ||
                typeof command.prompt !== "string" ||
                !command.prompt.trim()
            ) {
                return { kind: "invalid", error: "INVALID_COMMAND" };
            }
            return { kind: "command", command };
        }
        if (typeof message.command_id !== "string") {
            return { kind: "invalid", error: "INVALID_COMMAND_ID" };
        }
        return { kind: "cancel", commandId: message.command_id };
    }

    function createEvent(type, commandId, fields = {}) {
        if (!CLIENT_EVENT_TYPES.has(type)) {
            throw new TypeError("Unsupported command event type");
        }
        if (typeof commandId !== "string" || !commandId) {
            throw new TypeError("commandId is required");
        }
        return {
            type,
            command_id: commandId,
            ...fields
        };
    }

    function findFileInput(inputs, file) {
        const name = String(file && file.name || "");
        const mimeType = String(file && file.mimeType || "").toLowerCase();
        const extension = name.includes(".") ? "." + name.split(".").pop().toLowerCase() : "";
        return Array.from(inputs || []).find(input => {
            const accepted = String(input.accept || "")
                .toLowerCase()
                .split(",")
                .map(item => item.trim())
                .filter(Boolean);
            if (accepted.includes("*/*")) return true;
            if (extension && accepted.includes(extension)) return true;
            if (mimeType && accepted.includes(mimeType)) return true;
            if (mimeType.startsWith("image/") && accepted.includes("image/*")) return true;
            if (mimeType.startsWith("video/") && accepted.includes("video/*")) return true;
            return false;
        }) || null;
    }

    function hasAttachmentEvidence({ filename, labels = [], previewCountDelta = 0, expectedCount = 1 }) {
        const target = String(filename || "").toLowerCase();
        if (target && labels.some(label => String(label || "").toLowerCase().includes(target))) {
            return true;
        }
        return Number(previewCountDelta) >= Number(expectedCount);
    }

    function hasAttachmentBatchEvidence({ filenames = [], labels = [], previewCountDelta = 0 }) {
        const targets = filenames.map(name => String(name || "").toLowerCase()).filter(Boolean);
        if (!targets.length) return false;
        const uniqueTargets = new Set(targets);
        if (uniqueTargets.size !== targets.length) {
            return Number(previewCountDelta) >= targets.length;
        }
        const allNamesVisible = targets.every(target =>
            labels.some(label => String(label || "").toLowerCase().includes(target))
        );
        return allNamesVisible || Number(previewCountDelta) >= targets.length;
    }

    root.BrowseCodeCommandProtocol = {
        VERSION,
        createHello,
        parseServerMessage,
        createEvent,
        findFileInput,
        hasAttachmentEvidence,
        hasAttachmentBatchEvidence
    };

    if (typeof module !== "undefined" && module.exports) {
        module.exports = root.BrowseCodeCommandProtocol;
    }
})(typeof globalThis !== "undefined" ? globalThis : this);
