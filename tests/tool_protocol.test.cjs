const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createResponseCollector,
  classifyToolResponse,
  isGeminiStopButton,
  classifyToolExecution,
  executeToolCalls,
  createSendAttemptGuard
} = require('../browse_code/extension_chrome/tool_protocol.js');

test('does not complete while a generation stop control is visible', () => {
  const collector = createResponseCollector({ stableMs: 2500, timeoutMs: 30000 });
  assert.equal(collector.update({ text: "<tool='view_dir'>.</tool>", isGenerating: true, now: 0 }), 'collecting');
  assert.equal(collector.update({ text: "<tool='view_dir'>.</tool>", isGenerating: true, now: 5000 }), 'collecting');
});

test('completes only after the response is stable and generation has stopped', () => {
  const collector = createResponseCollector({ stableMs: 2500, timeoutMs: 30000 });
  assert.equal(collector.update({ text: "<tool='view_dir'>.", isGenerating: true, now: 0 }), 'collecting');
  assert.equal(collector.update({ text: "<tool='view_dir'>.</tool>", isGenerating: false, now: 2000 }), 'collecting');
  assert.equal(collector.update({ text: "<tool='view_dir'>.</tool>", isGenerating: false, now: 4499 }), 'collecting');
  assert.equal(collector.update({ text: "<tool='view_dir'>.</tool>", isGenerating: false, now: 4500 }), 'completed');
});

test('detects content changes even when the new text has the same length', () => {
  const collector = createResponseCollector({ stableMs: 2500, timeoutMs: 30000 });
  assert.equal(collector.update({ text: 'AAAA', isGenerating: false, now: 0 }), 'collecting');
  assert.equal(collector.update({ text: 'BBBB', isGenerating: false, now: 2000 }), 'collecting');
  assert.equal(collector.update({ text: 'BBBB', isGenerating: false, now: 4499 }), 'collecting');
  assert.equal(collector.update({ text: 'BBBB', isGenerating: false, now: 4500 }), 'completed');
});

test('reports timeout as unknown instead of completing a partial response', () => {
  const collector = createResponseCollector({ stableMs: 2500, timeoutMs: 5000 });
  assert.equal(collector.update({ text: "<tool='view_dir'>", isGenerating: true, now: 0 }), 'collecting');
  assert.equal(collector.update({ text: "<tool='view_dir'>", isGenerating: true, now: 5000 }), 'timed_out');
});

test('extracts multiple complete tool calls in their original order', () => {
  const result = classifyToolResponse("before <tool='view_dir'>.</tool> middle <tool='search_code' query='needle'>.</tool> after");
  assert.deepEqual(result, {
    kind: 'calls',
    calls: ["<tool='view_dir'>.</tool>", "<tool='search_code' query='needle'>.</tool>"]
  });
});

test('rejects the entire response when a trailing tool call is incomplete', () => {
  const result = classifyToolResponse("<tool='view_dir'>.</tool> then <tool='write' path='a.txt'>partial");
  assert.deepEqual(result, { kind: 'malformed', calls: [] });
});

test('recognizes localized Gemini stop controls', () => {
  assert.equal(isGeminiStopButton({ ariaLabel: 'Zatrzymaj generowanie' }), true);
  assert.equal(isGeminiStopButton({ matTooltip: 'Stop generating' }), true);
  assert.equal(isGeminiStopButton({ textContent: 'Zatrzymaj' }), true);
  assert.equal(isGeminiStopButton({ ariaLabel: 'Wyślij wiadomość' }), false);
});

test('does not report HTTP failures as successful tool executions', () => {
  assert.deepEqual(
    classifyToolExecution({ httpOk: false, httpStatus: 401, resultData: { detail: 'Unauthorized' } }),
    { status: 'failed', output: 'HTTP 401: Unauthorized' }
  );
});

test('does not report backend error output as successful', () => {
  assert.deepEqual(
    classifyToolExecution({ httpOk: true, httpStatus: 200, resultData: { output: 'Error: File not found.' } }),
    { status: 'failed', output: 'Error: File not found.' }
  );
});

test('accepts a valid backend output as successful', () => {
  assert.deepEqual(
    classifyToolExecution({ httpOk: true, httpStatus: 200, resultData: { output: 'file.py:1: needle' } }),
    { status: 'succeeded', output: 'file.py:1: needle' }
  );
});

test('honors an explicit backend failure status even when output is not prefixed with Error', () => {
  assert.deepEqual(
    classifyToolExecution({ httpOk: true, httpStatus: 200, resultData: { status: 'failed', output: 'The requested operation was rejected.' } }),
    { status: 'failed', output: 'The requested operation was rejected.' }
  );
});

test('does not trust a contradictory backend success status when output reports an error', () => {
  assert.deepEqual(
    classifyToolExecution({ httpOk: true, httpStatus: 200, resultData: { status: 'succeeded', output: 'Error: File not found.' } }),
    { status: 'failed', output: 'Error: File not found.' }
  );
});

