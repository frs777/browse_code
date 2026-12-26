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


test("selects Gemini's document or image file input by accepted type", () => {
    const documentInput = { accept: ".txt,.pdf,.docx,.csv" };
    const imageInput = { accept: "image/*,video/*" };

    assert.equal(
        protocol.findFileInput([documentInput, imageInput], {
            name: "report.pdf",
            mimeType: "application/pdf"
        }),
        documentInput
    );
    assert.equal(
        protocol.findFileInput([documentInput, imageInput], {
            name: "photo.png",
            mimeType: "image/png"
        }),
        imageInput
    );
    assert.equal(
        protocol.findFileInput([documentInput, imageInput], {
            name: "archive.exe",
            mimeType: "application/octet-stream"
        }),
        null
    );
});

test("requires visible attachment evidence before a file is considered accepted", () => {
    assert.equal(
        protocol.hasAttachmentEvidence({
            filename: "report.pdf",
            labels: ["report.pdf · PDF"],
            previewCountDelta: 0
        }),
        true
    );
    assert.equal(
        protocol.hasAttachmentEvidence({
            filename: "photo.png",
            labels: [],
            previewCountDelta: 1
        }),
        true
    );
    assert.equal(
        protocol.hasAttachmentEvidence({
            filename: "missing.pdf",
            labels: [],
            previewCountDelta: 0
        }),
        false
    );
});


test("confirms a multi-file attachment batch by names or per-file preview count", () => {
    assert.equal(
        protocol.hasAttachmentBatchEvidence({
            filenames: ["one.pdf", "two.txt"],
            labels: ["one.pdf · PDF", "two.txt · TXT"],
            previewCountDelta: 0
        }),
        true
    );
    assert.equal(
        protocol.hasAttachmentBatchEvidence({
            filenames: ["one.pdf", "two.txt"],
            labels: [],
            previewCountDelta: 2
        }),
        true
    );
    assert.equal(
        protocol.hasAttachmentBatchEvidence({
            filenames: ["one.pdf", "two.txt"],
            labels: ["one.pdf · PDF"],
            previewCountDelta: 1
        }),
        false
    );
    assert.equal(
        protocol.hasAttachmentBatchEvidence({
            filenames: ["same.pdf", "same.pdf"],
            labels: ["same.pdf · PDF"],
            previewCountDelta: 1
        }),
        false
    );
});


test("finds Gemini's enabled Send button after the editor activates it", () => {
    const disabledSend = {
        getAttribute: name => name === "aria-label" ? "Wyślij" : null,
        disabled: true
    };
    const enabledSend = {
        getAttribute: name => name === "aria-label" ? "Wyślij" : null,
        disabled: false,
        getClientRects: () => [{}]
    };
    const microphone = {
        getAttribute: name => name === "aria-label" ? "Dyktuj" : null,
        disabled: false,
        getClientRects: () => [{}]
    };

    assert.equal(typeof protocol.findGeminiSendButton, "function");
    assert.equal(protocol.findGeminiSendButton([microphone, disabledSend, enabledSend]), enabledSend);
});

test("waits for Gemini's dynamic Send button instead of falling back immediately", async () => {
    const sendButton = {
        getAttribute: name => name === "aria-label" ? "Wyślij" : null,
        disabled: false,
        getClientRects: () => [{}]
    };
    let reads = 0;
    const document = { querySelectorAll: () => ++reads < 3 ? [] : [sendButton] };

    assert.equal(typeof protocol.waitForGeminiSendButton, "function");
    const result = await protocol.waitForGeminiSendButton(document, async () => {}, 5, 0);

    assert.equal(result, sendButton);
    assert.equal(reads, 3);
});

test("recognizes the current Gemini composer exposed by its Polish accessible label", () => {
    const editor = { getAttribute: name => name === "aria-label" ? "Wpisz prompta dla Gemini" : null };
    let selector = "";
    const document = {
        querySelector: value => {
            selector = value;
            return editor;
        }
    };

    assert.equal(typeof protocol.findGeminiComposer, "function");
    assert.equal(protocol.findGeminiComposer(document), editor);
    assert.match(selector, /Wpisz prompta dla Gemini/);
});

test("does not report Gemini submission while the prompt remains in the editor", () => {
    assert.equal(typeof protocol.isGeminiSubmissionConfirmed, "function");
    assert.equal(protocol.isGeminiSubmissionConfirmed({
        remainingText: "Run the repository tests",
        expectedText: "Run the repository tests",
        generationActive: false
    }), false);
    assert.equal(protocol.isGeminiSubmissionConfirmed({
        remainingText: "",
        expectedText: "Run the repository tests",
        generationActive: false
    }), true);
    assert.equal(protocol.isGeminiSubmissionConfirmed({
        remainingText: "Run the repository tests",
        expectedText: "Run the repository tests",
        generationActive: true
    }), true);
});

test("finds Gemini's custom send host instead of its inert inner button", () => {
    const host = {
        tagName: "GEM-ICON-BUTTON",
        disabled: false,
        getAttribute: name => name === "aria-disabled" ? "false" : null,
        getClientRects: () => [{}],
        click() {}
    };
    const innerButton = {
        tagName: "BUTTON",
        disabled: false,
        getAttribute: () => null,
        getClientRects: () => [{}]
    };
    const document = {
        querySelector: selector => {
            assert.match(selector, /gem-icon-button\.send-button/);
            return host;
        },
        querySelectorAll: () => [innerButton]
    };

    assert.equal(typeof protocol.findGeminiSendControl, "function");
    assert.equal(protocol.findGeminiSendControl(document), host);
});

test("does not select a disabled Gemini custom send host", () => {
    const disabledHost = {
        disabled: false,
        getAttribute: name => name === "aria-disabled" ? "true" : null,
        getClientRects: () => [{}]
    };
    const document = {
        querySelector: () => disabledHost,
        querySelectorAll: () => []
    };

    assert.equal(protocol.findGeminiSendControl(document), null);
});

test("waits for Gemini's custom send host to become available", async () => {
    const host = {
        disabled: false,
        getAttribute: name => name === "aria-disabled" ? "false" : null,
        getClientRects: () => [{}]
    };
    let reads = 0;
    const document = {
        querySelector: () => ++reads < 3 ? null : host,
        querySelectorAll: () => []
    };

    assert.equal(typeof protocol.waitForGeminiSendControl, "function");
    const result = await protocol.waitForGeminiSendControl(document, async () => {}, 5, 0);

    assert.equal(result, host);
    assert.equal(reads, 3);
});
