// Advisory long-edge ranges from the 8/16/24 GB, batch-1 benchmark.
// The 4 GB range is provisional; intermediate cards use the lower tested tier.
const GiB = 1024 ** 3;
const hardwareRequests = new WeakMap();

export function hardwareFromStats(stats) {
  const device = stats?.devices?.[0]; // ComfyUI reports its primary torch device first.
  const ram = Number(stats?.system?.ram_total) / GiB;
  const vram = device && !['cpu', 'mps'].includes(device.type) ? Number(device.vram_total) / GiB : 0;
  return {ram: ram > 0 ? ram : null, vram: vram > 0 ? vram : null, device: device?.name || ''};
}

export function recommendedSize(vram) {
  // Drivers can report slightly less than the advertised capacity.
  const capacity = Math.round(Number(vram) * 10) / 10;
  return capacity >= 23.5 ? 2048 : capacity >= 15.5 ? 1536 : capacity >= 7.5 ? 1024 : capacity >= 3.5 ? 512 : null;
}

export function resolutionGuidance(vram, longEdge, mode) {
  const size = Number(longEdge);
  if (!(vram > 0) || !(size > 0) || !mode) return '';
  if (mode === 'upscale') {
    // Separate SeedVR2 output-size guide, based on the user's stand tests.
    const yellow = vram >= 23.5 ? 8192 : vram >= 15.5 ? 6144 : 4096;
    return size < yellow ? '' : size === yellow ? 'elevated' : 'high';
  }
  const recommended = recommendedSize(vram);
  if (!recommended) return '';
  if (size <= recommended) return '';
  const yellowLimit = recommended === 512 ? 1024 : recommended === 1024 ? 1536 : 2048;
  return size <= yellowLimit ? 'elevated' : 'high';
}

export function resolutionHint(level, language) {
  if (!level) return '';
  const ru = language === 'ru';
  return (level === 'high'
    ? ru ? 'Высокая нагрузка на память: возможны активная выгрузка в ОЗУ и долгая генерация.' : 'High memory load: substantial RAM offloading and long generation times are possible.'
    : ru ? 'Повышенная нагрузка: возможны выгрузка в ОЗУ и более долгая генерация.' : 'Elevated memory load: RAM offloading and longer generation times are possible.')
    + (ru ? ' Ориентир для одной картинки, не запрет. Модель, референсы, Batch и другие программы влияют на расход памяти.' : 'A guide for one image, not a limit. The model, references, batch and other apps affect memory use.');
}

export function createMemoryGuidance(api) {
  let hardware = null, context = {mode:'', longEdge:0}, flight = null;
  const listeners = new Set();
  const notify = () => listeners.forEach(listener => listener());
  return {
    get hardware() { return hardware; },
    get context() { return context; },
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    setContext(mode, dimensions) {
      const longEdge = Math.max(dimensions?.w || 0, dimensions?.h || 0);
      if (context.mode === mode && context.longEdge === longEdge) return;
      context = {mode, longEdge}; notify();
    },
    async load() {
      if (hardware || flight) return flight;
      if (!hardwareRequests.has(api)) {
        const request = (async () => {
          const response = await api.fetchApi('/system_stats', {signal:AbortSignal.timeout(5000)});
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          return hardwareFromStats(await response.json());
        })();
        hardwareRequests.set(api, request);
        request.catch(() => hardwareRequests.delete(api));
      }
      flight = hardwareRequests.get(api).then(value => { hardware = value; notify(); }).catch(() => {
        // Hardware guidance is optional; keep generation available on a failed read.
      }).finally(() => { flight = null; });
      return flight;
    },
  };
}
