// Presentation and coordination only. Native pause/session boundaries own HID safety.
const DockGesture = {
  openDistance: 28,
  result(dx, dy, direction, tap = true) {
    if (direction * dy >= this.openDistance && Math.abs(dy) > Math.abs(dx)) return true;
    return tap && Math.hypot(dx, dy) <= 10;
  },
  position(value) {
    return value && Number.isFinite(value.x) && Number.isFinite(value.y) && value.x >= 0 && value.x <= 1 && value.y >= 0 && value.y <= 1
      ? {x:value.x,y:value.y,...(['top','bottom','left','right'].includes(value.edge)?{edge:value.edge}:{})} : {x:.5,y:0};
  },
  snap(value,width,height,handleWidth=96,handleHeight=48) {
    const p=this.position(value),tx=Math.max(0,width-handleWidth),ty=Math.max(0,height-handleHeight);
    const distances=[['top',p.y*ty],['bottom',(1-p.y)*ty],['left',p.x*tx],['right',(1-p.x)*tx]];
    const edge=distances.reduce((a,b)=>b[1]<a[1]?b:a)[0];
    const side=edge==='left'||edge==='right',w=side?48:96,h=side?96:48;
    const centerX=p.x*tx+handleWidth/2,centerY=p.y*ty+handleHeight/2;
    const result=this.normalise(centerX-w/2,centerY-h/2,width,height,w,h);
    if(side)result.x=edge==='left'?0:1;else result.y=edge==='top'?0:1;
    return {...result,edge};
  },
  inward(edge,dx,dy) {
    const side=edge==='left'||edge==='right';
    const distance=(side?dx:dy)*(edge==='right'||edge==='bottom'?-1:1);
    return distance>Math.abs(side?dy:dx)?distance:0;
  },
  edgeResult(edge,dx,dy,tap=true) {
    return this.inward(edge,dx,dy)>=this.openDistance || (tap && Math.hypot(dx,dy)<=10);
  },
  progress(edge,dx,dy) {
    // Keep the entire tap tolerance free of swipe hints.
    return Math.max(0,Math.min(1,(this.inward(edge,dx,dy)-10)/(this.openDistance-10)));
  },
  normalise(left, top, width, height, handleWidth, handleHeight) {
    const travelX = Math.max(0,width-handleWidth), travelY = Math.max(0,height-handleHeight);
    return {x:travelX ? Math.max(0,Math.min(1,left/travelX)) : 0, y:travelY ? Math.max(0,Math.min(1,top/travelY)) : 0};
  },
};

