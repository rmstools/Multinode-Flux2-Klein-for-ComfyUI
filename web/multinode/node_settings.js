import { el } from './dom.js';
import { libraryBackupControls } from './library_backup.js?v=20260930-cards';
import { languageSetting, getLanguage, onLanguageChange } from './localization.js';
import { phosphorIcon } from './phosphor_icons.js';
import { recommendedSize } from './memory_guidance.js';

const IC_HELP = phosphorIcon("info", 16);
const IC_FOLDER = phosphorIcon("folder-open", 16);
const shortcutIcons = {comfyui:'monitor',models:'cube',output:'images',custom_nodes:'tree-structure'};

// Keep the shared launch controller's select and handlers, including older Helper copies.
function presentLauncher(host, hidden) {
  const details = host.querySelector('.rms-launch-options');
  if (!details) {
    const existing = host.querySelector('.ro-launch-picker');
    if (existing) existing.hidden = hidden;
    return;
  }
  const select = details.querySelector('select');
  const picker = el('label', 'ro-launch-picker');
  picker.hidden = hidden;
  picker.append(el('span', null, {text:select.getAttribute('aria-label')}),
    el('span', 'ro-launch-current', {text:select.selectedOptions[0]?.textContent}),
    el('span', 'ro-launch-chevron', {html:phosphorIcon('caret-down',12)}), select);
  details.replaceWith(picker);
  for (const [kind,icon] of Object.entries(shortcutIcons)) {
    host.querySelector(`[data-kind="${kind}"] img`)?.replaceWith(el('span', 'ro-shortcut-icon', {html:phosphorIcon(icon,16)}));
  }
}

function downloadBytes(value) {
  const bytes = Math.max(0, Number(value) || 0);
  const unit = bytes >= 1e9 ? 3 : bytes >= 1e6 ? 2 : bytes >= 1e3 ? 1 : 0;
  return `${(bytes / 1000 ** unit).toFixed(unit ? 1 : 0)} ${["B", "KB", "MB", "GB"][unit]}`;
}

