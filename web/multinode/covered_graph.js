// A detached fullscreen editor covers the graph. Pause only its canvas
// rendering; execution, progress events and the editor keep running normally.
const covered = new WeakMap();

export function coverGraph(canvas, owner) {
  if (!canvas) return;
  let state = covered.get(canvas);
  if (!state) {
    state = { owners: new Set(), paused: canvas.pause_rendering };
    covered.set(canvas, state);
  }
  state.owners.add(owner);
  canvas.pause_rendering = true;
}

export function uncoverGraph(canvas, owner) {
  const state = canvas && covered.get(canvas);
  if (!state || !state.owners.delete(owner) || state.owners.size) return;
  canvas.pause_rendering = state.paused;
  canvas.setDirty?.(true, true);
  covered.delete(canvas);
}
