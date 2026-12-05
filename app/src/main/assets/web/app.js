async function refreshStatus() {
  const el = document.getElementById('status');
  try {
    const s = await Bridge.call('getStatus');
    el.textContent = s.state + '\n' + s.detail;
  } catch (e) {
    el.textContent = '错误：' + e.message;
  }
}

document.getElementById('refresh').addEventListener('click', refreshStatus);
document.getElementById('enter-controller').addEventListener('click', () => Controller.enter());
refreshStatus();
