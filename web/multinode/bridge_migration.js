// Named UI state survives the smaller Bridge Input contract.
export function migrateModeParams(params, mode, defaults = {}) {
  if (mode === 'compose' && (Number(params._composeLoraVersion) || 0) < 1) {
    const edit = params.compose_edit_lora || defaults.lora_1 || 'flux2_klein_rmsedit.safetensors';
    const normalized = name => String(name || '').replaceAll('\\', '/');
    const additional = [1, 2, 3].filter(slot => params[`lora_${slot}`]
      && normalized(params[`lora_${slot}`]) !== normalized(edit)).map(slot => ({
      name: params[`lora_${slot}`], strength: params[`lora_${slot}_strength`] ?? 1,
    })).concat(params._additionalWorkflowLoras || []);
    params.lora_1 = edit;
    params.lora_1_strength = 1;
    for (const slot of [2, 3]) {
      params[`lora_${slot}`] = additional[slot - 2]?.name || '';
      params[`lora_${slot}_strength`] = additional[slot - 2]?.strength ?? 1;
    }
    if (additional.length > 2) params._additionalWorkflowLoras = additional.slice(2);
    else delete params._additionalWorkflowLoras;
    params._lora_count = additional.length > 1 ? 3 : 2;
    delete params.compose_edit_lora;
    params._composeLoraVersion = 1;
  }
  if (mode === 'compose' && params._composeLoraVersion < 2) {
    const harmonize = defaults.lora_2 || 'flux2_klein_rmsharmonize.safetensors';
    const normalized = name => String(name || '').replaceAll('\\', '/');
    const reserved = new Set([params.lora_1, harmonize].filter(Boolean).map(normalized));
    const additional = [2, 3].map(slot => ({
      name: params[`lora_${slot}`], strength: params[`lora_${slot}_strength`] ?? 1,
    })).concat(params._additionalWorkflowLoras || []).filter(lora =>
      lora.name && !reserved.has(normalized(lora.name)));
    params.lora_2 = harmonize;
    params.lora_2_strength = 1;
    params.lora_3 = additional[0]?.name || '';
    params.lora_3_strength = additional[0]?.strength ?? 1;
    if (additional.length > 1) params._additionalWorkflowLoras = additional.slice(1);
    else delete params._additionalWorkflowLoras;
    params._lora_count = 3;
    params._composeLoraVersion = 2;
  }
  if (params._bridgeVersion === 2) return params;
  const aliases = {
    crop_processing_resolution: 'resize_to', kontext_area: 'context_area',
    kontex: 'context_area', detector_blur: 'mask_blend',
    downscale: 'input_downscale', final_res: 'final_resolution',
    detailed_face_detector: 'face_detail_detector',
  };
  for (const [old, current] of Object.entries(aliases)) {
    if (params[current] === undefined && params[old] !== undefined) params[current] = params[old];
    delete params[old];
  }
  if (mode === 'controlnet') {
    const userLoras = [1, 2, 3].filter(i => params[`lora_${i}`]).map(i => ({
      name: params[`lora_${i}`], strength: params[`lora_${i}_strength`] ?? 1,
    }));
    if (params.control_ref_lora || defaults.lora_1) params.lora_1 = params.control_ref_lora || defaults.lora_1;
    else delete params.lora_1;
    if (params.control_pose_lora || defaults.lora_2) params.lora_2 = params.control_pose_lora || defaults.lora_2;
    else delete params.lora_2;
    params.lora_1_strength = params.lora_2_strength = 1;
    params.lora_3 = userLoras[0]?.name || '';
    params.lora_3_strength = userLoras[0]?.strength ?? 1;
    // Preserve existing multi-LoRA configurations; the editor exposes only slot 3.
    if (userLoras.length > 1) params._additionalWorkflowLoras = userLoras.slice(1);
    delete params.control_ref_lora;
    delete params.control_pose_lora;
    params._lora_count = 3;
  }
  for (const key of ['megapixels', 'mask_invert', 'mask_expand', 'expand_mask',
    'detector_expand', 'total_pixels', 'negative', 'batch_size', 'sampler_name',
    'scheduler', 'shift', 'upscale_model']) delete params[key];
  params._bridgeVersion = 2;
  return params;
}

