import { el } from "./dom.js";

export function createSystemStatsToolbar({ url }) {
  const statsToolbar = el("div", "ro-stats-toolbar");
  statsToolbar.title = "Waiting for RMS system monitor";
  const systemStats = {};
  [
    ["cpu", "CPU"], ["ram", "RAM"], ["gpu", "GPU"], ["vram", "VRAM"], ["temp", "Temp"],
  ].forEach(([key, label]) => {
    const metric = el("div", "ro-stat is-unavailable");
    metric.dataset.stat = key;
    const caption = el("span", "ro-stat-label", { text: label });
    const value = el("strong", "ro-stat-value", { text: "--" });
    const bar = el("i", "ro-stat-bar");
    const content = el("span", "ro-stat-content");
    content.append(caption, value, bar);
    metric.append(content);
    statsToolbar.appendChild(metric);
    systemStats[key] = { metric, value, bar, label };
  });
  let enabled = false, disposed = false, timer = null, request = null;
  let status = statsToolbar.title;
  const setStatus = (text) => {
    if (status === text) return;
    status = text;
    statsToolbar.title = text;
  };
  const statsNumber = (value) => {
    if (value == null || value === "") return null;
    const numeric = Number(value);
    return Number.isFinite(numeric) && numeric >= 0 ? numeric : null;
  };
  const formatStatsMemory = (used, total) =>
    `${(used / 1024 ** 3).toFixed(1)} GB / ${Number((total / 1024 ** 3).toFixed(1))} GB`;
  const updateSystemStat = (key, percentage, text, title) => {
    const stat = systemStats[key];
    if (!stat) return;
    const percent = statsNumber(percentage);
    const clamped = Math.max(0, Math.min(100, percent || 0));
    if (stat.percent === percent && stat.text === text && stat.title === title) return;
    Object.assign(stat, { percent, text, title });
    stat.metric.classList.toggle("is-unavailable", percent == null);
    stat.metric.dataset.tone = percent == null ? "unavailable" : (clamped <= 40 ? "low" : (clamped <= 60 ? "medium" : "high"));
    stat.value.textContent = percent == null ? "--" : text;
    stat.bar.style.width = `${clamped}%`;
    stat.metric.title = title || `${stat.label}: unavailable`;
  };
  const updateSystemStats = (detail) => {
    const data = detail && typeof detail === "object" ? detail : {};
    const gpu = Array.isArray(data.gpus) ? data.gpus.find((item) => item && typeof item === "object") : null;
    const cpu = statsNumber(data.cpu_utilization);
    const ramUsed = statsNumber(data.ram_used);
    const ramTotal = statsNumber(data.ram_total);
    const ram = ramUsed != null && ramTotal > 0 ? ramUsed / ramTotal * 100 : null;
    const ramText = ram == null ? "--" : formatStatsMemory(ramUsed, ramTotal);
    const gpuLoad = statsNumber(gpu?.gpu_utilization);
    const used = statsNumber(gpu?.vram_used);
    const total = statsNumber(gpu?.vram_total);
    const vram = used != null && total > 0 ? used / total * 100 : null;
    const vramText = vram == null ? "--" : formatStatsMemory(used, total);
    const temp = statsNumber(gpu?.gpu_temperature);
    updateSystemStat("cpu", cpu, cpu == null ? "--" : `${Math.round(cpu)}%`, cpu == null ? "CPU: unavailable" : `CPU: ${Math.round(cpu)}%`);
    updateSystemStat("ram", ram, ramText, ram == null ? "RAM: unavailable" : `RAM: ${ramText}`);
    updateSystemStat("gpu", gpuLoad, gpuLoad == null ? "--" : `${Math.round(gpuLoad)}%`, gpuLoad == null ? "GPU: unavailable" : `GPU: ${Math.round(gpuLoad)}%`);
    updateSystemStat("vram", vram, vramText, vram == null ? "VRAM: unavailable" : `VRAM: ${vramText}`);
    updateSystemStat("temp", temp, temp == null ? "--" : `${Math.round(temp)}°`, temp == null ? "GPU temperature: unavailable" : `GPU temperature: ${Math.round(temp)}°C`);
    setStatus("System statistics from RMS");
  };
  const refresh = async () => {
    if (disposed || !enabled || document.hidden || request) return;
    const controller = new AbortController();
    request = controller;
    try {
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) throw new Error(`system stats request failed: ${response.status}`);
      const payload = await response.json();
      if (request === controller) updateSystemStats(payload);
    } catch (error) {
      if (error?.name !== "AbortError" && request === controller) {
        setStatus("RMS system statistics are unavailable");
      }
    } finally {
      if (request === controller) request = null;
    }
  };
  const stop = () => {
    if (timer != null) clearInterval(timer);
    timer = null;
    request?.abort();
    request = null;
  };
  const sync = () => {
    if (disposed) return;
    statsToolbar.classList.toggle("is-visible", enabled);
    if (!enabled || document.hidden) stop();
    else if (timer == null) {
      void refresh();
      timer = setInterval(refresh, 1500);
    }
  };
  document.addEventListener("visibilitychange", sync);
  return {
    element: statsToolbar,
    setEnabled(value) { enabled = !!value; sync(); },
    dispose() {
      if (disposed) return;
      disposed = true;
      stop();
      document.removeEventListener("visibilitychange", sync);
    },
  };
}
