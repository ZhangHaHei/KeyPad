const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const read = name => fs.readFileSync(path.join(__dirname, '../../main/assets/web', name), 'utf8');
const {themes} = JSON.parse(read('soft-hardware-themes.json'));

// Check values actually applied to CSS, including any foreground correction.
function palette(themeId) {
  const values = {};
  const document = {
    getElementById: () => ({addEventListener() {}}),
    documentElement: {
      classList: {toggle() {}}, dataset: {},
      style: {setProperty(name, value) { values[name] = value; }},
    },
  };
  const appearance = vm.runInNewContext(read('appearance.js') + '\nAppearance', {document});
  appearance.themes = themes;
  appearance.apply({themeId});
  return values;
}

function luminance(hex) {
  assert.match(hex, /^#[0-9a-f]{6}$/i);
  const [r,g,b] = hex.slice(1).match(/../g).map(byte => {
    const c = parseInt(byte, 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126*r + 0.7152*g + 0.0722*b;
}

function contrast(colors, ink, surface, minimum = 4.5) {
  const a = luminance(colors[ink]), b = luminance(colors[surface]);
  const ratio = (Math.max(a,b) + 0.05) / (Math.min(a,b) + 0.05);
  assert.ok(ratio >= minimum, ink + ' on ' + surface + ' = ' + ratio.toFixed(3));
}

for (const id of Object.keys(themes)) {
  test(id + ' theme text, controls and switch contrast', () => {
    const colors = palette(id);
    contrast(colors, '--sh-text', '--sh-background');
    contrast(colors, '--sh-text', '--sh-panel');
    contrast(colors, '--sh-muted', '--sh-panel');
    contrast(colors, '--sh-active', '--sh-panel', 3);
    contrast(colors, '--sh-handle', '--sh-background');
    contrast(colors, '--sh-handle', '--sh-panel');
    for (const pair of ['key', 'gesture', 'slider', 'action']) {
      contrast(colors, '--sh-' + pair + '-ink', '--sh-' + pair + '-face');
    }
    contrast(colors, '--sh-active-ink', '--sh-active');
    contrast(colors, '--sh-accent-ink', '--sh-accent');
  });
}

test('base text, warning and touchpad contrast with theme styling disabled', () => {
  const css = read('style.css') + read('touchpad.css');
  const colors = Object.fromEntries(Array.from(css.matchAll(/(--[\w-]+):\s*(#[\da-f]{6});/gi), m => [m[1],m[2]]));
  contrast(colors, '--ink', '--paper');
  contrast(colors, '--muted', '--card');
  contrast(colors, '--critical', '--critical-surface');
  contrast(colors, '--tp-ink', '--tp-face');
  contrast(colors, '--tp-left-ink', '--tp-left-face');
  contrast(colors, '--tp-right-ink', '--tp-right-face');
});