test('stops dispatching a batch after a failed tool and marks remaining calls not executed', async () => {
  const dispatched = [];
  const outcomes = await executeToolCalls(['read missing.txt', 'view_dir .'], async call => {
    dispatched.push(call);
    return { status: 'failed', output: 'Error: File not found.' };
  });

  assert.deepEqual(dispatched, ['read missing.txt']);
  assert.deepEqual(outcomes.map(result => result.status), ['failed', 'not_executed']);
});

test('stops dispatching a batch when a tool result is unknown', async () => {
  const dispatched = [];
  const outcomes = await executeToolCalls(['terminal_run task', 'view_dir .'], async call => {
    dispatched.push(call);
    return { status: 'unknown', output: 'No reliable response.' };
  });

  assert.deepEqual(dispatched, ['terminal_run task']);
  assert.deepEqual(outcomes.map(result => result.status), ['unknown', 'not_executed']);
});

test('preserves backend error details from a non-2xx HTTP response', () => {
  assert.deepEqual(
    classifyToolExecution({ httpOk: false, httpStatus: 400, resultData: { status: 'failed', output: 'Error: File not found.' } }),
    { status: 'failed', output: 'HTTP 400: Error: File not found.' }
  );
});

test('continues a batch in order while preceding tool calls succeed', async () => {
  const dispatched = [];
  const outcomes = await executeToolCalls(['view_dir .', 'search_code add_numbers'], async call => {
    dispatched.push(call);
    return { status: 'succeeded', output: 'ok' };
  });

  assert.deepEqual(dispatched, ['view_dir .', 'search_code add_numbers']);
  assert.deepEqual(outcomes.map(result => result.status), ['succeeded', 'succeeded']);
});

test('marks a thrown request error unknown and does not dispatch later calls', async () => {
  const dispatched = [];
  const outcomes = await executeToolCalls(['read file.txt', 'view_dir .'], async call => {
    dispatched.push(call);
    throw new Error('connection lost');
  });

  assert.deepEqual(dispatched, ['read file.txt']);
  assert.deepEqual(outcomes.map(result => result.status), ['unknown', 'not_executed']);
});


test('prevents the watchdog from resending a message already dispatched by the queue', () => {
  const guard = createSendAttemptGuard();
  const message = '[System - Tool Execution: view_dir]\\nStatus: Success';

  guard.markQueued(message);
  assert.equal(guard.claimWatchdogSend(message, { queueBusy: false, generationActive: false }), false);
});

test('does not let the watchdog compete with an active queue send', () => {
  const guard = createSendAttemptGuard();
  const message = '[System - Tool Execution: view_dir]\\nStatus: Success';

  assert.equal(guard.claimWatchdogSend(message, { queueBusy: true, generationActive: false }), false);
  assert.equal(guard.claimWatchdogSend(message, { queueBusy: false, generationActive: true }), false);
});

test('allows watchdog recovery after the queue reports a failed send', () => {
  const guard = createSendAttemptGuard();
  const message = '[System - Tool Execution: view_dir]\\nStatus: Success';

  guard.markQueued(message);
  guard.reset(message);
  assert.equal(guard.claimWatchdogSend(message, { queueBusy: false, generationActive: false }), true);
  assert.equal(guard.claimWatchdogSend(message, { queueBusy: false, generationActive: false }), false);
});

test('allows a new watchdog message after the previous input has cleared', () => {
  const guard = createSendAttemptGuard();
  const first = '[System - Tool Execution: view_dir]';
  const second = '[System - Tool Execution: search_code]';

  assert.equal(guard.claimWatchdogSend(first, { queueBusy: false, generationActive: false }), true);
  guard.reset();
  assert.equal(guard.claimWatchdogSend(second, { queueBusy: false, generationActive: false }), true);
});

test('does not use execCommand fallback when Gemini accepted the paste event', () => {
  const { shouldUsePasteFallback } = require('../browse_code/extension_chrome/tool_protocol.js');
  assert.equal(shouldUsePasteFallback({ defaultPrevented: true, currentText: '', promptText: 'system result' }), false);
});

test('uses execCommand fallback only when paste was not handled and editor is empty', () => {
  const { shouldUsePasteFallback } = require('../browse_code/extension_chrome/tool_protocol.js');
  assert.equal(shouldUsePasteFallback({ defaultPrevented: false, currentText: '', promptText: 'system result' }), true);
});

test('does not append a second prompt when the editor already contains text', () => {
  const { shouldUsePasteFallback } = require('../browse_code/extension_chrome/tool_protocol.js');
  assert.equal(shouldUsePasteFallback({ defaultPrevented: false, currentText: 'system result', promptText: 'system result' }), false);
});
