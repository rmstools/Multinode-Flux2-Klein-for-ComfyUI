// Local dictionaries only. No translation service or prompt changes.
export const LANGUAGES = [
  ['en','English'],['ru','Русский'],['zh','简体中文'],['es','Español'],
  ['de','Deutsch'],['it','Italiano'],['fr','Français'],['ja','日本語'],
  ['ar','العربية'],['hi','हिन्दी'],['pt-BR','Português (Brasil)'],
  ['ko','한국어'],['tr','Türkçe'],['id','Bahasa Indonesia'],
];
const STORAGE='rms.multinode.language.v1';
const supported=new Set(LANGUAGES.map(([id])=>id));
export function resolveLanguage(choice, preferred=globalThis.navigator?.languages || [globalThis.navigator?.language || 'en']) {
  if(choice!=='auto')return supported.has(choice)?choice:'en';
  for(const item of preferred){
    const code=String(item).toLowerCase().split(/[-_]/)[0];
    if(code==='pt')return 'pt-BR';
    if(supported.has(code))return code;
  }
  return 'en';
}
function savedChoice(){try{const v=localStorage.getItem(STORAGE);return v==='auto'||supported.has(v)?v:'en';}catch{return 'en';}}
let choice=savedChoice(), current='en', base=null, active=null, revision=0;
const listeners=new Set();
const load=id=>fetch(new URL(`./locales/${id}.json?v=20261128-hardware`,import.meta.url)).then(r=>{if(!r.ok)throw new Error(`Language ${id}: ${r.status}`);return r.json();});
const baseReady=load('en').then(data=>{base=data;return data;});
const textSources=new WeakMap();
const attributeSources=new WeakMap();
export function sourceAttribute(element,name){
  const value=element?.getAttribute(name)??'';
  const record=attributeSources.get(element)?.[name];
  return record&&value===record.output?record.source:value;
}
export function sourceText(value){
  if(value?.nodeType===1){
    const walker=document.createTreeWalker(value,NodeFilter.SHOW_TEXT);let result='';
    for(let node;node=walker.nextNode();){const record=textSources.get(node);result+=record&&node.data===record.output?record.source:node.data;}
    return result.trim();
  }
  return String(value??'').trim();
}
export function translate(value){
  const raw=String(value??''), source=raw.trim();
  const key=base?.sources[source];
  if(key)return raw.replace(source,active?.messages[key]??base.messages[key]??source);
  // Editor tooltips append keyboard shortcuts to the same visible tool name.
  const shortcut=source.match(/^(.+?)(\s+\([^()]+\))$/);
  if(shortcut&&base?.sources[shortcut[1]])return raw.replace(source,translate(shortcut[1])+shortcut[2]);
  const settings=source.match(/^(Text|Gradient|Brush|Rectangle|Line) Settings$/);
  if(settings)return translate('Settings')+' · '+translate(settings[1]);
  const axis=source.match(/^(Position|Rotation|Scale) ([XYZ])$/);
  if(axis)return translate(axis[1])+' '+axis[2];
  const removeLora=source.match(/^(Remove LoRA) (\d+)$/);
  if(removeLora)return translate(removeLora[1])+' '+removeLora[2];
  // Numbered help headings are assembled at runtime; keep the number intact.
  const numbered=source.match(/^(\d+\.\s+)(.+)$/);
  if(numbered&&base?.sources[numbered[2]])return numbered[1]+translate(numbered[2]);
  const count=source.match(/^(\d+) results$/);
  if(count)return count[1]+' '+translate('results');
  const history=source.match(/^(.+ · )(Earlier|Current)$/);
  if(history)return history[1]+translate(history[2]);
  return raw;
}
export async function setLanguage(value, persist=true){
  const ticket=++revision;
  const next=value==='auto'||supported.has(value)?value:'en';
  await baseReady;
  const language=resolveLanguage(next);
  const data=language==='en'?base:await load(language);
  if(ticket!==revision)return false;
  choice=next;current=language;active=data;
  if(persist)try{localStorage.setItem(STORAGE,choice);}catch{}
  listeners.forEach(fn=>fn());
  return true;
}
export const getLanguage=()=>({choice,language:current});
export function onLanguageChange(listener){listeners.add(listener);return()=>listeners.delete(listener);}
export const languageReady=setLanguage(choice,false).catch(error=>{
  console.warn('[Multinode] Language unavailable; using English.',error);
  current='en';active=base;listeners.forEach(fn=>fn());
});
globalThis.addEventListener?.('storage',event=>{
  if(event.key===STORAGE)setLanguage(savedChoice(),false).catch(console.warn);
});
globalThis.addEventListener?.('languagechange',()=>{
  if(choice==='auto')setLanguage('auto',false).catch(console.warn);
});

