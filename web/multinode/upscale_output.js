// Source provenance is an opaque server selection, never a client-supplied path.
export function upscaleSourceIdentity(file, saved, restoring = false) {
  if (restoring && saved?.image === file.name) {
    return {name: saved.name || file.name, selection: file.sourceSelection || null};
  }
  return {name: file.name, selection: file.sourceSelection || null};
}

// A browser upload has a filename, but no original filesystem location.
export function effectiveUpscaleOptions(options, sourceKnown) {
  return {source_folder: options?.source_folder === true && sourceKnown === true,
    keep_name: options?.keep_name === true};
}

export async function prepareUpscaleOutput(api, prompt, options, source) {
  options = effectiveUpscaleOptions(options, !!source?.selection);
  let settings = null;
  if (options.source_folder || options.keep_name) {
    if (!source) throw Error('Upload a source image first');
    const response = await api.fetchApi('/multinode/upscale-output-options', {
      method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({options, item: {filename: source.name, source_selection: source.selection}}),
    });
    if (response.status === 404) throw Error('Restart ComfyUI to enable upscale save settings');
    const data = await response.json();
    if (!response.ok) throw Error(data.error || 'Cannot prepare upscale save settings');
    settings = data.settings;
  }
  const outputs = Object.values(prompt).filter(node => node.class_type === 'RMSBridgeOutput');
  if (settings && !outputs.length) throw Error('Upscale save settings require RMSBridgeOutput in the workflow');
  for (const node of outputs) {
    node.inputs ||= {};
    node.inputs.save_options = settings ? JSON.stringify(settings) : '';
  }
}
