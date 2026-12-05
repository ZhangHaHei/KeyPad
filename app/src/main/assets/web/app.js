let pollTimer = null;

async function refreshStatus() {
  const el = document.getElementById('status');
  if (!el) return;
  try {
    const s = await Bridge.call('getStatus');
    el.textContent = s.state + '\n' + s.detail;
    const warn = document.getElementById('home-warning');
    if (warn) {
      if (s.keyCount === 0) {
        warn.hidden = false;
        warn.textContent = '⚠ 当前布局是空白的，还没有任何按键。请先点「编辑布局」添加按键，再进入控制器。';
      } else {
        warn.hidden = true;
      }
    }
  } catch (e) {
    el.textContent = '错误：' + e.message;
  }
}

function startPolling() {
  if (pollTimer) return;
  pollTimer = setInterval(refreshStatus, 500);
}

async function enableBluetooth() {
  await Bridge.call('enable');
  refreshStatus();
}

async function discoverable() {
  await Bridge.call('discoverable');
}

async function listDevices() {
  const box = document.getElementById('devices');
  try {
    const r = await Bridge.call('listPairedDevices');
    box.innerHTML = '';
    r.devices.forEach(d => {
      const b = document.createElement('button');
      b.textContent = d.name;
      b.dataset.address = d.address;
      b.addEventListener('click', () => connectDevice(d.address));
      box.appendChild(b);
    });
    if (r.devices.length === 0) box.textContent = '没有已配对设备，请先从 Windows 添加手机';
  } catch (e) {
    box.textContent = '错误：' + e.message;
  }
}

async function connectDevice(address) {
  const box = document.getElementById('devices');
  try {
    await Bridge.call('connect', { address });
    box.innerHTML = '';
    refreshStatus();
  } catch (e) {
    box.textContent = '连接失败：' + e.message;
  }
}

async function disconnectDevice() {
  await Bridge.call('disconnect');
  refreshStatus();
}

document.getElementById('enable').addEventListener('click', enableBluetooth);
document.getElementById('discoverable').addEventListener('click', discoverable);
document.getElementById('list-devices').addEventListener('click', listDevices);
document.getElementById('disconnect').addEventListener('click', disconnectDevice);
document.getElementById('enter-controller').addEventListener('click', () => Controller.enter());
document.getElementById('edit-layout').addEventListener('click', () => Editor.enter());
document.getElementById('manage-layouts').addEventListener('click', () => Layouts.open());

startPolling();
refreshStatus();

// 横竖屏切换：重新加载当前视图（控制器重开会话，编辑器切换到对应方向的草稿）
let currentOrientation = window.innerWidth > window.innerHeight ? 'landscape' : 'portrait';
function handleOrientationChange() {
  const o = window.innerWidth > window.innerHeight ? 'landscape' : 'portrait';
  if (o === currentOrientation) return;
  currentOrientation = o;
  if (!document.getElementById('controller').hidden) Controller.enter();
  else if (!document.getElementById('editor').hidden) Editor.enter();
}
window.addEventListener('resize', handleOrientationChange);
