// Interface colors per theme (CSS variables). The editor colors come from the matching Neovim color scheme.
const dark = {
  scheme: 'dark', nvim: 'dark_modern',
  '--editor': '#1F1F1F', '--side': '#181818', '--activity': '#181818', '--activityFg': '#D7D7D7', '--activityOff': '#868686',
  '--titlebar': '#181818', '--tabOff': '#181818', '--status': '#181818', '--statusFg': '#CCCCCC', '--border': '#2B2B2B',
  '--fg': '#CCCCCC', '--muted': '#868686', '--accent': '#0078D4', '--input': '#313131', '--widget': '#202020',
  '--hover': '#2A2D2E', '--sel': '#04395E', '--btn': '#0078D4', '--btnFg': '#FFFFFF',
  '--err': '#F14C4C', '--warn': '#CCA700', '--info': '#3794FF', '--mod': '#E2C08D', '--add': '#73C991', '--del': '#C74E39',
};
const light = {
  scheme: 'light', nvim: 'light_modern',
  '--editor': '#FFFFFF', '--side': '#F8F8F8', '--activity': '#F8F8F8', '--activityFg': '#1F1F1F', '--activityOff': '#616161',
  '--titlebar': '#F8F8F8', '--tabOff': '#F8F8F8', '--status': '#F8F8F8', '--statusFg': '#3B3B3B', '--border': '#E5E5E5',
  '--fg': '#3B3B3B', '--muted': '#6E7681', '--accent': '#005FB8', '--input': '#FFFFFF', '--widget': '#F8F8F8',
  '--hover': '#F2F2F2', '--sel': '#E4E6F1', '--btn': '#005FB8', '--btnFg': '#FFFFFF',
  '--err': '#E51400', '--warn': '#BF8803', '--info': '#1A85FF', '--mod': '#895503', '--add': '#587C0C', '--del': '#AD0707',
};

export const THEMES = {
  'Default Dark Modern': dark,
  'Default Dark+': Object.assign({}, dark, {
    nvim: 'dark_plus', '--editor': '#1E1E1E', '--side': '#252526', '--activity': '#333333', '--activityFg': '#FFFFFF', '--activityOff': '#858585',
    '--titlebar': '#3C3C3C', '--tabOff': '#2D2D2D', '--status': '#007ACC', '--statusFg': '#FFFFFF', '--border': '#3C3C3C',
    '--accent': '#007ACC', '--input': '#3C3C3C', '--widget': '#252526', '--sel': '#094771', '--btn': '#0E639C',
  }),
  'Default Light Modern': light,
  'Default Light+': Object.assign({}, light, {
    nvim: 'light_plus', '--side': '#F3F3F3', '--activity': '#2C2C2C', '--activityFg': '#FFFFFF', '--activityOff': '#8F8F8F',
    '--titlebar': '#DDDDDD', '--tabOff': '#ECECEC', '--status': '#007ACC', '--statusFg': '#FFFFFF', '--border': '#E7E7E7',
    '--accent': '#007ACC', '--btn': '#007ACC',
  }),
  'Default High Contrast': Object.assign({}, dark, {
    nvim: 'hc', '--editor': '#000000', '--side': '#000000', '--activity': '#000000', '--activityFg': '#FFFFFF', '--activityOff': '#B0B0B0',
    '--titlebar': '#000000', '--tabOff': '#000000', '--status': '#000000', '--statusFg': '#FFFFFF', '--border': '#6FC3DF',
    '--fg': '#FFFFFF', '--muted': '#C0C0C0', '--accent': '#F38518', '--input': '#000000', '--widget': '#0C141F',
    '--hover': '#1B1B1B', '--sel': '#1B3A5C', '--btn': '#0F4A85',
  }),
};

export function themeFor(name) { return THEMES[name] || THEMES['Default Dark Modern']; }

export function applyTheme(name, root) {
  const t = themeFor(name);
  for (const [k, v] of Object.entries(t)) if (k.startsWith('--')) root.style.setProperty(k, v);
  root.style.setProperty('color-scheme', t.scheme);
  return t;
}

