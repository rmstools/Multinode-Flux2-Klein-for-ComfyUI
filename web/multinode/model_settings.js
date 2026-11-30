import { el } from "./dom.js";

function workflowLoras(prompt) {
  return Object.values(prompt).filter((node) =>
    ["LoraLoader", "LoraLoaderModelOnly", "RMSOptionalLoraLoaderModelOnly"].includes(node.class_type)
    && typeof node.inputs?.lora_name === "string" && node.inputs.lora_name);
}

export function resolveDefaultModel(current, fallback, options) {
  const normalize = (name) => String(name || "").replace(/\\/g, "/").toLowerCase();
  if (!fallback || (current && normalize(current) !== normalize(fallback))) return current;
  if (options.includes(current)) return current;
  const matches = options.filter((name) => normalize(name).split("/").pop() === normalize(fallback).split("/").pop());
  return matches.length === 1 ? matches[0] : current;
}

export function createModelSettings({ api, onChange, onCompositorChange }) {
  const MODELS = { loaded: false, diffusion_models: [], text_encoders: [], vae: [], loras: [], upscale_models: [], seedvr2_native_dit: [], seedvr2_native_vae: [] };
  let modelLoad = null;
  async function ensureModels(refresh = false) {
    if (MODELS.loaded && !refresh) return MODELS;
    if (!modelLoad) modelLoad = (async () => {
      try {
        const r = await api.fetchApi(`/multinode/models${refresh ? "?refresh=1" : ""}`); const d = await r.json();
        if (d?.ok) {
          for (const key of Object.keys(MODELS)) if (key !== "loaded" && Array.isArray(d[key])) MODELS[key] = d[key];
          MODELS.loaded = true;
        }
      } catch {}
      return MODELS;
    })().finally(() => { modelLoad = null; });
    return modelLoad;
  }
  async function resolveBaseModels(manifest, get, set) {
    const base = manifest.models?.base || [];
    let models = await ensureModels();
    if (base.some((spec) => {
      const current = get(spec.key), fallback = manifest.defaults?.[spec.key], options = models[spec.source] || [];
      return spec.source && current === fallback && !options.includes(current)
        && resolveDefaultModel(current, fallback, options) === current;
    })) models = await ensureModels(true);
    for (const spec of base) {
      if (!spec.source) continue;
      const current = get(spec.key);
      const selected = resolveDefaultModel(current, manifest.defaults?.[spec.key], models[spec.source] || []);
      if (selected !== current) set(spec.key, selected);
    }
  }
  async function resolveWorkflowLoras(manifest, prompt, get, set) {
    const keys = [1, 2, 3].map((slot) => `lora_${slot}`).filter((key) => manifest.defaults?.[key]);
    const loaders = workflowLoras(prompt).filter((node) => !/[\\/]/.test(node.inputs.lora_name));
    if (!keys.length && !loaders.length) return;
    let models = await ensureModels();
    const unresolved = (current, fallback) => current === fallback && !models.loras.includes(current)
      && resolveDefaultModel(current, fallback, models.loras) === current;
    if (keys.some((key) => unresolved(get(key), manifest.defaults[key]))
      || loaders.some((node) => unresolved(node.inputs.lora_name, node.inputs.lora_name))) {
      models = await ensureModels(true);
    }
    for (const key of keys) {
      const current = get(key);
      const selected = current ? resolveDefaultModel(current, manifest.defaults[key], models.loras) : current;
      if (selected !== current) set(key, selected);
    }
    // Pixa and user workflow loaders can have a literal filename instead of a bridge slot.
    for (const node of loaders) {
      const name = node.inputs.lora_name;
      node.inputs.lora_name = resolveDefaultModel(name, name, models.loras);
    }
  }
  const externalOptionCache = new Map();
  async function modelOptions(spec) {
    if (spec.availability) {
      const [availabilitySource, availabilityKey] = String(spec.availability).split(":", 2);
      const source = availabilityKey ? availabilitySource : "controlnet";
      const optionKey = availabilityKey || availabilitySource;
      const endpoint = source === "faceswap" ? "/multinode/faceswap-models" : "/multinode/controlnet-models";
      const key = `${source}:${optionKey}`;
      if (externalOptionCache.has(key)) return externalOptionCache.get(key);
      let options = [];
      try {
        const response = await api.fetchApi(endpoint);
        const data = await response.json();
        if (data?.ok && Array.isArray(data.options?.[optionKey])) options = data.options[optionKey];
      } catch {}
      externalOptionCache.set(key, options);
      return options;
    }
    if (Array.isArray(spec.options)) return spec.options;
    if (spec.source) return (await ensureModels())[spec.source] || [];
    if (!spec.node_type || !spec.field) return [];
    const key = `${spec.node_type}:${spec.field}`;
    if (externalOptionCache.has(key)) return externalOptionCache.get(key);
    let options = [];
    try {
      const r = await api.fetchApi(`/multinode/model-options?class_type=${encodeURIComponent(spec.node_type)}&input=${encodeURIComponent(spec.field)}`);
      const d = await r.json();
      if (d?.ok && Array.isArray(d.options)) options = d.options;
    } catch {}
    externalOptionCache.set(key, options);
    return options;
  }
  const COMPOSITOR_MODEL_ENDPOINTS = {
    rmbg: "/multinode_compositor/bg_models",
    detect: "/multinode_compositor/segment_models",
  };
  async function fetchCompositorModelList(endpoint) {
    let lastError = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      try {
        const response = await api.fetchApi(endpoint, { signal: controller.signal });
        const data = await response.json();
        if (data?.status !== "ok") throw new Error(data?.message || "model list failed");
        return data;
      } catch (error) {
        lastError = error;
        if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 350));
      } finally {
        clearTimeout(timeout);
      }
    }
    throw lastError || new Error("model list failed");
  }
  function fillModelSelect(select, options, current, allowEmpty = false, showMissing = true) {
    select.innerHTML = "";
    if (allowEmpty) { const none = el("option", null, { text: "None" }); none.value = ""; select.appendChild(none); }
    (options || []).forEach((name) => { const option = el("option", null, { text: name }); option.value = name; select.appendChild(option); });
    if (showMissing && current && !Array.from(select.options).some((option) => option.value === current)) {
      const missing = el("option", null, { text: `${current} (missing)` }); missing.value = current; select.appendChild(missing);
    }
    select.value = current || "";
  }
  function buildModelsSection(parent, manifest, get, set, workflow = {}) {
    const schema = manifest.models || {};
    const base = Array.isArray(schema.base) ? schema.base : [];
    const external = Array.isArray(schema.external) ? schema.external : [];
    if (!base.length && !external.length && !schema.loras) return;

    const addSection = (title) => {
      const shell = el("section", "ro-models ro-models-inline");
      const label = el("div", "ro-models-label", { text: title });
      label.dataset.settingHelp = title;
      const body = el("div", "ro-models-body");
      shell.append(label, body); parent.appendChild(shell);
      return body;
    };
    const body = base.length || external.length ? addSection("Models") : null;
    const addGroup = (title, target = body) => { const group = el("div", "ro-model-group"); group.appendChild(el("div", "ro-model-group-title", { text: title })); target.appendChild(group); return group; };
    const addSelect = (group, spec, showMissing = true) => {
      const row = el("div", "ro-model-field");
      row.dataset.settingHelp = spec.source === 'loras' ? 'LoRA model' : spec.label || spec.key;
      row.appendChild(el("label", null, { text: spec.label || spec.key }));
      const select = el("select", "ro-select");
      select.setAttribute("aria-label", spec.label || spec.key);
      const loading = el("option", null, { text: "Loading…" }); loading.value = get(spec.key) || ""; select.appendChild(loading);
      select.addEventListener("change", () => {
        set(spec.key, select.value);
        onChange(manifest);
      });
      row.appendChild(select); group.appendChild(row);
      modelOptions(spec).then((options) => {
        const currentValue = get(spec.key);
        const resolved = base.includes(spec) || (spec.source === "loras" && currentValue)
          ? resolveDefaultModel(currentValue, manifest.defaults?.[spec.key], options) : currentValue;
        const dynamicAvailability = Boolean(spec.availability);
        const selectedValue = !showMissing && !options.includes(resolved)
          ? (options[0] || "")
          : resolved;
        fillModelSelect(select, options, selectedValue, false, showMissing && !dynamicAvailability);
        select.disabled = !showMissing && options.length === 0;
        if (selectedValue !== currentValue) set(spec.key, selectedValue);
      });
    };

    if (base.length) {
      const group = addGroup("Base models");
      base.forEach((spec) => addSelect(group, spec));
    }
    if (external.length) {
      const group = addGroup("External models");
      external.forEach((spec) => {
        if (!spec.embedded_slot) { addSelect(group, spec, false); return; }
        const row = el("div", "ro-model-field ro-cmp-model-row"); row.dataset.slot = spec.embedded_slot;
        row.dataset.settingHelp = spec.label || spec.key;
        row.appendChild(el("label", null, { text: spec.label || spec.key }));
        const select = el("select", "ro-select ro-cmp-model-select");
        select.disabled = true;
        const initialModel = String(get(spec.key) || "");
        const initialOption = el("option", null, { text: initialModel || "Loading..." });
        initialOption.value = initialModel;
        select.appendChild(initialOption);
        select.addEventListener("change", () => {
          set(spec.key, select.value);
          onCompositorChange(spec.embedded_slot, select.value);
        });
        row.appendChild(select); group.appendChild(row);
        const endpoint = COMPOSITOR_MODEL_ENDPOINTS[spec.embedded_slot];
        if (!endpoint) return;
        fetchCompositorModelList(endpoint).then((data) => {
          const models = Array.isArray(data.models) ? data.models : [];
          const options = models.map((model) => ({
            value: String(model?.name || ""),
            label: String(model?.label || model?.name || ""),
          })).filter((model) => model.value);
          if (data.default && !options.some((model) => model.value === data.default)) {
            options.unshift({ value: String(data.default), label: String(data.default) });
          }
          const available = new Set(options.map((model) => model.value));
          let selected = String(get(spec.key) || "");
          if (!available.has(selected)) selected = available.has(data.default) ? String(data.default) : (options[0]?.value || "");
          select.replaceChildren();
          for (const optionInfo of options) {
            const option = el("option", null, { text: optionInfo.label }); option.value = optionInfo.value; select.appendChild(option);
          }
          select.value = selected;
          select.disabled = options.length === 0;
          if (selected && get(spec.key) !== selected) set(spec.key, selected);
          onCompositorChange(spec.embedded_slot, selected);
        }).catch((error) => {
          const fallback = String(get(spec.key) || "");
          const message = fallback ? `${fallback} (not verified)` : `Unavailable: ${error.message}`;
          const option = el("option", null, { text: message }); option.value = fallback;
          select.replaceChildren(option);
          select.disabled = true;
        });
      });
    }
    if (schema.loras) {
      const loraBody = addSection("LoRA");
      loraBody.parentElement.classList.add("ro-models-loras");
      const group = el("div", "ro-model-group");
      loraBody.appendChild(group);
      const toggle = el("select", "ro-select ro-settings-select ro-lora-enabled", { "aria-label": "LoRA" });
      toggle.append(new Option("On", "true"), new Option("Off", "false"));
      const refreshToggle = () => {
        const enabled = get("_loras_enabled") !== false;
        toggle.value = String(enabled);
        group.classList.toggle("is-lora-disabled", !enabled);
      };
      toggle.addEventListener("change", () => {
        set("_loras_enabled", toggle.value === "true");
        refreshToggle();
      });
      loraBody.before(toggle);
      refreshToggle();
      for (const node of workflowLoras(workflow)) {
        const name = node.inputs.lora_name;
        const row = el("div", "ro-model-field");
        row.appendChild(el("label", null, { text: node._meta?.title || "LoRA", "data-i18n-user": "" }));
        const value = el("div", "ro-input ro-workflow-lora", { text: name, title: name, "data-i18n-user": "" });
        value.style.cssText = "overflow:hidden;text-overflow:ellipsis;white-space:nowrap;";
        row.appendChild(value); group.appendChild(row);
        ensureModels().then((models) => {
          const resolved = /[\\/]/.test(name) ? name : resolveDefaultModel(name, name, models.loras);
          value.textContent = resolved;
          value.title = resolved;
        });
      }
      const fixed = schema.fixed_loras || [];
      for (const spec of fixed) addSelect(group, {
        key: `lora_${spec.slot}`, label: spec.label, source: "loras",
      });
      const rows = el("div", "ro-model-group"); group.appendChild(rows);
      const max = Math.max(1, Math.min(3, Number(schema.max_loras) || 3));
      const first = fixed.length + 1;
      const inferred = [1, 2, 3].reduce((count, index) => get(`lora_${index}`) ? Math.max(count, index) : count, 1);
      if (!get("_lora_count")) set("_lora_count", inferred);
      const render = async () => {
        rows.innerHTML = "";
        const options = (await ensureModels()).loras || [];
        const count = Math.max(first, Math.min(max, Number(get("_lora_count")) || first));
        for (let index = first; index <= count; index++) {
          const row = el("div", "ro-lora-field");
          const select = el("select", "ro-select");
          const key = `lora_${index}`, current = get(key);
          const selected = current ? resolveDefaultModel(current, manifest.defaults?.[key], options) : current;
          if (selected !== current) set(key, selected);
          fillModelSelect(select, options, selected, true);
          select.title = `LoRA ${index}`;
          select.dataset.settingHelp = 'LoRA model';
          select.addEventListener("change", () => set(`lora_${index}`, select.value));
          const strength = el("input", "ro-input ro-lora-strength"); strength.type = "number"; strength.min = "-100"; strength.max = "100"; strength.step = "0.05";
          strength.value = Number(get(`lora_${index}_strength`) ?? 1);
          strength.title = `LoRA ${index} strength`;
          strength.dataset.settingHelp = 'LoRA strength';
          strength.addEventListener("change", () => set(`lora_${index}_strength`, Number(strength.value) || 0));
          const remove = el("div", "ro-lora-remove", { text: "×" }); remove.title = `Remove LoRA ${index}`;
          remove.addEventListener("click", () => {
            for (let slot = index; slot < count; slot++) {
              set(`lora_${slot}`, get(`lora_${slot + 1}`) || "");
              set(`lora_${slot}_strength`, Number(get(`lora_${slot + 1}_strength`) ?? 1));
            }
            set(`lora_${count}`, ""); set(`lora_${count}_strength`, 1); set("_lora_count", Math.max(first, count - 1)); render();
          });
          row.append(select, strength, remove); rows.appendChild(row);
        }
        if (count < max) {
          const add = el("div", "ro-btn ro-add-lora", { text: "+ Add LoRA" });
          add.addEventListener("click", () => { set("_lora_count", count + 1); render(); });
          rows.appendChild(add);
        }
      };
      render();
    }
  }
  return { buildModelsSection, resolveBaseModels, resolveWorkflowLoras };
}
