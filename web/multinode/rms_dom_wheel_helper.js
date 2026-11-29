import { app } from "../../../scripts/app.js";

function isEditableOrScrollable(target) {
  const element = target instanceof Element ? target : null;
  if (!element) return false;
  if (element.closest("input, textarea, select, [contenteditable='true']")) return true;

  for (let node = element; node && node !== document.body; node = node.parentElement) {
    const style = window.getComputedStyle(node);
    const overflowY = style.overflowY;
    const overflowX = style.overflowX;
    const canScrollY = (overflowY === "auto" || overflowY === "scroll") && node.scrollHeight > node.clientHeight + 1;
    const canScrollX = (overflowX === "auto" || overflowX === "scroll") && node.scrollWidth > node.clientWidth + 1;
    if (canScrollY || canScrollX) return true;
  }
  return false;
}

export function forwardDomWheelToGraph(root, options = {}) {
  if (!root || root.__rmsWheelForwardAttached) return;
  root.__rmsWheelForwardAttached = true;
  const ignore = typeof options.ignore === "function" ? options.ignore : isEditableOrScrollable;

  root.addEventListener(
    "wheel",
    (event) => {
      if (ignore(event.target, event)) return;
      const canvas = app?.canvas?.canvas;
      if (!canvas) return;

      event.preventDefault();
      event.stopPropagation();

      const forwarded = new WheelEvent("wheel", {
        bubbles: true,
        cancelable: true,
        composed: true,
        deltaX: event.deltaX,
        deltaY: event.deltaY,
        deltaZ: event.deltaZ,
        deltaMode: event.deltaMode,
        clientX: event.clientX,
        clientY: event.clientY,
        screenX: event.screenX,
        screenY: event.screenY,
        ctrlKey: event.ctrlKey,
        shiftKey: event.shiftKey,
        altKey: event.altKey,
        metaKey: event.metaKey,
      });
      canvas.dispatchEvent(forwarded);
    },
    { passive: false, capture: true }
  );
}
