// OpenRender shared UI: icons, the API, live events, menus, a confirm dialog, toasts, times, the theme.
// Every icon here is drawn for OpenRender: simple strokes on a 24 grid.

import { KINDS, KIND_ORDER } from "./code-names.js";
import { press, whenGone } from "./later.js";
import { serverInfo } from "./server-info.js";
import { once } from "./asked-once.js";
import { composedKeys, longPress, menuTakesPress } from "./touch-press.js";
import { ownIcon } from "./render-icon.js";

// A menu hint that is a keyboard shortcut ("⌘Z", "⇧1", "Ctrl+Z", "C"), hidden on a phone; other hints (values, sizes) stay.
const KEY_HINT = /^(?:[⌘⇧⌥⌃⌫⌦↵⏎⇥]|Ctrl\+|Alt\+|Shift\+|[A-Z0-9]$|Esc$|Del)/;
// A single-key shortcut (C, K, ], ⇧A): not shown while single-key shortcuts are off (keys.js), as the key does nothing then.
const SINGLE_KEY = /^(?:⇧|Shift\+)?[A-Za-z[\]]$/;
// A phone has no keys to press: no key hints in its menus (R, O, ⌘0), only words.
const hintShown = (h) => h && !(SINGLE_KEY.test(h) && store("oa-single-keys") === "off") && !((KEY_HINT.test(h) || SINGLE_KEY.test(h) || /^F\d{1,2}$/.test(h)) && touchOnly());

