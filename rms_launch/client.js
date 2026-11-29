// Loaded from a single server URL by Multinode and Helper, including standalone installs.
const views = new Set();
let api, state = null, error = '', busy = false, flight = null, timer = null;
let resetReceipt = null;
const copy = {
  en: {launcher:'ComfyUI launcher',choose:'Choose a launcher',flag:'Low VRAM',flagHint:'Disable Dynamic VRAM after restarting ComfyUI. May help with memory-related stalls, but can be slower. Does not guarantee against out-of-memory errors. Node caching stays enabled by default.',shortcuts:'Desktop shortcuts',
    reset:'Reset flags',resetHint:'Reset launch arguments to RMS defaults: port 8188, Manager enabled, standard ComfyUI memory management. Removes attention, memory, cache and other custom flags. Keeps Python paths and CPU/Portable selection. Restart ComfyUI afterwards.',
    resetSaved:'Launch flags reset with Manager enabled. Restart ComfyUI, then open http://127.0.0.1:8188/.',
    resetDone:'Flags reset to RMS defaults: Portable/CPU and Manager, with standard ComfyUI memory management.',resetDefault:'Already using standard launch settings. No changes needed.',resetFile:'Checked file:',
    missing:'Not created',created:'Created',repair:'Needs repair',create:'Create',fix:'Repair',remove:'Remove',
    checking:'Checking…',restart:'Saved for the selected launcher. Restart ComfyUI to apply.',
    conflict:'Another cache mode is configured. Use Reset flags to return to defaults.',
    windows:'Launch settings and desktop shortcuts are available on Windows.',retry:'Check again',
    server:'Restart ComfyUI to enable the shared launch settings.',waiting:'Applying…',unsupported:'Update ComfyUI to use Low VRAM mode.'},
  ru: {launcher:'Запуск ComfyUI',choose:'Выберите файл запуска',flag:'Low VRAM',flagHint:'Отключить Dynamic VRAM после перезапуска ComfyUI. Может помочь при зависаниях из-за памяти, но работать медленнее. Не гарантирует защиту от нехватки памяти. Кэш нод по умолчанию остаётся включён.',shortcuts:'Ярлыки рабочего стола',
    reset:'Сбросить флаги',resetHint:'Вернуть параметры RMS: порт 8188, Manager включён, стандартное управление памятью ComfyUI. Удаляет настройки attention, памяти, кэша и остальные дополнительные флаги. Сохраняет пути Python и выбор CPU/Portable. Затем перезапустите ComfyUI.',
    resetSaved:'Флаги сброшены, Manager включён в параметрах запуска. Перезапустите ComfyUI и откройте http://127.0.0.1:8188/.',
    resetDone:'Флаги сброшены к настройкам RMS: Portable/CPU, Manager и стандартное управление памятью ComfyUI.',resetDefault:'Уже установлены стандартные параметры. Изменения не нужны.',resetFile:'Проверенный файл:',
    missing:'Не создан',created:'Создан',repair:'Нужно обновить',create:'Создать',fix:'Обновить',remove:'Удалить',
    checking:'Проверяем…',restart:'Сохранено для выбранного файла запуска. Перезапустите ComfyUI.',
    conflict:'Задан другой режим кэша. Кнопка «Сбросить флаги» вернёт стандартные настройки.',
    windows:'Настройки запуска и ярлыки доступны в Windows.',retry:'Проверить снова',
    server:'Перезапустите ComfyUI для общих настроек запуска.',waiting:'Применяем…',unsupported:'Обновите ComfyUI для режима Low VRAM.'},
};
const names = {comfyui:['ComfyUI','ComfyUI'],models:['Models','Models'],output:['Output','Output'],custom_nodes:['Custom nodes','Custom_nodes']};
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const visible = () => !document.hidden && [...views].some(v => v.host.isConnected && v.host.getClientRects().length);
const notify = () => views.forEach(v => v.render());