// Small recogniser shared by the entrance and its regression tests; no HID work here.
function DockHandleGesture({activate,start,move,end,doubleTap,tapFeedback=()=>{},quickHold=()=>false,press=()=>{},preview=()=>{},allowTap=()=>true,swipe=(dx,dy,tap)=>DockGesture.result(dx,dy,1,tap),setTimer=setTimeout,clearTimer=clearTimeout}) {
  let touch=null;
  let tapTimer=null;
  const cancelTap=()=>{
    if(tapTimer===null)return;
    clearTimer(tapTimer);tapTimer=null;
    tapFeedback(false);
  };
  const stopTimer=()=>{if(touch) {clearTimer(touch.timer);touch.timer=null;}};
  const cancel=(resume=true)=>{
    cancelTap();
    if(!touch)return;
    stopTimer();const current=touch;touch=null;press(false);
    if(current.dragging)end(true,resume,current.quick);
  };
  return {
    down(id,x,y,canHold=true) {
      if(touch){cancel();return false;}
      if(tapTimer!==null){
        cancelTap();
        doubleTap(id,x,y);
        return false; // The popup captures this second contact, including its release.
      }
      touch={id,x,y,dragging:false,distance:0,timer:null,quick:quickHold()};
      press(true);
      if(canHold) touch.timer=setTimer(()=>{
        if(!touch)return;
        touch.timer=null;touch.dragging=true;start(touch.quick);
      },touch.quick ? 210 : 500);
      return true;
    },
    move(id,x,y) {
      if(!touch || touch.id!==id)return;
      const dx=x-touch.x,dy=y-touch.y;
      touch.distance=Math.max(touch.distance,Math.hypot(dx,dy));
      if(touch.dragging) { if (!touch.quick) move(dx,dy); }
      else if(touch.distance>8) { stopTimer();preview(dx,dy); }
    },
    up(id,x,y) {
      if(!touch || touch.id!==id)return;
      this.move(id,x,y);stopTimer();const current=touch;touch=null;
      press(false);
      if(current.dragging)end(false,true,current.quick);
      else if(swipe(x-current.x,y-current.y,allowTap() && current.distance<=10)){
        if(current.distance<=10 && doubleTap){
          // Acknowledge contact now. Only a confirmed tap can change the HID mapping.
          tapFeedback(true);
          tapTimer=setTimer(()=>{cancelTap();activate(true);},230);
        }else activate(current.distance<=10);
      }
    },
    cancel, cancelTap, owns:id=>touch?.id===id, pending:()=>tapTimer!==null || (!!touch && touch.quick && !touch.dragging),
  };
}
const DockThumbnails = {
  cache: new Map(),
  svg(item, orientation) {
    const theme = Appearance.settings.enabled ? Appearance.themes[Appearance.settings.themeId] : null;
    const signature = JSON.stringify([orientation, theme, item.buttons]);
    if (this.cache.get(item.id)?.signature === signature) return this.cache.get(item.id).node.cloneNode(true);
    const ns = 'http://www.w3.org/2000/svg';
    const node = document.createElementNS(ns, 'svg');
    const width = orientation === 'landscape' ? 150 : 72, height = 100;
    node.setAttribute('viewBox', `0 0 ${width} ${height}`);
    node.setAttribute('aria-hidden', 'true'); node.classList.add('dock-mini');
    const rect = (x,y,w,h,fill,r=3,opacity=1) => {
      const el = document.createElementNS(ns, 'rect');
      for (const [k,v] of Object.entries({x,y,width:w,height:h,rx:r,fill,opacity})) el.setAttribute(k,String(v));
      if (node.firstChild) {
        el.setAttribute('stroke', theme?.text || '#392e26');
        el.setAttribute('stroke-opacity', '.65');
        el.setAttribute('vector-effect', 'non-scaling-stroke');
      }
      node.append(el);
    };
    rect(0,0,width,height,theme?.background || '#e9dfcd',6);
    // Same normalised geometry and custom colours as the actual orientation.
    for (const b of item.buttons) {
      const x=b.x*width,y=b.y*height,w=b.width*width,h=b.height*height;
      const role=b.kind==='gesture' || b.kind==='touchpad' ? 'gestureFace' : b.kind==='relative_slider' ? 'sliderFace' : 'keyFace';
      const color=b.customColor || !theme ? b.color : theme[role];
      rect(x,y,w,h,color,Math.min(w/2,h/2,b.corner*14),b.opacity);
      if (b.kind==='touchpad' && b.touchpad?.showMouseButtons) {
        rect(x+w*.04,y+h*.79,w*.43,h*.16,theme?.keyFace || '#f8efdb');
        rect(x+w*.53,y+h*.79,w*.43,h*.16,theme?.actionFace || '#b9c8da');
      } else if (b.kind==='relative_slider') {
        rect(x+w*.4,y+h*.46,w*.2,h*.08,theme?.sliderInk || '#546479',2);
      }
    }
    if (this.cache.size >= 256 && !this.cache.has(item.id)) this.cache.delete(this.cache.keys().next().value);
    this.cache.set(item.id,{signature,node});
    return node.cloneNode(true);
  },
};

