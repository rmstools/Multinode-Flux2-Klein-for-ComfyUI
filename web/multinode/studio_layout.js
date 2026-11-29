import { installStudioHover } from './studio_hover.js?v=20261115-info-open';
import { installStudioTooltips } from './studio_tooltips.js?v=20261114-memory';
import { studioIcon } from './studio_icons.js';
import { install001Settings } from './studio_001_settings.js?v=20261114-memory';

const modeDescriptions = {
  t2i: 'Create an image from a text prompt.\nChoose a preset or describe your own idea.',
  i2i: 'Transform a source image with a prompt.\nUse a reference to guide the look of the result.',
  inpaint: 'Paint a mask over the area you want to change.\nDescribe the replacement; keep the rest of the image.',
  outpaint: 'Extend an image beyond its original edges.\nChoose the canvas size and position, then describe the new area.',
  compose: 'Arrange images and masks into a composition.\nUse a prompt to blend and refine the result.',
  paint: 'Draw a sketch to guide the image.\nAdd a prompt to turn your drawing into a finished result.',
  faceswap: 'Replace a face in the target image.\nProvide a source face and choose the face to replace.',
  controlnet: 'Guide generation with pose, depth or edges.\nControlNet may be unreliable when the source image and reference differ significantly in framing, especially when the reference shows a larger portion of the body.',
  room_3d: 'Build a room and arrange objects in 3D.\nChoose a camera view to guide image generation.',
  upscale: 'Increase image resolution and refine details.\nChoose an image or folder and the upscale settings.',
};
const make = (tag, cls, text) => {
  const node = document.createElement(tag); node.className = cls;
  if (text) node.textContent = text;
  return node;
};

// Public resource links supplied by the owner; use direct HTTPS destinations.
const resourceLinks = [
  { id: 'telegram', label: 'Telegram', icon: 'telegram-logo', url: 'https://t.me/rmstools_group' },
  { id: 'youtube', label: 'YouTube', icon: 'youtube-logo', url: 'https://www.youtube.com/@rmstools_official' },
  { id: 'github', label: 'GitHub', icon: 'github-logo', url: 'https://github.com/rmstools' },
  { id: 'huggingface', label: 'Hugging Face', url: 'https://huggingface.co/rmstools' },
];
// Monochrome face and hands, drawn here to match the rail's currentColor icons.
const huggingFaceIcon = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4.3 13.7a8 8 0 1 1 15.4 0"/><path d="M8.3 9h.1m7.2 0h.1" stroke-width="2.7"/><path d="M9 12a3.4 3.4 0 0 0 6 0M8.5 20.5l-3.4-1.1a3 3 0 0 1-1.9-1.9l-1.1-3.2a1 1 0 0 1 1.8-.8l1.2 2.1-1.5-4.1a1 1 0 0 1 1.8-.7l1.6 3.7-.6-3a1 1 0 0 1 1.9-.5l1 3.5.2-1.2a1 1 0 0 1 2 .2l-.1 3.8a3.4 3.4 0 0 1-2.9 3.2ZM15.5 20.5l3.4-1.1a3 3 0 0 0 1.9-1.9l1.1-3.2a1 1 0 0 0-1.8-.8l-1.2 2.1 1.5-4.1a1 1 0 0 0-1.8-.7L17 14.5l.6-3a1 1 0 0 0-1.9-.5l-1 3.5-.2-1.2a1 1 0 0 0-2 .2l.1 3.8a3.4 3.4 0 0 0 2.9 3.2Z"/></svg>';

