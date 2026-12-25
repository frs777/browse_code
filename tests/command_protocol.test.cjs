const test = require("node:test");
const assert = require("node:assert/strict");
const protocol = require("../browse_code/extension_chrome/command_protocol.js");

test("creates a versioned hello message without putting credentials in a URL", () => {
    const hello = protocol.createHello({
        sessionToken: "session-secret",
        platform: "Gemini",
        tabId: "tab-1"
    });

    assert.deepEqual(hello, {
        type: "extension.hello",
        protocol_version: 1,
        session_token: "session-secret",
        platform: "Gemini",
        tab_id: "tab-1"
    });
});

test("parses a valid command dispatch", () => {
    const parsed = protocol.parseServerMessage(JSON.stringify({
        type: "command.send",
        protocol_version: 1,
        command: {
            id: "command-1",
            request_id: "request-1",
            prompt: "Summarize this page"
        }
    }));

    assert.equal(parsed.kind, "command");
    assert.equal(parsed.command.id, "command-1");
});

test("rejects malformed command dispatches", () => {
    const parsed = protocol.parseServerMessage({
        type: "command.send",
        protocol_version: 1,
        command: { id: "command-1", prompt: "" }
    });

    assert.deepEqual(parsed, { kind: "invalid", error: "INVALID_COMMAND" });
});

test("rejects unsupported protocol versions", () => {
    const parsed = protocol.parseServerMessage({
        type: "command.send",
        protocol_version: 99,
        command: {}
    });

    assert.deepEqual(parsed, { kind: "invalid", error: "UNSUPPORTED_PROTOCOL_VERSION" });
});

test("creates correlated completion events", () => {
    assert.deepEqual(
        protocol.createEvent("event.generation_completed", "command-1", {
            text: "Finished",
            artifacts: []
        }),
        {
            type: "event.generation_completed",
            command_id: "command-1",
            text: "Finished",
            artifacts: []
        }
    );
});

test("rejects unsupported client event types", () => {
    assert.throws(
        () => protocol.createEvent("event.unknown", "command-1"),
        /Unsupported command event type/
    );
});
