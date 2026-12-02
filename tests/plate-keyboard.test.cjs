const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
function setup({ mobile = true, supported = true, width = 400, screenWidth = width, readOnly = false, clipboard } = {}) {
  class Element {
    constructor() { this.listeners = {}; this.children = []; this.attrs = {}; this.style = { setProperty() {} }; this.hidden = true; }
    addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
    dispatchEvent(event) { event.target ??= this; for (const fn of this.listeners[event.type] ?? []) fn(event); return true; }
    setAttribute(key, value) { this.attrs[key] = value; }
    append(child) { this.children.push(child); child.parent = this; }
    contains(node) { return node === this || this.children.some(child => child.contains(node)); }
    closest() { return this.type === 'button' ? this : this.parent?.closest() ?? null; }
  }
  const document = new Element(); document.createElement = () => new Element();
  document.createElementNS = (namespace, tag) => { const node = new Element(); node.namespaceURI = namespace; node.tag = tag; return node; };
  const input = new Element(); input.value = ''; input.disabled = false; input.readOnly = readOnly;
  let value = ''; input.selectionStart = input.selectionEnd = 0;
  Object.defineProperty(input, 'value', { get: () => value, set(next) { value = next; input.selectionStart = input.selectionEnd = next.length; } });
  if (supported) input.inputMode = 'text';
  input.setSelectionRange = (start, end) => { input.selectionStart = start; input.selectionEnd = end; };
  input.focus = () => { document.activeElement = input; input.dispatchEvent({ type: 'focus' }); };
  input.blur = () => { document.activeElement = null; };
  const panel = new Element(); panel.id = 'plate-keyboard';
  const media = new Element(); media.matches = mobile;
  const viewport = new Element(); viewport.height = 900;
  const window = new Element(); Object.assign(window, { matchMedia: () => media, visualViewport: viewport, innerHeight: 900, innerWidth: width, screen: { width: screenWidth } });
  function load(file, imports = {}) {
    const exports = {};
    const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src', file), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019 } }).outputText;
    vm.runInNewContext(code, { exports, require: key => imports[key], window, document, navigator: { clipboard }, Node: Element, Element, Event: class { constructor(type, init) { this.type = type; Object.assign(this, init); } } });
    return exports;
  }
  const normalize = load('shared/normalizePlate.ts');
  const { attachPlateKeyboard } = load('client/ts/plateKeyboard.ts', { '../../shared/normalizePlate': normalize });
  const keyboard = attachPlateKeyboard(input, panel);
  let changes = 0; input.addEventListener('input', () => { changes++; });
  const buttons = () => panel.children.flatMap(child => child.type === 'button' ? [child] : child.children);
  const click = text => { const button = buttons().find(b => b.textContent === text || b.attrs['aria-label'] === text); assert.ok(button, text); button.dispatchEvent({ type: 'click' }); };
  return { input, panel, media, viewport, window, document, keyboard, click, buttons, changes: () => changes };
}
test('mobile Plate focus opens an inline keyboard with exactly A-Z and digits', () => {
  const c = setup(); assert.equal(c.panel.hidden, true); assert.equal(c.input.inputMode, 'none');
  c.input.focus(); assert.equal(c.panel.hidden, false); assert.equal(c.input.attrs['aria-expanded'], 'true');
  assert.equal(c.buttons().filter(b => /^[A-Z0-9]$/.test(b.textContent)).length, 36);
  for (const key of 'AX0129') c.click(key);
  assert.equal(c.input.value, 'AX0129'); assert.equal(c.changes(), 6);
});
test('delete, clear and outside close use the same input and never submit a form', () => {
  const c = setup(); c.input.focus(); c.click('A'); c.click('0'); c.click('Видалити символ'); assert.equal(c.input.value, 'A');
  c.click('Очистити номер'); assert.equal(c.input.value, ''); c.click('X');
  c.document.dispatchEvent({ type: 'pointerdown', target: new c.input.constructor() });
  assert.equal(c.input.value, 'X'); assert.equal(c.panel.hidden, true); assert.equal(c.changes(), 5);
  assert.ok(c.buttons().every(b => b.type === 'button'));
});
test('four rows have exact QWERTY order with SVG actions before Z and after M, and no Done button', () => {
  const c = setup();
  const labels = row => row.children.map(button => button.attrs['aria-label']);
  assert.deepEqual(c.panel.children.slice(0, 4).map(labels), [
    [...'1234567890'], [...'QWERTYUIOP'], [...'ASDFGHJKL'], ['Очистити номер', ...'ZXCVBNM', 'Видалити символ']
  ]);
  assert.deepEqual(labels(c.panel.children[4]), ['Вставити номер із буфера обміну', 'Використати стандартну клавіатуру пристрою']);
  assert.equal(c.buttons().some(b => b.textContent === 'Готово'), false);
  for (const button of [c.panel.children[3].children[0], c.panel.children[3].children.at(-1)]) {
    assert.equal(button.textContent, ''); const svg = button.children[0];
    assert.equal(svg.tag, 'svg'); assert.equal(svg.namespaceURI, 'http://www.w3.org/2000/svg'); assert.equal(svg.attrs['aria-hidden'], 'true');
    assert.ok(svg.children[0].attrs.d);
  }
});
test('screen keys insert at the caret and keep it in the middle across multiple key presses', () => {
  const c = setup(); c.input.focus(); c.input.value = 'AB12'; c.input.setSelectionRange(2, 2);
  c.click('X'); assert.equal(c.input.value, 'ABX12'); assert.equal(c.input.selectionStart, 3);
  c.click('0'); assert.equal(c.input.value, 'ABX012'); assert.equal(c.input.selectionStart, 4); assert.equal(c.changes(), 2);
  c.input.setSelectionRange(1, 4); c.click('Z'); assert.equal(c.input.value, 'AZ12'); assert.equal(c.input.selectionStart, 2);
});
test('backspace removes before the caret, supports selection, and does nothing at the start', () => {
  const c = setup(); c.input.focus(); c.input.value = 'AB12'; c.input.setSelectionRange(2, 2);
  c.click('Видалити символ'); assert.equal(c.input.value, 'A12'); assert.equal(c.input.selectionStart, 1);
  c.input.setSelectionRange(0, 0); const changes = c.changes(); c.click('Видалити символ'); assert.equal(c.input.value, 'A12'); assert.equal(c.changes(), changes);
  c.input.setSelectionRange(0, 2); c.click('Видалити символ'); assert.equal(c.input.value, '2'); assert.equal(c.input.selectionStart, 0);
});
test('service SVG pointer targets keep input focus and never close the keyboard', () => {
  const c = setup(); c.input.focus(); c.click('A');
  for (const button of [c.panel.children[3].children[0], c.panel.children[3].children.at(-1)]) {
    let prevented = false; const target = button.children[0].children[0];
    c.panel.dispatchEvent({ type: 'pointerdown', target, preventDefault() { prevented = true; } });
    c.document.dispatchEvent({ type: 'pointerdown', target }); button.dispatchEvent({ type: 'click' });
    assert.equal(prevented, true); assert.equal(c.panel.hidden, false); assert.equal(c.document.activeElement, c.input);
  }
});
test('paste preserves insertion position after normalization and a subsequent key edits at that caret', () => {
  const c = setup(); c.input.focus(); c.input.value = 'AX12'; c.input.setSelectionRange(2, 2);
  c.input.dispatchEvent({ type: 'paste', clipboardData: { getData: () => ' ха ' }, preventDefault() {} });
  assert.equal(c.input.value, 'AXXA12'); assert.equal(c.input.selectionStart, 4);
  c.click('0'); assert.equal(c.input.value, 'AXXA012'); assert.equal(c.input.selectionStart, 5);
});
test('normalization preserves a middle caret and physical Delete uses the same selection rules', () => {
  const c = setup(); c.input.focus(); c.input.value = 'a x12'; c.input.setSelectionRange(3, 3); c.input.dispatchEvent({ type: 'input' });
  assert.equal(c.input.value, 'AX12'); assert.equal(c.input.selectionStart, 2);
  c.input.dispatchEvent({ type: 'keydown', key: 'Delete', preventDefault() {} }); assert.equal(c.input.value, 'AX2'); assert.equal(c.input.selectionStart, 2);
});
test('paste/physical input is normalized without dispatching duplicate input events', () => {
  const c = setup(); c.input.value = ' ах 0000 ха '; c.input.dispatchEvent({ type: 'input' });
  assert.equal(c.input.value, 'AX0000XA'); assert.equal(c.changes(), 1);
});
test('desktop and touch laptops with a fine pointer retain normal input', () => {
  const c = setup({ mobile: false }); c.input.focus(); assert.equal(c.panel.hidden, true); assert.equal(c.input.inputMode, 'text');
  c.input.value = 'lower'; c.input.dispatchEvent({ type: 'input' }); assert.equal(c.input.value, 'lower');
});
test('readonly guards mobile focus even without inputMode support', () => {
  const c = setup({ supported: false }); assert.equal(c.input.readOnly, true);
  c.input.focus(); assert.equal(c.panel.hidden, false); c.click('A'); assert.equal(c.input.value, 'A');
});
test('focus or pointer activation outside Plate closes without changing the value', () => {
  const c = setup(); c.input.focus(); c.click('A');
  c.document.dispatchEvent({ type: 'focusin', target: new c.input.constructor() }); assert.equal(c.panel.hidden, true);
  c.input.focus(); c.document.dispatchEvent({ type: 'pointerdown', target: new c.input.constructor() }); assert.equal(c.panel.hidden, true); assert.equal(c.input.value, 'A');
});
test('keyboard pointer down preserves input focus; Escape closes', () => {
  const c = setup(); c.input.focus(); let prevented = false;
  c.panel.dispatchEvent({ type: 'pointerdown', target: c.buttons()[0], preventDefault() { prevented = true; } }); assert.equal(prevented, true);
  c.input.dispatchEvent({ type: 'keydown', key: 'Escape' }); assert.equal(c.panel.hidden, true);
});
test('disabled Plate cannot change; an originally readonly field stays readonly', () => {
  const c = setup(); c.input.focus(); c.input.disabled = true; c.click('A'); assert.equal(c.input.value, '');
  c.keyboard.refresh(); assert.equal(c.panel.hidden, true); c.input.focus(); assert.equal(c.panel.hidden, true);
  const fixed = setup({ readOnly: true }); fixed.input.focus(); assert.equal(fixed.panel.hidden, true);
  assert.equal(fixed.input.readOnly, true);
});
test('native fallback closes the custom keyboard and restores standard input', () => {
  const c = setup(); c.input.focus(); c.click('Звичайна клавіатура');
  assert.equal(c.panel.hidden, true); assert.equal(c.input.inputMode, 'text');
  assert.equal(c.input.readOnly, false);
  c.input.focus(); assert.equal(c.panel.hidden, true);
});
test('viewport shrink never silently switches the custom keyboard to native', () => {
  const c = setup(); c.input.focus(); c.viewport.height = 550; c.viewport.dispatchEvent({ type: 'resize' });
  c.window.dispatchEvent({ type: 'resize' });
  assert.equal(c.panel.hidden, false); assert.equal(c.input.inputMode, 'none'); assert.equal(c.input.readOnly, true);
});
test('capability changes and mode-close preserve input value', () => {
  const c = setup(); c.input.focus(); c.click('A'); c.keyboard.close(); assert.equal(c.input.value, 'A');
  c.input.focus(); c.media.matches = false; c.media.dispatchEvent({ type: 'change' });
  assert.equal(c.panel.hidden, true); assert.equal(c.input.inputMode, 'text');
  assert.equal(c.input.readOnly, false);
});
test('wide GAS iframe still recognizes a narrow coarse-pointer phone screen', () => {
  const c = setup({ width: 980, screenWidth: 400 }); c.input.focus(); assert.equal(c.panel.hidden, false); assert.equal(c.input.readOnly, true);
  const desktop = setup({ mobile: false, width: 980, screenWidth: 400 }); desktop.input.focus(); assert.equal(desktop.panel.hidden, true); assert.equal(desktop.input.readOnly, false);
});
test('pointerdown and touchstart prepare readonly before the default focus action', () => {
  for (const type of ['pointerdown', 'touchstart']) {
    const c = setup(); c.input.readOnly = false; c.input.dispatchEvent({ type });
    assert.equal(c.input.readOnly, true); assert.equal(c.panel.hidden, false);
  }
});
test('physical keyboard still edits a guarded mobile Plate and emits normal changes', () => {
  const c = setup(); c.input.focus();
  const key = key => c.input.dispatchEvent({ type: 'keydown', key, preventDefault() {} });
  key('a'); key('0'); key('Backspace'); key('X'); assert.equal(c.input.value, 'AX'); assert.equal(c.changes(), 4);
  key('Enter'); assert.equal(c.panel.hidden, true);
});
test('paste events explicitly update readonly Plate using existing normalization', () => {
  const c = setup(); c.input.focus(); let prevented = false;
  c.input.dispatchEvent({ type: 'paste', clipboardData: { getData: () => 'ах 0000 ха' }, preventDefault() { prevented = true; } });
  assert.equal(prevented, true); assert.equal(c.input.value, 'AX0000XA'); assert.equal(c.changes(), 1);
});
test('clipboard button normalizes text without submitting or moving to native input', async () => {
  const c = setup({ clipboard: { readText: () => Promise.resolve('ах 0000 ха') } }); c.input.focus(); c.click('Вставити номер');
  await Promise.resolve(); assert.equal(c.input.value, 'AX0000XA'); assert.equal(c.input.readOnly, true); assert.equal(c.changes(), 1);
});
test('clipboard denial gives a safe fallback message without losing the value', async () => {
  const c = setup({ clipboard: { readText: () => Promise.reject(Error('PRIVATE')) } }); c.input.focus(); c.click('A'); c.click('Вставити номер');
  await Promise.resolve(); assert.equal(c.input.value, 'A'); const status = c.panel.children.at(-1).textContent;
  assert.match(status, /звичайною клавіатурою/); assert.ok(!status.includes('PRIVATE'));
});
test('missing clipboard API leaves manual native fallback available', () => {
  const c = setup(); c.input.focus(); c.click('Вставити номер'); assert.match(c.panel.children.at(-1).textContent, /Буфер/);
  c.click('Звичайна клавіатура'); assert.equal(c.input.readOnly, false);
});
test('late clipboard responses cannot overwrite a new value or another mode', async () => {
  for (const action of ['close', 'change']) {
    let resolve; const c = setup({ clipboard: { readText: () => new Promise(r => { resolve = r; }) } });
    c.input.focus(); c.click('Вставити номер');
    if (action === 'close') c.keyboard.close(); else c.click('X');
    resolve('OLD'); await Promise.resolve(); assert.equal(c.input.value, action === 'close' ? '' : 'X');
  }
});
test('wide touch laptop and narrow fine-pointer hybrid retain native input', () => {
  for (const options of [{ mobile: true, width: 1280 }, { mobile: false, width: 400 }]) {
    const c = setup(options); c.input.focus();
    assert.equal(c.input.readOnly, false);
    assert.equal(c.panel.hidden, true);
  }
});