// Exact-match presentation adapter for the existing UI. Never translate values.
// Weak records retain source text across switches without retaining removed UI.
const protectedContent='[data-i18n-user],.ro-room-project-value,.ro-room-project-name,.ro-bridge-layer-name,.ro-layer-name,script,style,textarea,input,[contenteditable=true],[data-no-i18n],.ro-action-custom-label,.ro-action-description,.ro-dep-name,.ro-dep-path,.ro-dep-manual-file,.ro-gal-name,.ro-lb-name,.ro-recent-filename,.ro-ug-filename,.ro-result-filename,.ro-preset-name,.ro-user-card';
export function attachLocalization(root){
  // Editor Shadow DOM needs its own stylesheet; font registration stays in the document.
  const tree=root.getRootNode(), document=root.ownerDocument;
  for(const host of tree.host?[document.head,tree]:[document.head]){
    if(host.querySelector('link[data-rms-typography]'))continue;
    const link=document.createElement('link');link.rel='stylesheet';link.dataset.rmsTypography='';
    link.href=new URL('./ui_typography.css?v=20261015-header',import.meta.url).href;
    host.append(link);
  }
  const texts=textSources, attrs=attributeSources;
  let disposed=false,frame=0;
  const pending=new Set();
  const observe=()=>observer.observe(root,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['title','aria-label','placeholder']});
  const collect=records=>{
    for(const record of records){
      if(record.type==='childList'){
        for(const node of record.addedNodes)pending.add(node);
      }else pending.add(record.target);
    }
  };
  const observer=new MutationObserver(records=>{
    if(disposed)return;
    collect(records);
    if(pending.size&&!frame)frame=requestAnimationFrame(flush);
  });
  const matching=(scope,selector)=>[
    ...(scope.nodeType===1&&scope.matches(selector)?[scope]:[]),
    ...scope.querySelectorAll(selector),
  ];
  function localizeText(node){
    const parent=node.parentElement;
    if(!parent||parent.closest(protectedContent)||parent.closest('.rms-ic-layer-name,.rms-ic-text-font,.cs-font-picker,#rp-project-select option:not([value=""]),.rp-camera-item-name'))return;
    const previous=texts.get(node);
    const original=previous&&node.data===previous.output?previous.source:node.data;
    const output=translate(original);
    if(output!==node.data){
      // A missing option value implicitly uses its text; preserve that value.
      if(parent.tagName==='OPTION'&&!parent.hasAttribute('value'))parent.value=parent.textContent;
      node.data=output;
    }
    texts.set(node,{source:original,output});
  }
  function localize(scope){
    if(scope.nodeType===3){localizeText(scope);return;}
    if(scope.nodeType!==1)return;
    // Keep image/canvas geometry and the mode rail in their original positions.
    matching(scope,'.if-content,.if-head,.if-foot,.ro-language-setting').forEach(e=>{const dir=current==='ar'?'rtl':'ltr';if(e.dir!==dir)e.dir=dir;});
    matching(scope,'[data-language-choice]').forEach(select=>{if(!select.disabled&&select.value!==choice)select.value=choice;});
    const walker=document.createTreeWalker(scope,NodeFilter.SHOW_TEXT);
    for(let node;node=walker.nextNode();)localizeText(node);
    for(const el of matching(scope,'[title],[aria-label],[placeholder]')){
      if(el.closest('[data-no-i18n]'))continue;
      const records=attrs.get(el)||{};
      for(const name of ['title','aria-label','placeholder']){
        if(!el.hasAttribute(name))continue;
        const value=el.getAttribute(name),record=records[name];
        const source=record&&value===record.output?record.source:value;
        const output=translate(source);
        if(value!==output)el.setAttribute(name,output);
        records[name]={source,output};
      }
      attrs.set(el,records);
    }
  }
  function flush(){
    frame=0;
    if(disposed||!base){pending.clear();return;}
    collect(observer.takeRecords());
    observer.disconnect();
    try{
      // A counter, tooltip or new gallery card only needs its own subtree.
      // Collapse overlapping mutations; removed nodes must not be retained.
      for(const node of pending){
        if(!root.contains(node))continue;
        let ancestor=node.parentNode;
        while(ancestor&&!pending.has(ancestor))ancestor=ancestor.parentNode;
        if(!ancestor)localize(node);
      }
    }finally{pending.clear();observe();}
  }
  function refresh(){
    if(disposed||!base)return;
    cancelAnimationFrame(frame);frame=0;pending.clear();
    observer.disconnect();
    try{
      if(root.dataset.uiLanguage!==current)root.dataset.uiLanguage=current;
      if(root.lang!==current)root.lang=current;
      // Initial mount and an actual language switch still update all labels.
      localize(root);
    }finally{observe();}
  }
  listeners.add(refresh);
  languageReady.then(refresh);
  observe();
  return {refresh,dispose(){disposed=true;cancelAnimationFrame(frame);pending.clear();observer.disconnect();listeners.delete(refresh);}};
}

export function languageSetting(){
  const row=document.createElement('label');row.className='ro-language-setting';
  const caption=document.createElement('span');caption.textContent='Language';
  const select=document.createElement('select');select.className='ro-select';select.setAttribute('aria-label','Language');select.dataset.languageChoice='';
  for(const [value,title] of [['auto','Auto'],...LANGUAGES]){
    const option=document.createElement('option');option.value=value;option.textContent=title;
    if(value!=='auto')option.dataset.noI18n='';
    select.append(option);
  }
  select.value=choice;
  const error=document.createElement('small');error.setAttribute('role','status');
  select.addEventListener('change',async()=>{
    select.disabled=true;error.textContent='';
    try{await setLanguage(select.value);}catch(e){select.value=choice;error.textContent=translate('Could not load language. Try again.');console.warn(e);}
    finally{select.disabled=false;}
  });
  row.append(caption,select,error);return row;
}