// Retain additional LoRAs from configurations predating reserved mode slots.
export function restoreAdditionalLoras(prompt, params, bridgeId) {
  const extras = params._additionalWorkflowLoras;
  if (!Array.isArray(extras) || !extras.length) return;
  const optional = Object.entries(prompt).find(([, n]) =>
    n.class_type === 'RMSOptionalLoraLoaderModelOnly'
    && n.inputs?.lora_name?.[0] === bridgeId
    && n.inputs.lora_name[1] === BRIDGE_OUTPUTS.findIndex(([name]) => name === 'lora_3'));
  if (!optional) throw new Error('Cannot restore saved additional LoRAs: optional LoRA stage is missing.');
  const [source] = optional;
  let previous = source;
  const consumers = Object.values(prompt).flatMap(n => Object.entries(n.inputs || {}).filter(([, v]) =>
    Array.isArray(v) && v[0] === source && v[1] === 0).map(([key]) => [n, key]));
  extras.forEach((lora, index) => {
    let id = `multinode_saved_lora_${index + 1}`;
    while (prompt[id]) id += '_';
    prompt[id] = { class_type: 'RMSOptionalLoraLoaderModelOnly', inputs: {
      model: [previous, 0], lora_name: lora.name, strength_model: lora.strength,
    }, _meta: { title: 'Saved additional LoRA' } };
    previous = id;
  });
  for (const [node, key] of consumers) node.inputs[key] = [previous, 0];
}

function migrateBridgeDimensionsUi(graph, bridge, payload) {
  const dimensions = graph.links.filter(link => String(link[1]) === String(bridge.id)
    && ['width', 'height'].includes(bridge.outputs[link[2]]?.name));
  if (!dimensions.length) return;
  let id = `${bridge.id}:image_size`;
  while (graph.nodes.some(node => String(node.id) === id)) id += '_';
  const linkId = Math.max(Number(graph.last_link_id) || 0, ...graph.links.map(link => Number(link[0]) || 0)) + 1;
  const node = {id, type:'GetImageSize', pos:[(bridge.pos?.[0] || 0) + 300, (bridge.pos?.[1] || 0) + 300],
    size:[210,86], flags:{}, order:graph.nodes.length, mode:0,
    inputs:[{name:'image',type:'IMAGE',link:linkId}],
    outputs:['width','height','batch_size'].map(name=>({name,type:'INT',links:[]})),
    properties:{'Node name for S&R':'GetImageSize'}, widgets_values:[]};
  for (const link of dimensions) {
    const slot = bridge.outputs[link[2]].name === 'width' ? 0 : 1;
    if (graph.nodes.some(n => String(n.id) === String(link[3]) && n.type === 'EmptyFlux2LatentImage')) payload.mode = 't2i';
    link[1] = id; link[2] = slot;
    node.outputs[slot].links.push(link[0]);
  }
  const imageSlot = bridge.outputs.findIndex(o => ['image','original_image'].includes(o.name));
  graph.links.push([linkId,bridge.id,imageSlot,id,0,'IMAGE']);
  graph.last_link_id = linkId;
  graph.nodes.push(node);
}

function migrateBridgeMaskCheckUi(graph, bridge) {
  const consumers = graph.links.filter(link => String(link[1]) === String(bridge.id)
    && ['has_manual_mask', 'manual_mask'].includes(bridge.outputs[link[2]]?.name));
  if (!consumers.length) return;
  let id = `${bridge.id}:mask_check`;
  while (graph.nodes.some(node => String(node.id) === id)) id += '_';
  const linkId = Math.max(Number(graph.last_link_id) || 0, ...graph.links.map(link => Number(link[0]) || 0)) + 1;
  const node = {id, type:'RMSMaskHasContent', pos:[(bridge.pos?.[0] || 0) + 300, (bridge.pos?.[1] || 0) + 200],
    size:[210,66], flags:{}, order:graph.nodes.length, mode:0,
    inputs:[{name:'mask',type:'MASK',link:linkId}],
    outputs:[{name:'has_content',type:'BOOLEAN',links:consumers.map(link=>link[0])}],
    properties:{'Node name for S&R':'RMSMaskHasContent'}, widgets_values:[]};
  for (const link of consumers) { link[1] = id; link[2] = 0; }
  graph.links.push([linkId,bridge.id,bridge.outputs.findIndex(output=>output.name==='mask'),id,0,'MASK']);
  graph.last_link_id = linkId;
  graph.nodes.push(node);
}

