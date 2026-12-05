const keys = new Map();
const records = [];
let testing = false;
const state = document.querySelector('#state');
const render = () => {
  for (const el of document.querySelectorAll('[data-code]')) el.classList.toggle('held', keys.has(el.dataset.code));
  document.querySelector('#held').textContent = keys.size ? [...keys.keys()].join(' + ') : '全部已释放';
};
const log = (event) => {
  records.push({time: new Date().toISOString(), ...event});
  if (records.length > 2000) records.shift();
  document.querySelector('#log').textContent = records.slice(-24).map(x => `${x.time.slice(11,23)}  ${x.type} ${x.code ?? ''} ${x.durationMs !== undefined ? `保持 ${x.durationMs} ms` : ''}`).join('\n');
};
document.querySelector('#start').addEventListener('click', e => {
  e.currentTarget.blur(); keys.clear(); render(); testing = true;
  state.textContent = '检测中 · 请在手机上操作按键'; log({type:'START'});
});
const stop = reason => { if (testing) log({type:reason}); testing = false; keys.clear(); render(); state.textContent = `已停止（${reason}）。请重新开始检测。`; };
document.querySelector('#stop').addEventListener('click', () => stop('手动停止'));
for (const type of ['keydown','keyup']) window.addEventListener(type, e => {
  if (!testing) return;
  if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
  if (type === 'keydown') {
    if (!keys.has(e.code)) { keys.set(e.code, performance.now()); log({type:'DOWN',code:e.code}); }
  } else {
    const since = keys.get(e.code);
    log({type:'UP',code:e.code,durationMs: since === undefined ? undefined : Math.round(performance.now()-since)});
    keys.delete(e.code);
  }
  render();
});
window.addEventListener('blur', () => stop('窗口失焦'));
document.addEventListener('visibilitychange', () => { if (document.hidden) stop('页面隐藏'); });
document.querySelector('#download').addEventListener('click', () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify({format:1,source:'browser-keyboard-events',records},null,2)], {type:'application/json'}));
  const a = document.createElement('a'); a.href=url; a.download='keypad-host-test.json'; a.click(); setTimeout(() => URL.revokeObjectURL(url),1000);
});
