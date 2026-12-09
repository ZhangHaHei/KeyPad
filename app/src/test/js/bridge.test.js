const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function bridge(native) {
  const timers = new Map();
  let nextTimer = 0;
  const context = {
    window: { KeyPadNative: native },
    setTimeout(callback) { timers.set(++nextTimer, callback); return nextTimer; },
    clearTimeout(timer) { timers.delete(timer); },
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../main/assets/web/bridge.js'), 'utf8'), context);
  return { api: context.window.Bridge, timers };
}

(async () => {
  const unavailable = bridge(undefined);
  await assert.rejects(unavailable.api.call('getStatus'), /WebView/);
  assert.equal(unavailable.timers.size, 0);

  const throwing = bridge({ postMessage() { throw new Error('transport failed'); } });
  await assert.rejects(throwing.api.call('editorSave'), /transport failed/);
  assert.equal(throwing.timers.size, 0);

  let request;
  const native = { postMessage(raw) { request = JSON.parse(raw); } };
  const connected = bridge(native);
  const response = connected.api.call('getStatus');
  native.onmessage({ data: JSON.stringify({ id: request.id, ok: true, payload: { state: 'READY' } }) });
  assert.equal((await response).state, 'READY');
  assert.equal(connected.timers.size, 0);

  const timeout = connected.api.call('editorSave');
  const rejected = assert.rejects(timeout, /超时/);
  [...connected.timers.values()][0]();
  await rejected;
  // A late response must not resolve a later request.
  native.onmessage({ data: JSON.stringify({ id: request.id, ok: true, payload: {} }) });
  console.log('4 bridge recovery regressions passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
