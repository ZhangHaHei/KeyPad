const assert=require('node:assert/strict');
const {DockGesture,DockHandleGesture}=require('../../main/assets/web/control-dock.js');
let count=0;
function test(name,fn){fn();count++;console.log('PASS '+name);}
function setup(allowTap=true){
  let now=0,next=0;const tasks=new Map(),events=[];
  const gesture=DockHandleGesture({
    activate:()=>events.push('open'),start:()=>events.push('start'),move:(x,y)=>events.push(['move',x,y]),end:(cancel,resume)=>events.push(['end',cancel,resume]),allowTap:()=>allowTap,
    setTimer:(fn,delay)=>{tasks.set(++next,{fn,at:now+delay});return next;},clearTimer:id=>tasks.delete(id),
  });
  const tick=ms=>{now+=ms;for(const [id,t] of [...tasks])if(t.at<=now){tasks.delete(id);t.fn();}};
  return {gesture,events,tick};
}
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
console.log(count+' dock handle regressions passed');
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
console.log('3 edge attachment regressions passed');