export function createStudioLayout({ root, work, side, uploads, settings, cards, headButtons, state, persist, applyTheme, memoryGuidance }) {
  for (const [id, path] of [['rms-update-style','./update.css?v=20261128-workflow-choice'],['rms-studio-layout','./studio_layout.css?v=20261128-panel-insets'],['rms-studio-001','./studio_001.css?v=20261128-slider-hitbox'],['rms-studio-design13','./studio_design13.css?v=20261128-panel-insets'],['rms-generation-settings','./generation_settings.css?v=20261128-hover-inset'],['rms-phosphor-fill','./vendor/phosphor-fill/style.css'],['rms-phosphor-light','./vendor/phosphor-light/style.css']]) {
    if (document.getElementById(id)) continue;
    const link = document.createElement('link'); link.id = id; link.rel = 'stylesheet';
    link.href = new URL(path, import.meta.url).href; document.head.append(link);
  }
  root.classList.add('ro-studio');
  const surface=make('div','ro-001-surface');surface.setAttribute('aria-hidden','true');root.prepend(surface);
  // Native selects can match :focus-visible even after a mouse click.
  // Share input modality with embedded editors through an inherited variable.
  const pointerFocus = () => root.style.setProperty('--rms-control-focus-ring', 'none');
  const keyboardFocus = event => {
    if (event.key === 'Tab') root.style.setProperty('--rms-control-focus-ring', '1px solid var(--acc)');
  };
  pointerFocus();
  root.addEventListener('pointerdown', pointerFocus, true);
  document.addEventListener('keydown', keyboardFocus, true);
  const disposeTooltips = installStudioTooltips(root);
  const disposeHover = installStudioHover(root);
  const dispose001Settings = install001Settings(settings, memoryGuidance);
  const header=root.querySelector('.ro-head');
  header.append(root.querySelector('.ro-fullscreen-btn'));
  const runTimer=root.querySelector('.ro-run-timer');
  header.append(runTimer);

  root.querySelector('.ro-recent-toggle').innerHTML=studioIcon('images-square');
  root.querySelector('.ro-recent-folder').innerHTML=studioIcon('folder-open');
  const atmosphere=make('div','ro-studio-atmosphere');
  root.prepend(atmosphere);
  const glassObject=make('div','ro-studio-glass-object');
  glassObject.setAttribute('aria-hidden','true');
  atmosphere.after(glassObject);
  const bloom=make('div','ro-studio-bloom');work.querySelector('.ro-view').prepend(bloom);
  function syncAmbient() {
    const source=[...uploads.querySelectorAll('.ro-slot img[src]')].find(img=>
      img.getAttribute('src')?.trim() && img.style.display!=='none' && img.complete && img.naturalWidth>0);
    const enabled=state.studioAmbient!==false && !!source;
    const ambientState=enabled?'on':'off';
    if(root.dataset.studioAmbient!==ambientState)root.dataset.studioAmbient=ambientState;
    const value=enabled ? `url(${JSON.stringify(source.currentSrc || source.src)})` : 'none';
    if(atmosphere.style.backgroundImage!==value){atmosphere.style.backgroundImage=value;bloom.style.backgroundImage=value;}
  }
  const ambientObserver=new MutationObserver(syncAmbient);
  ambientObserver.observe(uploads,{subtree:true,childList:true,attributes:true,attributeFilter:['src','style']});
  root.addEventListener('load',syncAmbient,true);
  root.addEventListener('error',syncAmbient,true);
  syncAmbient();

  const rail = root.querySelector('.ro-rail');
  const gear = rail.querySelector('.ro-rail-gear');
  const workflowSlot=make('div','ro-studio-workflow-slot');
  const railBrand=make('div','ro-rail-brand');
  railBrand.innerHTML='<span class="ro-rail-brand-mark" aria-hidden="true"></span><span>RMS tools.<br>Inside your ComfyUI.</span>';
  const updateButton=make('button','ro-rail-update');updateButton.type='button';
  updateButton.innerHTML=studioIcon('download-simple');
  railBrand.append(updateButton);
  const railFooter=make('div','ro-rail-footer');
  railFooter.append(gear,workflowSlot);
  const railResources=make('nav','ro-rail-resources');
  railResources.setAttribute('aria-label','RMS resources');
  for (const { id, label, icon, url } of resourceLinks) {
    const link=make('a','ro-rail-resource');
    link.dataset.resource=id;link.title=label;link.setAttribute('aria-label',label);
    link.innerHTML=icon?studioIcon(icon):huggingFaceIcon;
    if(url) { link.href=url;link.target='_blank';link.rel='noopener noreferrer'; }
    else { link.setAttribute('aria-disabled','true');link.tabIndex=-1; }
    railResources.append(link);
  }
  const railModes=rail.querySelector('.ro-rail-modes');
  const railBottom=make('div','ro-rail-bottom');
  railBottom.append(railFooter,railBrand,railResources);rail.append(railBottom);
  const headerMeasure=document.createElement("canvas").getContext("2d");
  let headerFrame=0;
  const alignHeader=()=>{
    cancelAnimationFrame(headerFrame);
    headerFrame=requestAnimationFrame(()=>{
      // Measure the current layout once, before writing any geometry variables.
      // Interleaving these reads with root style writes forced several full
      // layout passes on every mode/Edit transition.
      const box=header.getBoundingClientRect(), scale=box.width/header.offsetWidth || 1;
      const shellBox=root.querySelector('.ro-shell'),shellRect=shellBox.getBoundingClientRect(),shellStyle=getComputedStyle(shellBox);
      const shellWidth=shellBox.clientWidth-parseFloat(shellStyle.paddingLeft)-parseFloat(shellStyle.paddingRight);
      const rootWidth=root.clientWidth;
      const inspectorWidth=rootWidth>=1450?312:rootWidth>=1200?280:240;
      const railWidth=rootWidth<1000?128:144, gap=parseFloat(shellStyle.columnGap);
      const railBottomHeight=railBottom.offsetHeight+16;
      const railTop=rail.getBoundingClientRect().top;
      const promptHeight=120;
      // Keep the normal prompt anchor even when an editor hides it and expands the viewport.
      const railInset=parseFloat(shellStyle.getPropertyValue('--001-rail-bottom-inset')) || 42;
      const railHeight=(shellRect.bottom-railTop)/scale-railInset;
      const brandOffset=railFooter.offsetHeight+8;
      const bottomLimit=Math.max(0,railHeight-railBottom.offsetHeight);
      const footerBaseTop=Math.max(0,Math.min(bottomLimit,railHeight-promptHeight-brandOffset));
      const logoTop=footerBaseTop+brandOffset;
      // Center the whole hit-area row in the visible gap above the logo.
      // When modes scroll, use the viewport edge until Upscale becomes visible.
      const modesEdge=railModes.getBoundingClientRect().bottom;
      const upscaleGlyph=rail.querySelector('[data-mode="upscale"] .ro-studio-glyph');
      const upscaleBottom=(Math.min(upscaleGlyph?.getBoundingClientRect().bottom ?? modesEdge,modesEdge)-railTop)/scale;
      const footerTop=(upscaleBottom+logoTop-railFooter.offsetHeight)/2;
      const viewportLeft=(shellRect.left-box.left)/scale+parseFloat(shellStyle.paddingLeft)+railWidth+gap;
      const viewportWidth=Math.max(100,shellWidth-railWidth-inspectorWidth-2*gap);
      const center=viewportLeft+viewportWidth/2;
      const statsBudget=Math.max(0,rootWidth-center-172),statsWidths=[0];
      let statsContentWidth=0;
      for(const key of ['vram','gpu','cpu','ram','temp']) {
        const metric=header.querySelector(`.ro-stat[data-stat="${key}"]`);let width=23; // 7px gap + 8px padding on each side.
        for(const text of metric.querySelectorAll('.ro-stat-label,.ro-stat-value')) {
          const font=getComputedStyle(text);headerMeasure.font=`${font.fontWeight} ${font.fontSize} ${font.fontFamily}`;
          const value=font.textTransform==='uppercase'?text.textContent.toUpperCase():text.textContent;
          width+=headerMeasure.measureText(value).width+value.length*(parseFloat(font.letterSpacing)||0);
        }
        statsContentWidth+=Math.ceil(width)+2+(statsWidths.length>1?4:0);
        statsWidths.push(statsWidths.length===5?Math.max(480,statsContentWidth):statsContentWidth);
      }
      const count=statsWidths.findLastIndex(width=>width<=statsBudget);root.dataset.compactStats=String(count);
      const values={
        '--001-inspector-width':inspectorWidth,'--001-rail-width':railWidth,
        '--001-rail-bottom-height':railBottomHeight,
        '--001-rail-bottom-top':Math.max(0,footerBaseTop),
        '--001-rail-footer-offset':footerTop-footerBaseTop,
        '--001-mode-rail-height':Math.min(568,Math.max(0,railHeight-railBottomHeight)),
        '--001-prompt-height':promptHeight,'--001-prompt-column':Math.max(100,viewportWidth/2-24),
        '--001-fullscreen-center':center,'--001-fullscreen-top':30,'--001-generations-center':48,
        '--001-description-left':48,'--001-description-top':32,'--001-description-width':Math.max(100,center-148),
        '--001-compact-stats-width':statsWidths[count],
      };
      for(const [name,value] of Object.entries(values)) {
        const css=`${value}px`;
        if(root.style.getPropertyValue(name)!==css)root.style.setProperty(name,css);
      }
    });
  };
  railModes.addEventListener('scroll',alignHeader,{passive:true});
  document.fonts.ready.then(()=>{if(root.isConnected)alignHeader();});
  const headerResize=new ResizeObserver(alignHeader);
  [root,work,uploads,side,cards,railBottom,railModes,header.querySelector('.ro-stats-toolbar')].forEach(panel=>headerResize.observe(panel));

  const statsTextObserver=new MutationObserver(alignHeader);
  statsTextObserver.observe(header.querySelector('.ro-stats-toolbar'),{subtree:true,childList:true,characterData:true});

  const settingsHeader = make('div','ro-studio-inspector-head');
  settingsHeader.append(make('strong','','Generation'));
  settings.prepend(settingsHeader);
  const history = work.querySelector('.ro-recent');
  if (history) root.append(history);
  cards.querySelector('.ro-forge-card-head').append(make('div','ro-studio-card-arrows'));
  cards.querySelector('.ro-forge-caption').textContent='Quick start';
  // Keep compact captions at a readable 9px; reduce column count for longer names.
  const captionMeasure = document.createElement('canvas').getContext('2d');
  const syncCompactCardWidth = () => {
    captionMeasure.font='9px "Segoe UI", sans-serif';
    let width=80;
    for (const caption of cards.querySelectorAll('.ro-action-custom-label')) {
      width=Math.max(width,Math.ceil(captionMeasure.measureText(caption.textContent || '').width)+12);
    }
    const value=width+'px';
    if(cards.style.getPropertyValue('--studio-small-card-min')!==value) cards.style.setProperty('--studio-small-card-min',value);
  };
  const captionObserver=new MutationObserver(syncCompactCardWidth);
  captionObserver.observe(cards,{subtree:true,childList:true,characterData:true});
  syncCompactCardWidth();

  const generate = side.querySelector('.ro-gen-wrap');
  const shell = root.querySelector('.ro-shell');
  const modeName = make('span', 'ro-001-mode-name');
  const modeDescription = make('p', 'ro-001-mode-description');
  header.append(modeName, modeDescription);
  const seatUploads = () => root.querySelector('.ro-forge-bottom').prepend(uploads);
  function applyLayout() {
    // Retired saved layouts open in the sole supported composition.
    state.studioLayout = '001';
    root.dataset.studioLayout = '001';
    shell.append(settings); settings.append(generate); side.append(cards);
    if(!shell.querySelector('.ro-001-inspector-surface')){const panel=make('div','ro-001-inspector-surface');panel.setAttribute('aria-hidden','true');shell.prepend(panel);}
    settings.hidden = false; settings.inert = false;
    seatUploads(); applyTheme(); alignHeader();
  }
  applyLayout();
  return {
    dispose() { railModes.removeEventListener('scroll',alignHeader); root.removeEventListener('pointerdown',pointerFocus,true); document.removeEventListener('keydown',keyboardFocus,true); disposeHover(); dispose001Settings(); disposeTooltips(); headerResize.disconnect(); statsTextObserver.disconnect(); cancelAnimationFrame(headerFrame); captionObserver.disconnect(); ambientObserver.disconnect(); root.removeEventListener('load',syncAmbient,true); root.removeEventListener('error',syncAmbient,true); },
    restore() { applyLayout(); syncAmbient(); },
    mount(mode) { modeDescription.dataset.mode=mode; modeDescription.replaceChildren(...(modeDescriptions[mode] || '').split('\n').map(line=>make('span','',line))); modeDescription.title=modeDescriptions[mode] || ''; modeName.textContent=({t2i:'Text to Image',i2i:'Image to Image',inpaint:'Inpaint',outpaint:'Outpaint',compose:'Compose',paint:'Paint',faceswap:'Face Swap',controlnet:'ControlNet',room_3d:'Room 3D',upscale:'Upscale'})[mode] || mode; seatUploads(); syncAmbient(); alignHeader(); },
  };
}

