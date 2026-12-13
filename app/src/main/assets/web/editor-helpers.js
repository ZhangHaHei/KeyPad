// Pure rules shared by the editor and the browser-free regression suite.
const EditorHelpers = {
  newId(previous, result) {
    if (result.selectedId) return result.selectedId;
    const ids = new Set(previous.map(item => item.id));
    return result.buttons.find(item => !ids.has(item.id))?.id || null;
  },
  // Earlier files store only the displayed name, not the origin of that name.
  automaticChord(control, actionLabel) {
    return !control || control.label === actionLabel(control.actions[0].action).slice(0, 24);
  },
  validMainKey(name, kind, modified) {
    if (name.startsWith('MOUSE_')) return false;
    if (kind === 'chord' && name.startsWith('WHEEL_')) return false;
    if (kind === 'chord' || modified) {
      return !/^(?:(?:RIGHT_)?(?:CTRL|ALT|WIN|SHIFT)|MUTE|VOLUME_.*|MEDIA_.*)$/.test(name);
    }
    return true;
  },
  binding(name, fallback) {
    const labels = {
      ARROW_UP: '↑ 方向上', ARROW_DOWN: '↓ 方向下', ARROW_LEFT: '← 方向左', ARROW_RIGHT: '→ 方向右',
      WHEEL_UP: '↑ 滚轮上滚', WHEEL_DOWN: '↓ 滚轮下滚',
      VOLUME_UP: '+ 增大音量', VOLUME_DOWN: '− 减小音量', MUTE: '⊘ 静音',
    };
    return labels[name] || fallback;
  },
  sliderRows({ axis, invert }) {
    const horizontal = axis === 'horizontal';
    const firstPositive = horizontal === Boolean(invert);
    return [
      [firstPositive ? 'positive' : 'negative', horizontal ? '向左滑' : '向上滑'],
      [firstPositive ? 'negative' : 'positive', horizontal ? '向右滑' : '向下滑'],
      ['center', '中心点击'],
    ];
  },
  // Float values arrive via Double. Show 1.3 for 1.2999999523162842 without
  // rounding any imported value to a different native Float.
  numberText(value) {
    for (let digits = 1; digits <= 9; digits++) {
      const rounded = Number(value.toPrecision(digits));
      if (Math.fround(rounded) === Math.fround(value)) return String(rounded);
    }
    return String(value);
  },
  // The editor is smaller than the full-screen controller. Use normalised
  // coordinates for both the canvas and the reserved controller entrance.
  entrance(settings, orientation, width, height, gesture) {
    const hidden = settings.dockEntryVisible === false;
    const saved = gesture.position(settings.dockHandlePositions?.[orientation]);
    const pos = hidden ? {x:1, y:0} : saved.edge ? saved : gesture.snap(saved, width, height);
    const side = pos.edge === 'left' || pos.edge === 'right';
    const w = Math.min(1, (hidden || side ? 48 : 96) / Math.max(1, width));
    const h = Math.min(1, (side ? 96 : 48) / Math.max(1, height));
    return {x: pos.x * (1 - w), y: pos.y * (1 - h), width:w, height:h, hidden};
  },
  overlaps(a, b) {
    return Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > .00001 &&
      Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > .00001;
  },
};
if (typeof module !== 'undefined') module.exports = EditorHelpers;