async function refresh() {
  if (!visible() || busy) return;
  if (flight) return flight;
  flight = (async () => {
    try {
      const response = await api.fetchApi('/rms/launch/v4/state');
      if (response.status === 404) throw new Error('server');
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
      if (data.apiVersion !== 1) throw new Error('server');
      state = data; error = '';
    } catch (e) { error = e.message; }
    finally { flight = null; notify(); }
  })();
  return flight;
}

async function change(data) {
  if (busy || error || !state?.supported) return;
  // Finish an older read before writing, so it cannot overwrite the new state.
  busy = true; resetReceipt = null; notify();
  await flight;
  let failure = '';
  try {
    const response = await api.fetchApi('/rms/launch/v4/change', {method:'POST',
      headers:{'Content-Type':'application/json','X-RMS-Launch-Action':'change'},body:JSON.stringify(data)});
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || `HTTP ${response.status}`);
    if (data.action === 'resetFlags' && result.result?.action === 'resetFlags') resetReceipt = result.result;
  } catch (e) { failure = e.message; }
  finally {
    busy = false;
    await refresh();
    if (failure) { error = failure; notify(); }
  }
  return !failure;
}

function poll() {
  clearTimeout(timer);
  if (!views.size) return;
  void refresh(); notify();
  timer = setTimeout(poll, 5000);
}
const onChange = () => { void refresh(); };

// Existing interfaces can subscribe without replacing their markup or controls.
export function connectLaunchSettings(host, options) {
  api = options.api;
  const view = {host, render:()=>options.onState(state,error,busy)};
  const first = !views.size; views.add(view); view.render();
  if (first) {
    api.addEventListener('rms-launch-changed',onChange);
    window.addEventListener('focus',onChange); document.addEventListener('visibilitychange',onChange); poll();
  } else void refresh();
  return {change, refresh() {view.render();void refresh();},dispose() {
    views.delete(view);
    if (!views.size) {
      clearTimeout(timer); api.removeEventListener('rms-launch-changed',onChange);
      window.removeEventListener('focus',onChange);document.removeEventListener('visibilitychange',onChange);
    }
  }};
}

