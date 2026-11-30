import { getLanguage, onLanguageChange } from './localization.js';
import { studioIcon } from './studio_icons.js';

const clients = new WeakMap();
const terminal = new Set(['complete', 'restored', 'rolled_back', 'error']);
const comfyTerminal = new Set(['restarted', 'failed', 'attention', 'interrupted']);
const ru = () => getLanguage().language === 'ru';
const say = (en, russian) => ru() ? russian : en;

function sharedClient(api, target) {
  if (!clients.has(api)) clients.set(api, new Map());
  const pool = clients.get(api);
  if (pool.has(target)) return pool.get(target);
  const comfy = target === 'comfy';
  const done = comfy ? comfyTerminal : terminal;
  const listeners = new Set();
  let state = null, error = '', timer = 0, flight = null, progress = null, disposed = false, acting = false;
  const notify = () => listeners.forEach(fn => fn(state, error));
  const request = async (path, body) => {
    const response = await api.fetchApi((comfy ? '/rms/comfy-update/' : '/multinode/update/') + path, {
      method: body ? 'POST' : 'GET', cache:'no-store', signal:AbortSignal.timeout(body ? 30000 : 5000),
      headers:{'X-RMS-Update':'local', ...(body ? {'Content-Type':'application/json'} : {})},
      ...(body ? {body:JSON.stringify(body)} : {}),
    });
    if (!response.ok) {
      let data; try { data = await response.json(); } catch {}
      throw Error(data?.error || (response.status === 404
        ? say('Restart ComfyUI to enable updates.', 'Перезапустите ComfyUI для включения обновлений.')
        : say('Update request failed (HTTP ', 'Ошибка запроса обновлений (HTTP ') + response.status + say('). See the ComfyUI console for details.', '). Подробности в консоли ComfyUI.')));
    }
    const data = await response.json();
    return comfy ? {...data, checking:data.busy && data.operation?.action === 'check',
      canRestore:!!data.backup && !data.recoveryRequired, error:data.release?.error || '',
      release:data.release ? {...data.release, version:data.release.latest, available:!!data.release.available && !data.release.error} : null} : data;
  };
  const refresh = async () => {
    if (acting) return;
    if (flight) return flight;
    clearTimeout(timer);
    flight = (async () => {
      try {
        state = await request('state'); error = '';
        if (state.progressUrl && state.busy) progress = state.progressUrl;
      } catch (failure) { error = failure.message; }
      if (progress) {
        try {
          const url = new URL(progress);
          if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1') throw Error('Invalid progress endpoint');
          const response = await fetch(url, {cache:'no-store', signal:AbortSignal.timeout(4000)});
          if (!response.ok) throw Error('Progress unavailable');
          const data = await response.json();
          state = {...state, operation:data.operation, log:data.log || '', busy:!done.has(data.operation.phase)};
          error = '';
          if (done.has(data.operation.phase)) {
            progress = null;
            if (comfy ? data.operation.phase === 'restarted' : data.operation.phase !== 'error') api.dispatchEvent(new CustomEvent('rms-recovery-complete'));
          }
        } catch (_) { /* Retain progress during a short reconnect; never invent success. */ }
      }
      flight = null; notify();
      if (!disposed && !acting) timer = setTimeout(refresh, state?.busy || progress ? 1000 : 30000);
    })();
    return flight;
  };
  const client = {
    refresh,
    subscribe(listener) {
      disposed = false; listeners.add(listener); listener(state, error);
      if (listeners.size === 1) { clearTimeout(timer); void refresh(); }
      return () => { listeners.delete(listener); if (!listeners.size) { disposed = true; clearTimeout(timer); } };
    },
    async action(body) {
      if (acting) return;
      acting = true;
      clearTimeout(timer);
      // Finish an older state request before publishing the operation's busy state.
      // Otherwise its late response could briefly re-enable another node's button.
      if (flight) await flight;
      state = {...state, busy:!['check','preferences','open-folder','open-logs','open-manual-update'].includes(body.action), checking:body.action === 'check'};
      if (body.action === 'check' && !state.recoveryRequired) {
        state = {...state, operation:{}, error:'', log:'',
          release:state.release ? {...state.release, error:'', checkIssue:''} : null};
      }
      error = ''; notify();
      try {
        state = await request('action', body);
        progress = state.progressUrl || null;
      } catch (failure) {
        error = failure.message;
        state = {...state, busy:false, checking:false};
      }
      acting = false;
      notify(); clearTimeout(timer); if (!disposed) timer = setTimeout(refresh, 1000);
    },
  };
  pool.set(target, client);
  return client;
}