export function labelBridgeOutputs(node) {
  const labels = {
    text: 'prompt',
    has_reference: 'Use reference? (i2i/inpaint)',
    compositor_has_brush: 'Use painted mode? (compose)',
    use_depth_control: 'Use depth mode? (controlnet)',
  };
  for (const output of node.outputs || []) {
    if (labels[output.name]) output.label = labels[output.name];
  }
}

function removeRetiredCleanVram(graph) {
  const retired = graph.nodes.filter(node => node.type === 'RMSMultinodeCleanVRAM');
  if (!retired.length) return;
  for (const node of retired) {
    const input = graph.links.find(link => link[0] === node.inputs?.[0]?.link);
    const discarded = new Set(graph.links.filter(link => String(link[3]) === String(node.id)).map(link => link[0]));
    for (const link of graph.links) {
      if (String(link[1]) !== String(node.id)) continue;
      if (input) {
        link[1] = input[1];
        link[2] = input[2];
      } else {
        discarded.add(link[0]);
      }
    }
    graph.links = graph.links.filter(link => !discarded.has(link[0]));
    graph.nodes = graph.nodes.filter(candidate => candidate !== node);
  }
  const nodes = new Map(graph.nodes.map(node => [String(node.id), node]));
  for (const node of graph.nodes) {
    for (const input of node.inputs || []) input.link = null;
    for (const output of node.outputs || []) if (output.links) output.links = [];
  }
  for (const link of graph.links) {
    const output = nodes.get(String(link[1])).outputs[link[2]];
    (output.links ||= []).push(link[0]);
    nodes.get(String(link[3])).inputs[link[4]].link = link[0];
  }
}