const P = {
  home: '<path d="M4 10.2 12 4l8 6.2V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  menu: '<path d="M4.5 7h15M4.5 12h15M4.5 17h15"/>',
  minus: '<path d="M5 12h14"/>',
  numbered: '<path d="M10 6.5h10M10 12h10M10 17.5h10"/><path d="M4.5 5l1-.5v4M4 15.2c.3-.6 1.9-.8 1.9.3 0 .8-1.9 1.6-1.9 2.5h2"/>',
  heat: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 12h16M12 4v16"/><rect x="12" y="4" width="8" height="8" fill="currentColor" stroke="none" opacity=".55"/><rect x="4" y="12" width="8" height="8" fill="currentColor" stroke="none" opacity=".25"/>',
  clock: '<circle cx="12" cy="13" r="7.5"/><path d="M12 9.5V13l2.5 2M9.5 3.5h5"/>',
  history: '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 4.5v3.5H8M12 8v4.5l3 1.5"/>',
  turnInto: '<rect x="3.5" y="8.5" width="11" height="11" rx="2"/><path d="M9.5 5.5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2"/>',
  arrowLeft: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  expand: '<path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/>',
  pause: '<path d="M9 6.5v11M15 6.5v11"/>',
  reset: '<path d="M5.5 12a6.5 6.5 0 1 0 2-4.7"/><path d="M5 4.5v3.8h3.8"/>',
  video: '<rect x="3.5" y="6" width="12.5" height="12" rx="2"/><path d="m16 10.5 4.5-2.5v8L16 13.5"/>',
  bell: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15z"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0"/>',
  mic: '<rect x="9" y="3.5" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5"/>',
  record: '<circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="3" fill="currentColor" stroke="none"/>',
  person: '<circle cx="12" cy="7.5" r="3"/><path d="M6 20v-3.5a6 6 0 0 1 12 0V20"/>',
  bullets: '<path d="M9.5 6.5h10M9.5 12h10M9.5 17.5h10"/><circle cx="5" cy="6.5" r="1" fill="currentColor" stroke="none"/><circle cx="5" cy="12" r="1" fill="currentColor" stroke="none"/><circle cx="5" cy="17.5" r="1" fill="currentColor" stroke="none"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="m20 20-4.5-4.5"/>',
  filter: '<path d="M4 7h16M7 12h10M10 17h4"/>',
  list: '<path d="M9 6.5h11M9 12h11M9 17.5h11"/><circle cx="4.75" cy="6.5" r=".6"/><circle cx="4.75" cy="12" r=".6"/><circle cx="4.75" cy="17.5" r=".6"/>',
  grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6"/>',
  more: '<circle cx="5.5" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="18.5" cy="12" r="1.2" fill="currentColor" stroke="none"/>',
  down: '<path d="m7.5 10 4.5 4.5 4.5-4.5"/>',
  right: '<path d="m10 7.5 4.5 4.5-4.5 4.5"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  pin: '<path d="M9.5 4h5l-.8 5.2 3.3 3.3V14H7v-1.5l3.3-3.3z"/><path d="M12 14v6"/>',
  unpin: '<path d="M9.5 4h5l-.8 5.2 3.3 3.3V14H7v-1.5l3.3-3.3z"/><path d="M12 14v6M4 4l16 16"/>',
  lock: '<rect x="5.5" y="11" width="13" height="9" rx="2"/><path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3"/>',
  chat: '<path d="M5 5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-8l-4 3.5V16H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z"/>',
  comment: '<path d="M12 4.5a7.5 7.5 0 1 1-3.6 14.1L4.5 19.5l1-3.7A7.5 7.5 0 0 1 12 4.5z"/>',
  share: '<path d="M12 14.5V4M8 8l4-4 4 4"/><path d="M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"/>',
  play: '<path d="M8 5.5v13l10.5-6.5z"/>',
  send: '<path d="M12 19V5.5M6.5 11 12 5.5l5.5 5.5"/>',
  edit: '<path d="M5 19h3.5L19 8.5 15.5 5 5 15.5z"/><path d="m13.5 7 3.5 3.5"/>',
  copy: '<rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2"/><path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5"/>',
  trash: '<path d="M4.5 7h15M10 11v6M14 11v6M6.5 7l.9 12.1a1 1 0 0 0 1 .9h7.2a1 1 0 0 0 1-.9L17.5 7M9.5 7V4.5h5V7"/>',
  refresh: '<path d="M19 12a7 7 0 1 1-2.05-4.95"/><path d="M19.2 4.5v3.8h-3.8"/>',
  open: '<path d="M14 4h6v6M20 4l-8 8"/><path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/>',
  x: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  sun: '<circle cx="12" cy="12" r="3.8"/><path d="M12 3.5v1.8M12 18.7v1.8M3.5 12h1.8M18.7 12h1.8M6 6l1.3 1.3M16.7 16.7 18 18M6 18l1.3-1.3M16.7 7.3 18 6"/>',
  moon: '<path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z"/>',
  music: '<path d="M9 17.5V5.5l10.5-2v11"/><circle cx="6.5" cy="17.5" r="2.5"/><circle cx="17" cy="14.5" r="2.5"/>',
  stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="2" fill="currentColor" stroke="none"/>',
  monitor: '<rect x="3.5" y="4.5" width="17" height="11.5" rx="2"/><path d="M8.5 20h7M12 16v4"/>',
  layers: '<path d="m12 4 8 4-8 4-8-4z"/><path d="m4 12 8 4 8-4"/><path d="m4 16 8 4 8-4"/>',
  back: '<path d="M15 6l-6 6 6 6"/>',
  cursor: '<path d="M6.5 4.5 18 11l-5.2 1.6L10 18z"/>',
  hand: '<path d="M8.5 12.5V7a1.5 1.5 0 0 1 3 0v4.5M11.5 11V5.5a1.5 1.5 0 0 1 3 0V11M14.5 11V7a1.5 1.5 0 0 1 3 0v6.5a6.5 6.5 0 0 1-6.5 6.5c-2 0-3.4-.8-4.6-2.3l-2.6-3.4a1.4 1.4 0 0 1 2.2-1.8l2 2.2"/>',
  text: '<path d="M5.5 6.5V5h13v1.5M12 5v14M9.5 19h5"/>',
  frame: '<path d="M8 3.5v17M16 3.5v17M3.5 8h17M3.5 16h17"/>',
  sticky: '<path d="M5 4.5h14a.5.5 0 0 1 .5.5v9l-5.5 5.5H5a.5.5 0 0 1-.5-.5V5a.5.5 0 0 1 .5-.5z"/><path d="M19.5 14H15a1 1 0 0 0-1 1v4.5"/>',
  draw: '<path d="M4 17.5c2.5-5 4.5-9.5 6.5-9.5 2.8 0-1.2 9.5 2 9.5 2.2 0 3.6-3.6 4.6-6.2M17 7.5l1.5-1.5"/>',
  shape: '<rect x="4.5" y="5.5" width="15" height="13" rx="2"/>',
  rect: '<rect x="4.5" y="6" width="15" height="12" rx="1.5"/>',
  ellipse: '<ellipse cx="12" cy="12" rx="8" ry="6.5"/>',
  line: '<path d="M5 19 19 5"/>',
  arrow: '<path d="M5 19 19 5M10.5 5H19v8.5"/>',
  bold: '<path d="M7.5 5h5.25a3.25 3.25 0 0 1 0 6.5H7.5zM7.5 11.5h6a3.5 3.5 0 0 1 0 7h-6z"/>',
  italic: '<path d="M10 5h8M6 19h8M14.5 5l-5 14"/>',
  unlock: '<rect x="5.5" y="11" width="13" height="9" rx="2"/><path d="M8.5 11V8a3.5 3.5 0 0 1 6.8-1.2"/>',
  sparkle: '<path d="M12 4.5c.6 3.6 1.9 5.9 6.5 7.5-4.6 1.6-5.9 3.9-6.5 7.5-.6-3.6-1.9-5.9-6.5-7.5 4.6-1.6 5.9-3.9 6.5-7.5z"/>',
  link: '<path d="M10 14a3.5 3.5 0 0 0 5 0l3-3a3.5 3.5 0 0 0-5-5l-1 1"/><path d="M14 10a3.5 3.5 0 0 0-5 0l-3 3a3.5 3.5 0 0 0 5 5l1-1"/>',
  weight: '<path d="M4.5 6.5h15"/><path d="M4.5 12h15" stroke-width="3"/><path d="M4.5 18h15" stroke-width="4.5"/>',
  border: '<rect x="5" y="5" width="14" height="14" rx="2" stroke-dasharray="3 2.4"/>',
  bringFront: '<rect x="9" y="9" width="10.5" height="10.5" rx="1.5" fill="currentColor" stroke="none"/><path d="M15 6V5.5a1 1 0 0 0-1-1H5.5a1 1 0 0 0-1 1V14a1 1 0 0 0 1 1H6"/>',
  sendBack: '<rect x="4.5" y="4.5" width="10.5" height="10.5" rx="1.5" fill="currentColor" stroke="none"/><path d="M18 9h.5a1 1 0 0 1 1 1v8.5a1 1 0 0 1-1 1H10a1 1 0 0 1-1-1V18"/>',
  page: '<path d="M7 3.5h7l4 4V20a.5.5 0 0 1-.5.5h-10A.5.5 0 0 1 7 20z"/><path d="M14 3.5V8h4"/>',
  pages: '<rect x="8.5" y="8.5" width="11" height="11.5" rx="2"/><path d="M5 15.5V6a2 2 0 0 1 2-2h8.5"/>',
  terminal: '<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="m7.5 10 2.5 2-2.5 2M12.5 14.5h4"/>',
  activity: '<path d="M4 18.5h16"/><path d="m5 15 4.5-5 3.5 3 6-6.5"/>',
  storage: '<ellipse cx="12" cy="6.5" rx="7" ry="2.5"/><path d="M5 6.5v11c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5v-11M5 12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5"/>',
  header: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M3.5 9h17"/>',
  toolbarIcon: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M8 16h8"/>',
  rename: '<path d="M4 7.5V6h11v1.5M9.5 6v12M7.5 18h4"/><path d="M17.5 9v10M15.5 9h4M15.5 19h4"/>',
  zoomIn: '<circle cx="11" cy="11" r="6"/><path d="m20 20-4.5-4.5M11 8.5v5M8.5 11h5"/>',
  users: '<circle cx="9" cy="8.5" r="3"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0"/><path d="M15.5 5.8a3 3 0 0 1 0 5.4M17 14a5.5 5.5 0 0 1 3.5 5"/>',
  // Whiteboard tools and bar
  hash: '<path d="M9.5 4.5 8 19.5M16 4.5l-1.5 15M5 9h14.5M4.5 15H19"/>',
  sticker: '<path d="M19.5 12.5a7.5 7.5 0 1 1-8-8c.5 3.7 3.8 7.4 8 8z"/><path d="M11.5 4.5a8 8 0 0 0 8 8"/><circle cx="9.5" cy="11" r=".9" fill="currentColor" stroke="none"/><path d="M9 15.2c1.4 1.2 3.4 1.4 5 .4"/>',
  image: '<rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m4.5 17 4.8-4.6 3.4 3.2 2.6-2.4 4.2 3.8"/>',
  connector: '<path d="M5 18h4.5a2 2 0 0 0 2-2V8a2 2 0 0 1 2-2H19"/><path d="m16 3.5 3 2.5-3 2.5"/><circle cx="5" cy="18" r="1.3"/>',
  underline: '<path d="M7.5 5v6a4.5 4.5 0 0 0 9 0V5M6 19.5h12"/>',
  alignLeft: '<path d="M4.5 6.5h15M4.5 10.5h9M4.5 14.5h15M4.5 18.5h9"/>',
  alignCenter: '<path d="M4.5 6.5h15M7.5 10.5h9M4.5 14.5h15M7.5 18.5h9"/>',
  alignRight: '<path d="M4.5 6.5h15M10.5 10.5h9M4.5 14.5h15M10.5 18.5h9"/>',
  group: '<rect x="3.5" y="3.5" width="17" height="17" rx="2.5" stroke-dasharray="3 2.6"/><rect x="7" y="7" width="5.5" height="5.5" rx="1"/><rect x="11.5" y="11.5" width="5.5" height="5.5" rx="1"/>',
  ungroup: '<rect x="4.5" y="4.5" width="7" height="7" rx="1.2"/><rect x="12.5" y="12.5" width="7" height="7" rx="1.2"/>',
  tidy: '<rect x="4.5" y="4.5" width="6" height="6" rx="1.2"/><rect x="13.5" y="4.5" width="6" height="6" rx="1.2"/><rect x="4.5" y="13.5" width="6" height="6" rx="1.2"/><rect x="13.5" y="13.5" width="6" height="6" rx="1.2"/>',
  elbow: '<path d="M5 6h5.5a2 2 0 0 1 2 2v8a2 2 0 0 0 2 2H19"/>',
  straight: '<path d="M5 18 19 6"/>',
  headEnd: '<path d="M4.5 12H18M14.5 8l4 4-4 4"/>',
  headBoth: '<path d="M5.5 12h13M9.5 8l-4 4 4 4M14.5 8l4 4-4 4"/>',
  headNone: '<path d="M4.5 12h15"/>',
  dash: '<path d="M4 12h3.5M10.25 12h3.5M16.5 12H20"/>',
  label: '<rect x="4" y="7.5" width="16" height="9" rx="2.5"/><path d="M8 12h8"/>',
  sizeText: '<path d="M4 18 8.5 6h1L14 18M5.6 14h6.8M15 18l2.75-7h.5L21 18M15.9 15.8h4.2"/>',
  palette: '<path d="M12 4a8 8 0 1 0 0 16c1.2 0 1.6-.9 1.2-1.8-.6-1.3.3-2.7 1.7-2.7H17a3 3 0 0 0 3-3C20 7.5 16.4 4 12 4z"/><circle cx="8" cy="11" r="1" fill="currentColor" stroke="none"/><circle cx="11" cy="7.8" r="1" fill="currentColor" stroke="none"/><circle cx="15.2" cy="8.6" r="1" fill="currentColor" stroke="none"/>',
  // The side panel and the element bar
  download: '<path d="M12 4.5v10.5M7.5 10.5 12 15l4.5-4.5"/><path d="M5 19.5h14"/>',
  sliders: '<path d="M4.5 7.5h8M16.5 7.5h3M4.5 16.5h3M11.5 16.5h8"/><circle cx="14.5" cy="7.5" r="2"/><circle cx="9.5" cy="16.5" r="2"/>',
  button: '<rect x="3.5" y="7.5" width="17" height="9" rx="3"/><path d="M9 12h6"/>',
  row: '<rect x="3.5" y="7" width="5" height="10" rx="1.2"/><rect x="9.5" y="7" width="5" height="10" rx="1.2"/><rect x="15.5" y="7" width="5" height="10" rx="1.2"/>',
  column: '<rect x="7" y="3.5" width="10" height="5" rx="1.2"/><rect x="7" y="9.5" width="10" height="5" rx="1.2"/><rect x="7" y="15.5" width="10" height="5" rx="1.2"/>',
  input: '<rect x="3.5" y="7" width="17" height="10" rx="2"/><path d="M7.5 10v4"/>',
  alignJustify: '<path d="M4.5 6.5h15M4.5 10.5h15M4.5 14.5h15M4.5 18.5h15"/>',
  alignObjLeft: '<path d="M4.5 4v16"/><rect x="7" y="7" width="12" height="4" rx="1"/><rect x="7" y="13" width="7" height="4" rx="1"/>',
  alignObjCenter: '<path d="M12 4v16"/><rect x="6" y="7" width="12" height="4" rx="1"/><rect x="8.5" y="13" width="7" height="4" rx="1"/>',
  alignObjRight: '<path d="M19.5 4v16"/><rect x="5" y="7" width="12" height="4" rx="1"/><rect x="10" y="13" width="7" height="4" rx="1"/>',
  alignObjTop: '<path d="M4 4.5h16"/><rect x="7" y="7" width="4" height="12" rx="1"/><rect x="13" y="7" width="4" height="7" rx="1"/>',
  alignObjMiddle: '<path d="M4 12h16"/><rect x="7" y="6" width="4" height="12" rx="1"/><rect x="13" y="8.5" width="4" height="7" rx="1"/>',
  alignObjBottom: '<path d="M4 19.5h16"/><rect x="7" y="5" width="4" height="12" rx="1"/><rect x="13" y="10" width="4" height="7" rx="1"/>',
  none: '<circle cx="12" cy="12" r="7"/><path d="m7 17 10-10"/>',
  bsolid: '<path d="M4.5 12h15"/>',
  bdashed: '<path d="M4.5 12h4M10 12h4M15.5 12h4"/>',
  bdotted: '<path d="M5 12h.01M9.33 12h.01M13.67 12h.01M18 12h.01" stroke-width="2.6"/>',
  sides: '<path d="M8 4.5H5.5a1 1 0 0 0-1 1V8M16 4.5h2.5a1 1 0 0 1 1 1V8M8 19.5H5.5a1 1 0 0 1-1-1V16M16 19.5h2.5a1 1 0 0 0 1-1V16"/><rect x="9" y="9" width="6" height="6" rx="1"/>',
  corners: '<path d="M4.5 10V7.5a3 3 0 0 1 3-3H10M14 4.5h2.5a3 3 0 0 1 3 3V10M19.5 14v2.5a3 3 0 0 1-3 3H14M10 19.5H7.5a3 3 0 0 1-3-3V14"/>',
  undo: '<path d="M9 14 4.5 9.5 9 5"/><path d="M4.5 9.5H14a5.5 5.5 0 0 1 0 11h-3"/>',
  redo: '<path d="m15 14 4.5-4.5L15 5"/><path d="M19.5 9.5H10a5.5 5.5 0 0 0 0 11h3"/>',
  globe: '<circle cx="12" cy="12" r="8"/><path d="M4 12h16M12 4c2.5 2.6 3.5 5.2 3.5 8s-1 5.4-3.5 8c-2.5-2.6-3.5-5.2-3.5-8s1-5.4 3.5-8z"/>',
  computer: '<rect x="3.5" y="4.5" width="17" height="11.5" rx="2"/><path d="M8.5 20h7M12 16v4"/>',
  up: '<path d="m7.5 14 4.5-4.5 4.5 4.5"/>',
  // The types
  doc: '<path d="M6.5 3.5h7l4.5 4.5v11.5a1 1 0 0 1-1 1H6.5a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1z"/><path d="M13.5 3.5V8H18M8.5 12.5h7M8.5 16h4.5"/>',
  slides: '<rect x="3.5" y="4.5" width="17" height="11.5" rx="1.5"/><path d="M12 16v3M8.5 20h7"/><path d="m10.5 7.8 3.6 2.4-3.6 2.4z"/>',
  sheet: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 9.5h16M4 14.5h16M10 4v16"/>',
  design: '<path d="M12 3.5 17.5 10l-2.3 6.5H8.8L6.5 10z"/><path d="M12 3.5v7"/><circle cx="12" cy="12" r="1.5"/><path d="M8.5 20h7"/>',
  data: '<path d="M4 20h16"/><rect x="5.5" y="11" width="3" height="6" rx=".8"/><rect x="10.5" y="5.5" width="3" height="11.5" rx=".8"/><rect x="15.5" y="8.5" width="3" height="8.5" rx=".8"/>',
  "design-system": '<path d="M12 4a8 8 0 1 0 0 16c1.2 0 1.6-.9 1.2-1.8-.6-1.3.3-2.7 1.7-2.7H17a3 3 0 0 0 3-3C20 7.5 16.4 4 12 4z"/><circle cx="8" cy="11" r="1" fill="currentColor" stroke="none"/><circle cx="11" cy="7.8" r="1" fill="currentColor" stroke="none"/><circle cx="15.2" cy="8.6" r="1" fill="currentColor" stroke="none"/>',
  whiteboard: '<rect x="3.5" y="3.5" width="8" height="8" rx="1.6"/><circle cx="16.5" cy="16.5" r="4"/><path d="M11.5 7.5h3a2 2 0 0 1 2 2v3"/>',
  code: '<path d="m8.5 7.5-4.5 4.5 4.5 4.5M15.5 7.5l4.5 4.5-4.5 4.5M13.2 5.5l-2.4 13"/>',
  motion: '<rect x="3.5" y="6" width="17" height="12" rx="2"/><path d="M3.5 9.5h17M3.5 14.5h17M8 6v3.5M16 6v3.5M8 14.5V18M16 14.5V18"/>',
  // Playing and the timeline
  sound: '<path d="M5 10v4h3l4.5 3.5v-11L8 10z"/><path d="M15.5 9.5a3.5 3.5 0 0 1 0 5M17.8 7.2a7 7 0 0 1 0 9.6"/>',
  soundOff: '<path d="M5 10v4h3l4.5 3.5v-11L8 10z"/><path d="m16 10 4 4M20 10l-4 4"/>',
  loop: '<path d="M17 4.5 20 7.5l-3 3"/><path d="M20 7.5H7.5A3.5 3.5 0 0 0 4 11v1M7 19.5l-3-3 3-3"/><path d="M4 16.5h12.5A3.5 3.5 0 0 0 20 13v-1"/>',
  toStart: '<path d="M6 6v12M18 6.5v11L9.5 12z"/>',
  caption: '<rect x="3.5" y="5.5" width="17" height="13" rx="2.5"/><path d="M7 14.5h6M15.5 14.5H17M7 11.5h2M11.5 11.5H17"/>',
  eye: '<path d="M3.5 12s3-6 8.5-6 8.5 6 8.5 6-3 6-8.5 6-8.5-6-8.5-6z"/><circle cx="12" cy="12" r="2.5"/>',
  split: '<path d="M12 4v16"/><path d="M8.5 8 4.5 12l4 4M15.5 8l4 4-4 4"/>',
  fit: '<path d="M4 6v12M20 6v12M7.5 12h9M10 9l-3 3 3 3M14 9l3 3-3 3"/>',
  left: '<path d="m14 7.5-4.5 4.5 4.5 4.5"/>',
  chart: '<path d="M4 4v16h16"/><path d="M8 16v-5M12 16V8M16 16v-7" stroke-width="2.4"/>',
  table: '<rect x="4" y="5" width="16" height="14" rx="1.5"/><path d="M4 10h16M4 14.5h16M10 5v14"/>',
  roundRect: '<rect x="4.5" y="6" width="15" height="12" rx="4"/>',
  diamond: '<path d="M12 4 20 12 12 20 4 12z"/>',
  blockArrow: '<path d="M4 9.5h9V6l7 6-7 6v-3.5H4z"/>',
  fullscreen: '<path d="M4.5 9V4.5H9M15 4.5h4.5V9M19.5 15v4.5H15M9 19.5H4.5V15"/>',
  notes: '<rect x="4.5" y="4" width="15" height="16" rx="1.5"/><path d="M8 9h8M8 12.5h8M8 16h5"/>',
  eyeOff: '<path d="M3.5 12s3-6 8.5-6c1.6 0 3 .5 4.2 1.2M20.5 12s-3 6-8.5 6c-1.6 0-3-.5-4.2-1.2"/><path d="M4 20 20 4"/>',
  folder: '<path d="M4 7.5a1.5 1.5 0 0 1 1.5-1.5h3.7l2 2.2h7.3A1.5 1.5 0 0 1 20 9.7v7.8a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z"/>',
  folderPlus: '<path d="M4 7.5a1.5 1.5 0 0 1 1.5-1.5h3.7l2 2.2h7.3A1.5 1.5 0 0 1 20 9.7v7.8a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z"/><path d="M12 11v5M9.5 13.5h5"/>',
  archive: '<rect x="3.5" y="5" width="17" height="4" rx="1.2"/><path d="M5 9v9a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9M10 12.5h4"/>',
  logo: '<rect x="3.5" y="3.5" width="17" height="17" rx="5"/><circle cx="10" cy="10" r="2.5"/><path d="M13.5 16.5h3M16.5 13.5v3"/>',
};

