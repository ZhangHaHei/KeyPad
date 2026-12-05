const pointers = new Map();
const buttons = [...document.querySelectorAll('[data-key]')];
const output = document.querySelector('#pressed');
const paint = () => {
  const active = new Set(pointers.values());
  for (const b of buttons) b.setAttribute('aria-pressed', String(active.has(b.dataset.key)));
  output.textContent = active.size ? [...active].join(' + ') : '全部已释放';
};
const clear = () => { pointers.clear(); paint(); };
for (const button of buttons) {
  button.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    button.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, button.dataset.key); paint();
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    button.addEventListener(type, e => { pointers.delete(e.pointerId); paint(); });
  }
  button.addEventListener('contextmenu', e => e.preventDefault());
  button.addEventListener('keydown', e => {
    if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); pointers.set(`keyboard-${button.dataset.key}`, button.dataset.key); paint(); }
  });
  button.addEventListener('keyup', e => {
    if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); pointers.delete(`keyboard-${button.dataset.key}`); paint(); }
  });
  button.addEventListener('blur', () => { pointers.delete(`keyboard-${button.dataset.key}`); paint(); });
}
document.querySelector('#release').addEventListener('click', clear);
window.addEventListener('blur', clear);
document.addEventListener('visibilitychange', () => { if (document.hidden) clear(); });
