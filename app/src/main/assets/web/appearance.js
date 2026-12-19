// Optional visual layer. No layout, input mapping or HID state is stored here.
const Appearance = {
  themes: {}, settings: { enabled: true, themeId: 'cream', animationsEnabled: true },
  readableInk(ink, face) {
    const rgb = hex => [1,3,5].map(index => parseInt(hex.slice(index,index+2),16));
    const luminance = hex => rgb(hex).reduce((sum, byte, index) => {
      const value = byte / 255;
      return sum + [.2126,.7152,.0722][index] * (value <= .04045 ? value / 12.92 : ((value+.055)/1.055)**2.4);
    }, 0);
    const ratio = text => (Math.max(luminance(text),luminance(face))+.05)/(Math.min(luminance(text),luminance(face))+.05);
    if (ratio(ink) >= 4.5) return ink;
    for (let fraction = .9; fraction >= 0; fraction -= .1) {
      const darker = '#' + rgb(ink).map(byte => Math.round(byte*fraction).toString(16).padStart(2,'0')).join('');
      if (ratio(darker) >= 4.5) return darker;
    }
    return luminance(face) > .179 ? '#000000' : '#ffffff';
  },
  async init() {
    try {
      const response = await fetch('soft-hardware-themes.json');
      if (!response.ok) throw new Error('theme resource unavailable');
      const data = await response.json();
      for (const id of ['cream', 'candy', 'forest', 'ocean', 'lavender', 'graphite']) {
        const theme = data.themes?.[id];
        const required = ['background','panel','keyFace','keyEdge','keyInk','gestureFace','gestureRim','gestureInk','sliderFace','sliderEdge','sliderInk','active','handle','trace','accent','accentEdge','accentInk','actionFace','actionEdge','actionInk','text','muted'];
        if (theme && required.every(key => /^#[0-9a-f]{6}$/i.test(theme[key]))) {
          this.themes[id] = Object.fromEntries(required.map(key => [key,theme[key]]));
          this.themes[id].name = typeof theme.name === 'string' ? theme.name : id;
        }
      }
      const picker = document.getElementById('appearance-theme');
      picker.replaceChildren();
      for (const [id, theme] of Object.entries(this.themes)) {
        const option = document.createElement('option'); option.value = id; option.textContent = theme.name; picker.append(option);
      }
      this.apply((await Bridge.call('getSettings')).appearance);
    } catch (_) { document.documentElement.classList.remove('soft-hardware'); }
  },
  apply(settings = this.settings) {
    this.settings = { enabled: true, themeId: 'cream', animationsEnabled: true, ...settings };
    const id = this.themes[this.settings.themeId] ? this.settings.themeId : 'cream';
    const theme = this.themes[id];
    const root = document.documentElement;
    root.dataset.theme = id;
    if (theme) root.style.setProperty('--sh-active-ink', this.readableInk(theme.trace, theme.active));
    root.classList.toggle('soft-hardware', this.settings.enabled && !!theme);
    root.classList.toggle('appearance-no-motion', !this.settings.animationsEnabled);
    if (theme) for (const [key, value] of Object.entries(theme)) {
      if (['name', 'en'].includes(key)) continue;
      const color = key.endsWith('Ink') ? this.readableInk(value, key === 'accentInk' ? theme.accent : theme[key.replace('Ink','Face')]) : value;
      root.style.setProperty('--sh-' + key.replace(/[A-Z]/g, letter => '-' + letter.toLowerCase()), color);
    }
    document.getElementById('appearance-enabled').checked = this.settings.enabled;
    document.getElementById('appearance-motion').checked = this.settings.animationsEnabled;
    document.getElementById('appearance-note').textContent = this.settings.enabled ? '' : '已关闭主题样式。仍可预选主题，重新开启后应用。';
    document.getElementById('appearance-theme').value = id;
    if (typeof ChoicePicker !== 'undefined') ChoicePicker.sync(document.getElementById('appearance-theme'));
  },
  async change(values) {
    const inputs = ['appearance-enabled', 'appearance-motion', 'appearance-theme'].map(id => document.getElementById(id));
    inputs.forEach(input => { input.disabled = true; if (input.tagName === 'SELECT') ChoicePicker.sync(input); });
    const message = document.getElementById('settings-msg'); message.textContent = '';
    try { this.apply((await Bridge.call('setAppearance', values)).appearance); }
    catch (error) { this.apply(); message.textContent = '保存失败：' + error.message; }
    finally { inputs.forEach(input => { input.disabled = false; if (input.tagName === 'SELECT') ChoicePicker.sync(input); }); }
  },
};
for (const [id, key] of [['appearance-enabled', 'enabled'], ['appearance-motion', 'animationsEnabled'], ['appearance-theme', 'themeId']]) {
  document.getElementById(id).addEventListener('change', event => Appearance.change({ [key]: key === 'themeId' ? event.target.value : event.target.checked }));
}

const ControlStyle = {
  apply(el, button) {
    // One physical radius for both axes prevents elliptical corners on long controls.
    el.style.borderRadius = button.corner >= 1 ? '9999px' : (button.corner * 80) + 'px';
    el.style.background = button.color;
    el.style.color = Appearance.readableInk(keyInk(button.color), button.color);
    el.style.opacity = 1;
    el.style.setProperty('--control-opacity', button.opacity);
    el.style.background = `color-mix(in srgb, ${button.color} ${button.opacity * 100}%, transparent)`;
    if (button.customColor) {
      el.style.setProperty('--control-face', button.color);
      el.style.setProperty('--control-ink', el.style.color);
      el.style.setProperty('--control-edge', '#' + [1,3,5].map(index => Math.round(parseInt(button.color.slice(index,index+2),16)*.72).toString(16).padStart(2,'0')).join(''));
    }
    if (button.opacity < 1) {
      const theme = Appearance.settings.enabled ? Appearance.themes[Appearance.settings.themeId] : null;
      const face = button.customColor || !theme ? button.color :
        theme[button.kind === 'gesture' ? 'gestureFace' : button.kind === 'relative_slider' ? 'sliderFace' : 'keyFace'];
      const background = theme?.background || '#e9dfcd';
      const blended = '#' + [1,3,5].map(index => {
        const value = parseInt(face.slice(index,index+2),16) * button.opacity +
          parseInt(background.slice(index,index+2),16) * (1-button.opacity);
        return Math.round(value).toString(16).padStart(2,'0');
      }).join('');
      el.style.color = Appearance.readableInk(keyInk(blended), blended);
      el.style.setProperty('--control-ink', el.style.color);
      el.style.background = blended;
    }
  },
};
