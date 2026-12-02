import { normalizePlate } from '../../shared/normalizePlate';

/** Inline keyboard: the input remains the only owner of the Plate value. */
export function attachPlateKeyboard(input: HTMLInputElement, panel: HTMLElement | null): {
  close(): void; refresh(): void;
} {
  const noop = { close() {}, refresh() {} };
  if (!panel || typeof window === 'undefined' || !window.matchMedia) return noop;
  const media = window.matchMedia('(pointer: coarse) and (hover: none)');
  const originalMode = input.inputMode;
  const originalReadOnly = input.readOnly;
  let nativeFallback = false;
  let revision = 0;
  // GAS runs in an iframe: its layout viewport can be wider than the phone.
  const mobile = (): boolean => media.matches &&
    (window.innerWidth <= 767 || (window.screen?.width > 0 && window.screen.width <= 767));
  const eligible = (): boolean => mobile() && !nativeFallback && !originalReadOnly;
  const close = (): void => {
    ++revision;
    panel.hidden = true;
    input.setAttribute('aria-expanded', 'false');
  };
  const refresh = (): void => {
    input.inputMode = eligible() ? 'none' : originalMode;
    // Set before focus, not after the OS has already opened its keyboard.
    input.readOnly = originalReadOnly || eligible();
    if (!eligible() || input.disabled) close();
  };
  const open = (): void => {
    refresh();
    if (!eligible() || input.disabled) return;
    panel.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  };
  const useNative = (): void => {
    nativeFallback = true;
    close();
    refresh();
    input.blur();
    input.focus();
  };
  const changeValue = (value: string, caret = value.length): void => {
    if (input.value === value) { input.setSelectionRange(caret, caret); return; }
    input.value = value;
    input.setSelectionRange(caret, caret);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const replaceRange = (start: number, end: number, text: string): void => {
    const prefix = input.value.slice(0, start) + text;
    changeValue(normalizePlate(prefix + input.value.slice(end)), normalizePlate(prefix).length);
  };
  const replaceSelection = (text: string): void => {
    const start = input.selectionStart ?? input.value.length;
    replaceRange(start, input.selectionEnd ?? start, text);
  };
  const backspace = (): void => {
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? start;
    const before = Array.from(input.value.slice(0, start));
    const from = start === end ? start - (before[before.length - 1]?.length ?? 0) : start;
    replaceRange(from, end, '');
  };
  const addButton = (row: HTMLElement, text: string, label: string, action: () => void): HTMLButtonElement => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = text;
    button.setAttribute('aria-label', label);
    button.addEventListener('click', () => {
      if (!input.disabled && eligible() && !panel.hidden) action();
    });
    row.append(button);
    return button;
  };
  const addIcon = (row: HTMLElement, label: string, path: string, action: () => void): void => {
    const button = addButton(row, '', label, action);
    button.className = 'plate-keyboard-icon';
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    for (const [name, value] of Object.entries({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
      'stroke-width': '1.8', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false' })) {
      svg.setAttribute(name, value);
    }
    const shape = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    shape.setAttribute('d', path);
    svg.append(shape);
    button.append(svg);
  };
  for (const keys of ['1234567890', 'QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM']) {
    const row = document.createElement('div');
    row.className = 'plate-keyboard-row';
    const last = keys === 'ZXCVBNM';
    row.style.setProperty('--keys', String(keys.length + (last ? 2 : 0)));
    row.style.width = last ? '100%' : `${keys.length * 10}%`;
    if (last) addIcon(row, 'Очистити номер', 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7', () => changeValue(''));
    for (const key of keys) addButton(row, key, key, () => replaceSelection(key));
    if (last) addIcon(row, 'Видалити символ', 'M9 5h12v14H9l-7-7 7-7ZM12 9l6 6M18 9l-6 6', backspace);
    panel.append(row);
  }
  const actions = document.createElement('div');
  actions.className = 'plate-keyboard-actions';
  panel.append(actions);
  const pasteStatus = document.createElement('p');
  pasteStatus.className = 'plate-keyboard-paste-status';
  pasteStatus.setAttribute('role', 'status');
  addButton(actions, 'Вставити номер', 'Вставити номер із буфера обміну', () => {
    pasteStatus.textContent = '';
    const current = revision;
    const value = input.value;
    const failed = (): void => {
      if (current === revision && !panel.hidden) pasteStatus.textContent =
        'Буфер обміну недоступний. Скористайтеся звичайною клавіатурою для вставлення.';
    };
    if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) { failed(); return; }
    try {
      void navigator.clipboard.readText().then(text => {
        if (current === revision && !panel.hidden && eligible() && !input.disabled && input.value === value) replaceSelection(text);
      }, failed);
    } catch { failed(); }
  });
  addButton(actions, 'Звичайна клавіатура', 'Використати стандартну клавіатуру пристрою', useNative);
  panel.append(pasteStatus);
  input.setAttribute('aria-controls', panel.id);
  close();
  refresh();
  input.addEventListener('focus', open);
  input.addEventListener('click', open);
  input.addEventListener('pointerdown', open);
  input.addEventListener('touchstart', open, { passive: true });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') { close(); input.blur(); }
    // readonly suppresses the OS keyboard, while a connected physical keyboard remains usable.
    if (!eligible() || input.disabled || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key.length === 1) { event.preventDefault(); replaceSelection(event.key); }
    else if (event.key === 'Backspace') {
      event.preventDefault();
      backspace();
    } else if (event.key === 'Delete') {
      event.preventDefault();
      const start = input.selectionStart ?? input.value.length;
      const end = input.selectionEnd ?? start;
      const next = Array.from(input.value.slice(end))[0]?.length ?? 0;
      replaceRange(start, start === end ? end + next : end, '');
    } else if (event.key === 'Enter') { event.preventDefault(); close(); input.blur(); }
  });
  input.addEventListener('paste', (event) => {
    if (!eligible() || input.disabled || !event.clipboardData) return;
    event.preventDefault();
    replaceSelection(event.clipboardData.getData('text/plain'));
  });
  // Native paste and physical keyboards still use the ordinary input event.
  input.addEventListener('input', () => {
    ++revision;
    if (mobile()) {
      const raw = input.value;
      const normalized = normalizePlate(raw);
      if (raw !== normalized) {
        const start = input.selectionStart ?? raw.length;
        const end = input.selectionEnd ?? start;
        input.value = normalized;
        input.setSelectionRange(normalizePlate(raw.slice(0, start)).length, normalizePlate(raw.slice(0, end)).length);
      }
    }
  });
  panel.addEventListener('pointerdown', (event) => {
    if (event.target instanceof Element && event.target.closest('button')) event.preventDefault();
  });
  document.addEventListener('focusin', (event) => {
    if (event.target !== input && event.target instanceof Node && !panel.contains(event.target)) close();
  });
  document.addEventListener('pointerdown', (event) => {
    if (event.target !== input && event.target instanceof Node && !panel.contains(event.target)) close();
  });
  const mediaChanged = (): void => { nativeFallback = false; refresh(); };
  if (media.addEventListener) media.addEventListener('change', mediaChanged);
  else media.addListener(mediaChanged);
  // Viewport changes (address bar, rotation, iframe resizing) are not proof of an OS keyboard.
  window.addEventListener('resize', refresh);
  return { close, refresh };
}