export function icon(name, size = 16, cls = "") {
  return `<svg class="i ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true">${P[name] || ""}</svg>`;
}

export const TYPES = {
  doc: { label: "Docs", one: "Doc", creatable: true },
  slides: { label: "Slides", one: "Slides", creatable: true },
  sheet: { label: "Sheets", one: "Sheet", creatable: true },
  design: { label: "Designs", one: "Design", creatable: true },
  data: { label: "Dashboards", one: "Dashboard", creatable: true },
  whiteboard: { label: "Whiteboards", one: "Whiteboard", creatable: true },
  "design-system": { label: "Design systems", one: "Design system", creatable: true },
  code: { label: "Code", one: "Code", creatable: true },
  motion: { label: "Animations", one: "Animation", creatable: true },
};
// One order everywhere: the tiles, the New menus and the filter.
export const TILE_ORDER = ["doc", "slides", "sheet", "design", "data", "whiteboard", "code", "motion"];
export const MENU_ORDER = [...TILE_ORDER, "design-system"];
// What a render is called: a code render by its kind ("React component").
export const oneOf = (a) => (a?.type === "code" && KINDS[a.kind]?.one) || TYPES[a?.type]?.one || a?.type || "";
// The New menu everywhere: a row per type; Code opens its kinds. make(type, kind) makes it.
// leaveOut: the types the server doesn't keep (/api/info not: the hosted site has no code and no animations) are no rows.
const AWAY = new Set();
export const leaveOut = (types) => { for (const t of Array.isArray(types) ? types : []) AWAY.add(t); };
export function newItems(make) {
  const ink = (t) => `<span class="type-ink" data-type="${t}">${icon(t, 16)}</span>`;
  return MENU_ORDER.filter((t) => !AWAY.has(t)).map((t) => ({
    label: TYPES[t].one, iconHtml: ink(t), disabled: !TYPES[t].creatable, badge: TYPES[t].creatable ? null : "Soon",
    ...(t === "code" ? { items: codeItems(make) } : { onSelect: () => make(t) }),
  }));
}
// The New menu of a render's own page: makes one and opens it. alsoNew(part, (module) => items): what the page adds under
// the types, from a part of it that comes later (viewer/later.js).
export async function makeNew(type, kind) {
  try { location.href = (await api.create(type, null, kind)).url; } catch (e) { toast(e.message, { error: true }); }
}
let moreNew = null;
export const alsoNew = (part, items) => { moreNew = { part, items }; };
export const openNewMenu = (anchor) => (moreNew ? use(moreNew.part, (m) => openMenu(anchor, [...newItems(makeNew), ...moreNew.items(m)])) : openMenu(anchor, newItems(makeNew)));
export const codeItems = (make) => KIND_ORDER.map((k) => ({ label: KINDS[k].one, desc: KINDS[k].about, onSelect: () => make("code", k) }));

