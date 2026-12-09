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
      const { resolve, reject, timer } = pending.get(msg.id);
      clearTimeout(timer);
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
        const timeout = ['importLayouts', 'exportLayouts'].includes(type) ? 300000 : 10000;
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error('操作响应超时，请重试'));
        }, timeout);
        pending.set(id, { resolve, reject, timer });
        try {
          if (!window.KeyPadNative) throw new Error('系统网页组件暂不可用，请更新 Android System WebView 后重启应用');
          window.KeyPadNative.postMessage(JSON.stringify({ id, type, payload }));
        } catch (error) {
          clearTimeout(timer);
          pending.delete(id);
          reject(error);
        }
      });
    },
    on(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
  };

  if (window.KeyPadNative) window.KeyPadNative.onmessage = onNativeMessage;
})();
