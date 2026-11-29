import { CUSTOM_ACTION_LIBRARY_KEY } from "./prompt_library.js";
// Portable user-authored libraries only. Workflows and image assets stay separate.
export const LIBRARY_KEYS = Object.freeze({cards:CUSTOM_ACTION_LIBRARY_KEY, themes:'rms_multinode_theme_templates_v1'});
export const BACKUP_LIMIT = 2 * 1024 * 1024;
const modes = new Set(['t2i','i2i','inpaint','outpaint','compose','paint','faceswap','controlnet','room_3d','upscale']);
const colors = new Set(['acc','neon','activeFill','bg','panel','txt']);
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const string = (value, max) => typeof value === 'string' && value.length <= max;
function invalid(){throw new Error('Invalid library backup');}

function validate(data) {
  if (!object(data) || !object(data.cards) || !Array.isArray(data.themes)) invalid();
  for (const [mode, cards] of Object.entries(data.cards)) {
    if (!modes.has(mode) || !Array.isArray(cards) || cards.length > 1000) invalid();
    const ids = new Set();
    for (const card of cards) {
      if (!object(card) || !string(card.id,256) || !card.id || ids.has(card.id) || !string(card.label,1024) || !string(card.text,100000)) invalid();
      ids.add(card.id);
      if (card.icon !== undefined && (!string(card.icon,80) || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(card.icon))) invalid();
      if (card.types !== undefined && (!Array.isArray(card.types) || card.types.some(t=>!['people','objects'].includes(t)))) invalid();
    }
  }
  if (data.themes.length > 1000) invalid();
  const ids = new Set();
  for (const theme of data.themes) {
    if (!object(theme) || !string(theme.id,256) || !theme.id || ids.has(theme.id) || !string(theme.label,1024) || !object(theme.palette) || !theme.palette.acc) invalid();
    ids.add(theme.id);
    for (const [key,value] of Object.entries(theme.palette)) if (!colors.has(key) || !/^#[0-9a-f]{6}$/i.test(value)) invalid();
  }
  return data;
}
function read(storage) {
  return validate({cards:JSON.parse(storage.getItem(LIBRARY_KEYS.cards) || '{}'), themes:JSON.parse(storage.getItem(LIBRARY_KEYS.themes) || '[]')});
}
export function exportLibraries(storage) {
  const data = JSON.stringify({format:'multinode-libraries', version:1, ...read(storage)}, null, 2);
  if (new TextEncoder().encode(data).length > BACKUP_LIMIT) throw new Error('Library backup is too large');
  return data;
}
export function importLibraries(text, storage) {
  if (typeof text !== 'string' || new TextEncoder().encode(text).length > BACKUP_LIMIT) invalid();
  const incoming = JSON.parse(text);
  if (incoming.format !== 'multinode-libraries' || incoming.version !== 1) invalid();
  validate(incoming);
  const merged = read(storage); // Corrupt local data is never silently overwritten.
  let added = 0;
  function merge(existing, entries) {
    const ids = new Set(existing.map(e=>e.id));
    for (const entry of entries) if (!ids.has(entry.id)) {existing.push(entry); ids.add(entry.id); added++;}
  }
  for (const [mode,cards] of Object.entries(incoming.cards)) {
    merged.cards[mode] ||= [];
    merge(merged.cards[mode], cards);
  }
  merge(merged.themes,incoming.themes);
  validate(merged);
  const old = Object.values(LIBRARY_KEYS).map(key=>[key,storage.getItem(key)]);
  try {
    storage.setItem(LIBRARY_KEYS.cards,JSON.stringify(merged.cards));
    storage.setItem(LIBRARY_KEYS.themes,JSON.stringify(merged.themes));
  } catch (error) {
    // Synchronous writes: restore both keys if quota/storage access fails midway.
    const errors = [error];
    for (const [key,value] of old) try {
      if(value === null) storage.removeItem(key); else storage.setItem(key,value);
    } catch (restoreError) { errors.push(restoreError); }
    throw new AggregateError(errors,'Could not import libraries');
  }
  return {added};
}

export function libraryBackupControls({storage, onImport} = {}) {
  const section = document.createElement('section'); section.className='ro-library-backup';
  const heading = document.createElement('div'); heading.className='ro-section-title'; heading.textContent='Cards backup';
  const note = document.createElement('p'); note.className='ro-note'; note.textContent='Back up your custom prompt cards. Save workflows and images separately.';
  const actions = document.createElement('div'); actions.className='ro-settings-actions';
  const status = document.createElement('p'); status.className='ro-note'; status.setAttribute('role','status');
  const file = document.createElement('input'); file.type='file'; file.accept='.json,application/json'; file.hidden=true;
  const exportButton = document.createElement('button'); exportButton.type='button'; exportButton.className='ro-btn'; exportButton.textContent='Export backup';
  const importButton = document.createElement('button'); importButton.type='button'; importButton.className='ro-btn'; importButton.textContent='Import backup';
  exportButton.addEventListener('click',()=>{
    try {
      const blob = new Blob([exportLibraries(storage ?? globalThis.localStorage)],{type:'application/json'});
      const url = URL.createObjectURL(blob), link = document.createElement('a');
      link.href=url;link.download='multinode-libraries.json';link.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
      status.textContent='Backup exported.';
    } catch(error) {status.textContent='Backup failed. Your libraries were not replaced.';console.warn('[Multinode] Library export:',error);}
  });
  importButton.addEventListener('click',()=>file.click());
  file.addEventListener('change',async()=>{
    const selected=file.files?.[0];if(!selected)return;
    importButton.disabled=true;
    try {
      if(selected.size>BACKUP_LIMIT)invalid();
      importLibraries(await selected.text(),storage ?? globalThis.localStorage);
      onImport?.();
      status.textContent='Backup imported. Existing entries were kept.';
    } catch(error) {status.textContent='Backup failed. Check the file and browser storage.';console.warn('[Multinode] Library import:',error);}
    finally{importButton.disabled=false;file.value='';}
  });
  actions.append(exportButton,importButton);section.append(heading,note,actions,file,status);return section;
}
