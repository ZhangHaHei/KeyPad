// 与原生侧通信的桥。原生通过 WebMessageListener 把对象注册为 window.KeyPadNative。
// 请求：{id, type, payload}；响应：{id, ok, payload|error}；事件：{type, payload}。
(function () {
  const pending = new Map();
  const listeners = new Map();
  let seq = 0;

  function onNativeMessage(event) {
    let msg;
    try { msg = JSON.parse(event.data); } catch (e) { return; }
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.ok) resolve(msg.payload);
      else reject(new Error(msg.error || 'native error'));
    } else if (msg.type) {
      (listeners.get(msg.type) || []).forEach(fn => fn(msg.payload));
    }
  }

  window.Bridge = {
    call(type, payload) {
      const id = 'req-' + (++seq);
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        window.KeyPadNative.postMessage(JSON.stringify({ id, type, payload }));
      });
    },
    on(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
  };

  window.KeyPadNative.onmessage = onNativeMessage;
})();
