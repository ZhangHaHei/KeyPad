let pollTimer = null;
let connectionState = '';
let currentKeyCount = 0;
let connectionOpener = null;
const stateLabels = {
  DISABLED: '尚未连接', PERMISSION_REQUIRED: '需要授权', UNSUPPORTED: '设备不支持',
  REGISTERING: '正在启用', READY: '等待连接', CONNECTING: '正在连接',
  CONNECTED: '已连接', DISCONNECTING: '正在断开', ERROR: '连接异常',
};

function openConnection() {
  connectionOpener = document.activeElement;
  document.getElementById('connection-sheet').hidden = false;
  document.getElementById('connection-close').focus();
}

function closeConnection() {
  document.getElementById('connection-sheet').hidden = true;
  connectionOpener?.focus();
}

function keyInk(color) {
  const channels = [1, 3, 5].map(i => {
    const v = parseInt(color.slice(i, i + 2), 16) / 255;
    return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
  });
  const lum = channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722;
  return lum > .18 ? '#191612' : '#fffcf4';
}

async function refreshStatus() {
  const el = document.getElementById('status');
  if (!el) return;
  try {
    const s = await Bridge.call('getStatus');
    connectionState = s.state;
    currentKeyCount = s.keyCount;
    const connected = s.state === 'CONNECTED';
    const label = stateLabels[s.state] || s.state;
    el.textContent = s.detail;
    document.getElementById('connection-label').textContent = label;
    document.getElementById('connection-chip').classList.toggle('connected', connected);
    for (const id of ['current-layout', 'editor-name', 'controller-name'])
      document.getElementById(id).textContent = s.layoutName;
    document.getElementById('key-count').textContent = s.keyCount + ' 个按键';
    document.getElementById('start-label').textContent = connected ? (s.keyCount ? '进入控制器' : '添加第一个按键') : '连接电脑';
    document.getElementById('disconnect').hidden = !connected;
    document.getElementById('enable').hidden = ['READY','CONNECTING','CONNECTED','DISCONNECTING'].includes(s.state);
    const enter = document.getElementById('enter-controller');
    if (enter) enter.disabled = ['REGISTERING','CONNECTING','DISCONNECTING'].includes(s.state);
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

async function toggleDevices() {
  const box = document.getElementById('devices');
  const btn = document.getElementById('list-devices');
  if (!box.hidden) {
    box.hidden = true;
    btn.textContent = '选择已配对设备 ▸';
    return;
  }
  await listDevices();
  box.hidden = false;
  btn.textContent = '选择已配对设备 ▾';
}

async function connectDevice(address) {
  const box = document.getElementById('devices');
  try {
    await Bridge.call('connect', { address });
    box.innerHTML = '';
    box.hidden = true;
    document.getElementById('list-devices').textContent = '选择已配对设备 ▸';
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
document.getElementById('list-devices').addEventListener('click', toggleDevices);
document.getElementById('disconnect').addEventListener('click', disconnectDevice);
document.getElementById('connection-chip').addEventListener('click', openConnection);
document.getElementById('connection-close').addEventListener('click', closeConnection);
document.getElementById('enter-controller').addEventListener('click', () => {
  if (connectionState !== 'CONNECTED') {
    openConnection();
    if (connectionState === 'READY' && document.getElementById('devices').hidden) toggleDevices();
  } else if (currentKeyCount === 0) Editor.enter();
  else Controller.enter();
});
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
