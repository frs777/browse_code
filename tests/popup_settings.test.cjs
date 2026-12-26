const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

function deferred() {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}

function createPopup({ setWorkspaceFetch, serverKey = "test-key" } = {}) {
    const ids = ["server-key-input", "dir-input", "inject-n-input", "save-btn", "init-btn", "resume-btn", "process-list"];
    const elements = Object.fromEntries(ids.map(id => [id, {
        id,
        value: id === "dir-input" ? "/workspace/project" : id === "server-key-input" ? serverKey : "10",
        textContent: id === "save-btn" ? "Save Settings" : "",
        innerText: "",
        disabled: false,
        listeners: {},
        addEventListener(type, callback) { this.listeners[type] = callback; }
    }]));
    let ready;
    const storage = {};
    const document = {
        getElementById: id => elements[id],
        addEventListener: (type, callback) => { if (type === "DOMContentLoaded") ready = callback; }
    };
    const chrome = {
        storage: {
            local: {
                get: (_keys, callback) => callback({}),
                set: (value, callback) => {
                    Object.assign(storage, value);
                    callback();
                }
            },
            onChanged: { addListener() {} }
        },
        tabs: { query: (_query, callback) => callback([]) },
        runtime: { lastError: null }
    };
    const fetch = (url, options) => {
        if (url.endsWith("/set-workspace")) {
            return setWorkspaceFetch(url, options);
        }
        return Promise.resolve({ ok: true, json: async () => ({ processes: [] }) });
    };
    const source = fs.readFileSync(path.join(__dirname, "../browse_code/extension_chrome/popup.js"), "utf8");
    vm.runInNewContext(source, {
        document,
        chrome,
        fetch,
        console,
        Promise,
        setTimeout: () => 1,
        setInterval: () => 1
    });
    ready();
    return { elements, storage };
}

test("does not report settings saved until the backend confirms the workspace", async () => {
    const pending = deferred();
    const popup = createPopup({
        setWorkspaceFetch: () => pending.promise
    });

    const save = popup.elements["save-btn"].listeners.click();
    assert.equal(popup.elements["save-btn"].textContent, "Saving...");
    assert.equal(popup.elements["save-btn"].disabled, true);
    assert.equal(popup.storage.workspaceDir, "/workspace/project");

    pending.resolve({
        ok: true,
        json: async () => ({ status: "success", workspace: "/workspace/project" })
    });
    await save;

    assert.match(popup.elements["save-btn"].textContent, /saved.*synced/i);
    assert.equal(popup.elements["save-btn"].disabled, false);
});

test("reports backend rejection instead of showing a false success", async () => {
    const popup = createPopup({
        setWorkspaceFetch: async () => ({
            ok: false,
            status: 400,
            json: async () => ({ detail: "Invalid workspace path" })
        })
    });

    await popup.elements["save-btn"].listeners.click();

    assert.match(popup.elements["save-btn"].textContent, /sync failed/i);
    assert.match(popup.elements["save-btn"].textContent, /Invalid workspace path/);
});

test("reports a missing server key as local-only save", async () => {
    let requests = 0;
    const popup = createPopup({
        serverKey: "",
        setWorkspaceFetch: async () => { requests++; throw new Error("must not be called"); }
    });

    await popup.elements["save-btn"].listeners.click();

    assert.equal(requests, 0);
    assert.match(popup.elements["save-btn"].textContent, /saved locally/i);
    assert.match(popup.elements["save-btn"].textContent, /server key/i);
});
