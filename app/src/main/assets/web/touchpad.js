// Gesture recognition uses CSS logical pixels; HID transport and rendering are supplied by the caller.
(function (root) {
  'use strict';
  function TouchpadInteraction(options) {
    const config = { pointerSensitivity: 2.5, scrollStepDp: 16, naturalScroll: true,
      tapToClick: true, twoFingerRightClick: true, longPressToDrag: false, horizontalScroll: true,
      pointerAcceleration: false, pinchEnabled: false, ...options.config };
    const now = options.now || (() => performance.now());
    const held = options.leftHeld || (() => false);
    const setTimer = options.setTimeout || setTimeout;
    const clearTimer = options.clearTimeout || clearTimeout;
    const points = new Map();
    let mode = 'idle', started = 0, twoTap = false, everTwo = false, tapValid = false;
    let centerStart = null, centerLast = null, distanceStart = 0, distanceLast = 0;
    let scrollRemainder = 0, pinchRemainder = 0, axis = null, lastMoveAt = 0;
    let dragPointer = null;
    let holdTimer = null, holdGeneration = 0;
    let pendingTwoAt = null, discretePinchSent = false;
    const centroid = () => {
      const values = [...points.values()];
      return { x: values.reduce((s,p) => s+p.x,0)/values.length, y: values.reduce((s,p) => s+p.y,0)/values.length };
    };
    const distance = () => { const p=[...points.values()]; return Math.hypot(p[0].x-p[1].x,p[0].y-p[1].y); };
    function releaseDrag() {
      if (dragPointer === null) return;
      const id=dragPointer; dragPointer=null; options.onDragEnd?.(id);
    }
    function feedback() { options.onState?.({ mode, points: [...points.entries()].map(([id,p]) => ({id,x:p.x,y:p.y})) }); }
    function cancelHold() {
      holdGeneration++;
      if (holdTimer !== null) clearTimer(holdTimer);
      holdTimer=null;
    }
    function armHold(id) {
      cancelHold();
      if (!config.longPressToDrag || held()) return;
      const generation=holdGeneration;
      holdTimer=setTimer(() => {
        if (generation!==holdGeneration) return;
        holdTimer=null;
        const point=points.get(id);
        if (!point || points.size!==1 || mode!=='pending' || point.distance>3 || held()) return;
        mode='dragging'; tapValid=false; dragPointer=id; lastMoveAt=now();
        point.sx=point.x; point.sy=point.y;
        options.onDragStart?.(id); feedback();
      },500);
    }
    function reset() {
      cancelHold();
      releaseDrag(); points.clear(); mode='idle'; tapValid=false; twoTap=false; everTwo=false;
      scrollRemainder=0; pinchRemainder=0; axis=null; pendingTwoAt=null;
      options.onEnd?.(); feedback();
    }
    function block() { cancelHold(); releaseDrag(); mode='blocked'; tapValid=false; twoTap=false; options.onEnd?.(); }
    function motion(dx,dy) {
      const time=now(), elapsed=Math.max(4,Math.min(40,time-lastMoveAt)); lastMoveAt=time;
      const speed=Math.hypot(dx,dy)/elapsed;
      const gain=config.pointerSensitivity*(config.pointerAcceleration ? 1+Math.min(1.5,Math.max(0,speed-.25)*.65) : 1);
      if (dx || dy) options.onMove(dx*gain,dy*gain,0);
    }
    function updatePoint(point,x,y) {
      point.x=x; point.y=y; point.distance=Math.max(point.distance,Math.hypot(x-point.sx,y-point.sy));
      if (point.distance>8) tapValid=false;
    }
    return {
      get mode() { return mode; },
      down(id,x,y) {
        if (points.has(id) || !Number.isFinite(x) || !Number.isFinite(y)) return false;
        points.set(id,{x,y,sx:x,sy:y,distance:0,updated:false});
        cancelHold();
        if (points.size===1) {
          started=lastMoveAt=now(); tapValid=!held(); everTwo=false; twoTap=false; mode='pending';
          armHold(id);
        } else if (points.size===2 && mode!=='blocked' && !everTwo && dragPointer===null) {
          twoTap=mode==='pending' && tapValid && now()-started<=120 && !held();
          everTwo=true; mode=held() ? 'blocked' : 'two';
          centerStart=centerLast=centroid(); distanceStart=distanceLast=distance();
          discretePinchSent=false;
          scrollRemainder=pinchRemainder=0; axis=null; pendingTwoAt=null;
          for (const point of points.values()) point.updated=false;
          options.onEnd?.();
        } else block();
        feedback(); return true;
      },
      move(id,x,y) {
        const point=points.get(id);
        if (!point || !Number.isFinite(x) || !Number.isFinite(y)) return;
        const dx=x-point.x,dy=y-point.y; updatePoint(point,x,y);
        if (mode==='blocked') { feedback(); return; }
        if (points.size===1) {
          if (mode==='dragging') motion(dx,dy);
          else {
            const slop=held() ? 0 : everTwo ? 8 : 3;
            if (mode==='pending' && point.distance>slop) {
              cancelHold();
              mode='moving'; twoTap=false; motion(x-point.sx,y-point.sy);
            } else if (mode==='moving') motion(dx,dy);
          }
        } else if (points.size===2) {
          if (held()) { block(); feedback(); return; }
          // Browsers dispatch the two contacts sequentially. Classify a complete pair,
          // with a short fallback for a pinch where one finger deliberately stays still.
          point.updated=true;
          if (pendingTwoAt===null) pendingTwoAt=now();
          if (![...points.values()].every(p=>p.updated) && now()-pendingTwoAt<20) { feedback(); return; }
          pendingTwoAt=null; for (const p of points.values()) p.updated=false;
          const center=centroid(),d=distance();
          const cx=center.x-centerStart.x,cy=center.y-centerStart.y;
          if (mode==='two') {
            const centerTravel=Math.hypot(cx,cy),spread=d-distanceStart;
            if (config.pinchEnabled && distanceStart>=16 && d>=8 && Math.abs(spread)>8 && Math.abs(spread)>centerTravel*1.5) {
              mode='pinching'; twoTap=false; pinchRemainder=Math.log(d/distanceStart);
            } else if (centerTravel>8) {
              if (Math.abs(cx)>Math.abs(cy)*1.25) axis='horizontal';
              else if (Math.abs(cy)>Math.abs(cx)*1.25) axis='vertical';
              if (axis) { mode='scrolling'; twoTap=false; scrollRemainder=axis==='horizontal' ? cx : cy; }
            }
          } else if (mode==='scrolling') scrollRemainder+=axis==='horizontal' ? center.x-centerLast.x : center.y-centerLast.y;
          else if (mode==='pinching' && d>=8 && distanceLast>=8) pinchRemainder+=Math.log(d/distanceLast);
          centerLast=center; distanceLast=d;
          if (mode==='scrolling') {
            const steps=Math.trunc(scrollRemainder/config.scrollStepDp); scrollRemainder-=steps*config.scrollStepDp;
            if (steps && axis==='vertical') options.onMove(0,0,steps*(config.naturalScroll ? 1 : -1));
            else if (steps && config.horizontalScroll) options.onMove(0,0,0,steps*(config.naturalScroll ? -1 : 1));
          } else if (mode==='pinching') {
            const steps=Math.trunc(pinchRemainder/Math.log(1.12)); pinchRemainder-=steps*Math.log(1.12);
            if (steps) {
              const binding = steps > 0 ? 'pinchOut' : 'pinchIn';
              const action = config[binding];
              const discrete = action && !/(^|\+)WHEEL_(UP|DOWN)$/.test(action);
              if (!discrete || !discretePinchSent) {
                if (discrete) discretePinchSent = true;
                options.onAction?.(binding, discrete ? 1 : Math.min(16, Math.abs(steps)));
              }
            }
          }
        }
        feedback();
      },
      up(id,x,y,cancelled=false) {
        if (!points.has(id)) return;
        cancelHold();
        if (cancelled) block(); else this.move(id,x,y);
        const point=points.get(id);
        if (point.distance>8 || now()-started>220 || held()) { tapValid=false; twoTap=false; }
        points.delete(id);
        if (dragPointer===id) { releaseDrag(); reset(); return; }
        if (!points.size) {
          const click=!cancelled && mode!=='blocked' && tapValid && now()-started<=220 && !held();
          if (click && everTwo && twoTap && config.twoFingerRightClick) options.onTap('right');
          else if (click && !everTwo && mode==='pending' && config.tapToClick) {
            options.onTap('left');
          }
          reset(); return;
        }
        if (points.size===1 && mode!=='blocked') {
          const remaining=[...points.values()][0]; remaining.sx=remaining.x; remaining.sy=remaining.y; remaining.distance=0;
          mode=twoTap && tapValid ? 'pending' : 'moving'; lastMoveAt=now();
          scrollRemainder=pinchRemainder=0; options.onEnd?.();
        }
        feedback();
      },
      cancel() { reset(); },
    };
  }
  if (typeof module!=='undefined' && module.exports) module.exports=TouchpadInteraction;
  else root.TouchpadInteraction=TouchpadInteraction;
})(typeof window!=='undefined' ? window : globalThis);