export function mountUpdateControl({root, button, api, saveWorkflow}) {
  const updateClients = {multinode:sharedClient(api,'multinode'), comfy:sharedClient(api,'comfy')};
  const states = {multinode:{}, comfy:{}};
  let selected = 'multinode';
  let current = null, failure = '', panel = null, saving = false, restorePending = false, observedOperation = false;
  const make = (tag, cls, text) => { const e=document.createElement(tag); e.className=cls; if(text)e.textContent=text; return e; };
  const close = () => { panel?.remove(); panel=null; restorePending=false; button.setAttribute('aria-expanded','false'); button.focus({preventScroll:true}); };
  const render = () => {
    const comfy = selected === 'comfy';
    const client = updateClients[selected];
    const otherBusy = !!states[comfy ? 'multinode' : 'comfy'].value?.busy;
    const available = !!current?.release?.available;
    const anyAvailable = Object.values(states).some(s=>s.value?.release?.available);
    button.classList.toggle('has-update', anyAvailable);
    button.classList.toggle('is-updating', !!current?.busy || otherBusy);
    button.title = anyAvailable ? say('Updates available','Доступны обновления') : say('Updates','Обновления');
    button.setAttribute('aria-label', button.title);
    if (!panel) return;
    const content=panel.querySelector('.ro-update-content');
    const focusedAction=content.contains(document.activeElement) ? document.activeElement?.dataset.updateAction : null;
    content.replaceChildren();
    panel.querySelectorAll('[data-update-tab]').forEach(tab=>{tab.setAttribute('aria-selected',String(tab.dataset.updateTab===selected));tab.disabled=saving;});
    content.append(make('h3','ro-ov-title',comfy ? say('ComfyUI updates','Обновления ComfyUI') : say('Multinode updates','Обновления Multinode')));
    content.append(make('p','ro-update-version',current?.current
      ? say('Installed: ','Установлено: ')+current.current
      : current ? say('Installed version unavailable.','Не удалось определить установленную версию.')
      : failure ? say('Update status unavailable.','Не удалось загрузить статус обновлений.')
      : say('Loading update status…','Загрузка статуса обновлений…')));
    if (restorePending && (!current?.canRestore || current?.busy || otherBusy)) restorePending=false;
    if (restorePending) {
      const restoreVersion=comfy ? current.backup?.version : null;
      content.append(make('h4','',restoreVersion
        ? say('Restore ComfyUI ','Вернуть ComfyUI ')+restoreVersion+'?'
        : say('Restore previous version?','Вернуть предыдущую версию?')));
      content.append(make('p','ro-update-hint',comfy ? say(
        'Restore the previous ComfyUI version and its changed dependencies. The active workflow will be backed up. Models, custom nodes and user projects stay in place. ComfyUI will restart.',
        'Вернуть предыдущую версию ComfyUI и изменённые библиотеки. Активный workflow будет сохранён в резервный файл. Модели, кастомные ноды и проекты останутся на месте. ComfyUI перезапустится.') : say(
        'Save and close editors first. Your active workflow will be backed up, then ComfyUI will restart to restore the previous version. Models and user projects are preserved.',
        'Сначала сохраните и закройте редакторы. Активный workflow будет сохранён в резервный файл, затем ComfyUI перезапустится для возврата предыдущей версии. Модели и пользовательские проекты сохраняются.')));
      const actions=make('div','ro-update-actions');content.append(actions);
      const confirm=make('button','ro-btn',say('Restore and restart','Восстановить и перезапустить'));
      confirm.type='button';confirm.dataset.updateAction='restore-confirm';confirm.onclick=()=>run('restore');
      const cancel=make('button','ro-btn',say('Cancel','Отмена'));
      cancel.type='button';cancel.dataset.updateAction='restore-cancel';cancel.onclick=()=>{restorePending=false;render();};
      actions.append(confirm,cancel);
      (actions.querySelector('[data-update-action="'+focusedAction+'"]') || cancel).focus({preventScroll:true});
      return;
    }
    const phase = current?.operation?.phase;
    const names = {
      preparing:['Preparing update…','Подготовка обновления…'],checking:['Checking release…','Проверка релиза…'],
      downloading:['Downloading…','Скачивание…'],verifying:['Verifying files…','Проверка файлов…'],
      dependencies:['Preparing dependencies…','Подготовка зависимостей…'],stopping:['Stopping ComfyUI…','Остановка ComfyUI…'],
      installing:['Installing update…','Установка обновления…'],starting:['Starting ComfyUI…','Запуск ComfyUI…'],
      rolling_back:['Restoring previous version…','Восстановление предыдущей версии…'],
      complete:['Update installed. Refresh the page to load the new interface.','Обновление установлено. Обновите страницу для загрузки нового интерфейса.'],
      restored:['Previous version restored.','Предыдущая версия восстановлена.'],
      rolled_back:['Update failed. Previous version restored.','Обновление не удалось. Предыдущая версия восстановлена.'],
      fetching:['Fetching the stable release…','Получаем стабильный релиз…'], baseline:['Verifying the installed release…','Проверяем установленный релиз…'],
      checkpoint:['Saving a restore point…','Сохраняем точку отката…'], switching:['Installing ComfyUI…','Устанавливаем ComfyUI…'],
      restoring:['Restoring ComfyUI and dependencies…','Восстанавливаем ComfyUI и библиотеки…'], preflight:['Checking the installation…','Проверяем установку…'],
      restarted:['ComfyUI is ready. Refresh the page.','ComfyUI готов. Обновите страницу.'], attention:['Check ComfyUI startup. Recovery is available.','Проверьте запуск ComfyUI. Восстановление доступно.'],
      failed:['Operation failed.','Операция не завершена.'], interrupted:['Operation was interrupted. Open Logs for the report and recovery path.','Операция прервана. В «Логах» есть отчёт и путь к восстановлению.'],
    };
    const message = failure || current?.operation?.error || current?.error;
    // A completed job persists on the server. Only this page's live operation
    // needs a refresh notice; a newly loaded interface must not repeat it.
    const successful = phase === 'complete' || phase === 'restored' || phase === 'restarted';
    const showStatus = names[phase] && (!successful || observedOperation);
    if (showStatus) content.append(make('p','ro-update-status',say(...names[phase])));
    if (message) content.append(make('p','ro-update-error',message));
    if (!current?.supported) {
      if (current) content.append(make('p','',current.reason || (comfy ? say('ComfyUI updates require Windows Portable.','Обновление ComfyUI доступно в Windows Portable.') : say(
      'Internal updates support release packages and official Git clones in Windows Portable. Custom development copies are protected.',
      'Обновление поддерживает пакеты выпусков и официальные Git-копии в Windows Portable. Собственные копии разработки защищены.'))));
    }
    else if (available) {
      content.append(make('h4','',say('Available: ','Доступно: ')+current.release.version));
      if (!comfy) content.append(make('pre','ro-update-notes',current.release.notes || say('Maintenance release.','Исправления и улучшения.')));
    } else if (current.release && (!comfy || current.release.checked) && !current.release.checkIssue && !message && !current.busy && !current.checking && !current.recoveryRequired && !showStatus) content.append(make('p','',comfy ? say('ComfyUI is up to date.','Установлена актуальная версия ComfyUI.') : say('You have the latest version of Multinode installed.','У вас установлена последняя версия Multinode.')));
    if (comfy && current?.release?.checkIssue) content.append(make('p','ro-update-error',say('Could not refresh release information. Showing the last verified result.','Не удалось проверить релизы. Показан последний сохранённый результат.')));
    if (current?.recoveryRequired) content.append(make('p','ro-update-error',say('An interrupted update needs recovery.','Прерванное обновление требует восстановления.')));
    if (current?.supported && available && !current.busy && !current.recoveryRequired) content.append(make('p','ro-update-hint',comfy ? say(
      'Save and close editors first. Your workflow and a restore point will be saved. ComfyUI and its required dependencies will be updated, then restarted. Models, custom nodes and projects stay in place.',
      'Сначала сохраните и закройте редакторы. Workflow и точка отката будут сохранены. ComfyUI и необходимые библиотеки обновятся, затем ComfyUI перезапустится. Модели, кастомные ноды и проекты останутся на месте.') : say(
      'Save and close editors first. The active workflow will be backed up. ComfyUI restarts during installation; models and user projects are preserved.',
      'Сначала сохраните и закройте редакторы. Активный workflow будет сохранён в резервный файл. При установке ComfyUI перезапустится; модели и пользовательские проекты сохраняются.')));
    if (!comfy && available && !current?.recoveryRequired && typeof current?.useBundledWorkflows === 'boolean') {
      const option=make('div','ro-update-workflows');
      const toggle=make('button','ro-update-workflow-toggle');
      toggle.type='button';toggle.setAttribute('role','switch');
      toggle.setAttribute('aria-checked',String(current.useBundledWorkflows));
      toggle.dataset.updateAction='workflow-preference';
      toggle.disabled=saving || current.busy || current.checking || otherBusy;
      toggle.append(make('span','',say('Use workflows from the update','Использовать workflow из обновления')),make('span','ro-update-workflow-knob'));
      toggle.onclick=async()=>{
        if(saving || current.busy || current.checking || otherBusy)return;
        const value=!current.useBundledWorkflows;
        saving=true;render();
        try{await client.action({action:'preferences',useBundledWorkflows:value});}
        finally{saving=false;render();content.querySelector('[data-update-action="workflow-preference"]')?.focus({preventScroll:true});}
      };
      option.append(toggle,make('p','ro-update-workflow-hint',current.useBundledWorkflows ? say(
        'Use the author’s workflows in this profile. Your saved copies are backed up and restored if you roll back.',
        'Использовать workflow автора в этом профиле. Ваши копии сохранятся в резервной папке и вернутся при откате.') : say(
        'Keep using your saved workflows in this profile.',
        'Продолжить использовать свои сохранённые workflow в этом профиле.')));
      content.append(option);
    }
    const actions=make('div','ro-update-actions');content.append(actions);
    if (comfy) actions.classList.add('ro-update-comfy-actions');
    const add = (action, text, fn, disabled=false) => { const b=make('button','ro-btn',text); b.type='button'; b.disabled=disabled || otherBusy; b.onclick=fn; b.dataset.updateAction=action; actions.append(b); return b; };
    if (!current) add('retry',say('Retry','Повторить'),()=>client.refresh(),!failure || saving);
    else add('check',current?.checking ? say('Checking…','Проверка…') : say('Check for updates','Проверить обновления'),()=>client.action({action:'check'}),!current?.supported || current?.busy || current?.checking || saving);
    if (available && !current?.recoveryRequired) add('update',saving ? say('Saving…','Сохранение…') : say('Update','Обновить'),()=>run('update'),current?.busy || current?.checking || saving).classList.add('ro-update-install');
    if (current?.canRestore && !current?.busy) add('restore',say('Restore previous version','Вернуть предыдущую версию'),()=>{restorePending=true;render();},saving);
    if (comfy && current?.supported) {
      add('open-logs',say('Logs','Логи'),()=>client.action({action:'open-logs'}),current.busy || saving);
      actions.append(make('p','ro-update-action-hint',say(
        'Send Logs.txt from the opened folder to RMS support. The file is refreshed each time you click.',
        'Отправьте Logs.txt из открывшейся папки в поддержку RMS. Файл обновляется при каждом нажатии.')));
      add('open-manual-update',say('Manual update','Ручное обновление'),()=>client.action({action:'open-manual-update'}),current.busy || saving);
      actions.append(make('p','ro-update-action-hint',say(
        'Save your work and close ComfyUI. In the opened folder, run update_comfyui_stable.bat, then start ComfyUI using your usual shortcut.',
        'Сохраните работу и закройте ComfyUI. В открывшейся папке запустите update_comfyui_stable.bat, затем откройте ComfyUI своим ярлыком.')));
    }
    if (otherBusy) content.append(make('p','ro-update-hint',say('Wait for the other update to finish.','Дождитесь завершения другого обновления.')));
    if (comfy && current?.operation?.detail) content.append(make('p','ro-update-status',current.operation.detail));
    if (comfy && current?.log) content.append(make('pre','ro-update-notes',current.log));
    if (focusedAction) content.querySelector('[data-update-action="'+focusedAction+'"]:not(:disabled)')?.focus({preventScroll:true});
  };
  const run = async action => {
    if (saving || Object.values(states).some(s=>s.value?.busy)) return;
    const target=selected, state=current;
    saving=true;failure='';restorePending=false;render();
    try {
      const workflow=await saveWorkflow();
      await updateClients[target].action(target === 'comfy'
        ? {action, target:state?.release?.target, commit:state?.release?.commit, backup:state?.backup?.id, workflow}
        : {action, version:state?.release?.version, workflow,
          ...(action==='update' && typeof state?.useBundledWorkflows==='boolean' ? {useBundledWorkflows:state.useBundledWorkflows} : {})});
    } catch(error) { failure=error.message; }
    finally {saving=false;render();}
  };
  const open = () => {
    if (panel) { close();return; }
    panel=make('div','ro-update-overlay');
    const dialog=make('section','ro-update-dialog');dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');
    dialog.setAttribute('aria-label',say('Updates','Обновления'));
    const x=make('button','ro-update-close ro-x');x.innerHTML=studioIcon('panel-close');x.type='button';x.setAttribute('aria-label',say('Close','Закрыть'));x.onclick=close;
    const tabs=make('div','ro-update-tabs');tabs.setAttribute('role','tablist');
    for (const [key,label] of [['multinode','Multinode'],['comfy','ComfyUI']]) {
      const tab=make('button','ro-btn',label);tab.type='button';tab.dataset.updateTab=key;tab.setAttribute('role','tab');
      tab.onclick=()=>{selected=key;current=states[key].value;failure=states[key].error || '';observedOperation=!!states[key].observed;restorePending=false;render();};tabs.append(tab);
    }
    dialog.append(x,tabs,make('div','ro-update-content'));panel.append(dialog);root.append(panel);
    panel.onclick=e=>{if(e.target===panel)close();};
    panel.onkeydown=e=>{
      if(e.key==='Escape'){e.stopPropagation();close();}
      if(e.key==='Tab'){
        const all=[...dialog.querySelectorAll('button:not(:disabled),a[href]')];
        if(e.shiftKey&&document.activeElement===all[0]){e.preventDefault();all.at(-1)?.focus();}
        else if(!e.shiftKey&&document.activeElement===all.at(-1)){e.preventDefault();all[0]?.focus();}
      }
    };
    button.setAttribute('aria-expanded','true');render();x.focus();
  };
  button.addEventListener('click',open);
  button.setAttribute('aria-haspopup','dialog');button.setAttribute('aria-expanded','false');
  const unsubscribes=Object.entries(updateClients).map(([key,client])=>client.subscribe((value,error)=>{
    states[key]={value,error,observed:states[key].observed || !!value?.busy};
    if(selected===key){current=value;failure=error;observedOperation=!!states[key].observed;}
    render();
  }));
  const unlanguage=onLanguageChange(render);
  return ()=>{unsubscribes.forEach(fn=>fn());unlanguage();button.removeEventListener('click',open);panel?.remove();};
}
