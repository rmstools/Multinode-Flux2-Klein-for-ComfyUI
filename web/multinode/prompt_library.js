// User card persistence; independent of the node DOM and workflow runtime.
export const CUSTOM_ACTION_LIBRARY_KEY = "rms_multinode_custom_actions_v1";
const I2I_CARD_TYPES = ["people", "objects"];

// Retain legacy category metadata on import/export; the UI no longer filters it.
export function normalizeCardTypes(types) {
  if (!Array.isArray(types)) return null;
  const valid = [...new Set(types.filter((type) => I2I_CARD_TYPES.includes(type)))];
  return valid.length ? valid : null;
}

export function normalizeCustomActions(actions) {
  const seen = new Set();
  return (Array.isArray(actions) ? actions : []).flatMap((action) => {
    if (!action || typeof action.id !== "string" || !action.id || seen.has(action.id)) return [];
    seen.add(action.id);
    const types = normalizeCardTypes(action.types);
    return [{
      id: action.id,
      label: typeof action.label === "string" ? action.label : "",
      text: typeof action.text === "string" ? action.text : "",
      ...(typeof action.icon === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(action.icon) ? { icon: action.icon } : {}),
      // Preserve old metadata without hiding cards from the unified library.
      ...(types ? { types } : {}),
    }];
  });
}

export function createPromptLibrary({ storage = () => globalThis.localStorage, warn = (...args) => console.warn(...args) } = {}) {
  function readCustomActionLibrary(strict = false) {
    try {
      const raw = storage().getItem(CUSTOM_ACTION_LIBRARY_KEY);
      const library = raw ? JSON.parse(raw) : {};
      if (!library || typeof library !== "object" || Array.isArray(library)) throw new Error("Invalid card library");
      return library;
    } catch (error) {
      warn("[RMS Multinode] custom action library is unavailable:", error);
      return strict ? null : {};
    }
  }

  function writeCustomActionLibrary(library) {
    try {
      storage().setItem(CUSTOM_ACTION_LIBRARY_KEY, JSON.stringify(library));
      return true;
    } catch (error) {
      warn("[RMS Multinode] could not save custom action library:", error);
      return false;
    }
  }

  function customActionsForMode(mode) {
    return normalizeCustomActions(readCustomActionLibrary()[mode]);
  }

  function mergeCustomActionsIntoLibrary(mode, actions) {
    const library = readCustomActionLibrary(true);
    if (!library) return { actions: normalizeCustomActions(actions), persisted: false };
    const savedActions = normalizeCustomActions(library[mode]);
    const knownIds = new Set(savedActions.map((action) => action.id));
    normalizeCustomActions(actions).forEach((action) => {
      if (knownIds.has(action.id)) return;
      knownIds.add(action.id);
      savedActions.push(action);
    });
    library[mode] = savedActions;
    return { actions: savedActions, persisted: writeCustomActionLibrary(library) };
  }

  function saveCustomAction(mode, action) {
    if (!mode) return false;
    const nextAction = normalizeCustomActions([action])[0];
    if (!nextAction) return false;
    const library = readCustomActionLibrary(true);
    if (!library) return false;
    const actions = normalizeCustomActions(library[mode]);
    const index = actions.findIndex((item) => item.id === nextAction.id);
    if (index === -1) actions.push(nextAction);
    else actions[index] = nextAction;
    library[mode] = actions;
    return writeCustomActionLibrary(library);
  }

  function removeCustomAction(mode, actionId) {
    if (!mode || !actionId) return false;
    const library = readCustomActionLibrary(true);
    if (!library) return false;
    library[mode] = normalizeCustomActions(library[mode]).filter((action) => action.id !== actionId);
    return writeCustomActionLibrary(library);
  }

  return { customActionsForMode, mergeCustomActionsIntoLibrary, saveCustomAction, removeCustomAction };
}
