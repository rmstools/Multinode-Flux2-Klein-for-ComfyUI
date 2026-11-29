// One connection and one restart flight for both RMS interfaces. Cache the
// independent endpoint at page startup, before ComfyUI could become blocked.
let api, loading = null;
const listeners = new Set();
const state = {connection:null, busy:false, error:''};
const notify = () => listeners.forEach(listener => listener({...state}));

async function refresh() {
  if (loading) return loading;
  loading = (async () => {
    try {
      const response = await api.fetchApi('/rms/recovery', {
        headers:{'X-RMS-Recovery-Action':'recovery'},
        signal:AbortSignal.timeout(5000), cache:'no-store',
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const connection = await response.json(), url = new URL(connection.url);
      if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !connection.token) throw new Error('Invalid recovery endpoint');
      state.connection = connection;
      state.error = '';
    } catch (_) {
      // Do not discard a cached independent endpoint when the main server hangs.
    } finally { loading = null; notify(); }
  })();
  return loading;
}

async function restart() {
  if (!state.connection || state.busy) return false;
  const connection = state.connection;
  const request = async (path, method = 'GET') => {
    const response = await fetch(connection.url + path, {
      method, headers:{'X-RMS-Recovery':connection.token},
      signal:AbortSignal.timeout(5000), cache:'no-store',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return data;
  };
  state.busy = true; state.error = ''; notify();
  try {
    await request('/restart', 'POST');
    const deadline = Date.now() + 240000;
    while (Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 1000));
      const status = await request('/status');
      if (status.stage === 'error') throw new Error(status.error);
      if (status.stage !== 'started') continue;
      try {
        const response = await api.fetchApi('/system_stats', {signal:AbortSignal.timeout(2000),cache:'no-store'});
        if (!response.ok) continue;
      } catch (_) { continue; }
      // Leave the page and its open/unsaved workflows intact.
      await refresh();
      api.dispatchEvent(new CustomEvent('rms-recovery-complete'));
      return true;
    }
    throw new Error('ComfyUI is taking too long to start. Check its console.');
  } catch (error) {
    state.error = error.message;
    return false;
  } finally { state.busy = false; notify(); }
}

export function initializeRecovery(clientApi) {
  if (!api) {
    api = clientApi;
    api.addEventListener('reconnected', () => { if (!state.busy) void refresh(); });
    void refresh();
  }
  return {refresh, restart, subscribe(listener) {
    listeners.add(listener); listener({...state});
    return () => listeners.delete(listener);
  }};
}