export function mountLaunchSettings(host, options) {
  api = options.api;
  const cacheButton = options.cacheButton;
  const resetButton = options.resetButton;
  const resetFlags = () => { if (state?.resetFlags) void change({action:'resetFlags',launcher:state.launcher,version:state.resetFlags.version}); };
  resetButton?.addEventListener('click',resetFlags);
  const toggleCache = () => void change({action:'lowVram',launcher:state.launcher,enabled:!state.lowVram.enabled,version:state.lowVram.version});
  cacheButton.addEventListener('click',toggleCache);
  host.classList.add('rms-launch-tools');
  host.setAttribute('data-no-i18n','');
  const tree = host.getRootNode();
  const styleHost = tree.host ? tree : document.head;
  if (!styleHost.querySelector('link[data-rms-launch-style]')) {
    const link = document.createElement('link'); link.rel = 'stylesheet'; link.dataset.rmsLaunchStyle = '';
    link.href = api.apiURL('/rms/launch/v4/client.css?v=20261028-settings'); styleHost.append(link);
  }
  let previous = '';
  const view = {host, render() {
    const lang = options.language?.() === 'ru' ? 'ru' : 'en', t = copy[lang];
    const signature = JSON.stringify([state,error,busy,lang,resetReceipt]);
    if (signature === previous) return;
    previous = signature;
    const blocked = busy || !!error;
    const cache = state?.lowVram;
    if (resetButton) {
      resetButton.textContent = t.reset;
      resetButton.title = t.resetHint;
      // Already-default flags are a safe no-op, not an unavailable control.
      resetButton.disabled = blocked || !state?.supported || !state?.resetFlags;
    }
    cacheButton.firstElementChild.textContent = t.flag;
    cacheButton.setAttribute('aria-label',t.flag);
    cacheButton.title = cache?.supported === false ? t.unsupported : t.flagHint;
    cacheButton.setAttribute('aria-checked',String(!!cache?.enabled));
    cacheButton.disabled = blocked || !cache || (!cache.enabled && (cache.supported === false || cache.conflicts.length > 0));
    const optionsOpen = host.querySelector('.rms-launch-options')?.open;
    if (!state || !state.supported) {
      host.innerHTML = `<p class="rms-launch-note">${escape(error === 'server' ? t.server : error || (state ? t.windows : t.checking))}</p><button data-refresh>${t.retry}</button>`;
    } else {
      const receipt = resetReceipt?.launcher === state.launcher ? resetReceipt : null;
      host.innerHTML = `${receipt?`<p class="rms-launch-note rms-reset-result" role="status">${t[receipt.changed?'resetDone':'resetDefault']}<br>${t.resetFile} ${escape(receipt.path)}</p>`:''}<div class="rms-launch-shortcuts" role="group" aria-label="${t.shortcuts}">${state.shortcuts.map(item=>{
          const [name,icon]=names[item.kind];
          return `<div class="rms-launch-shortcut" data-kind="${item.kind}"><div class="rms-launch-shortcut-header"><img src="${escape(api.apiURL('/rms/launch/v4/'+icon+'.ico'))}" alt=""><b>${name}</b></div>
            <div class="rms-launch-shortcut-footer"><small>${t[item.status]}</small><div class="rms-launch-actions"><button data-create="${item.kind}" title="${item.status==='repair'?t.fix:t.create} ${name}" aria-label="${item.status==='repair'?t.fix:t.create} ${name}" ${item.status==='created'?'hidden':''} ${blocked||!item.canCreate||item.status==='created'?'disabled':''}>${item.status==='repair'?'↻':'+'}</button>
            ${item.count?`<button data-remove="${item.kind}" title="${t.remove} ${name}" aria-label="${t.remove} ${name}" ${blocked?'disabled':''}>×</button>`:''}</div></div></div>`;
        }).join('')}</div>
        <details class="rms-launch-options" ${optionsOpen||!state.launcher?'open':''}><summary>${t.launcher}<span>${escape(state.launcher||t.choose)}</span></summary><select aria-label="${t.launcher}" ${blocked ? 'disabled' : ''}>
        <option value="">${t.choose}</option>${state.launchers.map(p=>`<option value="${escape(p.id)}" ${p.id===state.launcher?'selected':''}>${escape(p.label)}</option>`).join('')}</select></details>
        ${state.resetFlags?.restartRequired?`<p class="rms-launch-note" role="status">${t.resetSaved}</p>`:cache?.restartRequired?`<p class="rms-launch-note" role="status">${t.restart}</p>`:''}
        ${cache?.conflicts.length?`<p class="rms-launch-note">${t.conflict}</p>`:''}
        ${state.cacheError?`<p class="rms-launch-note">${escape(state.cacheError)}</p>`:''}
        ${state.launcher&&!cache&&!state.cacheError?`<p class="rms-launch-note">${t.server}</p>`:''}
        <p class="rms-launch-note rms-launch-status" role="status">${escape(error === 'server' ? t.server : error || (busy?t.waiting:''))}</p>${error?`<button class="rms-launch-refresh" data-refresh ${busy?'disabled':''}>${t.retry}</button>`:''}`;
    }
    if (options.launcherFirst) {
      const picker = host.querySelector('.rms-launch-options');
      if (picker) host.prepend(picker);
    }
    host.querySelector('[data-refresh]')?.addEventListener('click',()=>void refresh());
    host.querySelector('select')?.addEventListener('change',event=>void change({action:'select',launcher:event.target.value,previous:state.launcher}));
    for (const action of ['create','remove']) host.querySelectorAll(`[data-${action}]`).forEach(button=>button.addEventListener('click',()=>{
      const kind=button.dataset[action], item=state.shortcuts.find(s=>s.kind===kind);
      void change({action,kind,launcher:state.launcher,version:item.version});
    }));
  }};
  const controller = connectLaunchSettings(host, {...options,onState:()=>view.render()});
  return {refresh:controller.refresh,dispose(){resetButton?.removeEventListener('click',resetFlags);cacheButton.removeEventListener('click',toggleCache);controller.dispose();}};
}
