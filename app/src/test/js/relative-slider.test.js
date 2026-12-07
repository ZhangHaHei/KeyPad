'use strict';

const assert = require('node:assert/strict');
const RelativeSliderInteraction = require('../../main/assets/web/relative-slider.js');

function virtualClock() {
  let now = 0;
  let sequence = 0;
  const timers = new Map();
  return {
    now: () => now,
    setTimeout(callback, delay) {
      const id = ++sequence;
      timers.set(id, { at: now + delay, callback });
      return id;
    },
    clearTimeout: id => timers.delete(id),
    get pending() { return timers.size; },
    advance(ms) {
      const end = now + ms;
      for (;;) {
        const next = [...timers].sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
        if (!next || next[1].at > end) break;
        now = next[1].at;
        timers.delete(next[0]);
        next[1].callback();
      }
      now = end;
    },
  };
}

const rect = { left: 10, top: 20, width: 100, height: 100 };
function setup(options = {}) {
  const clock = virtualClock();
  const events = [];
  const interaction = RelativeSliderInteraction({
    axis: 'vertical', step: 16, clock,
    onStep: (direction, count) => events.push([direction, count]), ...options,
  });
  return { clock, events, interaction };
}

const tests = [
  ['end and center taps send only on release', () => {
    const { clock, events, interaction: slider } = setup();
    for (const [y, expected] of [[30, 'positive'], [70, 'center'], [110, 'negative']]) {
      slider.pointerDown(1, 50, y, rect);
      assert.deepEqual(events, []);
      clock.advance(100);
      slider.pointerUp(1, 50, y);
      assert.deepEqual(events.splice(0), [[expected, 1]]);
      assert.equal(clock.pending, 0);
    }
  }],
  ['horizontal thirds and inversion apply to both tap ends', () => {
    for (const invert of [false, true]) {
      const { interaction: slider, events } = setup({ axis: 'horizontal', invert });
      slider.pointerDown(1, 100, 50, rect);
      slider.pointerUp(1, 100, 50);
      slider.pointerDown(2, 20, 50, rect);
      slider.pointerUp(2, 20, 50);
      assert.deepEqual(events, invert ? [['negative', 1], ['positive', 1]] : [['positive', 1], ['negative', 1]]);
    }
  }],
  ['64px and reverse 32px produce four then two aggregate steps', () => {
    const { interaction: slider, events, clock } = setup();
    slider.pointerDown(1, 50, 70, rect);
    slider.pointerMove(1, 50, 6);
    slider.pointerMove(1, 50, 38);
    assert.deepEqual(events, [['positive', 4], ['negative', 2]]);
    clock.advance(1000);
    assert.deepEqual(events, [['positive', 4], ['negative', 2]]);
    slider.pointerUp(1, 50, 38);
    assert.equal(clock.pending, 0);
    assert.equal(events.length, 2);
  }],
  ['signed substep remainder cancels across direction changes', () => {
    const { interaction: slider, events } = setup();
    slider.pointerDown(1, 50, 70, rect);
    slider.pointerMove(1, 50, 58); // +12
    slider.pointerMove(1, 50, 74); // -16, signed remainder -4
    assert.deepEqual(events, []);
    slider.pointerMove(1, 50, 86); // -12 gives one negative step
    assert.deepEqual(events, [['negative', 1]]);
  }],
  ['initial slide includes the displacement that crossed the 8px threshold', () => {
    const { interaction: slider, events } = setup();
    slider.pointerDown(1, 50, 70, rect);
    slider.pointerMove(1, 50, 63);
    assert.equal(slider.mode, 'candidate');
    slider.pointerMove(1, 50, 62);
    assert.equal(slider.mode, 'sliding');
    slider.pointerMove(1, 50, 54);
    assert.deepEqual(events, [['positive', 1]]);
  }],
  ['final up displacement is included once and never converted into a tap', () => {
    const { interaction: slider, events } = setup();
    slider.pointerDown(1, 50, 70, rect);
    slider.pointerMove(1, 50, 62);
    slider.pointerUp(1, 50, 38);
    slider.pointerUp(1, 50, 38);
    assert.deepEqual(events, [['positive', 2]]);
  }],
  ['a huge event is aggregated without allocating a step queue', () => {
    const { interaction: slider, events } = setup();
    slider.pointerDown(1, 50, 70, rect);
    slider.pointerMove(1, 50, 70 - 16000000);
    assert.deepEqual(events, [['positive', 1000000]]);
  }],
  ['hold waits 500ms then repeats every 120ms and stops immediately on up', () => {
    const { interaction: slider, events, clock } = setup();
    slider.pointerDown(1, 50, 30, rect);
    clock.advance(499);
    assert.deepEqual(events, []);
    clock.advance(1);
    assert.deepEqual(events, [['positive', 1]]);
    clock.advance(240);
    assert.equal(events.length, 3);
    slider.pointerUp(1, 50, 30);
    clock.advance(1000);
    assert.equal(events.length, 3);
    assert.equal(clock.pending, 0);
  }],
  ['center hold sends no tap, hold or repetition', () => {
    const { interaction: slider, events, clock } = setup();
    slider.pointerDown(1, 50, 70, rect);
    clock.advance(1500);
    slider.pointerUp(1, 50, 70);
    assert.deepEqual(events, []);
    assert.equal(clock.pending, 0);
  }],
  ['hold-to-slide reanchors and excludes drift while holding', () => {
    const { interaction: slider, events, clock } = setup();
    slider.pointerDown(1, 50, 30, rect);
    slider.pointerMove(1, 50, 25);
    clock.advance(500);
    assert.deepEqual(events, [['positive', 1]]);
    slider.pointerMove(1, 50, 6);
    assert.equal(slider.mode, 'sliding');
    assert.equal(events.length, 1);
    clock.advance(1000);
    assert.equal(events.length, 1);
    slider.pointerMove(1, 50, -10);
    slider.pointerUp(1, 50, -10);
    assert.deepEqual(events, [['positive', 1], ['positive', 1]]);
  }],
  ['cross-axis movement cancels a candidate until lift', () => {
    const { interaction: slider, events, clock } = setup();
    slider.pointerDown(1, 50, 30, rect);
    slider.pointerMove(1, 58, 30);
    assert.equal(slider.mode, 'cancelled');
    slider.pointerMove(1, 50, -50);
    clock.advance(1000);
    slider.pointerUp(1, 50, 30);
    assert.deepEqual(events, []);
    assert.equal(clock.pending, 0);
  }],
  ['cross-axis movement ends an active hold but is ignored once sliding', () => {
    const held = setup();
    held.interaction.pointerDown(1, 50, 30, rect);
    held.clock.advance(500);
    held.interaction.pointerMove(1, 58, 30);
    held.clock.advance(1000);
    assert.deepEqual(held.events, [['positive', 1]]);
    const moved = setup();
    moved.interaction.pointerDown(1, 50, 70, rect);
    moved.interaction.pointerMove(1, 50, 62);
    moved.interaction.pointerMove(1, 150, 54);
    assert.deepEqual(moved.events, [['positive', 1]]);
  }],
  ['cancel, stop and destroy clear hold timers and produce no late output', () => {
    for (const operation of ['cancel', 'stop', 'destroy']) {
      const { interaction: slider, events, clock } = setup();
      slider.pointerDown(1, 50, 30, rect);
      clock.advance(500);
      if (operation === 'cancel') slider.pointerCancel(1);
      else slider[operation]();
      slider.pointerMove(1, 50, -50);
      slider.pointerUp(1, 50, -50);
      clock.advance(1000);
      assert.deepEqual(events, [['positive', 1]]);
      assert.equal(clock.pending, 0);
      assert.equal(slider.pointerDown(2, 50, 30, rect), operation !== 'destroy');
    }
  }],
  ['extra pointers never steal, finish or cancel the active touch', () => {
    const { interaction: slider, events } = setup();
    assert.equal(slider.pointerDown(1, 50, 30, rect), true);
    assert.equal(slider.pointerDown(2, 50, 110, rect), false);
    assert.equal(slider.pointerCancel(2), false);
    assert.equal(slider.pointerMove(2, 50, 0), false);
    assert.equal(slider.pointerUp(2, 50, 110), false);
    slider.pointerUp(1, 50, 30);
    assert.deepEqual(events, [['positive', 1]]);
  }],
  ['short release in another initial zone does not click', () => {
    const { interaction: slider, events } = setup();
    slider.pointerDown(1, 50, 49, rect);
    slider.pointerUp(1, 50, 51);
    assert.deepEqual(events, []);
  }],
  ['inversion affects slide and hold but preserves center taps', () => {
    const { interaction: slider, events, clock } = setup({ invert: true });
    slider.pointerDown(1, 50, 30, rect);
    clock.advance(500);
    slider.pointerUp(1, 50, 30);
    slider.pointerDown(1, 50, 70, rect);
    slider.pointerMove(1, 50, 54);
    slider.pointerUp(1, 50, 54);
    slider.pointerDown(1, 50, 70, rect);
    slider.pointerUp(1, 50, 70);
    assert.deepEqual(events, [['negative', 1], ['negative', 1], ['center', 1]]);
  }],
  ['invalid geometry, points and configuration cannot start an interaction', () => {
    assert.throws(() => setup({ step: 0 }), TypeError);
    assert.throws(() => setup({ axis: 'diagonal' }), TypeError);
    const { interaction: slider } = setup();
    assert.equal(slider.pointerDown(1, NaN, 30, rect), false);
    assert.equal(slider.pointerDown(1, 50, 30, { ...rect, height: 0 }), false);
    assert.equal(slider.pointerDown(1, 50, 0, rect), false);
  }],
  ['overflow cannot emit infinite counts or leave repeat tasks alive', () => {
    const { interaction: slider, events, clock } = setup();
    slider.pointerDown(1, 50, 70, rect);
    slider.pointerMove(1, 50, -1e308);
    assert.equal(events.length, 1);
    assert.equal(events[0][1], Number.MAX_SAFE_INTEGER);
    slider.pointerMove(1, 50, 1e308);
    clock.advance(2000);
    assert.equal(events.length, 1);
    assert.equal(clock.pending, 0);
    assert.equal(slider.mode, 'idle');
  }],
];

for (const [name, run] of tests) {
  run();
  process.stdout.write('PASS ' + name + '\n');
}
process.stdout.write(tests.length + ' relative slider regressions passed\n');
