import { studioIcon } from './studio_icons.js';
import { sections, content, glyph, areas, navigationDetails } from './info_content.js?build=20261128-hardware';
import { editorPage, editorsInfo, mapImage } from './info_reference.js?v=20261128-upscale-input-info';
import { dependencyDetails, dependencyGuide } from './info_dependencies.js';

// The guide is presentation only; generation state stays owned by Multinode.
export function createInfoGuide({root, onClose, onBack}) {
  if (!document.getElementById('rms-info-guide-css')) {
    const link=document.createElement('link');
    link.id='rms-info-guide-css'; link.rel='stylesheet';
    link.href=new URL('./info_guide.css?v=20261128-back-settings',import.meta.url).href;
    document.head.append(link);
  }
const panel=document.createElement('section');panel.className='if-panel ro-info-atlas';panel.hidden=true;panel.dataset.variant='atlas';panel.setAttribute('role','dialog');panel.setAttribute('aria-label','Multinode Info');panel.innerHTML='<header class="if-head"><div><span class="if-mark">'+glyph('info')+'</span><div><h1>Info</h1><small>Визуальный атлас</small></div></div><button class="if-close" aria-label="Close Info">'+studioIcon('panel-close')+'</button></header><div class="if-shell"><nav class="if-nav" aria-label="Guide sections"></nav><div class="if-content" tabindex="0"></div></div><footer class="if-foot"><span>Multinode / Визуальный атлас</span><span>Прокрути, чтобы увидеть дальше · Esc — закрыть</span></footer>';root.append(panel);
let topic='models';
const actions=document.createElement('div');actions.className='if-head-actions';
const closeButton=panel.querySelector('.if-close');closeButton.before(actions);
if(onBack){
 const back=document.createElement('button');back.className='if-back';
 back.type='button';back.title='Settings';back.setAttribute('aria-label','Settings');
 back.innerHTML=glyph('arrow-left');back.onclick=()=>{close();onBack();};actions.append(back);
}
actions.append(closeButton);
const nav=panel.querySelector('.if-nav'),body=panel.querySelector('.if-content');
function selectNavigation(id, enterEditor=false){
 const area=areas.find(item=>item[3]===id);
 body.querySelectorAll('.if-navigation-tabs [data-navigation]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.navigation===id)));
 const stage=body.querySelector('.if-navigation-stage');
 if(id==='editors'&&enterEditor){
  stage.innerHTML=editorsInfo();
 }else{
  stage.innerHTML=`<div class="if-navigation-body"><div class="if-navigation-overview">${mapImage('workspace')}</div><section class="if-navigation-detail" data-detail="${id}" tabindex="0" aria-label="Selected area">${navigationDetails(id)}</section></div>`;
  const [x,y,w,h]=area[2];
  stage.querySelector('.if-highlight').style.cssText=`left:${x}%;top:${y}%;width:${w}%;height:${h}%`;
 }
 body.scrollTop=0;
 bind();
}
function bind(){
 const open=body.querySelector('[data-editor-open]');
 if(open)open.onclick=()=>{
  selectNavigation('editors',true);
  body.querySelector('[data-navigation-back]').focus({preventScroll:true});
 };
 const back=body.querySelector('[data-navigation-back]');
 if(back)back.onclick=()=>{
  selectNavigation('editors');
  body.querySelector('[data-editor-open]').focus({preventScroll:true});
 };
 body.querySelectorAll('[data-navigation]').forEach(button=>button.onclick=()=>{
  if(topic!=='overview')showTopic('overview');
  selectNavigation(button.dataset.navigation);
 });
 body.querySelectorAll('[data-topic]').forEach(b=>b.onclick=()=>showTopic(b.dataset.topic));
 body.querySelectorAll('[data-editor]').forEach(b=>b.onclick=()=>{
  const id=b.dataset.editor;
  body.querySelector('.if-editor-detail').innerHTML=editorPage(id);
  bind();
  body.querySelector(`[data-editor="${id}"]`).focus({preventScroll:true});
 });
 body.querySelectorAll('.if-map').forEach(map=>{
  const buttons=[...map.querySelectorAll('[data-area]')];
  const select=button=>{
   const [x,y,w,h]=button.dataset.rect.split(',').map(Number);
   map.querySelector('.if-highlight').style.cssText=`left:${x}%;top:${y}%;width:${w}%;height:${h}%`;
   const image=map.querySelector('.if-map-image img');
   if(button.dataset.image&&image.src!==button.dataset.image)image.src=button.dataset.image;
   buttons.forEach(tab=>tab.setAttribute('aria-pressed',String(tab===button)));
   map.querySelectorAll('[data-map-note]').forEach(note=>note.hidden=note.dataset.mapNote!==button.dataset.area);
   map.querySelector('.if-map-description').scrollTop=0;
  };
  buttons.forEach(button=>button.onclick=()=>select(button));
  select(buttons.find(button=>button.getAttribute('aria-pressed')==='true')||buttons[0]);
 });
 bindDependencies();
}
function bindDependencies(){
 body.querySelectorAll('[data-dependency]').forEach(button=>button.onclick=()=>{
  const id=button.dataset.dependency;
  if(!dependencyGuide.some(item=>item.id===id))return;
  body.querySelectorAll('.if-dependency-index [data-dependency]').forEach(item=>item.setAttribute('aria-pressed',String(item.dataset.dependency===id)));
  const detail=body.querySelector('.if-dependency-detail');
  const fromDetail=detail.contains(button);
  detail.innerHTML=dependencyDetails(id);
  if(fromDetail){detail.tabIndex=-1;detail.focus({preventScroll:true});}
  bindDependencies();
 });
}
function showTopic(id){topic=id;nav.querySelectorAll('button').forEach(b=>b.setAttribute('aria-current',String(b.dataset.topic===id)));body.innerHTML=content[id]();body.scrollTop=0;if(id==='overview')selectNavigation('modes');else bind()}
sections.forEach(([id,label,icon])=>{const b=document.createElement('button');b.dataset.topic=id;b.innerHTML=glyph(icon)+'<span>'+label+'</span>';b.onclick=()=>showTopic(id);nav.append(b)});

let returnFocus=null;
function close(){
  if(panel.hidden)return;
  panel.hidden=true;
  onClose?.();
  if(returnFocus?.isConnected)returnFocus.focus({preventScroll:true});
}
panel.querySelector('.if-close').addEventListener('click',close);
panel.addEventListener('keydown',event=>{
  if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close();}
});
return {
  panel,
  open(){returnFocus=document.activeElement;panel.hidden=false;showTopic('models');panel.querySelector('.if-close').focus({preventScroll:true});},
  close,
  get isOpen(){return !panel.hidden;},
  dispose(){panel.remove();returnFocus=null;}
};
}