// A render's mark in a list: the icon picked for it (render-icon.js), else its kind's in the kind's colour. markOf: on the
// kind's ground, as typeMark.
export function inkOf(a, size = 16) {
  const own = ownIcon(a);
  return `<span class="type-ink${own ? " own-icon" : ""}" data-type="${esc(a.type)}"${own ? ` style="--s:${size}px"` : ""}>${own || icon(TYPES[a.type] ? a.type : "copy", size)}</span>`;
}
export function markOf(a, size = 22, iconSize = 14) {
  const own = ownIcon(a);
  return own ? `<span class="type-mark own-icon" data-type="${esc(a.type)}" style="--s:${iconSize}px;width:${size}px;height:${size}px">${own}</span>` : typeMark(a.type, size, iconSize);
}
export function typeMark(type, size = 22, iconSize = 14) {
  return `<span class="type-mark" data-type="${esc(type)}" style="width:${size}px;height:${size}px">${icon(type, iconSize)}</span>`;
}

export function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// An address as words. One typed by hand or cut off may hold a % that is no code: it stays as it is.
export const decoded = (s) => { try { return decodeURIComponent(s); } catch { return String(s); } };

// ---------- the API

async function req(method, url, body) {
  const res = await fetch(url, {
    method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch {}
  if (!res.ok) throw Object.assign(new Error(data?.error || "OpenRender couldn't do that just now. Try again."), { status: res.status });
  return data;
}
const enc = encodeURIComponent;

export const api = {
  list: () => req("GET", "/api/artifacts"),
  get: (id) => req("GET", `/api/artifacts/${enc(id)}`),
  create: (type, title, kind, more = {}) => { const what = { type, ...(title ? { title } : {}), ...(kind ? { kind } : {}), ...(type === "sheet" ? { timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone } : {}), ...more }; return once(`oa-new:${JSON.stringify(what)}`, (mid) => req("POST", "/api/artifacts", { ...what, mid })); },
  patch: (id, patch) => req("PATCH", `/api/artifacts/${enc(id)}`, patch),
  remove: (id) => req("DELETE", `/api/artifacts/${enc(id)}`),
  duplicate: (id) => once(`oa-copy:${id}`, (mid) => req("POST", `/api/artifacts/${enc(id)}/duplicate`, { mid })),
  trash: () => req("GET", "/api/trash"),
  restore: (trashId) => req("POST", `/api/trash/${enc(trashId)}/restore`),
  purge: (trashId) => req("DELETE", `/api/trash/${enc(trashId)}`),
  together: (id) => req("GET", `/api/artifacts/${enc(id)}/together`),
  related: (id, fresh = false) => req("GET", `/api/artifacts/${enc(id)}/related${fresh ? "?fresh=1" : ""}`),
  opened: (id) => req("POST", `/api/artifacts/${enc(id)}/opened`),
  turnInto: (id, to, more = {}) => req("POST", `/api/artifacts/${enc(id)}/turn-into`, { ...more, to }),
};

// ---------- ?version=<v>: the page shows that version of a design, a whiteboard or a deck, read-only (versions.js
// puts it in a frame over the live one). Its files and its canvas, board or deck are read from the version.
export const SHOWN_VERSION = (() => { try { return new URLSearchParams(location.search).get("version") || null; } catch { return null; } })();
// The URL of an artifact's file, as it is now or in the version shown.
export const artifactFileUrl = (id, rel) => (SHOWN_VERSION ? `/a/${enc(id)}/v/${enc(SHOWN_VERSION)}/files/` : `/a/${enc(id)}/files/`) + String(rel).split("/").map(enc).join("/");
// Where the canvas, the board or the deck is read: /api/artifacts/<id>/<part>, or the version's.
export const artifactReadUrl = (id, part) => (SHOWN_VERSION ? `/api/artifacts/${enc(id)}/versions/${enc(SHOWN_VERSION)}/${part}` : `/api/artifacts/${enc(id)}/${part}`);

// ---------- live events: handler(evt) for every event; onReconnect() after the stream comes back,
// since events in the gap are lost and the page should read again.
//
// The stream holds one of the browser's few connections to this server (Chrome allows six per host), and every
// open tab holds one. So a page lets go of it as soon as it is left (or about to be), and a tab hidden for a while
// lets go too and reconnects, reading again, when it is shown: a click on a link never waits behind them.
//
// A stream can be dead and look open: the computer slept, or went to another network. The server says ping every 25 s
// (lib/events.mjs), so one that said it and then says nothing for QUIET_MS is made anew, as is one after a gap in the
// page's own clock. And the browser gives up for good on one that was answered with an error (a proxy whose server is
// being started again): that one is asked for again too.
const HIDDEN_MS = 10000, LOOK_MS = 10000, QUIET_MS = 70000;
// onState(there): the server doesn't answer, or does again.
//
// The hosted site has no stream to hold: it says hello, closes, and says after how long to come again, longer the longer
// nothing changed. of: the render this page shows; its hello then says what there is to read (onReconnect gets it, {} from
// one that doesn't say). A page he comes back to asks at once, and .now() does (an agent's sign came another way).
export function onEvents(handler, onReconnect = () => {}, onState = () => {}, { of = null } = {}) {
  let es = null, lost = false, stopped = false, hideTimer = null, heard = 0, tells = true, looked = Date.now(), visits = false;
  const open = () => {
    if (es || stopped) return;
    const mine = es = new EventSource(of ? `/api/events?of=${enc(of)}` : "/api/events");
    heard = Date.now();
    tells = true;         // until it says hello: one that never does is dead too
    es.onmessage = (m) => { heard = Date.now(); try { handler(JSON.parse(m.data)); } catch {} };
    es.addEventListener("ping", () => { heard = Date.now(); tells = true; });
    es.addEventListener("hello", (m) => {
      let says = {};
      try { const j = JSON.parse(m.data); if (j && typeof j === "object") says = j; } catch {}
      visits = "rev" in says;
      heard = Date.now();
      tells = false;
      onState(true, says);
      if (lost) { lost = false; onReconnect(says); }
    });
    es.onerror = () => { lost = true; onState(false); if (mine.readyState === 2) setTimeout(look, 3000); };
  };
  const anew = () => { if (es) { shut(); open(); } };
  const look = () => {
    const t = Date.now(), gap = Math.abs(t - looked);
    looked = t;
    if (es && document.visibilityState !== "hidden" && (es.readyState === 2 || gap > 4 * LOOK_MS || (tells && t - heard > QUIET_MS))) anew();
  };
  const looking = setInterval(look, LOOK_MS);
  // now(gap): once in gap ms at most (a sign comes with every step of an agent's), and the last one is never left out.
  let soon = 0;
  const now = (gap = 1000) => { if (visits && es && !soon) soon = setTimeout(() => { soon = 0; anew(); }, Math.max(0, gap - (Date.now() - heard))); };
  addEventListener("online", anew);
  addEventListener("focus", () => now());
  const shut = () => {
    if (!es) return;
    es.close();
    es = null;
    lost = true;           // events meanwhile are missed: read again on the way back
  };
  const leaving = () => { clearTimeout(hideTimer); shut(); };
  // A navigation that does not happen after all (a download, say) leaves the page here: listen again then.
  addEventListener("beforeunload", () => {
    leaving();
    setTimeout(() => { if (document.visibilityState === "visible") open(); }, 5000);
  });
  addEventListener("pagehide", leaving);
  // Back from the back-forward cache: listen again.
  addEventListener("pageshow", (e) => { if (e.persisted && document.visibilityState === "visible") open(); });
  document.addEventListener("visibilitychange", () => {
    clearTimeout(hideTimer);
    if (document.visibilityState === "hidden") hideTimer = setTimeout(shut, HIDDEN_MS);
    else { look(); open(); }
  });
  // A page opened in a tab that isn't shown (a link opened in the background) listens from when it is, and reads again
  // then: until somebody looks at it, it neither holds a connection nor asks the server every few seconds.
  if (document.visibilityState === "hidden") lost = true;
  else open();
  return Object.assign(() => { stopped = true; clearInterval(looking); clearTimeout(soon); leaving(); }, { now });
}

// ---------- times

export function relTime(iso) {
  if (!iso) return "";
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 45) return "now";
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  const d = new Date(t), n = new Date();
  // within the week, the day as it is said ("what did I do on Tuesday"): yesterday, or the day's name; then the date
  const days = Math.round((new Date(n.getFullYear(), n.getMonth(), n.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
  if (days === 1) return "yesterday";
  if (days > 1 && days < 7) return d.toLocaleDateString("en-US", { weekday: "long" });
  const opts = d.getFullYear() === n.getFullYear() ? { month: "short", day: "numeric" } : { month: "short", day: "numeric", year: "numeric" };
  return d.toLocaleDateString("en-US", opts);
}

// An artifact's "Updated" time, kept live: every change to its content (any "changed" event but artifact.json,
// which brings its own updatedAt) moves it to now, in place, so every module holding the same object sees it.
export function noteChanged(A, evt, now = new Date()) {
  if (!A || !evt || evt.type !== "changed" || evt.id !== A.id || evt.path === "artifact.json") return false;
  const t = now.toISOString();
  if (A.updatedAt && A.updatedAt > t) return false;
  A.updatedAt = t;
  return true;
}

// ---------- menus
let openMenuEl = null;
// back: the keyboard goes back to where the menu was opened from (it was closed or chosen from by keyboard).
export function closeMenu(back = false) {
  if (!openMenuEl) return;
  const { el, anchor, before, cleanup } = openMenuEl;
  openMenuEl = null;
  cleanup();
  el.remove();
  document.querySelectorAll(".menu.sub").forEach((s) => s.remove());
  anchor?.setAttribute("aria-expanded", "false");
  if (back === true) (anchor?.isConnected ? anchor : before?.isConnected ? before : null)?.focus?.({ preventScroll: true });
}
export const menuOpen = () => !!openMenuEl;
export const openDialogOrMenu = () => !!openMenuEl || !!document.querySelector("dialog[open]");

// Where a submenu goes for the row r it opens from: beside it, else (a phone) under it or over it, so the row shows.
export function subSpot(r, { w, h }, { W, H }) {
  const y = Math.max(8, Math.min(r.top - 5, H - h - 8));
  if (r.right + 4 + w <= W - 8) return { x: r.right + 4, y };
  if (r.left - w - 4 >= 8) return { x: r.left - w - 4, y };
  const x = Math.max(8, Math.min(r.left + 16, W - w - 8));
  if (r.bottom + 2 + h <= H - 8) return { x, y: r.bottom + 2 };
  if (r.top - 2 - h >= 8) return { x, y: r.top - 2 - h };
  return { x, y: Math.max(8, H - h - 8) };
}

// One panel of buttons. An item with items opens them as a submenu to its side.
// depth: 0 for the menu, 1 for its submenu, 2 for a submenu of that (Details › Storage ›).
function menuPanel(items, depth = 0) {
  const sub = depth > 0;
  const el = document.createElement("div");
  el.className = "menu" + (sub ? " sub" : "");
  if (sub) el.dataset.depth = String(depth);
  el.setAttribute("role", "menu");
  // When some rows have an icon, a row without one keeps the icon's room, so every label starts at the same place.
  const iconCol = items.some((it) => it && typeof it === "object" && (it.icon || it.iconHtml));
  for (const it of items) {
    if (it === "-") { el.append(document.createElement("hr")); continue; }
    if (it.head) { const h = document.createElement("div"); h.className = it.sub ? "menu-head sub" : "menu-head"; h.textContent = it.head; el.append(h); continue; }
    if (it.el) { el.append(it.el()); continue; }       // a row of its own (the zoom row of View ▸)
    const b = document.createElement("button");
    b.type = "button";
    b.setAttribute("role", it.checked != null ? "menuitemradio" : "menuitem");
    if (it.checked != null) b.setAttribute("aria-checked", String(!!it.checked));
    if (it.danger) b.className = "danger";
    if (it.disabled) { b.setAttribute("aria-disabled", "true"); }
    if (it.tip) { b.dataset.tip = it.tip; b.dataset.tipPos = "right"; }
    if (it.items) b.setAttribute("aria-haspopup", "menu");
    b.innerHTML = (it.checked != null ? `<span class="check">${it.checked ? icon("check", 14) : ""}</span>` : "")
      + (it.iconHtml || (it.icon ? icon(it.icon, 16) : iconCol && it.checked == null ? '<span class="ic-gap"></span>' : ""))
      + (it.desc ? `<span class="label two">${esc(it.label)}<span class="desc">${esc(it.desc)}</span></span>` : `<span class="label">${esc(it.label)}</span>`)
      + (it.badge ? `<span class="soon">${esc(it.badge)}</span>` : "")
      + (hintShown(it.hint) ? `<span class="hint${KEY_HINT.test(it.hint) ? " key" : ""}">${esc(it.hint)}</span>` : "")
      + (it.items ? `<span class="hint">${icon("right", 14)}</span>` : "");
    const openSub = () => {
      document.querySelectorAll(".menu.sub").forEach((s) => { if (Number(s.dataset.depth) > depth) s.remove(); });
      if (!it.items || it.disabled) return;
      const s = menuPanel(it.items, depth + 1);
      document.body.append(s);
      const r = b.getBoundingClientRect();
      const w = s.offsetWidth, h = s.offsetHeight;
      const at = subSpot(r, { w, h }, { W: innerWidth, H: shownBottom() });
      s.style.left = at.x + "px";
      s.style.top = at.y + "px";
    };
    b.addEventListener("pointerenter", () => { if (!sub || it.items) openSub(); else document.querySelectorAll(".menu.sub").forEach((s) => { if (Number(s.dataset.depth) > depth) s.remove(); }); });
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      if (it.disabled) return;
      if (it.items) { openSub(); document.querySelector(`.menu.sub[data-depth="${depth + 1}"] button:not([aria-disabled='true'])`)?.focus(); return; }
      closeMenu(e.detail === 0);      // pressed with a key
      it.onSelect?.();
    });
    el.append(b);
  }
  return el;
}

// A small panel under the button it came from, over it when there is no room below, and always whole in what can be
// seen: a phone's keyboard coming up for a field in it moves it out of the way. align: "center" or "right".
const placed = new WeakSet();
export function placeUnder(el, anchor, { align = "center", gap = 6 } = {}) {
  const put = () => {
    if (!anchor.isConnected) return;
    const r = anchor.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
    const top0 = Math.round(shownTop()) + 8, bottom = shownBottom() - 8;
    let top = r.bottom + gap;
    if (top + h > bottom) top = r.top - h - gap >= top0 ? r.top - h - gap : bottom - h;
    const left = align === "right" ? r.right - w : r.left + r.width / 2 - w / 2;
    el.style.left = Math.max(8, Math.min(innerWidth - w - 8, left)) + "px";
    el.style.top = Math.max(top0, top) + "px";
  };
  put();
  const vv = window.visualViewport;
  if (!vv || placed.has(el)) return;
  placed.add(el);
  const again = () => { if (el.isConnected) put(); else { vv.removeEventListener("resize", again); vv.removeEventListener("scroll", again); } };
  vv.addEventListener("resize", again);
  vv.addEventListener("scroll", again);
}

// The right of what can be seen: the left edge of the side panels over the canvas (Chat, Properties, All comments, the
// versions), else the window's. One over the whole width (a phone's) leaves nothing beside it to keep to.
export function shownRight() {
  let right = innerWidth;
  for (const el of document.querySelectorAll("#chat-panel, #side-panel, #comments-panel, .vh-panel")) {
    const r = el.getBoundingClientRect();
    if (r.width && r.left > innerWidth * 0.3) right = Math.min(right, r.left);
  }
  return right;
}
// The left of a selection's bar, w wide and wanted at x, on the stage: in sight beside a side panel.
export const barLeft = (x, w, stage) => Math.max(8, Math.min(barRoom(stage) + 8 - w, x));
// How wide a selection's bar may be on the stage: a bar wider than that (a phone's) wraps to a second row.
export const barRoom = (stage) => Math.min(stage.clientWidth, shownRight() - stage.getBoundingClientRect().left) - 16;
// fn runs when a side panel opened or closed. (Not for a toast or a menu, which are put in the page too.)
export function onPanels(fn) {
  let right = null;
  const look = () => { const now = shownRight(); if (now !== right) { right = now; fn(); } };
  if (typeof MutationObserver !== "undefined") new MutationObserver(look).observe(document.body, { childList: true, attributes: true, attributeFilter: ["class"] });
}

// The bottom of what can be seen: above a phone's keyboard when one is up (iPhone Safari also counts its keyboard's
// ^ v Done bar as visible), else the window's.
export function shownBottom() {
  const vv = window.visualViewport;
  if (!vv || (!keyboardUp() && vv.height >= innerHeight - 120)) return innerHeight;
  return shownTop() + vv.height - keyboardBar();
}
// And its top. When iPhone Safari scrolled the page for the keyboard, places on it are told from what shows already.
export function shownTop() {
  const d = window.visualViewport?.offsetTop || 0;
  return window.scrollY > 0 && Math.abs(window.scrollY - d) <= 2 ? 0 : d;
}
// A phone's keyboard is up. iPhone Safari (27) makes the window itself shorter with it, so what shows is measured
// against the tallest the window has been at this width.
let tall = { w: 0, h: 0 };
export function keyboardUp() {
  const vv = window.visualViewport;
  tall = tall.w === innerWidth ? { w: innerWidth, h: Math.max(tall.h, innerHeight) } : { w: innerWidth, h: innerHeight };
  return !!vv && vv.height * (vv.scale || 1) < tall.h - 120;
}
// The ^ v Done bar iPhone Safari lays over the page above its keyboard, which it counts as visible. Not while its
// address still floats over that bar, though (until the page scrolls): what shows ends above the address then, some
// 100 px higher than a keyboard alone (330 or so, and the 60 above the page) makes it. The app has no such bar.
export function keyboardBar() {
  if (window.__OPENRENDER_APP__) return 0;
  if (!/iPhone|iPad/.test(navigator.userAgent) || !keyboardUp()) return 0;
  const vv = window.visualViewport;
  const address = window.screen?.height > window.screen?.width && innerWidth <= 500 && window.screen.height - vv.height * (vv.scale || 1) > 440;
  return address ? 0 : 60;
}
if (typeof window !== "undefined" && typeof innerWidth !== "undefined") { keyboardUp(); window.addEventListener?.("resize", () => keyboardUp()); }

if (typeof window !== "undefined" && typeof document !== "undefined") { composedKeys(window); longPress(window); menuTakesPress(window); }

// Safari on an iPhone or an iPad (which says it is a Mac, with a touch screen), not an app's own browser.
export const iosSafari = (nav) => {
  const ua = String(nav?.userAgent || "");
  return (/iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && Number(nav?.maxTouchPoints) > 1)) && /Safari\//.test(ua) && !/CriOS|FxiOS|EdgiOS|GSA\//.test(ua);
};

// The page itself never scrolls (each view scrolls inside), but with a phone keyboard up iOS scrolls it anyway to keep
// the caret clear, and the fixed bars (title, Share, Comment) go off the top with it. That scroll is handed to the
// scroller the caret is in, so the words stay where iOS put them and the bars stay.
if (typeof window !== "undefined" && typeof document !== "undefined") {
  // iPhone and iPad Safari zoom the whole page into any text box under 16 px it focuses (a sheet's formula bar, a cell, a
  // name, a slide's words shown small), and the bars go off screen. maximum-scale stops that; iOS still lets a person
  // pinch the page bigger. Safari itself only: an app's own browser (Gmail, Slack) would honour the limit and lose pinch
  // zoom. An iPad's Safari says it is a Mac: one with a touch screen is an iPad.
  if (iosSafari(navigator)) {
    const m = document.querySelector('meta[name="viewport"]');
    if (m && !/maximum-scale/.test(m.content)) m.content += ", maximum-scale=1";
  }
  const handOff = () => {
    const d = window.scrollY;
    if (d <= 0 || getComputedStyle(document.body).overflowY !== "hidden") return;   // a page that scrolls (home) keeps it
    let el = document.activeElement;
    if (el?.matches?.("input, textarea")) el = el.parentElement;   // a box that scrolls its own text isn't the page's scroller
    while (el && el !== document.body && el !== document.documentElement) {
      const o = getComputedStyle(el).overflowY;
      if ((o === "auto" || o === "scroll") && el.scrollHeight > el.clientHeight) break;
      el = el.parentElement;
    }
    if (!el || el === document.body || el === document.documentElement) {
      // No scroller around it (a sheet's cell editor): the page goes back when the box still shows above the keyboard.
      const f = document.activeElement;
      if (f && f !== document.body && f.getBoundingClientRect().bottom + d <= window.visualViewport.height - keyboardBar() - 8) window.scrollTo(0, 0);
      return;
    }
    if (el.scrollHeight - el.clientHeight - el.scrollTop < d) return;   // it can't take it all: iOS's scroll keeps the caret clear
    window.scrollTo(0, 0);
    el.scrollTop += d;
  };
  window.addEventListener("scroll", handOff, { passive: true });
  // How much of the window a phone keyboard covers (--kb), so a bar fixed to the bottom (the doc's dock) sits on it.
  const vv = window.visualViewport;
  if (vv) {
    // The keyboard's room comes in after iOS may already have scrolled: the hand-over is tried again once it's there.
    // While iPhone Safari has the page scrolled up it may say the window is only as tall as what shows, and no room is
    // left out: it's measured as it will be with the page back first (a chat's box then moves up and lets it go back).
    const room = (px) => document.documentElement.style.setProperty("--kb", Math.max(0, Math.round(px)) + "px");
    const kb = () => {
      const pushed = window.scrollY > 0 && keyboardUp();
      room(pushed ? tall.h - vv.height + keyboardBar() : innerHeight - shownBottom());
      requestAnimationFrame(() => { handOff(); if (pushed && window.scrollY > 0) room(innerHeight - shownBottom()); });
    };
    vv.addEventListener("resize", kb);
    vv.addEventListener("scroll", kb);
  }
}

// A phone's tool bar: the making tools fold behind one + next to Ask agent, since a phone mostly looks and comments.
// The + shows only on touch phones (artifact.css); folding it away puts a tool still in hand down.
// onFold puts a tool in hand down when the tools fold away (default: the Select button).
export function addToolsToggle(bar, onFold = () => bar.querySelector('[data-tool="select"][aria-pressed="false"]')?.click()) {
  const t = document.createElement("button");
  t.type = "button";
  t.className = "icon-btn tools-toggle";
  t.setAttribute("aria-label", "Add");
  t.setAttribute("aria-expanded", "false");
  t.innerHTML = icon("plus", 18);
  t.addEventListener("click", () => {
    const open = bar.classList.toggle("tools-open");
    t.setAttribute("aria-expanded", String(open));
    t.setAttribute("aria-label", open ? "Fewer tools" : "Add");
    t.innerHTML = icon(open ? "x" : "plus", 18);
    if (!open) onFold();
  });
  bar.insertBefore(t, bar.firstChild);
  bar.classList.add("has-toggle");
}

// Whether a press inside a frame has just closed a menu: that press was for the menu, not for what lies under it.
let leftAt = -1e9;
export const menuJustLeft = () => performance.now() - leftAt < 700;
// items: [{label, icon?, hint?, onSelect, disabled?, tip?, danger?, checked?, badge?, items?} | "-" | {head} | {el: () => element}]
// A phone or tablet with no mouse: no keyboard shortcuts in its menus, and its words say tap.
export const touchOnly = () => !!globalThis.matchMedia?.("(hover: none) and (pointer: coarse)").matches;

// Rows put before a menu's own, after its heading (phone-bar.js: what a phone's one bar leaves to ···).
let menuExtras = null;
export function setMenuExtras(fn) { menuExtras = fn; }
// A button that opens a menu; its rows can be asked for, to show them elsewhere.
export function menuButton(btn, items, opts) {
  btn.menuItems = items;
  btn.addEventListener("click", () => openMenu(btn, items(), opts));
}

// keys: opened by keyboard at a point of the page (Shift+F10): the first item takes the focus.
export function openMenu(anchor, items, { align = "left", x, y, keys = false, label = "" } = {}) {
  const again = openMenuEl && anchor && openMenuEl.anchor === anchor;
  closeMenu();
  if (again) return;
  // A phone's rows from its folded buttons, less any the menu already has (Copy the code, Full screen on a code render)
  const own = new Set(items.map((r) => r?.label).filter(Boolean));
  const extra = (menuExtras?.(anchor) || []).filter((r) => typeof r === "string" || !own.has(r.label))
    .filter((r, i, a) => r !== "-" || (i > 0 && a[i - 1] !== "-" && i < a.length - 1));
  if (extra?.some((r) => typeof r !== "string")) { const at = items[0]?.head ? 1 : 0; items = [...items.slice(0, at), ...extra, "-", ...items.slice(at)]; }
  const before = document.activeElement;
  const el = menuPanel(items);
  if (label) el.setAttribute("aria-label", label);
  document.body.append(el);
  // Place it below the anchor (or at x, y), inside the window.
  const r = anchor ? anchor.getBoundingClientRect() : { left: x, right: x, top: y, bottom: y };
  const w = el.offsetWidth, h = el.offsetHeight;
  let left = align === "right" ? r.right - w : r.left;
  left = Math.max(8, Math.min(left, innerWidth - w - 8));
  let top = anchor ? r.bottom + 6 : r.bottom;
  const bottom = shownBottom();
  if (top + h > bottom - 8) top = Math.max(8, (anchor ? r.top - 6 : r.top) - h);
  el.style.left = left + "px";
  el.style.top = top + "px";
  anchor?.setAttribute("aria-expanded", "true");

  const inMenus = (t) => el.contains(t) || [...document.querySelectorAll(".menu.sub")].some((s) => s.contains(t));
  const buttons = () => [...(document.activeElement?.closest(".menu") || el).querySelectorAll("button:not([aria-disabled='true'])")];
  // A press outside closes the menu; the press is marked so a canvas doesn't also draw or place something with it.
  const onDown = (e) => { if (!inMenus(e.target) && !anchor?.contains(e.target)) { e.oaClosedMenu = true; closeMenu(); } };
  const onKey = (e) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeMenu(true); return; }
    if (e.key === "Tab") { e.preventDefault(); e.stopPropagation(); closeMenu(true); return; }
    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
      e.preventDefault();
      const bs = buttons(), i = bs.indexOf(document.activeElement);
      const n = e.key === "ArrowDown" ? (i + 1) % bs.length : e.key === "ArrowUp" ? (i < 0 ? bs.length - 1 : (i - 1 + bs.length) % bs.length) : e.key === "Home" ? 0 : bs.length - 1;
      bs[n]?.focus();
      return;
    }
    // A letter: the next item that starts with it.
    if (e.key.length === 1 && e.key !== " " && !e.metaKey && !e.ctrlKey && !e.altKey && inMenus(document.activeElement)) {
      const bs = buttons(), i = bs.indexOf(document.activeElement), c = e.key.toLowerCase();
      const hit = bs.slice(i + 1).concat(bs.slice(0, i + 1)).find((b) => b.querySelector(".label")?.textContent.trim().toLowerCase().startsWith(c));
      if (hit) { e.preventDefault(); hit.focus(); }
      return;
    }
    if (e.key === "ArrowRight" && document.activeElement?.getAttribute("aria-haspopup") === "menu") { e.preventDefault(); document.activeElement.click(); }
    if (e.key === "ArrowLeft" && document.activeElement?.closest(".menu.sub")) {
      e.preventDefault();
      // Back to the panel this one opened from.
      const d = Number(document.activeElement.closest(".menu.sub").dataset.depth);
      document.querySelectorAll(".menu.sub").forEach((s) => { if (Number(s.dataset.depth) >= d) s.remove(); });
      const back = d > 1 ? document.querySelector(`.menu.sub[data-depth="${d - 1}"]`) : el;
      back?.querySelector("[aria-haspopup='menu']")?.focus();
    }
  };
  const onScroll = (e) => { if (!inMenus(e.target)) closeMenu(); };
  document.addEventListener("pointerdown", onDown, true);
  document.addEventListener("keydown", onKey, true);
  const onSize = () => closeMenu();
  window.addEventListener("resize", onSize);
  // Opened from inside a frame (a right click on a dashboard's page): its keys and presses never reach this page. The menu
  // takes the focus, so Escape and the arrows are its own, and a press in the frame, which takes the focus back, closes it.
  if (before?.tagName === "IFRAME") { el.tabIndex = -1; el.focus({ preventScroll: true }); }
  const onLeave = () => setTimeout(() => { if (openMenuEl?.el === el && document.activeElement?.tagName === "IFRAME") { closeMenu(); leftAt = performance.now(); } }, 0);
  window.addEventListener("blur", onLeave);
  document.addEventListener("scroll", onScroll, true);
  openMenuEl = {
    el, anchor, before,
    cleanup() {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", onSize);
      window.removeEventListener("blur", onLeave);
      document.removeEventListener("scroll", onScroll, true);
    },
  };
  // From the keyboard, the first item takes the focus.
  if (keys || (anchor && document.activeElement === anchor && anchor.matches(":focus-visible"))) buttons()[0]?.focus();
  return el;
}

