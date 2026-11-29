// ComfyUI owns execution after the prepared folder is handed over in one request.
export function createUpscaleFolder({api, jobId = "", saveJob, onChange, onResults, onProgressChange = onChange}) {
  let disposed = false, timer = null, polling = false;
  let timingSnapshot = null, receivedAt = 0;
  const seen = new Set();
  const batch = {
    files: [], selecting: false, active: !!jobId, preparing: false, cancelled: false,
    completed: 0, index: 0, total: 0, failed: 0, error: "", jobId, progress: null,
    updateProgress(detail, executing = false) {
      if (disposed || !batch.active || batch.cancelled || !detail.prompt_id) return;
      // Background jobs broadcast their events; ignore other nodes and batches.
      const item = timingSnapshot?.items.find(item => item.id === detail.prompt_id);
      if (!item || !['running', 'queued'].includes(item.status)) return;
      if (executing) {
        if (batch.progress && (batch.progress.promptId !== detail.prompt_id || batch.progress.node !== detail.node || detail.node == null)) {
          batch.progress = null; onProgressChange();
        }
        return;
      }
      const max = Number(detail.max), value = Number(detail.value);
      if (!Number.isFinite(max) || max <= 0 || !Number.isFinite(value)) return;
      const percent = Math.max(0, Math.min(100, Math.round(value / max * 100)));
      if (batch.progress?.promptId === detail.prompt_id && batch.progress.node === detail.node && batch.progress.percent === percent) return;
      batch.progress = {promptId: detail.prompt_id, node: detail.node, percent};
      onProgressChange();
    },
    timing() {
      if (!timingSnapshot?.queued_at) return null;
      return estimateUpscaleTiming(timingSnapshot, timingSnapshot.server_time + Date.now() - receivedAt);
    },
    select(files) {
      if (batch.active) return;
      batch.files = [...files].filter(file => /\.(png|jpe?g|webp|bmp|gif|avif)$/i.test(file.name))
        .sort((a,b) => (a.webkitRelativePath || a.name).localeCompare(b.webkitRelativePath || b.name, undefined, {numeric:true}));
      batch.completed=0; batch.total=batch.files.length; batch.index=0; batch.failed=0;
      timingSnapshot=null; batch.progress=null;
      batch.error=""; batch.cancelled=false; batch.jobId=""; saveJob(""); seen.clear(); onChange();
    },
    async start(prepare, outputOptions = {}) {
      if (batch.active || !batch.files.length) return;
      batch.jobId=""; saveJob("");
      timingSnapshot=null; batch.progress=null;
      batch.active=true; batch.preparing=true; batch.cancelled=false; batch.error="";
      batch.completed=0; batch.failed=0; batch.total=batch.files.length; seen.clear(); onChange();
      try {
        const available=await api.fetchApi('/multinode/upscale-batch');
        if (!available.ok) throw Error('Restart ComfyUI to enable background batches');
        const items=[];
        for(batch.index=0;batch.index<batch.files.length;batch.index++) {
          if (batch.cancelled || disposed) break;
          onChange();
          const file=batch.files[batch.index];
          const item=await prepare(file);
          if (!item && !batch.cancelled) throw Error(`${file.name}: could not prepare image`);
          items.push({...item,filename:file.webkitRelativePath || file.name});
        }
        if (batch.cancelled || disposed) return;
        // getRandomValues also works when ComfyUI is opened over plain LAN HTTP.
        const bytes=crypto.getRandomValues(new Uint8Array(16));
        bytes[6]=(bytes[6]&15)|64; bytes[8]=(bytes[8]&63)|128;
        const hex=[...bytes].map(byte=>byte.toString(16).padStart(2,'0')).join('');
        batch.jobId=`${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
        saveJob(batch.jobId);
        const response=await api.fetchApi('/multinode/upscale-batch', {
          method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:batch.jobId,items,output_options:outputOptions}),
        });
        const data=await response.json();
        if (!response.ok) {batch.jobId="";saveJob("");throw Error(data.error || 'Batch rejected');}
        if (batch.cancelled) await batch.stop();
        else if (!disposed) accept(data);
      } catch(error) {batch.error=error.message || String(error);}
      finally {
        batch.preparing=false;
        if (!batch.jobId) batch.active=false;
        if (!disposed) {onChange(); if(batch.jobId) void batch.refresh();}
      }
    },
    async refresh() {
      if (disposed || polling || !batch.jobId || batch.preparing) return;
      clearTimeout(timer); polling=true;
      const requestedId=batch.jobId;
      try {
        const response=await api.fetchApi(`/multinode/upscale-batch/${batch.jobId}`);
        const data=await response.json();
        if (requestedId!==batch.jobId || disposed) return;
        if (!response.ok) {
          if(response.status===404) {batch.active=false;batch.jobId="";timingSnapshot=null;batch.progress=null;saveJob("");}
          throw Error(data.error || 'Cannot read batch progress');
        }
        if (!disposed) accept(data);
      } catch(error) {batch.error=error.message || String(error);if(!disposed)onChange();}
      finally {polling=false;if(!disposed && batch.active)timer=setTimeout(()=>batch.refresh(),2000);}
    },
    restore(id) {
      if (batch.preparing) return;
      if (id !== batch.jobId) {batch.jobId=id || "";batch.active=!!id;timingSnapshot=null;batch.progress=null;seen.clear();}
      if (batch.jobId) void batch.refresh();
    },
    async stop() {
      batch.cancelled=true; batch.progress=null;
      if (batch.jobId) {
        const response=await api.fetchApi(`/multinode/upscale-batch/${batch.jobId}/stop`,{method:'POST'});
        if(!response.ok)throw Error('Could not stop background batch');
        const data=await response.json();
        if (!disposed) accept(data);
      }
      if (!disposed) onChange();
    },
    dispose() {disposed=true;clearTimeout(timer);},
  };
  function accept(data) {
    timingSnapshot=data; receivedAt=Date.now();
    batch.active=data.active;batch.total=data.items.length || batch.total;
    batch.completed=data.items.filter(item=>item.status==='done').length;
    batch.failed=data.items.filter(item=>item.status==='error').length;
    batch.cancelled=data.stopped || data.items.some(item=>item.status==='stopped');
    if (!batch.active || batch.cancelled || !data.items.some(item=>item.id===batch.progress?.promptId && ['running','queued'].includes(item.status))) batch.progress=null;
    batch.error=data.error || '';
    for(const item of data.items)if(item.images.length && !seen.has(item.id)) {
      seen.add(item.id);onResults(item.images, item.source);
    }
    onChange();
  }
  return batch;
}

export function estimateUpscaleTiming(data, now) {
  const durations = data.items.filter(item => item.status === 'done' && item.finished_at > item.started_at && item.started_at > 0)
    .map(item => item.finished_at - item.started_at);
  // The first image includes model loading. Once warm runs exist, estimate
  // from the latest three of those instead of repeatedly charging that cost.
  const samples = (durations.length > 1 ? durations.slice(1) : durations).slice(-3);
  const averageMs = samples.length ? samples.reduce((sum, ms) => sum + ms, 0) / samples.length : null;
  const running = data.items.filter(item => item.status === 'running');
  const queued = data.items.filter(item => item.status === 'queued').length;
  const waiting = data.active && !running.length && queued > 0;
  const remainingMs = !data.active ? 0 : averageMs === null || waiting || data.stopped ? null
    : averageMs * queued + running.reduce((sum, item) => sum + Math.max(0, averageMs - Math.max(0, now - (item.running_since || now))), 0);
  return {
    elapsedMs: Math.max(0, (data.finished_at || now) - data.queued_at),
    averageMs, remainingMs, waiting,
  };
}
