/**
 * Cancel only prompts submitted by one Multinode instance.
 *
 * ComfyUI can delete queued prompt IDs individually and can interrupt a
 * currently executing prompt when its ID is supplied. Keeping this transport
 * code outside the UI shell makes the ownership rule explicit and testable.
 */
export async function stopOwnedComfyPrompts(api, promptIds) {
  const ownPromptIds = [...promptIds].map(String);
  const owned = new Set(ownPromptIds);
  if (!ownPromptIds.length) return { removed: 0, interrupted: false };

  // A running prompt is not removed by ComfyUI's queue-delete operation.
  // Removing pending items first prevents another batch item from starting
  // while Stop is resolving the currently executing prompt.
  const removeQueued = await api.fetchApi("/queue", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ delete: ownPromptIds }),
  });
  if (!removeQueued.ok) throw new Error(`queue request failed: HTTP ${removeQueued.status}`);

  const queueResponse = await api.fetchApi("/queue");
  if (!queueResponse.ok) throw new Error(`queue lookup failed: HTTP ${queueResponse.status}`);
  const queue = await queueResponse.json();
  const runningPrompt = (Array.isArray(queue?.queue_running) ? queue.queue_running : []).find((item) => {
    const promptId = Array.isArray(item) ? item[1] : item?.prompt_id;
    return promptId && owned.has(String(promptId));
  });
  const runningPromptId = Array.isArray(runningPrompt) ? runningPrompt[1] : runningPrompt?.prompt_id;
  if (!runningPromptId) return { removed: ownPromptIds.length, interrupted: false };

  const interrupt = await api.fetchApi("/interrupt", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt_id: String(runningPromptId) }),
  });
  if (!interrupt.ok) throw new Error(`interrupt request failed: HTTP ${interrupt.status}`);
  return { removed: ownPromptIds.length, interrupted: true };
}

/** One preparation/submission pass. Stop must drain it before taking an ID snapshot. */
export function createPromptSubmission() {
  const promptIds = new Set();
  let settled = false;
  let cancelled = false;
  let stopped = false;
  let cancellation = null;
  let resolveSettled;
  const done = new Promise((resolve) => { resolveSettled = resolve; });
  return {
    promptIds,
    get cancelled() { return cancelled; },
    get busy() { return !settled || (cancelled && !stopped); },
    async submit(request) {
      if (cancelled) return null;
      const response = await request();
      promptIds.add(String(response.prompt_id));
      return cancelled ? null : response;
    },
    finish() {
      settled = true;
      resolveSettled();
    },
    abandon() {
      // A restarted server no longer owns these prompts. Block late submissions
      // and release local UI state without sending cancellations to the new server.
      cancelled = true;
      stopped = true;
      settled = true;
      resolveSettled();
    },
    cancel(api) {
      // Synchronous flag prevents another batch POST, including after preparation.
      cancelled = true;
      if (!cancellation) {
        cancellation = (async () => {
          // A successful POST may still be parsing its response when Stop is clicked.
          // submit() records its ID before finish(), even after cancellation.
          await done;
          if (stopped) return {removed: 0, interrupted: false};
          const result = await stopOwnedComfyPrompts(api, promptIds);
          stopped = true;
          return result;
        })().catch((error) => {
          cancellation = null; // Keep ownership and allow the Stop button to retry.
          throw error;
        });
      }
      return cancellation;
    },
  };
}
