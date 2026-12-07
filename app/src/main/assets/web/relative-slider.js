// Pure relative-slider interaction. Distances use CSS logical pixels.
(function (root) {
  'use strict';

  function RelativeSliderInteraction(options) {
    const { axis = 'vertical', step = 16, invert = false, onStep, onFeedback = () => {} } = options;
    if (!['vertical', 'horizontal'].includes(axis) || !Number.isFinite(step) || step <= 0 ||
        typeof invert !== 'boolean' || typeof onStep !== 'function' ||
        typeof onFeedback !== 'function') throw new TypeError('Invalid relative slider options');

    const clock = options.clock || {
      now: () => Date.now(),
      setTimeout: (callback, delay) => setTimeout(callback, delay),
      clearTimeout: timer => clearTimeout(timer),
    };
    let touch = null;
    let timer = null;
    let destroyed = false;
    const main = (x, y) => axis === 'vertical' ? -y : x;
    const cross = (x, y) => axis === 'vertical' ? x : y;
    const validPoint = (x, y) => Number.isFinite(x) && Number.isFinite(y);
    const direction = sign => (sign > 0) !== invert ? 'positive' : 'negative';

    function zone(x, y, rect) {
      const ratio = axis === 'vertical' ? (y - rect.top) / rect.height : (x - rect.left) / rect.width;
      if (ratio < 0 || ratio > 1 || x < rect.left || x > rect.left + rect.width ||
          y < rect.top || y > rect.top + rect.height) return null;
      if (ratio >= .3 && ratio <= .7) return 'center';
      const positive = axis === 'vertical' ? ratio < .3 : ratio > .7;
      return direction(positive ? 1 : -1);
    }

    function clearTimer() {
      if (timer !== null) clock.clearTimeout(timer);
      timer = null;
    }

    function feedback(action) {
      onFeedback({ mode: touch?.mode || (destroyed ? 'destroyed' : 'idle'), ...action });
    }

    function emit(value, count, source) {
      onStep(value, count);
      feedback({ direction: value, count, source });
    }

    function stop() {
      clearTimer();
      touch = null;
      feedback();
    }

    function repeat(current) {
      if (touch !== current || current.mode !== 'holding') return;
      emit(current.zone, 1, 'hold');
      if (touch === current && current.mode === 'holding') {
        timer = clock.setTimeout(() => repeat(current), 120);
      }
    }

    function move(id, x, y) {
      const current = touch;
      if (!current || current.id !== id || !validPoint(x, y) || current.mode === 'cancelled') return false;
      const position = main(x, y);
      const displacement = position - current.start;
      if (current.mode === 'sliding') {
        const accumulated = current.remainder + position - current.last;
        if (!Number.isFinite(accumulated) || !Number.isFinite(accumulated / step)) {
          stop();
          return false;
        }
        current.remainder = accumulated;
        current.last = position;
        const steps = Math.trunc(current.remainder / step);
        if (steps) {
          current.remainder %= step;
          emit(direction(steps), Math.min(Number.MAX_SAFE_INTEGER, Math.abs(steps)), 'slide');
        }
        return true;
      }
      if (Math.abs(cross(x, y) - current.cross) >= 8) {
        clearTimer();
        current.mode = 'cancelled';
        feedback();
        return true;
      }
      if (Math.abs(displacement) < 8) return true;
      clearTimer();
      const wasHolding = current.mode === 'holding' || current.mode === 'center-held';
      current.mode = 'sliding';
      current.last = wasHolding ? position : current.start;
      feedback();
      // A hold-to-slide transition anchors at this point, excluding prior hold drift.
      if (!wasHolding) move(id, x, y);
      return true;
    }

    return {
      get mode() { return touch?.mode || (destroyed ? 'destroyed' : 'idle'); },

      pointerDown(id, x, y, rect) {
        if (destroyed || touch || id == null || !validPoint(x, y) || !rect ||
            !Number.isFinite(rect.left) || !Number.isFinite(rect.top) ||
            !Number.isFinite(rect.width) || !Number.isFinite(rect.height) ||
            rect.width <= 0 || rect.height <= 0) return false;
        const initialZone = zone(x, y, rect);
        if (!initialZone) return false;
        const current = {
          id, zone: initialZone, rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
          start: main(x, y), cross: cross(x, y), last: main(x, y),
          remainder: 0, downAt: clock.now(), mode: 'candidate',
        };
        touch = current;
        timer = clock.setTimeout(() => {
          timer = null;
          if (touch !== current || current.mode !== 'candidate') return;
          current.mode = current.zone === 'center' ? 'center-held' : 'holding';
          if (current.mode === 'holding') repeat(current);
          else feedback();
        }, 500);
        feedback();
        return true;
      },

      pointerMove: move,

      pointerUp(id, x, y) {
        const current = touch;
        if (!current || current.id !== id) return false;
        if (!validPoint(x, y)) { stop(); return false; }
        move(id, x, y);
        if (touch !== current) return true;
        const tap = touch === current && current.mode === 'candidate' &&
          clock.now() - current.downAt < 500 && zone(x, y, current.rect) === current.zone;
        // Complete cleanup before invoking a user callback that may open another interaction.
        clearTimer();
        touch = null;
        if (tap) emit(current.zone, 1, 'tap');
        else feedback();
        return true;
      },

      pointerCancel(id) {
        if (!touch || touch.id !== id) return false;
        stop();
        return true;
      },

      stop,

      destroy() {
        destroyed = true;
        stop();
      },
    };
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = RelativeSliderInteraction;
  else root.RelativeSliderInteraction = RelativeSliderInteraction;
})(typeof globalThis !== 'undefined' ? globalThis : this);