// ---- syntax color palettes (the editor text) ----
// Each palette gives the eleven code colors. "Default" keeps the colors of the chosen theme.
const KEYS = ['comment', 'str', 'num', 'kw', 'ctl', 'fn', 'var', 'type', 'const', 'op', 'esc'];
const DARK_BASE = { comment: '#6A9955', str: '#CE9178', num: '#B5CEA8', kw: '#569CD6', ctl: '#C586C0', fn: '#DCDCAA', var: '#9CDCFE', type: '#4EC9B0', const: '#4FC1FF', op: '#D4D4D4', esc: '#D7BA7D' };
const LIGHT_BASE = { comment: '#008000', str: '#A31515', num: '#098658', kw: '#0000FF', ctl: '#AF00DB', fn: '#795E26', var: '#001080', type: '#267F99', const: '#0070C1', op: '#000000', esc: '#EE0000' };

export const PALETTES = {
  Default: null,
  Vivid: { comment: '#6FBF5F', str: '#FF9B6B', num: '#A6E86B', kw: '#4FA3FF', ctl: '#E066FF', fn: '#FFE066', var: '#7DD3FF', type: '#3DE0C0', const: '#5CC8FF', op: '#E6E6E6', esc: '#FFD166' },
  Soft: { comment: '#7F9F76', str: '#C99C8A', num: '#B9C9A6', kw: '#7BA7CF', ctl: '#B995C2', fn: '#D4D0A8', var: '#A6C8DD', type: '#7FBFB1', const: '#8AB9D6', op: '#CFCFCF', esc: '#CDB98A' },
  Monokai: { comment: '#75715E', str: '#E6DB74', num: '#AE81FF', kw: '#F92672', ctl: '#F92672', fn: '#A6E22E', var: '#F8F8F2', type: '#66D9EF', const: '#AE81FF', op: '#F92672', esc: '#AE81FF' },
  'One Dark': { comment: '#7F848E', str: '#98C379', num: '#D19A66', kw: '#C678DD', ctl: '#C678DD', fn: '#61AFEF', var: '#E06C75', type: '#E5C07B', const: '#D19A66', op: '#56B6C2', esc: '#56B6C2' },
  Dracula: { comment: '#6272A4', str: '#F1FA8C', num: '#BD93F9', kw: '#FF79C6', ctl: '#FF79C6', fn: '#50FA7B', var: '#F8F8F2', type: '#8BE9FD', const: '#BD93F9', op: '#FF79C6', esc: '#FFB86C' },
  'Solarized Dark': { comment: '#6B8A92', str: '#2AA198', num: '#D33682', kw: '#859900', ctl: '#CB4B16', fn: '#268BD2', var: '#93A1A1', type: '#B58900', const: '#CB4B16', op: '#859900', esc: '#DC322F' },
};

function toHsl(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  let h = 0, s = 0;
  if (d) {
    s = d / (1 - Math.abs(2 * l - 1));
    h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return [h, s, l];
}
function fromHsl(h, s, l) {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  const to = (v) => Math.max(0, Math.min(255, Math.round((v + m) * 255))).toString(16).padStart(2, '0');
  return '#' + to(r) + to(g) + to(b);
}
// pct is a relative change in percent: +30 makes colors 30% stronger, -30 makes them softer. Greys stay grey.
export function adjustSaturation(hex, pct) {
  if (!pct) return hex.toUpperCase();
  const [h, s, l] = toHsl(hex);
  return fromHsl(h, Math.max(0, Math.min(1, s * (1 + pct / 100))), l).toUpperCase();
}

// The eleven code colors for the current settings (always a full set, used for the swatches).
export function previewColors(palette, saturation, dark) {
  const base = dark && PALETTES[palette] ? PALETTES[palette] : dark ? DARK_BASE : LIGHT_BASE;
  const out = {};
  for (const k of KEYS) out[k] = adjustSaturation(base[k], saturation);
  return out;
}
// What to send to Neovim: nothing when the theme's own colors are wanted unchanged.
export function syntaxColors(palette, saturation, dark) {
  if ((!palette || palette === 'Default' || !dark) && !saturation) return null;
  return previewColors(palette, saturation, dark);
}
export const SYNTAX_LABELS = { kw: 'keyword', ctl: 'if else return', str: '"string"', num: '42', fn: 'function', var: 'variable', type: 'Type', const: 'CONSTANT', comment: '// comment', op: '+ - =', esc: '\\n' };
