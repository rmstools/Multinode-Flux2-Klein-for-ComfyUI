/** Hold early results until /prompt confirms which prompt ID belongs to us. */
export function createEarlyRunEvents(limit = 128) {
  let events = [];
  const accepted = new Set(['executed', 'execution_success', 'execution_error']);
  return {
    defer(type, detail) {
      if (!accepted.has(type) || !detail?.prompt_id) return;
      events.push({type, detail});
      if (events.length > limit) events.shift();
    },
    take(promptId) {
      const id = String(promptId);
      const own = events.filter(event => String(event.detail.prompt_id) === id);
      events = events.filter(event => String(event.detail.prompt_id) !== id);
      return own;
    },
    clear() { events = []; },
  };
}
