// The handle stays outside #pad, so its pointer survives a complete mapping change.
const QuickSwitch = {
  enabled(action) {
    const {quick, dockEntryVisible} = ControlDock.settings;
    return !!(dockEntryVisible !== false && quick?.target && quick[action]);
  },

  async change(mode) {
    if (ControlDock.phase !== 'controlling') return;
    const temporary = mode === 'hold';
    ControlDock.temporary = temporary;
    document.getElementById('dock-entrance').classList.toggle('quick-held', temporary);
    // Returning must supersede even an unfinished hold. Controller.enter discards
    // stale replies by generation and preserves the approved host / preview mode.
    const ok = await Controller.enter({quick:mode, target:ControlDock.settings.quick?.target});
    if (ok && mode === 'tap') {
      const id = Controller.layoutId;
      ControlDock.recent = [id, ...ControlDock.recent.filter(item => item !== id)].slice(0,256);
    }
  },

  cleanup() {
    document.getElementById('dock-entrance').classList.remove('quick-tapped');
    this.fade?.cancel();
    this.fade = null;
    this.outgoing?.remove();
    this.outgoing = null;
    clearTimeout(this.timer);
    document.getElementById('quick-feedback').hidden = true;
  },

  capture() {
    if (!ControlDock.motionDuration(100)) return null;
    const pad = document.getElementById('pad');
    const old = document.createElement('div');
    old.className = 'quick-out';
    old.inert = true;
    old.setAttribute('aria-hidden','true');
    // Move detached controls instead of cloning a touchpad or duplicating IDs.
    while (pad.firstChild) old.append(pad.firstChild);
    return old;
  },

  present(old, name, mode) {
    const pad = document.getElementById('pad');
    // Only acknowledge a completed tap. A hold or cancelled swipe never kicks the handle.
    if (mode === 'tap' && old) document.getElementById('dock-entrance').classList.add('quick-tapped');
    if (old && old.animate) {
      pad.append(old);
      this.outgoing = old;
      this.fade = old.animate([{opacity:1},{opacity:0}],{
        duration:mode === 'return' ? 84 : 108, easing:'cubic-bezier(.24,.68,.36,1)', fill:'forwards',
      });
      this.fade.onfinish = () => {
        old.remove();
        if (old === this.outgoing) this.outgoing = this.fade = null;
      };
    }
    const label = document.getElementById('quick-feedback');
    label.textContent = mode === 'hold' ? name + ' · 松开返回' : name;
    label.hidden = false;
    this.timer = setTimeout(() => { label.hidden = true; }, 720);
  },

  configure(settings) {
    const q = settings.quick;
    const handle = document.getElementById('dock-entrance');
    const tap = this.enabled('tap'), hold = this.enabled('hold');
    handle.classList.toggle('quick-enabled', tap || hold);
    handle.setAttribute('aria-label', [
      '双击选择布局，内滑打开控制舱', tap ? '轻点切换到' + q.name : '轻点打开控制舱', hold ? '按住临时使用' + q.name : '长按可移动把手',
    ].filter(Boolean).join('，'));
    if (!q || document.getElementById('settings-sheet').hidden) return;
    for (const key of ['tap','hold','haptic']) document.getElementById('quick-' + key).checked = q[key];
    const target = document.getElementById('quick-target');
    target.value = q.binding;
    const edge = document.getElementById('quick-edge');
    const pos = settings.dockHandlePositions[ControlDock.orientation()];
    edge.value = pos.edge || DockGesture.snap(pos, innerWidth, innerHeight).edge;
    ChoicePicker.sync(edge);
    ChoicePicker.sync(target);
    document.getElementById('quick-pair').textContent = q.sourceName + (q.target ? ' · 切换到' + q.name : ' · 暂无快捷目标');
    const help = settings.dockEntryVisible === false ? '显示控制舱入口后可使用快切。' :
      !q.target ? (q.binding === 'back' ? '尚无来源，请先在控制舱切换一次。' :
      q.binding === 'auto' ? '暂无上一布局。请先在「我的布局」或控制舱切换一次。' : '原目标已删除，请重新选择。') :
      [tap ? '轻点切换布局。' : '轻点打开控制舱。', hold ? '按住切换，松开返回。' : '长按可拖动把手。'].join('');
    document.getElementById('quick-help').textContent = help + (settings.dockEntryVisible === false ? '' : '双击把手可滑选布局。');
  },

  options(layouts) {
    const q = ControlDock.settings.quick;
    const target = document.getElementById('quick-target');
    const choices = [new Option('自动（上一布局）','auto'), new Option('返回来源布局','back')];
    const counts = new Map();
    for (const item of layouts.items) counts.set(item.name,(counts.get(item.name)||0)+1);
    layouts.items.forEach((item,index) => {
      if (item.id === q.source) return;
      const label = counts.get(item.name)>1 ? item.name + ' · ' + (index+1) : item.name;
      choices.push(new Option(label, 'id:' + item.id));
    });
    if (!choices.some(opt => opt.value === q.binding)) choices.push(new Option('目标已删除',q.binding));
    target.replaceChildren(...choices);
    this.configure(ControlDock.settings);
  },

  disable(value) {
    for (const el of document.querySelectorAll('#settings-sheet [id^="quick-"]:is(select,input)')) {
      el.disabled = value;
      if (el.tagName === 'SELECT') ChoicePicker.sync(el);
    }
  },

  init() {
    const handle = document.getElementById('dock-entrance');
    const stopTap = () => handle.classList.remove('quick-tapped');
    handle.addEventListener('pointerdown', stopTap);
    handle.addEventListener('animationend', event => {
      if (event.animationName === 'quick-kick' && !event.pseudoElement) stopTap();
    });
    const positions = {left:[0,.27],right:[1,.27],top:[.5,0],bottom:[.5,1]};
    for (const key of ['edge','target','tap','hold','haptic']) {
      const el = document.getElementById('quick-' + key);
      el.onchange = async () => {
        Settings.setDisabled(true);
        const msg = document.getElementById('settings-msg');
        msg.textContent = '';
        try {
          let settings;
          if (key === 'edge') {
            const [x,y] = positions[el.value];
            const orientation = ControlDock.orientation();
            settings = await Bridge.call('setDockPosition',{orientation,edge:el.value,x,
              y:orientation==='landscape' && el.value==='right' ? .13 : y});
          } else {
            const source = ControlDock.settings.quick.source;
            const change = key === 'target' ? {binding:el.value} : {[key]:el.checked};
            settings = await Bridge.call('setQuickSettings',{source,...change});
          }
          ControlDock.configure(settings);
        } catch (error) {
          this.configure(ControlDock.settings);
          msg.textContent = '保存失败：' + error.message;
        } finally { Settings.setDisabled(false); }
      };
    }
    window.addEventListener('keypad-insets', () => {
      if (!document.getElementById('settings-sheet').hidden && ControlDock.settings.quick)
        this.configure(ControlDock.settings);
    });
  },
};