const ControlDock = {
  phase: 'exited', revision: 0, settings: {}, data: null, recent: [], temporary: false,
  configure(settings) {
    this.settings = settings;
    document.getElementById('controller').dataset.dockEntryVisible=String(settings.dockEntryVisible!==false);
    document.getElementById('dock-entry-visible').checked=settings.dockEntryVisible!==false;
    document.getElementById('dock-haptic').checked=Boolean(settings.dockHapticEnabled);
    QuickSwitch.configure(settings);
    this.placeHandle();
  },
  entered(layout, paused) {
    if (layout.layoutItems) this.layoutItems = layout.layoutItems;
    if (this.phase === 'exited') {
      this.phase = 'controlling';
    }
    this.placeHandle();
  },
  orientation() { return window.KeyPadViewport?.orientation() || (window.innerWidth > window.innerHeight ? 'landscape' : 'portrait'); },
  placeHandle(position) {
    const el=document.getElementById('dock-entrance');
    if(!el.offsetWidth)return;
    const saved=DockGesture.position(position || this.settings.dockHandlePositions?.[this.orientation()]);
    const value=position ? saved : saved.edge ? saved : DockGesture.snap(saved,window.innerWidth,window.innerHeight);
    el.dataset.edge=position ? (this.handleDrag?.edge || el.dataset.edge || 'top') : value.edge;

    el.style.left=Math.max(0,window.innerWidth-el.offsetWidth)*value.x+'px';
    el.style.top=Math.max(0,window.innerHeight-el.offsetHeight)*value.y+'px';
  },
  hideEntrance(hidden) { document.getElementById('controller').classList.toggle('dock-active',hidden); },
  loading(value) {
    document.getElementById('dock-loading').hidden = !value;
    document.getElementById('dock-actions').hidden = value;
  },
  cancelSnapAnimation() {
    this.snapAnimation?.cancel();
    this.snapAnimation=null;
  },
  animateSnap(from,fromEdge) {
    this.cancelSnapAnimation();
    const duration=this.motionDuration(600);
    if(!duration || !from)return;
    const el=document.getElementById('dock-entrance'),line=el.querySelector('i');
    if(!line?.animate)return;
    const to=line.getBoundingClientRect(),base=getComputedStyle(line).transform;
    const dx=from.x+from.width/2-to.x-to.width/2,dy=from.y+from.height/2-to.y-to.height/2;
    const vertical=edge=>edge==='left'||edge==='right';
    const angle=vertical(fromEdge)===vertical(el.dataset.edge)?0:vertical(el.dataset.edge)?-90:90;
    const inward={left:[4,0],right:[-4,0],top:[0,4],bottom:[0,-4]}[el.dataset.edge];
    const transform=(x,y,rotation=0)=>`translate(${x}px,${y}px) ${base==='none'?'':base} rotate(${rotation}deg)`;
    const animation=line.animate([
      {transform:transform(dx,dy,angle),opacity:.85,offset:0},
      {transform:transform(0,0),opacity:.7,offset:.72},
      {transform:transform(...inward),opacity:.55,offset:.88},
      {transform:transform(0,0),opacity:1,offset:1},
    ],{duration,easing:'cubic-bezier(.2,.75,.25,1)'});
    this.snapAnimation=animation;
    animation.onfinish=()=>{if(this.snapAnimation===animation)this.snapAnimation=null;};
  },
  handleMessage(message) {
    const el=document.getElementById('dock-handle-message');
    el.textContent=message;el.hidden=false;
    clearTimeout(this.messageTimer);this.messageTimer=setTimeout(()=>{el.hidden=true;},2400);
  },
  startHandleDrag() {
    if(this.phase!=='controlling')return;
    this.cancelSnapAnimation();
    const el=document.getElementById('dock-entrance'),rect=el.getBoundingClientRect();
    this.handleDrag={orientation:this.orientation(),left:rect.left,top:rect.top,width:el.offsetWidth,height:el.offsetHeight,edge:el.dataset.edge};
    this.phase='positioning';
    Controller.suspend();document.getElementById('pad').inert=true;
    el.classList.add('dock-dragging');
    Bridge.call('pauseController').catch(()=>{if(this.phase==='positioning')this.handleMessage('暂时无法调整位置，请重试');});
  },
  moveHandleDrag(dx,dy) {
    const drag=this.handleDrag;if(!drag || this.phase!=='positioning')return;
    drag.position=DockGesture.normalise(drag.left+dx,drag.top+dy,window.innerWidth,window.innerHeight,drag.width,drag.height);
    this.placeHandle(drag.position);
  },
  endHandleDrag(cancelled,resume) {
    const drag=this.handleDrag;if(!drag)return;
    const releasedLine=document.getElementById('dock-entrance').querySelector('i').getBoundingClientRect();
    this.handleDrag=null;
    document.getElementById('dock-entrance').classList.remove('dock-dragging');
    if(!cancelled && drag.position) {
      drag.position=DockGesture.snap(drag.position,window.innerWidth,window.innerHeight,drag.width,drag.height);
      this.settings.dockHandlePositions={...this.settings.dockHandlePositions,[drag.orientation]:drag.position};
      // Enqueue persistence before the fresh controller reads settings. No animation wait.
      Bridge.call('setDockPosition',{orientation:drag.orientation,...drag.position}).catch(error=>this.handleMessage('位置未保存：'+error.message));
    }
    this.placeHandle();
    if(!cancelled && drag.position)this.animateSnap(releasedLine,drag.edge);
    if(this.phase==='positioning') {
      this.phase='controlling';
      document.getElementById('pad').inert=false;
      if(resume)Controller.enter();
    }
  },
  motionDuration(ms) {
    return !Appearance.settings.animationsEnabled || window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : ms;
  },
  async rotate() {
    if (this.phase === 'picking' || this.phase === 'pick-closing') {
      await LayoutPicker.close();
      return;
    }
    this.cancelSnapAnimation();
    this.handleGesture?.cancel(false);
    const wasOpen = this.phase !== 'controlling';
    const revision = ++this.revision;
    this.loading(false);
    this.hideEntrance(wasOpen);
    Controller.suspend();
    document.getElementById('pad').inert = true;
    await Bridge.call('pauseController');
    if (revision !== this.revision) return;
    if (!wasOpen) { await Controller.enter(); return; }
    document.getElementById('control-dock').classList.remove('dock-closing');
    await Controller.enter({paused:true});
    const data = await Bridge.call('getControlLayouts');
    if (revision !== this.revision) return;
    this.data = data;
    if (this.phase !== 'management') this.phase = 'open';
    this.render();
  },
  async open() {
    this.cancelSnapAnimation();
    this.handleGesture?.cancel(false);
    if (this.phase !== 'controlling') return;
    const revision = ++this.revision;
    this.phase = 'opening';
    this.hideEntrance(true);
    Controller.suspend();
    document.getElementById('pad').inert = true;
    const pause = Bridge.call('pauseController', { haptic: true });
    const error = document.getElementById('dock-error');
    error.textContent = '';
    error.classList.remove('is-error');
    this.data = null;
    this.loading(true);
    this.disable(true);
    document.getElementById('dock-layouts').replaceChildren();
    document.getElementById('control-dock').classList.remove('dock-closing');
    Modal.open('control-dock');
    try {
      await pause;
      if (revision !== this.revision) return;
      const data = await Bridge.call('getControlLayouts');
      if (revision !== this.revision) return;
      this.data = data;
      this.phase = 'open';
      this.render();
    } catch (e) {
      if (revision !== this.revision) return;
      this.phase = 'open';
      error.classList.add('is-error');
      error.textContent = '控制已暂停：' + e.message;
    } finally {
      if (revision === this.revision) {
        this.loading(false);
        this.disable(false);
      }
    }
  },
  disable(value) {
    for (const el of document.querySelectorAll('#control-dock button')) el.disabled = value;
    if (!value) document.getElementById('dock-previous').disabled = !this.data?.items.some(item => item.id === this.data.previous);
  },
  render() {
    const list = document.getElementById('dock-layouts'); list.replaceChildren();
    const activeIds = new Set(this.data.items.map(item => item.id));
    for (const id of DockThumbnails.cache.keys()) if (!activeIds.has(id)) DockThumbnails.cache.delete(id);
    const items = [...this.data.items].sort((a,b) => {
      const rank = item => item.id === this.data.selected ? -2 : this.recent.indexOf(item.id) < 0 ? 999 : this.recent.indexOf(item.id);
      return rank(a)-rank(b);
    });
    for (const item of items) {
      const button = document.createElement('button'); button.className = 'dock-card';
      const selected = item.id === this.data.selected;
      button.setAttribute('aria-current',String(selected)); button.setAttribute('aria-label',item.name + (selected ? '，当前布局' : '，切换布局'));
      button.title = item.name; button.dataset.layoutId = item.id;
      const types = new Set(item.buttons.map(b => b.kind));
      button.dataset.tone = types.has('touchpad') ? 'action' : types.has('gesture') ? 'gesture' : types.has('relative_slider') ? 'accent' : 'key';
      button.append(DockThumbnails.svg(item,this.data.orientation));
      const text = document.createElement('span'); text.className = 'dock-card-text';
      const name = document.createElement('b'); name.textContent = item.name;
      const state = document.createElement('small'); state.textContent = selected ? '✓ 当前布局' : '点击切换';
      text.append(name,state); button.append(text);
      button.addEventListener('click',() => this.select(item.id)); list.append(button);
    }
    this.disable(false);
  },
  async select(id) {
    if (this.phase !== 'open' || !this.data?.items.some(item => item.id === id)) return;
    const revision = this.revision;
    this.phase = 'switching'; this.disable(true);
    try {
      if (id !== this.data.selected) {
        await Bridge.call('switchControlLayout',{layoutId:id});
        if (revision !== this.revision) return;
        this.recent = [id,...this.recent.filter(value => value !== id)].slice(0,256);
      }
      this.phase = 'open'; await this.close(true);
    } catch (error) {
      if (revision !== this.revision) return;
      this.phase = 'open'; this.disable(false);
      document.getElementById('dock-error').classList.add('is-error');
      document.getElementById('dock-error').textContent = '切换失败：' + error.message;
    }
  },
  async close(changed = false) {
    if (this.phase !== 'open') return;
    const revision = ++this.revision;
    this.phase = 'closing'; this.disable(true);
    document.getElementById('control-dock').classList.add('dock-closing');
    // Timer is independent of transition/animation events (including animation cancellation).
    await new Promise(resolve => setTimeout(resolve,this.motionDuration(180)));
    if (revision !== this.revision) return;
    const ok = await Controller.enter();
    if (revision !== this.revision) return;
    Modal.close('control-dock');
    document.getElementById('control-dock').classList.remove('dock-closing');
    this.phase = ok ? 'controlling' : 'exited';
    this.hideEntrance(false);
    if (changed && ok) {
      const pad = document.getElementById('pad'); pad.classList.remove('dock-layout-enter');
      void pad.offsetWidth; pad.classList.add('dock-layout-enter');
    }
  },
  async manage(action) {
    if (this.phase !== 'open') return;
    this.phase = 'management'; ++this.revision;
    if (action === 'settings') { this.management = 'settings'; await Settings.open(); return; }
    Modal.close('control-dock');
    document.getElementById('controller').hidden = true;
    Editor.returnToController = true;
    const ok = await Editor.enter();
    if (!ok) { Editor.returnToController = false; await this.returnFromEditor(); }
  },
  settingsClosed() {
    if (this.management !== 'settings') return;
    this.management = null; this.phase = 'open';
    if (this.data) this.render();
  },
  async returnFromEditor() {
    this.phase = 'controlling'; DockThumbnails.cache.clear();
    const ok = await Controller.enter({paused:true});
    if (ok) await this.open();
    else this.phase = 'exited';
  },
  async exit() {
    if (!['open','opening'].includes(this.phase)) return;
    this.reset(); await Controller.exit();
  },
  reset() {
    if (this.phase === 'picking' || this.phase === 'pick-closing') LayoutPicker.dismiss();
    this.cancelSnapAnimation();
    this.handleGesture?.cancel(false);
    this.loading(false);
    this.hideEntrance(false);
    ++this.revision; this.phase = 'exited'; this.management = null; this.data = null;
    if (typeof Modal !== 'undefined' && Modal.top() === 'control-dock') Modal.close('control-dock');
  },
  status(state) {
    const connected = state === 'CONNECTED';
    const el = document.getElementById('dock-status');
    const label = connected ? '已连接' : state === 'CONNECTING' ? '连接中' : '未连接';
    if (el.textContent !== label) {
      el.textContent = label;
      el.setAttribute('aria-label', connected ? '已连接，查看设备连接' : '连接设备，' + label);
    }
    el.classList.toggle('connected',connected);
    const context = document.getElementById('dock-context');
    const host = ControlState.host;
    const message = !connected ? '未连接设备 · 点右上角连接电脑'
      : Controller.previewOnly ? '仅预览，不发送 · ' + host
      : Controller.approvedConnection ? '控制目标 · ' + host : '输入已暂停 · ' + host;
    if (context.textContent !== message) context.textContent = message;
    context.hidden = false;
  },
  init() {
    const bindHandle = (el,direction,fn,allowTap = () => true) => {
      let touch = null;
      el.addEventListener('pointerdown',e => {
        if (touch || e.button !== 0) return;
        e.preventDefault(); touch={id:e.pointerId,x:e.clientX,y:e.clientY}; el.setPointerCapture(e.pointerId);
      });
      el.addEventListener('pointerup',e => {
        if (!touch || touch.id !== e.pointerId) return;
        const {x,y}=touch; touch=null;
        if (DockGesture.result(e.clientX-x,e.clientY-y,direction,allowTap())) fn();
      });
      for (const type of ['pointercancel','lostpointercapture']) el.addEventListener(type,() => {touch=null;});
      el.addEventListener('click',e => { if (e.detail===0) fn(); });
    };
    const entrance=document.getElementById('dock-entrance');
    this.handleGesture=DockHandleGesture({
      doubleTap:(id,x,y)=>LayoutPicker.open(id,x,y),
      tapFeedback:pending=>entrance.classList.toggle('quick-tapped',pending && QuickSwitch.enabled('tap')),
      quickHold:()=>QuickSwitch.enabled('hold'),
      press:value=>{
        entrance.classList.toggle('quick-pressed',value);
        if(!value)entrance.style.removeProperty('--dock-pull');
      },
      preview:(dx,dy)=>entrance.style.setProperty('--dock-pull',DockGesture.progress(entrance.dataset.edge,dx,dy)),
      activate:tap=>tap && QuickSwitch.enabled('tap') ? QuickSwitch.change('tap') : this.open(),
      start:quick=>quick ? QuickSwitch.change('hold') : this.startHandleDrag(),
      move:(dx,dy)=>this.moveHandleDrag(dx,dy),
      end:(cancelled,resume,quick)=>{
        if(!quick) this.endHandleDrag(cancelled,resume);
        else if(this.temporary) {
          this.temporary=false;
          entrance.classList.remove('quick-held');
          if(resume) QuickSwitch.change('return');
        }
      },
      swipe:(dx,dy,tap)=>DockGesture.edgeResult(entrance.dataset.edge,dx,dy,tap),
    });
    entrance.addEventListener('pointerdown',e=>{
      if(this.phase!=='controlling' || Controller.entering || this.temporary || e.button!==0)return;
      e.preventDefault();
      if(this.handleGesture.down(e.pointerId,e.clientX,e.clientY))entrance.setPointerCapture(e.pointerId);
    });
    entrance.addEventListener('pointermove',e=>this.handleGesture.move(e.pointerId,e.clientX,e.clientY));
    // A second finger arriving before the hold is recognised must not press a source key.
    document.getElementById('pad').addEventListener('pointerdown',e=>{
      if(this.handleGesture.pending()) { e.preventDefault(); e.stopPropagation(); }
    },true);
    entrance.addEventListener('pointerup',e=>this.handleGesture.up(e.pointerId,e.clientX,e.clientY));
    for(const type of ['pointercancel','lostpointercapture'])entrance.addEventListener(type,e=>{
      if(this.handleGesture.owns(e.pointerId))this.handleGesture.cancel();
    });
    entrance.addEventListener('click',e=>{if(e.detail===0)this.open();});
    entrance.addEventListener('keydown',e=>{
      if(e.key==='ArrowDown' && !e.repeat) { e.preventDefault(); LayoutPicker.open(); }
    });
    window.addEventListener('blur',()=>this.handleGesture.cancel());
    window.addEventListener('resize',()=>{this.handleGesture.cancel();this.placeHandle();});
    document.addEventListener('visibilitychange',()=>{if(document.hidden)this.handleGesture.cancel();});
    bindHandle(document.getElementById('dock-close'),-1,() => this.close());
    const corner=document.getElementById('dock-corner'); let timer=null, point=null;
    const cancel=()=>{clearTimeout(timer);timer=null;point=null;};
    corner.tabIndex = 0;
    corner.addEventListener('click', e => { if (e.detail === 0) this.open(); });
    corner.addEventListener('pointerdown',e => {
      if (this.settings.dockEntryVisible!==false || e.button!==0) return;
      cancel(); point={x:e.clientX,y:e.clientY};corner.setPointerCapture(e.pointerId);
      timer=setTimeout(()=>{cancel();this.open();},600);
    });
    corner.addEventListener('pointermove',e=>{if(point && Math.hypot(e.clientX-point.x,e.clientY-point.y)>8)cancel();});
    for (const type of ['pointerup','pointercancel','lostpointercapture']) corner.addEventListener(type,cancel);
    window.addEventListener('blur',cancel); window.addEventListener('resize',cancel);
    document.getElementById('dock-previous').onclick=()=>this.select(this.data?.previous);
    document.getElementById('dock-edit').onclick=()=>this.manage('edit');
    document.getElementById('dock-settings').onclick=()=>this.manage('settings');
    document.getElementById('dock-status').onclick=()=>{if(this.phase==='open')openConnection();};
    for (const [id,key] of [['dock-entry-visible','dockEntryVisible'],['dock-haptic','dockHapticEnabled']]) {
      document.getElementById(id).onchange=async e=>{
        const el=e.target; el.disabled=true;
        try { this.configure(await Bridge.call('setDockSettings',{[key]:el.tagName==='SELECT'?el.value:el.checked})); }
        catch(error){this.configure(this.settings);document.getElementById('settings-msg').textContent=error.message;}
        finally {el.disabled=false;if(el.tagName==='SELECT')ChoicePicker.sync(el);}
      };
    }
  },
};
if (typeof module !== 'undefined') module.exports={DockGesture,DockHandleGesture,DockThumbnails,ControlDock};
