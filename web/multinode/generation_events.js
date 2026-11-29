/** Event transport owned by one Multinode UI; queue ownership stays in the caller. */
export function createGenerationEvents(api, { onExecuting, onProgress, onExecuted, onSuccess, onError, onSamplerPreview }) {
  const routes = {
    execution_start: onExecuting,
    executing: onExecuting,
    progress: onProgress,
    executed: onExecuted,
    execution_success: onSuccess,
    execution_error: onError,
    execution_interrupted: onError,
  };
  const apiRoutes = { ...routes };
  for (const type of ['b_preview', 'preview', 'preview_image', 'preview_image_with_metadata', '1', '2', '4']) {
    apiRoutes[type] = onSamplerPreview;
  }
  for (const [type, handler] of Object.entries(apiRoutes)) api.addEventListener(type, handler);
  let connection = null;
  let disposed = false;

  function release(record) {
    clearTimeout(record.timer);
    if (connection === record) connection = null;
    record.resolve('');
    if (!record.socket) return;
    for (const [type, handler] of Object.entries(record.listeners)) record.socket.removeEventListener(type, handler);
    try { record.socket.close(); } catch {}
  }

  function connect() {
    if (disposed) return Promise.resolve('');
    if (connection) {
      if (connection.socket.readyState < WebSocket.CLOSING) return connection.ready;
      release(connection);
    }
    const record = { socket: null, timer: null, listeners: {} };
    record.ready = new Promise(resolve => { record.resolve = resolve; });
    connection = record;
    try {
      const url = new URL(api.apiURL('/ws'), location.href);
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
      record.socket = new WebSocket(url);
      record.socket.binaryType = 'arraybuffer';
      record.listeners = {
        message(event) {
          if (disposed || connection !== record) return;
          const data = event.data;
          if (typeof data === 'string') {
            let message;
            try { message = JSON.parse(data); } catch { return; }
            if (message?.type === 'status' && message?.data?.sid) {
              clearTimeout(record.timer);
              record.resolve(message.data.sid);
            }
            // Helper handles notifications; do not play audio in Multinode.
            if (['execution_start', 'execution_success', 'execution_error', 'execution_interrupted'].includes(message?.type)) {
              window.dispatchEvent(new CustomEvent('rms-multinode-execution', {
                detail: { type: message.type, prompt_id: message.data?.prompt_id },
              }));
            }
            if (Object.hasOwn(routes, message?.type)) routes[message.type]({ detail: message.data });
          } else if (data instanceof Blob || data instanceof ArrayBuffer || ArrayBuffer.isView(data)) {
            onSamplerPreview({ detail: data });
          }
        },
        close() { release(record); },
        error() { release(record); },
      };
      for (const [type, handler] of Object.entries(record.listeners)) record.socket.addEventListener(type, handler);
      // Fall back to ComfyUI's client for this run, but allow the next run to retry.
      record.timer = setTimeout(() => release(record), 2500);
    } catch {
      release(record);
    }
    return record.ready;
  }

  return {
    connect,
    dispose() {
      disposed = true;
      for (const [type, handler] of Object.entries(apiRoutes)) api.removeEventListener(type, handler);
      if (connection) release(connection);
    },
  };
}