// ---------- confirm dialog: resolves true or false

// careful: the question comes from a render's code, at a moment it chose. Cancel has the focus and yes waits a moment, so a
// key or a click meant for the render can't answer it.
// other: the words of a third answer, which resolves "other".
export function confirmDialog({ title, body = "", confirm = "OK", danger = false, careful = false, other = null }) {
  return new Promise((resolve) => {
    const d = document.createElement("dialog");
    d.className = "oa-dialog";
    d.setAttribute("aria-labelledby", "oa-dialog-title");
    d.innerHTML = `<h2 id="oa-dialog-title">${esc(title)}</h2>${body ? `<p>${esc(body)}</p>` : ""}
      <div class="actions"><button type="button" class="btn" value="no">Cancel</button>${other ? `<button type="button" class="btn" value="other">${esc(other)}</button>` : ""}
      <button type="button" class="btn ${danger ? "danger" : "primary"}" value="yes">${esc(confirm)}</button></div>`;
    document.body.append(d);
    let answer = false;
    d.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (b) { answer = b.value === "other" ? "other" : b.value === "yes"; d.close(); }
      else if (e.target === d) d.close();     // a click on the backdrop
    });
    d.addEventListener("close", () => { d.remove(); resolve(answer); });
    d.showModal();
    // A dialog that throws something away waits on Cancel: Enter or a stray key keeps things as they are.
    d.querySelector(danger || careful ? '[value="no"]' : '[value="yes"]').focus();
    if (!careful) return;
    const yes = d.querySelector('[value="yes"]');
    let timer = null;
    const wait = () => { if (timer === 0) return; clearTimeout(timer); yes.disabled = true; timer = setTimeout(() => { timer = 0; yes.disabled = false; }, 700); };
    d.addEventListener("pointerdown", wait, true);      // still clicking at the render: the wait starts over
    wait();
  });
}