export function createNodeSettings({ body, header, api, memoryGuidance, getPreference, setPreference,
  onInfo, onLibraryImport, onError }) {
  let renderVersion = 0, pollTimer = null;
  let headerActions = null;
  let unlistenMemory = null;
  let launcherState = null;
  let launchControls = null, launchObserver = null, unlistenLaunchLanguage = null, unlistenRecovery = null;
  function render() {
    const version = ++renderVersion;
    clearTimeout(pollTimer);
    launchObserver?.disconnect(); launchObserver = null;
    launchControls?.dispose(); launchControls = null;
    launcherState?.dispose(); launcherState = null;
    unlistenRecovery?.(); unlistenRecovery = null;
    unlistenLaunchLanguage?.(); unlistenLaunchLanguage = null;
    unlistenMemory?.(); unlistenMemory = null;
    headerActions?.remove();
    body.innerHTML = "";
    const help = el("button", "ro-settings-info", {type:"button", html:IC_HELP, title:"Info", "aria-label":"Info"});
    help.addEventListener("click", () => { onInfo(); });
    headerActions = el("div", "ro-settings-header-actions");
    headerActions.append(help, languageSetting());
    header.insertBefore(headerActions, header.querySelector('.ro-x'));
    body.appendChild(libraryBackupControls({onImport: () => {
      onLibraryImport();
      render();
      body.querySelector('.ro-library-backup [role="status"]').textContent = 'Backup imported. Existing entries were kept.';
      body.querySelector('.ro-library-backup button:last-child')?.focus({preventScroll:true});
    }}));
    const contact = el('div', 'ro-settings-contact', {'data-no-i18n':''});
    const contactLabel = el('span', 'ro-note', {role:'status', 'aria-live':'polite'});
    const email = el('a', null, {href:'mailto:rms.toolkit@gmail.com', text:'rms.toolkit@gmail.com'});
    const copyEmail = el('button', 'ro-contact-copy', {type:'button', html:phosphorIcon('copy',14)});
    const contactAddress = el('div', 'ro-contact-address');
    contactAddress.append(email, copyEmail);
    contact.append(contactLabel, contactAddress);
    let copyState = '';
    const updateContact = () => {
      const ru = getLanguage().language === 'ru';
      contactLabel.textContent = copyState === 'copied' ? (ru ? 'Адрес скопирован' : 'Address copied')
        : copyState === 'error' ? (ru ? 'Скопируйте адрес вручную' : 'Copy the address manually')
        : (ru ? 'Сотрудничество' : 'Business inquiries');
      const label = copyState === 'copied' ? (ru ? 'Скопировано' : 'Copied') : (ru ? 'Копировать почту' : 'Copy email address');
      copyEmail.title = label;
      copyEmail.setAttribute('aria-label', label);
      copyEmail.innerHTML = phosphorIcon(copyState === 'copied' ? 'check' : 'copy',14);
    };
    copyEmail.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(email.textContent);
        copyState = 'copied';
      } catch {
        copyState = 'error';
      }
      if (version === renderVersion) updateContact();
    });
    const resetFlags = el('button', 'ro-studio-ambient-toggle', {type:'button'});
    resetFlags.dataset.resetFlags = '';
    resetFlags.setAttribute('data-no-i18n','');
    resetFlags.disabled = true;
    const cacheToggle = el('button', 'ro-studio-ambient-toggle', {type:'button'});
    cacheToggle.dataset.cache = '';
    cacheToggle.setAttribute('role','switch');
    cacheToggle.setAttribute('aria-checked','false');
    cacheToggle.setAttribute('data-no-i18n','');
    cacheToggle.disabled = true;
    cacheToggle.innerHTML = '<span></span><span class="ro-studio-switch-track"></span>';
    const launchSwitches = el('div', 'ro-settings-switches ro-settings-launch-actions');
    const memorySummary = el('div', 'ro-settings-memory', {'data-no-i18n':''});
    const capacity = el('div'), recommendation = el('div', 'ro-settings-recommendation');
    memorySummary.append(capacity, recommendation);
    const lowVram = el('div', 'ro-settings-low-vram');
    const lowVramNote = el('p', 'ro-note', {'data-no-i18n':''});
    lowVram.append(lowVramNote, cacheToggle, resetFlags);
    const updateMemory = () => {
      const ru = getLanguage().language === 'ru', hardware = memoryGuidance?.hardware;
      const unit = ru ? 'ГБ' : 'GB';
      const amount = value => value ? `${Math.round(value)} ${unit}` : '—';
      capacity.textContent = `VRAM: ${amount(hardware?.vram)} · RAM: ${amount(hardware?.ram)}`;
      const size = recommendedSize(hardware?.vram);
      recommendation.textContent = size
        ? (ru ? `Ориентир: до ${size} px` : `Recommended: up to ${size} px`)
        : (ru ? 'Объём видеопамяти не определён' : 'Video memory capacity unavailable');
      memorySummary.title = ru
        ? 'Полный объём памяти. Ориентир для генерации одной картинки, не ограничение. Модель, референсы и другие программы влияют на расход памяти. Для апскейла нагрузка оценивается отдельно.'
        : 'Total memory capacity. A guide for generating one image, not a limit. The model, references and other apps affect memory use. Upscaling has different memory requirements.';
      lowVramNote.textContent = ru
        ? 'При зависаниях из-за памяти. Может работать медленнее. После переключения перезапустите ComfyUI.'
        : 'For memory-related stalls. May run slower. Restart ComfyUI after changing this setting.';
    };
    unlistenMemory = memoryGuidance?.subscribe(updateMemory);
    void memoryGuidance?.load();
    const restartButton = el('button', 'ro-studio-ambient-toggle', {type:'button'});
    restartButton.dataset.restart = '';
    restartButton.setAttribute('data-no-i18n','');
    restartButton.disabled = true;
    const recoveryNotice = el('p', 'ro-note ro-settings-recovery-note', {role:'status'});
    recoveryNotice.setAttribute('data-no-i18n','');
    recoveryNotice.hidden = true;
    let recoveryState = {connection:null,busy:false,error:''};
    const updateRestart = () => {
      const ru = getLanguage().language === 'ru';
      restartButton.textContent = recoveryState.busy ? (ru ? 'Перезапуск ComfyUI…' : 'Restarting ComfyUI…') : (ru ? 'Рестарт ComfyUI' : 'Restart ComfyUI');
      restartButton.disabled = recoveryState.busy || !recoveryState.connection;
      restartButton.title = recoveryState.error || (!recoveryState.connection
        ? (ru ? 'Перезапустите ComfyUI вручную и обновите страницу, чтобы включить восстановление.' : 'Restart ComfyUI once and refresh the page to enable recovery.')
        : (ru ? 'Закрыть процессы ComfyUI и запустить эту установку через её ярлык. Открытый workflow останется в браузере.' : 'Close ComfyUI processes and restart this installation from its desktop shortcut. Keep the open workflow in the browser.'));
      recoveryNotice.textContent = recoveryState.error;
      recoveryNotice.hidden = !recoveryState.error;
    };
    launchSwitches.append(memorySummary, restartButton);
    Promise.resolve().then(() => import(api.apiURL('/rms/launch/v4/recovery_client.js?v=20261101-optional-memory'))).then(({initializeRecovery}) => {
      if (version !== renderVersion) return;
      const recovery = initializeRecovery(api);
      unlistenRecovery = recovery.subscribe(state => { recoveryState = state; updateRestart(); });
      restartButton.addEventListener('click', () => void recovery.restart());
    }).catch(() => { if (version === renderVersion) updateRestart(); });
    body.appendChild(launchSwitches);

    const launchHost = el('div', 'ro-settings-launch');
    let hideLauncher = true;
    launchObserver = new MutationObserver(() => presentLauncher(launchHost, hideLauncher));
    launchObserver.observe(launchHost, {childList:true});
    body.appendChild(launchHost);
    body.appendChild(recoveryNotice);
    const updateLaunchLanguage = () => {
      updateMemory();
      updateRestart();
      updateContact();
      const label = 'Low VRAM';
      resetFlags.textContent = getLanguage().language === 'ru' ? 'Сбросить флаги' : 'Reset flags';
      cacheToggle.firstElementChild.textContent = label;
      cacheToggle.setAttribute('aria-label',label);
      launchControls?.refresh();
    };
    updateLaunchLanguage(); unlistenLaunchLanguage = onLanguageChange(updateLaunchLanguage);
    Promise.resolve().then(() => import(api.apiURL('/rms/launch/v4/client.js?v=20261101-optional-memory'))).then(({mountLaunchSettings, connectLaunchSettings}) => {
      if (version !== renderVersion) return;
      launchControls = mountLaunchSettings(launchHost, {api, cacheButton:cacheToggle, resetButton:resetFlags, language:()=>getLanguage().language, launcherFirst:true});
      launcherState = connectLaunchSettings(launchHost, {api, onState:(state, error) => {
        hideLauncher = !!state?.launcher && state.launchers.some(item => item.id === state.launcher) && !state.cacheError && !error;
        presentLauncher(launchHost, hideLauncher);
      }});
    }).catch(() => {
      if (version === renderVersion) launchHost.textContent = getLanguage().language === 'ru' ? 'Перезапустите ComfyUI для настроек запуска.' : 'Restart ComfyUI to enable launch settings.';
    });

    const depsOpen = getPreference("_depsOpen") !== false;
    const depsPanel = el("div", "ro-deps-panel" + (depsOpen ? " is-open" : ""));
    const depsHead = el("div", "ro-deps-head");
    const installAll = el("button", "ro-btn ro-dep-install-all", {type:"button", text:"Install all",
      title:"Download missing models one at a time. Manual downloads are skipped."});
    installAll.disabled = true;
    let startingAll = false;
    const depsToggle = el('button', 'ro-deps-toggle', {type:'button', 'aria-label':'Dependencies', 'aria-expanded':String(depsOpen), html:phosphorIcon('caret-right',12,'ro-deps-chevron')});
    depsHead.append(el("span", null, { text: "Dependencies" }), depsToggle, installAll);
    const depbody = el("div", "ro-deps-body");
    const dependencyList = el("div", "ro-deps");
    dependencyList.appendChild(el("div", "ro-note", { text: "Checking configured ComfyUI model paths…" }));
    depbody.appendChild(dependencyList);
    depsPanel.append(depsHead, depbody);
    body.appendChild(depsPanel);
    body.appendChild(lowVram);
    body.appendChild(body.querySelector(".ro-library-backup"));
    const backup = body.querySelector(".ro-library-backup");
    const backupButtons = backup.querySelectorAll(".ro-settings-actions button");
    backupButtons[0].textContent = "Export";
    backupButtons[1].textContent = "Import";
    const backupNote = backup.querySelector(".ro-note");
    const backupHelp = el("details", "ro-backup-help");
    const backupSummary = el("summary");
    backupSummary.appendChild(backup.querySelector(".ro-section-title"));
    backupHelp.append(backupSummary, backupNote);
    backup.prepend(backupHelp);
    body.appendChild(contact);
    for (const [name, profile, href] of [
      ['Reddit', 'u/rmstools', 'https://reddit.com/user/rmstools'],
      ['Civitai', 'RMS_Tools', 'https://civitai.com/user/RMS_Tools'],
    ]) {
      const row = el('div', 'ro-settings-contact', {'data-no-i18n':''});
      const link = el('a', 'ro-contact-address ro-contact-link', {href, target:'_blank', rel:'noopener noreferrer', 'aria-label':`${name}: ${profile}`});
      link.append(el('span', null, {text:profile}), el('span', 'ro-contact-external', {html:phosphorIcon('arrow-up-right',14), 'aria-hidden':'true'}));
      row.append(el('span', 'ro-note', {text:name}), link);
      body.appendChild(row);
    }
    let missingModels = [];
    let dependencyRequest = 0;
    const refreshDependencies = async () => {
      if (version !== renderVersion || !dependencyList.isConnected) return;
      clearTimeout(pollTimer);
      const requestId = ++dependencyRequest;
      try {
        const response = await api.fetchApi("/multinode/dependencies");
        const data = await response.json();
        if (version !== renderVersion || requestId !== dependencyRequest || !dependencyList.isConnected) return;
        if (!response.ok || !data?.ok) throw new Error(data?.error || `HTTP ${response.status}`);
        const expanded = new Set([...dependencyList.querySelectorAll('.ro-dep-row.is-expanded')].map(row => row.dataset.id));
        dependencyList.innerHTML = "";
        let downloading = false;
        const dependencies = Array.isArray(data.dependencies) ? data.dependencies : [];
        missingModels = dependencies.filter(dependency =>
          !dependency.installed && !dependency.manual_install && dependency.installable !== false
          && !["queued", "downloading", "resuming", "verifying", "pausing", "paused", "cancelling"].includes(dependency.job?.status));
        installAll.disabled = startingAll || !missingModels.length;
        const dependencyGroups = [
          ["runtime", "Node packs"],
          ["base", "Base models"],
          ["upscale", "Upscale"],
          ["detected", "Detection & masks"],
          ["loras", "LoRAs"],
        ];
        for (const [groupId, groupLabel] of dependencyGroups) {
          const groupDependencies = dependencies.filter((dependency) => (dependency.group || "detected") === groupId);
          if (!groupDependencies.length) continue;
          dependencyList.appendChild(el("div", "ro-dep-group", { text: groupLabel }));
          for (const dependency of groupDependencies) {
          const job = dependency.job;
          const active = ["queued", "downloading", "resuming", "verifying", "pausing", "cancelling"].includes(job?.status);
          const paused = job?.status === "paused";
          const unfinished = active || paused;
          const installed = dependency.installed && !unfinished;
          const phase = ({queued:"Queued…", verifying:"Verifying…", paused:"Paused", resuming:"Resuming…", pausing:"Pausing…", cancelling:"Cancelling…"})[job?.status] || "Downloading…";
          const percent = job?.total > 0 ? Math.min(100, Math.floor((job.downloaded / job.total) * 100)) : null;
          if (unfinished) downloading = true;
          const row = el("div", `ro-dep-row${installed ? " is-installed" : ""}${unfinished ? " is-downloading" : ""}${dependency.manual_install ? " is-manual" : ""}${expanded.has(dependency.id) ? " is-expanded" : ""}`);
          row.dataset.id = dependency.id;
          const dot = el("div", "ro-dep-dot");
          const info = el("div", "ro-dep-info");
          info.append(
            el("div", "ro-dep-name", { text: dependency.label || dependency.id }),
            el("div", "ro-dep-path", { text: dependency.path || "" }),
          );
          const name = info.querySelector(".ro-dep-name");
          name.setAttribute("role", "button"); name.tabIndex = 0;
          name.setAttribute("aria-expanded", String(expanded.has(dependency.id)));
          const toggleDetails = () => name.setAttribute("aria-expanded", String(row.classList.toggle("is-expanded")));
          name.addEventListener("click", toggleDetails);
          name.addEventListener("keydown", event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); toggleDetails(); } });
          dot.title = unfinished ? phase : installed ? "Installed" : "Not installed";
          if (dependency.manual_install && Array.isArray(dependency.required_files) && dependency.required_files.length > 1) {
            info.appendChild(el("div", "ro-dep-manual-note", { text: "Manual install only. Download all listed files into this folder." }));
            const files = el("div", "ro-dep-manual-files");
            for (const file of dependency.required_files) {
              files.appendChild(el("span", `ro-dep-manual-file${file.installed ? " is-present" : ""}`, { text: file.name }));
            }
            info.appendChild(files);
          }
          if (dependency.install_note) info.appendChild(el("div", "ro-dep-install-note", { text: dependency.install_note }));
          if (dependency.compatibility_issue) info.appendChild(el("div", "ro-dep-error", { text: dependency.compatibility_issue }));
          info.title = dependency.path || "";
          if (job?.error && !installed) info.appendChild(el("div", "ro-dep-error", { text: job.error }));
          const actions = el("div", "ro-dep-actions");
          {
          const action = el("div", "ro-btn ro-dep-download");
          if (unfinished) {
            action.textContent = job.status === "downloading" && percent != null ? `${percent}%` : phase;
            action.classList.add("is-disabled");
          } else if (installed) {
            action.textContent = "Installed"; action.classList.add("is-disabled");
          } else if (dependency.manual_install) {
            action.textContent = "Manual"; action.classList.add("is-disabled");
          } else if (dependency.installable === false && dependency.download_url) {
            action.textContent = "Download";
            action.title = "Download the pinned ZIP archive. Extract it into custom_nodes, then restart ComfyUI.";
            action.addEventListener("click", async () => {
              action.textContent = "Opening…"; action.classList.add("is-disabled");
              try {
                const response = await api.fetchApi("/multinode/dependencies/open-download", {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ id: dependency.id }),
                });
                const result = await response.json();
                if (!response.ok || !result?.ok) throw new Error(result?.error || `HTTP ${response.status}`);
              } catch (error) {
                onError(`Download: ${error.message || error}`);
              } finally {
                action.textContent = "Download"; action.classList.remove("is-disabled");
              }
            });
          } else if (dependency.installable === false) {
            action.textContent = "Manual"; action.classList.add("is-disabled");
          } else {
            action.textContent = job?.status === "error" ? "Retry" : "Download";
            action.addEventListener("click", async () => {
              if (action.classList.contains("is-disabled")) return;
              clearTimeout(pollTimer);
              dependencyRequest++;
              action.textContent = "Starting…"; action.classList.add("is-disabled");
              try {
                const start = await api.fetchApi("/multinode/dependencies/download", {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ id: dependency.id }),
                });
                const result = await start.json();
                if (!start.ok || !result?.ok) throw new Error(result?.error || `HTTP ${start.status}`);
              } catch (error) {
                onError(`Download: ${error.message || error}`);
              }
              refreshDependencies();
            });
          }
          action.dataset.status = unfinished ? "downloading" : installed ? "installed" : dependency.manual_install || dependency.installable === false && !dependency.download_url ? "manual" : job?.status === "error" ? "error" : "download";
          actions.appendChild(action);
          }
          const repository = el("div", "ro-btn ro-dep-link", { text: "Repo" });
          repository.classList.add("ro-dep-repository");
          repository.innerHTML = phosphorIcon("arrow-square-out", 14);
          repository.setAttribute("aria-label", "Open model repository");
          repository.title = dependency.repository ? "Open model repository" : "Repository is not declared";
          if (dependency.repository) {
            repository.addEventListener("click", async () => {
              try {
                const response = await api.fetchApi("/multinode/dependencies/open-repository", {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ id: dependency.id }),
                });
                const result = await response.json();
                if (!response.ok || !result?.ok) throw new Error(result?.error || `HTTP ${response.status}`);
              } catch (error) {
                onError(`Repo: ${error.message || error}`);
              }
            });
          } else repository.classList.add("is-disabled");
          const folder = el("div", "ro-btn ro-dep-link", { text: "Folder" });
          folder.classList.add("ro-dep-folder");
          folder.innerHTML = IC_FOLDER;
          folder.setAttribute("aria-label", "Open local model folder");
          folder.title = dependency.path ? `Open ${dependency.path}` : "Open local model folder";
          folder.addEventListener("click", async () => {
            folder.classList.add("is-disabled");
            try {
              const response = await api.fetchApi("/multinode/dependencies/open-folder", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ id: dependency.id }),
              });
              const result = await response.json();
              if (!response.ok || !result?.ok) throw new Error(result?.error || `HTTP ${response.status}`);
            } catch (error) {
              onError(`Folder: ${error.message || error}`);
            } finally {
              folder.classList.remove("is-disabled");
            }
          });
          actions.append(repository, folder);
          row.append(dot, info, actions);
          if (dependency.id === "rmbg_2" && dependency.manual_install && !installed) {
            const guide = el("div", "ro-dep-manual-guide");
            guide.append(
              el("div", "ro-dep-manual-note", {text: "Sign in or register on Hugging Face and request access to RMBG-2.0. Download model.safetensors and place it in this folder:"}),
              el("div", "ro-dep-path ro-dep-manual-target", {text: dependency.path || ""}),
            );
            row.appendChild(guide);
          }
          if (unfinished) {
            const progress = el("div", "ro-dep-progress");
            const caption = el("div", "ro-dep-progress-caption");
            const metadata = el("div", "ro-dep-progress-meta");
            metadata.appendChild(el("span", "ro-dep-bytes", {
              text: `${downloadBytes(job.downloaded)}${job.total > 0 ? ` / ${downloadBytes(job.total)}` : ""}`,
            }));
            if (dependency.download_controls && job.id) {
              const controls = el("div", "ro-dep-controls");
              for (const [command, label, icon] of [
                paused ? ["resume", "Resume download", "play"] : ["pause", "Pause download", "pause"],
                ["cancel", "Cancel download", "x"],
              ]) {
                const control = el("button", "ro-btn", {type:"button", title:label, "aria-label":label, "data-command":command});
                control.innerHTML = phosphorIcon(icon, 14);
                control.disabled = ["pausing", "cancelling"].includes(job.status) || command === "pause" && job.status === "verifying";
                control.addEventListener("click", async () => {
                  if (control.disabled) return;
                  controls.querySelectorAll('button').forEach(button => button.disabled = true);
                  clearTimeout(pollTimer);
                  dependencyRequest++;
                  try {
                    const response = await api.fetchApi("/multinode/dependencies/control", {
                      method:"POST", headers:{"content-type":"application/json"},
                      body:JSON.stringify({id:dependency.id, job_id:job.id, action:command}),
                    });
                    const result = await response.json();
                    if (!response.ok || !result?.ok) throw new Error(result?.error || `HTTP ${response.status}`);
                  } catch (error) {
                    onError(`Download: ${error.message || error}`);
                  } finally {
                    refreshDependencies();
                  }
                });
                controls.appendChild(control);
              }
              metadata.appendChild(controls);
            }
            caption.append(el("span", "", {text:phase}), metadata);
            const bar = el("progress", "ro-dep-progress-bar", {max: "100", "aria-label": dependency.label || dependency.id});
            if (percent != null) bar.value = percent;
            progress.append(caption, bar);
            row.appendChild(progress);
          }
          dependencyList.appendChild(row);
          }
        }
        if (!dependencies.length) dependencyList.appendChild(el("div", "ro-note", { text: "No declared dependencies." }));
        if (downloading && dependencyList.isConnected) pollTimer = setTimeout(refreshDependencies, 1000);
      } catch (error) {
        if (version !== renderVersion || requestId !== dependencyRequest || !dependencyList.isConnected) return;
        installAll.disabled = true;
        dependencyList.querySelector('.ro-dep-check-error')?.remove();
        dependencyList.prepend(el("div", "ro-note ro-dep-check-error", {
          text: "Could not refresh downloads. Reconnecting…", title: String(error.message || error), role: "status",
        }));
        pollTimer = setTimeout(refreshDependencies, 3000);
      }
    };
    installAll.addEventListener("click", async event => {
      event.stopPropagation();
      if (startingAll || installAll.disabled) return;
      const items = missingModels;
      startingAll = true;
      installAll.disabled = true;
      installAll.textContent = "Starting…";
      clearTimeout(pollTimer);
      dependencyRequest++;
      try {
        const response = await api.fetchApi("/multinode/dependencies/download-all", {method:"POST",
          headers:{"content-type":"application/json"}, body:JSON.stringify({ids:items.map(item => item.id)})});
        const result = await response.json();
        if (!response.ok || !result?.ok) throw new Error(result?.error || `HTTP ${response.status}`);
        depsPanel.classList.add("is-open");
        depsToggle.setAttribute('aria-expanded', 'true');
        setPreference("_depsOpen", true);
      } catch (error) {
        onError(`Download: ${error.message || error}`);
      } finally {
        startingAll = false;
        installAll.textContent = "Install all";
        refreshDependencies();
      }
    });
    depsHead.addEventListener("click", () => {
      const open = !depsPanel.classList.contains("is-open");
      depsPanel.classList.toggle("is-open", open);
      depsToggle.setAttribute('aria-expanded', String(open));
      setPreference("_depsOpen", open);
      if (open) {
        refreshDependencies();
      }
    });
    refreshDependencies();

  }

  return {
    render,
    dispose() { renderVersion++; clearTimeout(pollTimer); headerActions?.remove(); launchObserver?.disconnect(); launchControls?.dispose(); launcherState?.dispose(); unlistenLaunchLanguage?.(); unlistenRecovery?.(); unlistenMemory?.(); },
  };
}
