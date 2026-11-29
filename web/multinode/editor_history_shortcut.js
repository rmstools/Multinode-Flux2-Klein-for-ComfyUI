const editorEvents = new WeakSet();
const guardedTrackers = new WeakSet();

export function consumeEditorHistoryShortcut(event, tracker, { preserveNative = false } = {}) {
  if (!preserveNative) event.preventDefault();
  event.stopImmediatePropagation();
  editorEvents.add(event);
  if (typeof tracker?.undoRedo !== "function" || guardedTrackers.has(tracker)) return;

  // ComfyUI's earlier window-capture listener queues undoRedo in rAF and
  // ignores defaultPrevented. Stop only the exact events owned by our editor;
  // ordinary graph shortcuts keep their original arguments and return value.
  const undoRedo = tracker.undoRedo;
  tracker.undoRedo = function (event, ...args) {
    if (editorEvents.has(event)) return Promise.resolve(true);
    return undoRedo.call(this, event, ...args);
  };
  guardedTrackers.add(tracker);
}