// One line of text asked for: the text, or null when cancelled.
// note: a line under the field. empty: nothing typed is an answer too (""), a name taken off; else the field asks for words.
export function promptDialog({ title, label = "", placeholder = "", confirm = "OK", value = "", note = "", empty = false }) {
  return new Promise((resolve) => {
    const d = document.createElement("dialog");
    d.className = "oa-dialog oa-prompt";
    d.setAttribute("aria-labelledby", "oa-dialog-title");
    d.innerHTML = `<h2 id="oa-dialog-title">${esc(title)}</h2><label class="oa-field">${label ? `<span>${esc(label)}</span>` : ""}<input type="text" placeholder="${esc(placeholder)}" value="${esc(value)}"></label>${note ? `<p class="oa-note">${esc(note)}</p>` : ""}
      <div class="actions"><button type="button" class="btn" value="no">Cancel</button>
      <button type="button" class="btn primary" value="yes">${esc(confirm)}</button></div>`;
    document.body.append(d);
    const input = d.querySelector("input");
    let answer = null;
    const done = () => {
      const words = input.value.trim();
      if (!words && !empty) { input.value = ""; input.required = true; input.reportValidity?.(); input.focus(); return; }
      answer = words;
      d.close();
    };
    d.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (b) { if (b.value === "yes") done(); else d.close(); }
      else if (e.target === d) d.close();
    });
    // Enter answers, and goes no further: its key would otherwise reach the button the focus goes back to (New folder,
    // say) and press it, which asked again.
    input.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); done(); } });
    d.addEventListener("close", () => { d.remove(); resolve(answer); });
    d.showModal();
    input.focus();
  });
}