export function migrateBridgeUi(graph) {
  if (!Array.isArray(graph?.nodes) || !Array.isArray(graph.links)) return graph;
  removeRetiredCleanVram(graph);
  if (graph.nodes.some(n => n.type === 'RMSBridgeInput')) {
    const internalTypes = {
      RMSInpaintCrop: 'RMSMultinodeInpaintCrop',
      RMSInpaintCropV2: 'RMSMultinodeComposeCrop',
      RMSInpaintStitch: 'RMSMultinodeInpaintStitch',
    };
    for (const node of graph.nodes) {
      if (!internalTypes[node.type]) continue;
      node.type = internalTypes[node.type];
      node.properties = { ...node.properties, 'Node name for S&R': node.type };
    }
  }
  const nodes = new Map(graph.nodes.map(n => [String(n.id), n]));
  for (const bridge of graph.nodes.filter(n => n.type === 'RMSBridgeInput')) {
    migrateBridgeMaskCheckUi(graph, bridge);
    // Retired detector sockets become editable constants in custom old graphs.
    // Bundled FaceSwap consumes the prepared mask directly instead.
    const legacyPayload = JSON.parse(bridge.widgets_values?.[0] || '{}');
    const removed = new Set();
    for (const link of graph.links) {
      if (String(link[1]) !== String(bridge.id)) continue;
      const name = bridge.outputs?.[link[2]]?.name;
      if (!['face_detector', 'face_detail_detector', 'external_model_1', 'external_model_2'].includes(name)) continue;
      const target = nodes.get(String(link[3]));
      const input = target?.inputs?.[link[4]];
      if (!input) throw new Error('Cannot migrate detector: target input is missing.');
      target.properties ||= {};
      (target.properties.rms_migrated_widgets ||= {})[input.name] = legacyPayload[name] || '';
      input.link = null;
      if (input.widget) input._rmsRemove = true;
      removed.add(link[0]);
    }
    graph.links = graph.links.filter(link => !removed.has(link[0]));
    for (const target of graph.nodes) {
      const old = target.inputs || [], kept = old.filter(input => !input._rmsRemove);
      if (old.length === kept.length) continue;
      for (const link of graph.links) if (String(link[3]) === String(target.id)) link[4] = kept.indexOf(old[link[4]]);
      target.inputs = kept;
    }
    if (!bridge.outputs?.some(o => o.name === 'external_model_1')) {
      if (bridge.outputs?.some((output, index) => output.name !== BRIDGE_OUTPUTS[index]?.[0])) {
        const previous = bridge.outputs;
        const payload = JSON.parse(bridge.widgets_values?.[0] || '{}');
        migrateBridgeDimensionsUi(graph, bridge, payload);
        let controlImageUsed = false, downscaleUsed = false;
        for (const link of graph.links) {
          if (String(link[1]) === String(bridge.id)) {
            const name = previous[link[2]].name;
            controlImageUsed ||= name === 'control_image';
            downscaleUsed ||= name === 'input_downscale';
            link[2] = BRIDGE_OUTPUTS.findIndex(([key]) => key === (OUTPUT_ALIASES[name] || name));
          }
        }
        bridge.outputs = BRIDGE_OUTPUTS.map(([name, type]) => ({name, type, links: []}));
        for (const link of graph.links) if (String(link[1]) === String(bridge.id)) bridge.outputs[link[2]].links.push(link[0]);
        payload._bridge_version = 9;
        delete payload.face_detector;
        delete payload.face_detail_detector;
        payload.mode ||= controlImageUsed ? 'controlnet' : downscaleUsed ? 'upscale' : '';
        if (previous.some(o => o.name === 'input_downscale') && (payload.mode === 'upscale' || downscaleUsed)) payload.resize_to = Number(payload.input_downscale ?? 512);
        delete payload.input_downscale;
        bridge.widgets_values = [JSON.stringify(payload)];
        bridge.properties ||= {};
        bridge.properties.rms_bridge_version = 9;
        if (bridge.size) bridge.size[1] = 26 + BRIDGE_OUTPUTS.length * 20;
      }
      continue;
    }
    const oldOutputs = bridge.outputs;
    const payload = JSON.parse(bridge.widgets_values?.[0] || '{}');
    migrateBridgeDimensionsUi(graph, bridge, payload);
    for (const node of graph.nodes) nodes.set(String(node.id), node);
    const control = graph.links.some(l => String(l[1]) === String(bridge.id)
      && ['external_model_5', 'external_model_6'].includes(oldOutputs[l[2]]?.name));
    const controlImageUsed = graph.links.some(l => String(l[1]) === String(bridge.id)
      && oldOutputs[l[2]]?.name === 'control_image');
    const downscaleUsed = graph.links.some(l => String(l[1]) === String(bridge.id)
      && oldOutputs[l[2]]?.name === 'downscale');
    const constants = { mask_invert: false, mask_expand: payload.mask_expand ?? 0,
      detector_expand: payload.detector_expand ?? 0, batch_size: 1, shift: payload.shift ?? 3 };
    const retained = [];
    for (const link of graph.links) {
      if (String(link[1]) !== String(bridge.id)) { retained.push(link); continue; }
      const name = oldOutputs[link[2]]?.name;
      const target = nodes.get(String(link[3]));
      const input = target?.inputs?.[link[4]];
      let value = constants[name];
      if (control && /^lora_[123](_strength)?$/.test(name)) value = payload[name] ?? (name.endsWith('_strength') ? 1 : '');
      if (value !== undefined) {
        if (!input) throw new Error('Cannot migrate Bridge Input: target input is missing.');
        if (control && input.name === 'lora_name' && target.type === 'RMSOptionalLoraLoaderModelOnly') {
          // A wildcard socket has no local widget. Use the standard editable
          // loader for frozen legacy adapters; empty stages remain bypassed.
          target.type = 'LoraLoaderModelOnly';
          target.properties ||= {};
          target.properties['Node name for S&R'] = target.type;
          target.widgets_values = [value, payload[name + '_strength'] ?? 1];
          if (!value) target.mode = 4;
          input._rmsRemove = true;
        }
        const field = input.name === 'mask_expand_pixels' ? 'mask_expand' : input.name;
        target.properties ||= {};
        (target.properties.rms_migrated_widgets ||= {})[field] = value;
        input.link = null;
        if (input.widget) input._rmsRemove = true;
        continue;
      }
      const alias = control && name === 'external_model_5' ? 'lora_1'
        : control && name === 'external_model_6' ? 'lora_2' : OUTPUT_ALIASES[name] || name;
      const slot = BRIDGE_OUTPUTS.findIndex(([key]) => key === alias);
      if (slot < 0) throw new Error(`Cannot migrate connected Bridge output: ${name}`);
      link[2] = slot;
      retained.push(link);
    }
    graph.links = retained;
    for (const node of graph.nodes) {
      const old = node.inputs || [], kept = old.filter(i => !i._rmsRemove);
      for (const link of graph.links) if (String(link[3]) === String(node.id)) link[4] = kept.indexOf(old[link[4]]);
      node.inputs = kept;
    }
    const updated = {};
    for (const [key, value] of Object.entries(payload)) {
      if (['kontex', 'detector_blur', 'downscale', 'input_downscale'].includes(key)) continue;
      const alias = OUTPUT_ALIASES[key] || key;
      if (!(key in constants) && !key.startsWith('external_model_')) updated[alias] = value;
    }
    if (payload.kontex !== undefined && payload.detector_blur !== undefined && !control) {
      // Only Face Swap consumes these legacy fields; other modes also stored defaults.
      const face = graph.nodes.some(n => n.type === 'RMSHumanPartsClear');
      if (face) { updated.context_area = payload.kontex; updated.mask_blend = payload.detector_blur; }
    }
    if (control) {
      updated.lora_1 = payload.external_model_5 || '';
      updated.lora_2 = payload.external_model_6 || '';
      updated.lora_1_strength = updated.lora_2_strength = 1;
      updated.lora_3 = '';
    }
    updated._bridge_version = 9;
    delete updated.face_detector;
    delete updated.face_detail_detector;
    updated.mode ||= control || controlImageUsed ? 'controlnet' : downscaleUsed ? 'upscale' : '';
    if (updated.mode === 'upscale' || downscaleUsed) updated.resize_to = Number(payload.downscale ?? 512);
    bridge.widgets_values = [JSON.stringify(updated)];
    bridge.outputs = BRIDGE_OUTPUTS.map(([name, type]) => ({ name, type, links: [] }));
    for (const link of graph.links) if (String(link[1]) === String(bridge.id)) bridge.outputs[link[2]].links.push(link[0]);
    bridge.properties ||= {};
    bridge.properties.rms_bridge_version = 9;
    bridge.size[1] = 26 + BRIDGE_OUTPUTS.length * 20;
  }
  for (const bridge of graph.nodes.filter(n => n.type === 'RMSBridgeInput')) labelBridgeOutputs(bridge);
  return graph;
}

