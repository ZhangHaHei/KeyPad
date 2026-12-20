// A compact list on the same native pause/switch/resume boundary as the control dock.
const LayoutPicker = {
  clamp(value, min, max) { return Math.max(min, Math.min(value, max)); },

  init() {
    const layer = this.layer = document.getElementById('layout-picker');
    const list = this.list = document.getElementById('layout-options');
    layer.addEventListener('touchstart', e => { if (e.cancelable) e.preventDefault(); }, {passive:false});
    layer.addEventListener('pointerdown', e => {
      if (ControlDock.phase !== 'picking' || this.drag || e.button !== 0) return;
      e.preventDefault();
      if (e.target === layer) { this.close(); return; }
      this.capture(e.pointerId, e.clientX, e.clientY, false);
      this.atY(e.clientY);
    });
    layer.addEventListener('pointermove', e => {
      if (this.drag?.id === e.pointerId) this.move(e.clientX,e.clientY);
    });
    layer.addEventListener('pointerup', e => {
      const drag = this.drag;
      if (drag?.id !== e.pointerId) return;
      this.move(e.clientX,e.clientY);
      this.release();
      if (drag.fromGrip && !drag.moved) return; // Two taps: keep the list open.
      const rect = list.getBoundingClientRect();
      const outside = e.clientX < rect.left-60 || e.clientX > rect.right+60 ||
        e.clientY < rect.top-56 || e.clientY > rect.bottom+56;
      this.close(outside ? null : this.items[this.index].id);
    });
    for (const event of ['pointercancel','lostpointercapture']) {
      layer.addEventListener(event,e => { if (this.drag?.id === e.pointerId) this.close(); });
    }
    list.addEventListener('click', e => {
      const option = e.target.closest('[role=option]');
      if (option && e.detail === 0) this.close(this.items[Number(option.dataset.index)].id);
    });
    list.addEventListener('keydown', e => {
      if (this.drag) return;
      list.classList.remove('pointer-open');
      const targets = {ArrowDown:this.index+1, ArrowUp:this.index-1, Home:0, End:this.items.length-1};
      if (Object.prototype.hasOwnProperty.call(targets,e.key)) this.highlight(targets[e.key],true);
      else if (e.key === 'Enter' || e.key === ' ') this.close(this.items[this.index].id);
      else return;
      e.preventDefault();
    });
    window.addEventListener('resize', () => {
      if (ControlDock.phase !== 'picking') return;
      if (this.drag) this.close(); else this.position();
    });
    window.addEventListener('blur', () => { if (this.drag) this.close(); });
  },

  open(id,x,y) {
    const dock = ControlDock;
    if (dock.phase !== 'controlling' || Controller.entering || dock.temporary) return;
    if (!dock.layoutItems?.length) return dock.open();
    dock.cancelSnapAnimation();
    dock.handleGesture.cancelTap();
    dock.phase = 'picking';
    const revision = ++dock.revision;
    Controller.suspend();
    this.pause = Bridge.call('pauseController').then(() => true, () => false);
    this.pause.then(ok => {
      if (!ok && revision === dock.revision && dock.phase === 'picking') this.close();
    });
    this.items = Layouts.entries(dock.layoutItems);
    this.list.classList.toggle('pointer-open',id != null);
    this.current = this.items.findIndex(item => item.id === Controller.layoutId);
    this.render();
    Modal.open('layout-picker');
    this.position();
    if (id != null) this.capture(id,x,y,true);
  },

  render() {
    const paths = {
      keys:'M4 5h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2ZM6 9h.1M10 9h.1M14 9h.1M18 9h.1M6 12h.1M10 12h.1M14 12h.1M18 12h.1M9 15h6',
      gesture:'M5 9a5 5 0 1 1 9-3M8 14V6.5a1.5 1.5 0 0 1 3 0V11l6 1.4c1.9.5 2.8 1.8 2.5 3.7L18.5 21h-9L4 15.5a1.6 1.6 0 0 1 2.1-2.4L8 14Z',
      mouse:'M5 9a7 7 0 0 1 14 0v6a7 7 0 0 1-14 0ZM5 10h14M12 2v8',
    };
    this.cursor = document.createElement('div');
    this.cursor.className = 'picker-cursor';
    this.cursor.setAttribute('aria-hidden','true');
    this.rows = this.items.map((item,i) => {
      const row = document.createElement('div');
      row.id = 'picker-row-' + i;
      row.setAttribute('role','option');
      row.setAttribute('aria-selected','false');
      row.dataset.index = i;
      row.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' +
        (paths[item.icon] || paths.keys) + '"/></svg><span></span>';
      row.lastChild.textContent = item.displayName;
      if (i === this.current) row.setAttribute('aria-current','true');
      return row;
    });
    this.list.replaceChildren(this.cursor,...this.rows);
    this.index = null;
    this.highlight(this.current);
  },

  position() {
    const {list,layer} = this;
    const handle = document.getElementById('dock-entrance');
    const r = handle.getBoundingClientRect();
    const edge = handle.dataset.edge;
    const pad = getComputedStyle(layer);
    const left = parseFloat(pad.paddingLeft), top = parseFloat(pad.paddingTop);
    const right = layer.clientWidth - parseFloat(pad.paddingRight);
    const bottom = layer.clientHeight - parseFloat(pad.paddingBottom);
    this.height = this.rows[0].offsetHeight;
    const count = Math.max(1,Math.min(7, this.rows.length, Math.floor((bottom-top-14)/this.height)));
    list.style.height = Math.min(bottom-top,count*this.height+14)+'px';
    list.style.maxWidth = (right-left)+'px';
    list.scrollTop = (this.index-Math.floor(count/2))*this.height;
    const x = edge==='left' ? r.right-9 : edge==='right' ? r.left+9-list.offsetWidth :
      r.left+(r.width-list.offsetWidth)/2;
    const y = edge==='top' ? r.bottom-12 : edge==='bottom' ? r.top+12-list.offsetHeight :
      r.top+r.height/2-7-(this.index+.5)*this.height+list.scrollTop;
    list.style.left = this.clamp(x,left,right-list.offsetWidth)+'px';
    list.style.top = this.clamp(y,top,bottom-list.offsetHeight)+'px';
    list.dataset.edge = edge;
  },

  highlight(index, reveal=false) {
    index = this.clamp(index,0,this.rows.length-1);
    if (this.index != null) this.rows[this.index].setAttribute('aria-selected','false');
    this.index = index;
    const row = this.rows[index];
    row.setAttribute('aria-selected','true');
    this.list.setAttribute('aria-activedescendant',row.id);
    this.cursor.style.transform = 'translateY(' + index*100 + '%)';
    if (reveal) row.scrollIntoView({block:'nearest'});
  },

  capture(id,x,y,fromGrip) {
    this.layer.setPointerCapture(id);
    this.drag = {id,x,y,fromGrip,moved:false,anchor:this.current};
  },
  release() {
    const drag = this.drag;
    this.drag = null;
    clearInterval(this.scrollTimer);
    this.scrollDirection = 0;
    if (drag && this.layer.hasPointerCapture(drag.id)) this.layer.releasePointerCapture(drag.id);
  },
  atY(y) {
    const top = this.list.getBoundingClientRect().top+7;
    this.highlight(Math.floor((y-top+this.list.scrollTop)/this.height));
  },
  move(x,y) {
    const drag = this.drag;
    if (!drag.moved && Math.hypot(x-drag.x,y-drag.y)<=8) return;
    drag.moved = true;
    const r = this.list.getBoundingClientRect();
    const beside = drag.fromGrip && (x<r.left || x>r.right);
    if (beside) this.highlight(drag.anchor+Math.round((y-drag.y)/this.height),true);
    else this.atY(y);
    // Hold near a boundary to reach layouts beyond the visible rows.
    const dir = y<r.top+17 ? -1 : y>r.bottom-17 ? 1 : 0;
    if (dir === this.scrollDirection) return;
    clearInterval(this.scrollTimer);
    this.scrollDirection = dir;
    if (dir && this.list.scrollHeight>this.list.clientHeight) {
      this.scrollTimer = setInterval(()=>{
        const before = this.index;
        this.highlight(this.index+dir,true);
        // Keep the finger aligned with the scrolled row on the final pointerup.
        if (beside) drag.anchor += this.index-before;
      },175);
    }
  },

  dismiss() {
    this.release();
    if (Modal.top()==='layout-picker') Modal.close('layout-picker');
  },
  async close(target=null) {
    const dock = ControlDock;
    if (dock.phase !== 'picking') return;
    const revision = dock.revision;
    dock.phase = 'pick-closing';
    this.release();
    const paused = await this.pause;
    if (revision !== dock.revision) return;
    let changed = false, error = paused ? '' : '暂停输入失败，请重试';
    if (paused && target && target !== Controller.layoutId) {
      try {
        await Bridge.call('switchControlLayout',{layoutId:target});
        if (revision !== dock.revision) return;
        dock.recent = [target,...dock.recent.filter(id=>id!==target)].slice(0,256);
        changed = true;
      } catch (e) { error = '切换失败：' + e.message; }
    }
    if (revision !== dock.revision) return;
    const ok = await Controller.enter();
    if (!ok || revision !== dock.revision) return;
    this.dismiss();
    dock.phase = 'controlling';
    if (changed) QuickSwitch.present(null,Controller.layoutName,'pick');
    if (error) dock.handleMessage(error);
  },
};
if (typeof module !== 'undefined') module.exports = LayoutPicker;
