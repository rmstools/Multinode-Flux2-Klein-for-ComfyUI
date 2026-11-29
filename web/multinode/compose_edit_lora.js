export function applyComposeEditLora(prompt, mode, params) {
  if (mode !== 'compose') return;
  const edit = prompt['COMPOSE:bridge_lora_1'];
  if (!edit) throw new Error('Compose: rmsedit loader is missing. Reload the bundled workflow.');
  const normalize = name => String(name || '').replaceAll('\\', '/');
  const names = new Set([params.lora_1, params.lora_2].filter(Boolean).map(normalize));
  // The graph's painted-content boolean is the only gate, including Custom prompt.
  // Slots 1/2 are mutually exclusive edit/harmonize branches. Additional slots
  // must not apply either reserved model again or outside its branch.
  const bridgeId = edit.inputs.lora_name[0];
  const harmonize = Object.values(prompt).find(node =>
    node.class_type === 'RMSOptionalLoraLoaderModelOnly'
    && node.inputs?.lora_name?.[0] === bridgeId && node.inputs.lora_name[1] === 5);
  if (!harmonize) throw new Error('Compose: rmsharmonize loader is missing. Reload the bundled workflow.');
  for (const node of Object.values(prompt)) {
    if (node === edit || node === harmonize || !['RMSOptionalLoraLoaderModelOnly', 'LoraLoaderModelOnly'].includes(node.class_type)) continue;
    const input = node.inputs.lora_name;
    const slot = Array.isArray(input) && input[0] === bridgeId ? {3:1, 5:2, 7:3}[input[1]] : null;
    const other = slot ? params[`lora_${slot}`] : typeof input === 'string' ? input : '';
    if (other && names.has(normalize(other))) node.inputs.strength_model = 0;
  }
}