export const BRIDGE_OUTPUTS = [
  ["diffusion_model", "*"],
  ["clip", "*"],
  ["vae", "*"],
  ["lora_1", "*"],
  ["lora_1_strength", "FLOAT"],
  ["lora_2", "*"],
  ["lora_2_strength", "FLOAT"],
  ["lora_3", "*"],
  ["lora_3_strength", "FLOAT"],
  ["image", "IMAGE"],
  ["mask", "MASK"],
  ["mask_blend", "INT"],
  ["reference_image", "IMAGE"],
  ["has_reference", "BOOLEAN"],
  ["compositor_has_brush", "BOOLEAN"],
  ["use_depth_control", "BOOLEAN"],
  ["text", "STRING"],
  ["seed", "INT"],
  ["steps", "INT"],
  ["save_metadata", "BOOLEAN"],
  ["context_area", "FLOAT"],
  ["resize_to", "INT"],
  ["final_resolution", "INT"],
];

const OUTPUT_ALIASES = {
  "external_model_1": "face_detector",
  "external_model_2": "face_detail_detector",
  "crop_processing_resolution": "resize_to",
  "kontex": "context_area",
  "detector_blur": "mask_blend",
  "downscale": "resize_to",
  "input_downscale": "resize_to",
  "final_res": "final_resolution",
  "manual_mask": "has_manual_mask",
  "control_depth_mode": "use_depth_control",
  "compositor_original_image": "image",
  "original_image": "image",
  "control_image": "image",
  "source_mask": "mask"
};
