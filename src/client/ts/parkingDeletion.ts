/** One open reveal per document. Swiping never performs a write. */
let openReveal: (() => void) | null = null;
export function attachCardDeletion(card: HTMLElement, onDelete: () => void): HTMLElement {
  const wrapper = document.createElement('div');
  wrapper.className = 'parking-swipe';
  const remove = document.createElement('button');
  remove.type = 'button'; remove.className = 'parking-delete';
  remove.setAttribute('aria-label', 'Видалити паркування');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor'); svg.setAttribute('stroke-width', '2'); svg.setAttribute('aria-hidden', 'true');
  const shape = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  shape.setAttribute('d', 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7');
  svg.append(shape); remove.append(svg);
  const toggle = document.createElement('button');
  toggle.type = 'button'; toggle.className = 'parking-delete-toggle'; toggle.textContent = '⋮';
  toggle.setAttribute('aria-label', 'Показати або сховати видалення паркування');
  let opened = false;
  const close = (): void => { opened = false; wrapper.classList.toggle('is-open', false); remove.disabled = true;
    remove.tabIndex = -1; remove.setAttribute('aria-hidden', 'true'); toggle.setAttribute('aria-expanded', 'false');
    if (openReveal === close) openReveal = null;
  };
  const show = (): void => {
    openReveal?.(); opened = true; openReveal = close;
    wrapper.classList.toggle('is-open', true); remove.disabled = false; remove.tabIndex = 0;
    remove.setAttribute('aria-hidden', 'false'); toggle.setAttribute('aria-expanded', 'true');
  };
  toggle.addEventListener('click', () => { if (opened) close(); else show(); });
  remove.addEventListener('click', () => { if (opened) onDelete(); });
  wrapper.addEventListener('keydown', event => { if (event.key === 'Escape') close(); });
  let start: { x: number; y: number; id: number } | null = null;
  let suppressClick = false;
  wrapper.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.pointerType === 'mouse') return;
    start = { x: event.clientX, y: event.clientY, id: event.pointerId };
    suppressClick = false;
  });
  wrapper.addEventListener('pointermove', event => {
    if (!start || event.pointerId !== start.id) return;
    const dx = event.clientX - start.x, dy = event.clientY - start.y;
    if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { start = null; return; }
    if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      suppressClick = true;
      if (dx > 0) show(); else close();
      start = null;
    }
  });
  wrapper.addEventListener('pointerup', () => { start = null; });
  wrapper.addEventListener('pointercancel', () => { start = null; suppressClick = false; });
  wrapper.addEventListener('click', event => {
    if (suppressClick) { suppressClick = false; event.preventDefault(); event.stopPropagation(); }
  }, true);
  wrapper.append(remove, card, toggle); close();
  return wrapper;
}
