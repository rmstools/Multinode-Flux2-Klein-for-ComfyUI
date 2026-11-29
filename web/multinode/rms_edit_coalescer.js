/**
 * Collapse a burst of edits to the same target into a single commit.
 *
 * Compose's colour/size/softness/opacity controls fire on "input", so one
 * slider drag emits dozens of events. Committing each one uploaded a fresh PNG
 * under a new name — the server keeps every version, because undo restores a
 * layer by re-fetching its file — and pushed a separate undo entry, so undoing
 * one drag meant clicking undo dozens of times.
 *
 * Deferring the commit until the gesture settles makes one drag one step.
 * Callers that must observe a settled state (saving, undo, redo) call flush()
 * first; teardown calls cancel().
 */
export class EditCoalescer {
  /**
   * @param {(target: any) => (Promise<any>|any)} commit runs once per settled target
   * @param {{delay?: number, setTimer?: Function, clearTimer?: Function}} [options]
   */
  constructor(commit, options = {}) {
    if (typeof commit !== "function") throw new TypeError("commit must be a function");
    this.commit = commit;
    this.delay = Number.isFinite(options.delay) ? Math.max(0, options.delay) : 350;
    // Injectable so tests do not have to wait in real time.
    this.setTimer = options.setTimer || ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = options.clearTimer || ((id) => clearTimeout(id));
    this.timers = new Map();
  }

  get pending() {
    return this.timers.size;
  }

  /** Restart the timer for `target`; only the last call in a burst survives. */
  schedule(target) {
    if (target === null || target === undefined) return;
    const existing = this.timers.get(target);
    if (existing !== undefined) this.clearTimer(existing);
    this.timers.set(target, this.setTimer(() => {
      this.timers.delete(target);
      this.commit(target);
    }, this.delay));
  }

  /** Run every deferred commit now. Resolves once they all settle. */
  flush() {
    if (!this.timers.size) return Promise.resolve([]);
    const targets = [...this.timers.keys()];
    for (const id of this.timers.values()) this.clearTimer(id);
    this.timers.clear();
    return Promise.all(targets.map((target) => this.commit(target)));
  }

  /** Drop everything deferred without running it. */
  cancel() {
    for (const id of this.timers.values()) this.clearTimer(id);
    this.timers.clear();
  }
}
