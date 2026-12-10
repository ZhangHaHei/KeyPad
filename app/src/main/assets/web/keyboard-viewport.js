// Account for both Android IME overlays and WebView visual-viewport resizing, once.
function keyboardViewportGeometry(height, nativeCover=0, viewport=null) {
  const top=Math.max(0,Math.min(height,viewport?.offsetTop || 0));
  const visualBottom=viewport ? Math.max(0,height-top-viewport.height) : 0;
  const bottom=Math.max(0,Math.min(height-top,Math.max(nativeCover,visualBottom)));
  return {top,bottom};
}
if(typeof window!=='undefined' && typeof document!=='undefined') {
  const editable=el=>el?.matches('input:not([type=checkbox]):not([type=radio]):not([type=button]), textarea, [contenteditable=true]');
  let frame=null,settle=null;
  window.KeyPadViewport={
    showKeyboard(input=document.activeElement) {
      if(!editable(input) || input.disabled || input.readOnly || input.closest('[hidden],[inert]'))return;
      window.Bridge?.call('showKeyboard').catch(()=>{});
    },
    orientation() {
      return window.KeyPadInsets?.orientation || (screen.orientation?.type?.startsWith('landscape')?'landscape':screen.orientation?.type?.startsWith('portrait')?'portrait':screen.width>screen.height?'landscape':'portrait');
    },
    update() {
      const {top,bottom}=keyboardViewportGeometry(innerHeight,window.KeyPadInsets?.imeCover || 0,window.visualViewport);
      const style=document.documentElement.style;
      style.setProperty('--keyboard-top',top+'px');style.setProperty('--keyboard-bottom',bottom+'px');
      document.documentElement.classList.toggle('ime-open',Boolean(window.KeyPadInsets?.imeVisible) || bottom>100);
      const floating=Boolean(window.KeyPadInsets?.imeVisible) && bottom<100;
      document.documentElement.classList.toggle('ime-floating',floating);
      const input=document.activeElement;
      if(!editable(input) || input.closest('[hidden],[inert]'))return;
      const r=input.getBoundingClientRect(),box=input.closest('.modal-box')?.getBoundingClientRect();
      const margin=floating?4:12;
      const upper=Math.max(top,box?.top || 0)+margin,lower=Math.min(innerHeight-bottom,box?.bottom || innerHeight)-margin;
      if(r.top<upper || r.bottom>lower)input.scrollIntoView({block:'nearest',inline:'nearest',behavior:'auto'});
    },
    schedule() {
      if(frame!==null)cancelAnimationFrame(frame);
      frame=requestAnimationFrame(()=>{frame=null;this.update();});
    },
  };
  const schedule=()=>window.KeyPadViewport.schedule();
  document.addEventListener('focusin',()=>{window.KeyPadViewport.showKeyboard();schedule();clearTimeout(settle);settle=setTimeout(schedule,320);});
  document.addEventListener('pointerup',event=>{
    if(!editable(event.target) || event.target.disabled || event.target.readOnly || event.target.closest('[hidden],[inert]'))return;
    event.target.focus({preventScroll:true});
    window.KeyPadViewport.showKeyboard(event.target);
  });
  document.addEventListener('input',schedule);
  window.addEventListener('resize',schedule);
  window.addEventListener('keypad-insets',schedule);
  window.visualViewport?.addEventListener('resize',schedule);
  window.visualViewport?.addEventListener('scroll',schedule);
  schedule();
}
if(typeof module!=='undefined')module.exports={keyboardViewportGeometry};
