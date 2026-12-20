const assert=require('node:assert/strict');
const {DockGesture,DockHandleGesture}=require('../../main/assets/web/control-dock.js');
let count=0;
function test(name,fn){fn();count++;console.log('PASS '+name);}
function setup(allowTap=true, options={}){
  let now=0,next=0;const tasks=new Map(),events=[];
  const gesture=DockHandleGesture({
    activate:()=>events.push('open'),start:()=>events.push('start'),move:(x,y)=>events.push(['move',x,y]),end:(cancel,resume)=>events.push(['end',cancel,resume]),allowTap:()=>allowTap,
    setTimer:(fn,delay)=>{tasks.set(++next,{fn,at:now+delay});return next;},clearTimer:id=>tasks.delete(id),
    ...options,
  });
  const tick=ms=>{now+=ms;for(const [id,t] of [...tasks])if(t.at<=now){tasks.delete(id);t.fn();}};
  return {gesture,events,tick};
}
test('quick hold and release never replay tap, including cancellation and an unrelated pointer',()=>{
  const events=[];
  const {gesture:g,tick}=setup(true,{quickHold:()=>true,start:q=>events.push(q),activate:()=>events.push('tap'),
    end:(cancel,resume,q)=>events.push([cancel,resume,q])});
  g.down(1,0,0);tick(209);assert.equal(g.pending(),true);tick(1);assert.equal(g.pending(),false);
  assert.equal(g.owns(2),false);g.up(2,0,0);g.up(1,0,0);g.cancel();
  g.down(2,0,0);tick(230);g.cancel(false);g.up(2,0,0);
  assert.deepEqual(events,[true,[false,true,true],true,[true,false,true]]);
});
test('inward swipe wins over quick tap or delayed hold on all four edges',()=>{
  for(const [edge,x,y] of [['top',0,40],['bottom',0,-40],['left',40,0],['right',-40,0]]) {
    const events=[];
    const {gesture:g,tick}=setup(true,{quickHold:()=>true,start:()=>events.push('hold'),
      swipe:(dx,dy,tap)=>DockGesture.edgeResult(edge,dx,dy,tap),activate:tap=>events.push(tap?'tap':'dock')});
    g.down(1,0,0);tick(85);g.up(1,2,1);
    g.down(2,0,0);g.move(2,x/2,y/2);tick(300);g.up(2,x,y);
    assert.deepEqual(events,['tap','dock']);
  }
});
test('short tap opens without starting or later replaying drag',()=>{
  const {gesture:g,events,tick}=setup();g.down(1,20,10);tick(100);g.up(1,20,10);tick(1000);assert.deepEqual(events,['open']);
});
test('stationary hold enters repositioning at 500ms and release never opens dock',()=>{
  const {gesture:g,events,tick}=setup();g.down(1,20,10);tick(499);assert.deepEqual(events,[]);tick(1);
  g.move(1,70,40);g.up(1,80,50);assert.deepEqual(events,['start',['move',50,30],['move',60,40],['end',false,true]]);
});
test('early movement cancels hold but preserves downward open gesture',()=>{
  const {gesture:g,events,tick}=setup();g.down(1,0,0);g.move(1,0,12);tick(800);g.up(1,0,32);assert.deepEqual(events,['open']);
});
test('cancel before hold leaves no late task or click',()=>{
  const {gesture:g,events,tick}=setup();g.down(1,0,0);g.cancel();tick(1000);g.up(1,0,0);assert.deepEqual(events,[]);
});
test('cancel during drag rolls back and can explicitly suppress input resume',()=>{
  const {gesture:g,events,tick}=setup();g.down(1,0,0);tick(500);g.cancel(false);g.up(1,20,20);
  assert.deepEqual(events,['start',['end',true,false]]);
});
test('a second contact cancels the candidate and cannot steal its position',()=>{
  const {gesture:g,events,tick}=setup();g.down(1,0,0);assert.equal(g.down(2,10,10),false);tick(600);g.up(1,0,0);g.up(2,10,10);assert.deepEqual(events,[]);
});
test('out-and-back movement cannot become a tap or late long press',()=>{
  const {gesture:g,events,tick}=setup();g.down(1,0,0);g.move(1,20,0);tick(700);g.up(1,0,0);assert.deepEqual(events,[]);
});
test('full immersion preserves swipe while disabling stationary tap and reposition hold',()=>{
  const {gesture:g,events,tick}=setup(false);g.down(1,0,0,false);tick(700);g.up(1,0,0);assert.deepEqual(events,[]);
  g.down(2,0,0,false);g.up(2,0,30);assert.deepEqual(events,['open']);
});
test('positions clamp to viewport edges and malformed saved values fall back to top centre',()=>{
  assert.deepEqual(DockGesture.normalise(-20,999,400,800,96,48),{x:0,y:1});
  assert.deepEqual(DockGesture.normalise(152,376,400,800,96,48),{x:.5,y:.5});
  assert.deepEqual(DockGesture.normalise(20,20,50,20,96,48),{x:0,y:0});
  for(const value of [null,{}, {x:NaN,y:0},{x:1.1,y:.5},{x:'.4',y:0}])assert.deepEqual(DockGesture.position(value),{x:.5,y:0});
  assert.deepEqual(DockGesture.position({x:.2,y:.8}),{x:.2,y:.8});
});
test('nearest edge snap keeps the contact centre along all four screen edges',()=>{
  for(const [point,edge] of [[{x:.02,y:.5},'left'],[{x:.98,y:.5},'right'],[{x:.5,y:.02},'top'],[{x:.5,y:.98},'bottom']]) {
    const p=DockGesture.snap(point,400,800);
    assert.equal(p.edge,edge);
    assert.equal(edge==='left'||edge==='right'?p.x:p.y,edge==='right'||edge==='bottom'?1:0);
    assert.equal(edge==='left'||edge==='right'?p.y:p.x,.5);
  }
});
test('repeated snap across side and horizontal handle sizes preserves edge coordinates',()=>{
  const p=DockGesture.snap({x:.02,y:.6},400,800);
  const again=DockGesture.snap(p,400,800,48,96);
  assert.equal(p.edge,'left');assert.ok(Math.abs(p.y-again.y)<1e-10);
});
test('every edge accepts its inward swipe and rejects outward swipe',()=>{
  for(const [edge,dx,dy] of [['top',0,30],['bottom',0,-30],['left',30,0],['right',-30,0]]) {
    assert.equal(DockGesture.edgeResult(edge,dx,dy,false),true);
    assert.equal(DockGesture.edgeResult(edge,-dx,-dy,false),false);
    assert.equal(DockGesture.edgeResult(edge,0,0,true),true);
  }
});
test('inward hint follows the same axis and threshold as opening on every edge',()=>{
  for(const [edge,x,y] of [['top',0,1],['bottom',0,-1],['left',1,0],['right',-1,0]]) {
    for(const [distance,progress] of [[-35,0],[0,0],[10,0],[19,.5],[28,1],[70,1]]) {
      const dx=distance*x,dy=distance*y;
      assert.equal(DockGesture.progress(edge,dx,dy),progress);
      assert.equal(DockGesture.edgeResult(edge,dx,dy,false),progress===1);
    }
    assert.equal(DockGesture.progress(edge,30*x+40*y,30*y+40*x),0);
  }
});
test('retracting a swipe clears the hint and cannot trigger a tap or hold',()=>{
  const hints=[];
  const {gesture:g,tick,events}=setup(true,{preview:(x,y)=>hints.push(DockGesture.progress('right',x,y))});
  g.down(1,60,20);g.move(1,30,20);g.move(1,41,20);g.move(1,60,20);
  assert.deepEqual(hints,[1,.5,0]);
  tick(600);g.up(1,60,20);assert.deepEqual(events,[]);
});
test('long press and reposition drag do not show the swipe hint',()=>{
  for(const quick of [true,false]) {
    const {gesture:g,tick}=setup(true,{quickHold:()=>quick,preview:()=>assert.fail('hint during hold')});
    g.down(1,0,0);tick(550);g.move(1,0,35);g.up(1,0,35);
  }
});
test('double tap transfers the second contact immediately without firing tap or hold',()=>{
  const log=[];
  const {gesture:g,tick,events}=setup(true,{quickHold:()=>true,doubleTap:(...args)=>log.push(args)});
  g.down(1,15,30);g.up(1,15,30);tick(229);assert.equal(g.pending(),true);
  assert.equal(g.down(2,18,31),false);assert.equal(g.owns(2),false);
  assert.deepEqual(log,[[2,18,31]]);
  tick(600);g.up(2,18,60);
  assert.deepEqual(events,[]);assert.equal(g.pending(),false);
});
test('single tap waits once, cancellation leaves no pending tap and swipe stays immediate',()=>{
  const {gesture:g,tick,events}=setup(true,{doubleTap:()=>assert.fail('unexpected double tap')});
  g.down(1,0,0);g.up(1,0,0);tick(229);assert.deepEqual(events,[]);
  tick(1);assert.deepEqual(events,['open']);
  g.down(2,0,0);g.up(2,0,0);g.cancel(false);tick(400);
  assert.deepEqual(events,['open']);
  g.down(3,0,0);g.up(3,0,40);assert.deepEqual(events,['open','open']);
});
test('release gives immediate feedback, while only a confirmed single tap switches',()=>{
  for(const outcome of ['single','double','cancel']){
    const log=[];
    const {gesture:g,tick}=setup(true,{
      tapFeedback:value=>log.push(value?'feedback':'reset'),
      activate:()=>log.push('switch'),doubleTap:()=>log.push('list'),
    });
    g.down(1,10,10);tick(60);g.up(1,10,10);
    assert.deepEqual(log,['feedback']);
    tick(80);
    if(outcome==='double')g.down(2,10,10);
    if(outcome==='cancel')g.cancel();
    tick(150);
    assert.equal(g.pending(),false);
    tick(500);
    assert.deepEqual(log,['feedback','reset',...({single:['switch'],double:['list'],cancel:[]})[outcome]]);
  }
});
test('taps after the 230ms window are independent, and hold and swipe never kick',()=>{
  const log=[];
  const {gesture:g,tick,events}=setup(true,{doubleTap:()=>assert.fail('unexpected double tap'),tapFeedback:v=>log.push(v)});
  for(const id of [1,2]){g.down(id,0,0);g.up(id,0,0);tick(231);}
  g.down(3,0,0);g.up(3,0,35);
  g.down(4,0,0);tick(500);g.up(4,0,0);
  assert.deepEqual(log,[true,false,true,false]);
  assert.deepEqual(events,['open','open','open','start',['move',0,0],['end',false,true]]);
});
console.log(count+' dock handle regressions passed');