export function applyStudioMaterial(root, theme) {
  const p=theme?.study;
  root.classList.toggle('ro-study-material',Boolean(p));
  if(!p) {
    for (const key of [...root.style]) if (key.startsWith('--studio-')) root.style.removeProperty(key);
    root.style.removeProperty('--forge-active-button-bg'); root.style.removeProperty('--forge-active-button-fg');
    return;
  }
  for(const [part, values] of Object.entries(p)) {
    if(!values || typeof values!=='object')continue;
    for(const [key,value] of Object.entries(values))root.style.setProperty(`--studio-${part}-${key}`,value);
  }
  root.style.setProperty('--studio-glyph-color', theme['--muted'] || p.button.color);
  const overlayText = theme.compose?.text || p.button.color;
  const rgb = overlayText.match(/[\d.]+/g)?.slice(0, 3).map(Number);
  const lightText = rgb?.length === 3 && (rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722) > 150;
  root.style.setProperty('--studio-overlay-background', lightText ? '#30372d' : '#dde1d5');
  root.style.setProperty('--studio-overlay-color', lightText ? '#b8bdae' : '#7a7f72');
  root.style.setProperty('--studio-overlay-text', lightText ? '#d8ddcf' : '#505747');
  root.style.setProperty('--btn-on-bg',p.active.image==='none'?p.active.background:p.active.image);
  root.style.setProperty('--btn-on-fg',p.active.color);
  root.style.setProperty('--btn-on-shadow',p.active.shadow);
  root.style.setProperty('--forge-active-button-bg',p.active.image==='none'?p.active.background:p.active.image);
  root.style.setProperty('--forge-active-button-fg',p.active.color);
}
