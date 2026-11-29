// Resize the outline while dragging; rebuild image/project data only on release.
export function canvasEdgeSize(start, edge, delta) {
  const horizontal = edge === 'l' || edge === 'r';
  const axis = horizontal ? 'w' : 'h';
  const sign = edge === 'l' || edge === 't' ? -1 : 1;
  const step = start.step || 1;
  const minimum = Math.ceil(start.min / step) * step;
  const maximum = Math.max(minimum, Math.floor(start.max / step) * step);
  const amount = Math.max(minimum, Math.min(maximum, Math.round((start[axis] + delta * sign) / step) * step));
  return { w: start.w, h: start.h, [axis]: amount };
}

export function createCanvasResize(outline, { getTarget, onEnd, onError }) {
  let drag = null, applying = false, disposed = false;
  const caption = document.createElement('span');
  caption.className = 'ro-canvas-resize-size';
  caption.hidden = true;
  outline.append(caption);
  for (const [edge, label] of [['l', 'Left'], ['r', 'Right'], ['t', 'Top'], ['b', 'Bottom']]) {
    const handle = document.createElement('button');
    handle.type = 'button';
    handle.className = 'ro-canvas-resize-handle';
    handle.dataset.edge = edge;
    handle.setAttribute('aria-label', `Resize canvas: ${label}`);
    // The same bidirectional grip on every side, rotated for vertical resizing.
    handle.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2 10h16M5 7l-3 3 3 3m10-6 3 3-3 3"/></svg>';
    outline.append(handle);
  }
  function down(event) {
    const handle = event.target.closest('.ro-canvas-resize-handle');
    if (!handle || event.button !== 0 || drag || applying) return;
    const target = getTarget(handle.dataset.edge);
    if (!target) return;
    event.preventDefault(); event.stopPropagation();
    const rect = outline.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    drag = { ...target, handle, edge: handle.dataset.edge, pointerId: event.pointerId,
      x: event.clientX, y: event.clientY, screenW: rect.width, screenH: rect.height,
      cssW: parseFloat(outline.style.width), cssH: parseFloat(outline.style.height),
      transform: outline.style.transform, size: { w: target.w, h: target.h } };
    outline.classList.add('is-resizing');
    caption.textContent = `${target.w} × ${target.h}`; caption.hidden = false;
    handle.setPointerCapture(event.pointerId);
  }
  function move(event) {
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.preventDefault(); event.stopPropagation();
    const d = drag, horizontal = d.edge === 'l' || d.edge === 'r';
    const delta = horizontal ? (event.clientX - d.x) * d.w / d.screenW : (event.clientY - d.y) * d.h / d.screenH;
    d.size = canvasEdgeSize(d, d.edge, delta);
    const dx = d.edge === 'l' ? (d.w - d.size.w) * d.cssW / d.w : 0;
    const dy = d.edge === 't' ? (d.h - d.size.h) * d.cssH / d.h : 0;
    outline.style.width = `${d.size.w * d.cssW / d.w}px`;
    outline.style.height = `${d.size.h * d.cssH / d.h}px`;
    outline.style.transform = `${d.transform} translate(${dx}px, ${dy}px)`;
    caption.textContent = `${d.size.w} × ${d.size.h}`;
  }
  function reset() {
    const d = drag;
    if (!d) return null;
    drag = null;
    outline.classList.remove('is-resizing'); caption.hidden = true;
    outline.style.width = `${d.cssW}px`; outline.style.height = `${d.cssH}px`;
    outline.style.transform = d.transform;
    if (d.handle.hasPointerCapture(d.pointerId)) d.handle.releasePointerCapture(d.pointerId);
    return d;
  }
  function cancel() { if (reset()) onEnd(); }
  async function up(event) {
    if (!drag || drag.pointerId !== event.pointerId) return;
    move(event);
    const d = reset();
    applying = true;
    try {
      if (d.size.w !== d.w || d.size.h !== d.h) await d.commit(d.size);
    } catch (error) { onError(error); }
    finally { applying = false; if (!disposed) onEnd(); }
  }
  function lost(event) { if (drag?.pointerId === event.pointerId) cancel(); }
  function key(event) {
    if (event.key === 'Escape' && drag) { event.preventDefault(); event.stopPropagation(); cancel(); }
  }
  outline.addEventListener('pointerdown', down);
  outline.addEventListener('pointermove', move);
  outline.addEventListener('pointerup', up);
  outline.addEventListener('pointercancel', lost);
  outline.addEventListener('lostpointercapture', lost);
  document.addEventListener('keydown', key, true);
  window.addEventListener('blur', cancel);
  return {
    get active() { return !!drag; }, cancel,
    dispose() {
      disposed = true; reset();
      outline.removeEventListener('pointerdown', down);
      outline.removeEventListener('pointermove', move);
      outline.removeEventListener('pointerup', up);
      outline.removeEventListener('pointercancel', lost);
      outline.removeEventListener('lostpointercapture', lost);
      document.removeEventListener('keydown', key, true);
      window.removeEventListener('blur', cancel);
    },
  };
}