// ---------- toasts, and words for a screen reader only

// A live region is heard only when it was on the page before its words came: both are made as the page loads.
function liveBox(cls) {
  let box = document.querySelector("." + cls.split(" ")[0]);
  if (!box) { box = document.createElement("div"); box.className = cls; box.setAttribute("role", "status"); document.body.append(box); }
  return box;
}
if (typeof document !== "undefined" && document.body) { liveBox("toasts"); liveBox("say sr-only"); }
// How to scroll to something: at once for someone who asked their system for less motion.
export const glide = () => (globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");
// The same words twice (moved one further, undone again) are said twice: the region is emptied in between.
let sayT = null;
export function say(text) {
  const box = liveBox("say sr-only");
  clearTimeout(sayT);
  box.textContent = "";
  sayT = setTimeout(() => { box.textContent = text; }, 40);
}

// Another version of the app since this page was opened (an update, or an older one put back): its own files may be gone,
// and what it hasn't loaded yet never comes. He is offered a reload; nothing reloads by itself, he may be typing. Asked
// when the server was gone or the page asleep (install.js), and when a part of the page doesn't come.
//   gap: not again within so many ms; again: also when it was said before -> true when it said so
const MINE = /\/(?:of|at)\/([^/]+)\/viewer\//.exec(import.meta.url)?.[1];      // (the hosted site has it in its files' addresses)
let toldNewer = null, lookedNewer = 0;
export const notNow = () => { lookedNewer ||= Date.now(); };
export async function newerApp(gap = 20000, again = false) {
  if ((toldNewer && !again) || Date.now() - lookedNewer < gap) return false;
  lookedNewer = Date.now();
  const was = MINE || (await serverInfo())?.viewer;
  // (an older version put back may not say which files it has: that is another one too)
  const now = await fetch("/api/info", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (!was || !now || now.viewer === was || (toldNewer && !again)) return false;
  toldNewer?.remove?.();
  toldNewer = toast("OpenRender was updated while this page was open. Reload to use the new version.", { ms: 60000, action: { label: "Reload", onClick: () => location.reload() } }) || true;
  return true;
}
whenGone(() => newerApp());
globalThis.addEventListener?.("unhandledrejection", (e) => { if (/dynamically imported module|importing a module script failed/i.test(e.reason?.message)) newerApp(0); });

// A press on something whose part of the page comes later (viewer/later.js): done now, or as soon as the part is in. One
// that takes long says so, and one that can't be loaded offers to try again, or a reload where that can't help.
export const use = (part, does, { typing = false } = {}) => press(part, does, { typing, say: (what, again) => {
  if (what === "wait") return toast("One moment, this is still loading");
  newerApp(0, true).then((said) => said || toast("This part of the page couldn't be loaded", { error: true, ms: 12000, action: { label: "Try again", onClick: again } }));
} });

// The page's letters are in (viewer/artifact.html goes on without them when they are slow): what measures words does it again.
export const fontsIn = () => Promise.resolve(globalThis.oaFonts).then(() => document.fonts.ready);

// A part of the page loaded when it is used: whenUsed(import("./x.js")). Offline, or with the site updated since the page
// opened, it says what to do instead of the browser's own words.
export const whenUsed = (part) => part.catch((e) => { console.error(e); throw new Error("This part of the page couldn't be loaded. Reload the page and try again"); });

// Where he types, in the window's pixels: the line with the caret over the whole width of what he writes, or the field with
// the card it is in (its buttons are pressed next). Null when he doesn't type.
const TYPED = "textarea, input:not([type=checkbox], [type=radio], [type=range], [type=button], [type=submit], [type=color], [type=file])";
function typedAt() {
  const a = document.activeElement;
  if (!a || a === document.body) return null;
  // the words of a slide or an artboard are typed in a frame of their own: the page draws the box round them
  if (a.tagName === "IFRAME") return document.querySelector(".in-box:not(.also)")?.getBoundingClientRect() || null;
  if (a.isContentEditable) {
    const g = getSelection(), at = g?.focusNode;
    if (!at || !a.contains(at)) return null;
    const r = document.createRange();
    r.setStart(at, g.focusOffset);
    const line = r.getClientRects()[0] || (at.nodeType === 1 ? at.childNodes[g.focusOffset]?.getBoundingClientRect?.() || at.getBoundingClientRect() : at.parentElement.getBoundingClientRect());
    const all = a.getBoundingClientRect();
    return line.height < innerHeight / 4 ? { left: all.left, right: all.right, top: line.top - 6, bottom: line.bottom + 6 } : null;
  }
  if (!a.matches(TYPED)) return null;
  let q = a.getBoundingClientRect();
  for (let el = a; el && el !== document.body; el = el.offsetParent) { const r = el.getBoundingClientRect(); if (r.height > innerHeight * 0.45) break; q = r; }
  return q;
}
// A message never lies on what is being typed, nor on an agent's card or the bar of what is selected: there it goes to the
// top, under the page's own bars and what else stands there, and stays there till it is gone, so it doesn't hop about.
// Looked at for as long as one shows, as the caret moves and the page scrolls. (What each kind of page always has at the
// bottom is in its styles: .toasts.)
const CARDS = ".al-card, #float-bar, #el-bar, .pop, .doc-textbar", LINES = ".deck-imported, .deck-from-doc, .mo-note, .doc-version-bar";
let clearing = null;
function keepClear(box) {
  const over = (r, q) => q && Math.min(r.right, q.right) - Math.max(r.left, q.left) > 0 && Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) > 0;
  const boxes = (sel) => [...document.querySelectorAll(sel)].map((el) => el.getBoundingClientRect()).filter((r) => r.width);
  const look = () => {
    if (!box.childElementCount) { box.classList.remove("up"); clearInterval(clearing); clearing = null; return; }
    if (box.querySelector(".toast.held")) return;      // about to be pressed
    const typed = typedAt(), cards = boxes(CARDS);
    if (box.classList.contains("up") && !over(box.getBoundingClientRect(), typed)) return;
    box.classList.remove("up");
    const low = box.getBoundingClientRect();
    const onTyped = over(low, typed);
    if (!onTyped && !cards.some((r) => over(low, r))) return;
    const there = [...cards, ...boxes(LINES)];
    let top = Math.round(Math.max(shownTop(), ...boxes(".topbar, .subbar").map((r) => r.bottom))) + 12;
    box.classList.add("up");
    for (let i = 0; i < 5; i++) {
      box.style.setProperty("--up", `${top}px`);
      const high = box.getBoundingClientRect(), on = there.find((r) => over(high, r));
      if (on) { top = Math.ceil(on.bottom) + 8; continue; }
      if (high.bottom < shownBottom() * 0.6 && !over(high, typed)) return;
      break;
    }
    if (!onTyped) box.classList.remove("up");
    else box.style.setProperty("--up", `${Math.round(shownTop()) + 12}px`);
  };
  look();
  clearing ||= setInterval(look, 200);
}

// What went wrong, as a person reads it: the browser's and the API's own words for the two commonest failures, and a
// reason that stands alone starts with a capital.
export function plainError(text) {
  let s = String(text ?? "").replace(/Failed to fetch|Load failed|NetworkError when attempting to fetch resource\.?/g, "OpenRender can't be reached")
    .replace(/\bno artifact [\w-]+/g, "this render isn't here any more");
  if (s === "OpenRender can't be reached") s += ". Try again in a moment.";
  if (s === "this render isn't here any more") s += ". It may be in the Trash.";
  return /^[a-z][a-z']* /.test(s) ? s[0].toUpperCase() + s.slice(1) : s;
}
export function toast(text, { error = false, ms = 2600, action = null, also = null } = {}) {
  if (error) text = plainError(text);
  // Signed out on the hosted site (the server says "signed out"): offer to sign in, in a new tab, back to this page.
  if (error && !action && /signed out/i.test(text)) {
    action = { label: "Sign in", onClick: () => window.open(`/signin?next=${encodeURIComponent(location.pathname + location.search)}`, "_blank") };
    ms = Math.max(ms, 15000);
  }
  const box = liveBox("toasts");
  const t = document.createElement("div");
  t.className = "toast" + (error ? " error" : "");
  t.textContent = text;
  // An action on the toast: Undo, say.
  if (action) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "toast-action";
    b.textContent = action.label;
    b.addEventListener("click", () => { t.remove(); action.onClick(); });
    t.append(b);
    // and a second one beside it ("Open as a new one instead")
    if (also) {
      const b2 = document.createElement("button");
      b2.type = "button";
      b2.className = "toast-action";
      b2.textContent = also.label;
      b2.addEventListener("click", () => { t.remove(); also.onClick(); });
      t.append(b2);
    }
    // (On a phone the thumb has further to go.)
    ms = Math.max(ms, touchOnly() ? 8000 : 5000);
  }
  box.append(t);
  keepClear(box);
  let timer = setTimeout(() => t.remove(), ms), started = Date.now(), held = false;
  // One that can be acted on stays while the pointer or a finger is on its button, and a moment after.
  for (const act of t.querySelectorAll(".toast-action")) {
    act.addEventListener("pointerenter", () => { if (held) return; held = true; t.classList.add("held"); clearTimeout(timer); ms -= Date.now() - started; });
    act.addEventListener("pointerleave", () => { if (!held) return; held = false; t.classList.remove("held"); started = Date.now(); ms = Math.max(ms, 2500); timer = setTimeout(() => t.remove(), ms); });
  }
  return t;
}

// ---------- theme: system, light or dark, remembered per browser

const THEME_KEY = "oa-theme";
export function getTheme() {
  try { return localStorage.getItem(THEME_KEY) || "system"; } catch { return "system"; }
}
export function setTheme(t) {
  try { if (t === "system") localStorage.removeItem(THEME_KEY); else localStorage.setItem(THEME_KEY, t); } catch {}
  if (t === "system") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.dataset.theme = t;
}
export function themeMenuItems(after = () => {}) {
  const cur = getTheme();
  return [
    { head: "Theme" },
    { label: "System", icon: "monitor", checked: cur === "system", onSelect: () => { setTheme("system"); after(); } },
    { label: "Light", icon: "sun", checked: cur === "light", onSelect: () => { setTheme("light"); after(); } },
    { label: "Dark", icon: "moon", checked: cur === "dark", onSelect: () => { setTheme("dark"); after(); } },
  ];
}

export function store(key, value) {
  try {
    if (value === undefined) return localStorage.getItem(key);
    localStorage.setItem(key, value);
  } catch { return null; }
  return value;
}
