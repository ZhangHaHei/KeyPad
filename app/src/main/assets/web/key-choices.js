// Shared presentation order for every keyboard mapping picker. Native key IDs stay unchanged.
const KeyChoices = {
  sections: [
    ['letters', '字母键'], ['numbers', '数字键'], ['symbols', '符号键'],
    ['editing', '输入与编辑'], ['navigation', '方向与导航'], ['function', '功能键'],
    ['modifiers', '修饰键'], ['numpad', '数字小键盘'], ['media', '音量与媒体'],
    ['mouse', '鼠标与滚轮'], ['other', '其他'],
  ],
  category(name) {
    if (/^[A-Z]$/.test(name)) return 'letters';
    if (/^[0-9]$/.test(name)) return 'numbers';
    if (/^F\d+$/.test(name)) return 'function';
    if (/^NUM_/.test(name)) return 'numpad';
    if (/^(RIGHT_)?(CTRL|SHIFT|ALT|WIN)$/.test(name)) return 'modifiers';
    if (/^(ARROW_|PAGE_)/.test(name) || ['HOME','END'].includes(name)) return 'navigation';
    if (['ENTER','ESC','BACKSPACE','TAB','SPACE','DELETE','INSERT','CAPS_LOCK'].includes(name)) return 'editing';
    if (/^(VOLUME_|MEDIA_)/.test(name) || name === 'MUTE') return 'media';
    if (/^(MOUSE_|WHEEL_)/.test(name)) return 'mouse';
    if (['MINUS','EQUAL','BRACKET_LEFT','BRACKET_RIGHT','BACKSLASH','NON_US_HASH','SEMICOLON',
      'QUOTE','GRAVE','COMMA','PERIOD','SLASH','NON_US_BACKSLASH'].includes(name)) return 'symbols';
    if (['PRINT_SCREEN','SCROLL_LOCK','PAUSE','MENU'].includes(name)) return 'function';
    return 'other';
  },
  exactMatches(keys, input) {
    const value = input.normalize('NFKC');
    const aliases = { ' ': 'SPACE', '\n': 'ENTER', '\r': 'ENTER', '\t': 'TAB', '+': 'NUM_ADD', '*': 'NUM_MULTIPLY',
      '回车': 'ENTER', '换行': 'ENTER', '空格': 'SPACE', '制表': 'TAB', '退格': 'BACKSPACE', '删除': 'DELETE',
      '上': 'ARROW_UP', '下': 'ARROW_DOWN', '左': 'ARROW_LEFT', '右': 'ARROW_RIGHT',
      escape: 'ESC', return: 'ENTER', control: 'CTRL' };
    const query = value.trim().toLowerCase().replaceAll('_', ' ');
    const alias = aliases[value] || aliases[query];
    if (alias) return keys.filter(key => key.name === alias);
    if (!query) return [];
    return keys.filter(key => key.name.toLowerCase().replaceAll('_', ' ') === query || key.label.toLowerCase() === query);
  },
  shiftedAction(input) {
    const key = { '!':'1', '@':'2', '#':'3', '$':'4', '%':'5', '^':'6', '&':'7', '(':'9', ')':'0',
      '_':'MINUS', '{':'BRACKET_LEFT', '}':'BRACKET_RIGHT', '|':'BACKSLASH', ':':'SEMICOLON',
      '"':'QUOTE', '~':'GRAVE', '<':'COMMA', '>':'PERIOD', '?':'SLASH' }[input.normalize('NFKC')];
    return key ? 'SHIFT+' + key : '';
  },
  groups(keys, query = '') {
    const exact = this.exactMatches(keys, query);
    if (exact.length) return this.sections.map(([id, title]) => ({id,title,keys:exact.filter(key=>this.category(key.name)===id)}))
      .filter(group=>group.keys.length);
    const search = query.normalize('NFKC').trim().toLowerCase().replaceAll('_', ' ');
    return this.sections.map(([id, title]) => ({ id, title, keys: keys.filter(key =>
      this.category(key.name) === id &&
      (key.label + ' ' + key.name.replaceAll('_', ' ') + ' ' + title).toLowerCase().includes(search)
    ).sort((a,b) => a.name.localeCompare(b.name, 'en', {numeric:true}) ) })).filter(group => group.keys.length);
  },
};
if (typeof module !== 'undefined') module.exports = KeyChoices;
