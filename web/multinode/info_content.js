import { dependenciesInfo } from './info_dependencies.js';
import { modelsInfo } from './info_models.js?v=20261128-hardware';
import { settingsInfo, fluxInfo, controlEntry } from './info_reference.js?v=20261128-upscale-input-info';
import { studioIcon } from './studio_icons.js';
// Pure guide content, shared by the live panel and release checks.
export const sections=[['models','Начни здесь','sparkle'],['overview','Навигация','circles-four'],['shortcuts','Хоткеи','keyboard'],['dependencies','Dependencies','stack'],['flux','More about FLUX.2','cube']];
const shortcuts=[
['Generate image',[['G','Generate image']],'Hover over the node or select it. G works on any keyboard layout, except while typing. Generation starts only when the Generate button is available. Holding G does not start it repeatedly.'],
['Редакторы',[['E','Открыть редактор / сохранить и закрыть']],'Наведи курсор на нод или выдели его. E работает на любой раскладке, кроме ввода текста. Зажатая клавиша не переключает редактор повторно.'],
['Интерфейс',[['F','Full screen on / off'],['1','Switch to 1 viewport'],['2','Switch to 2 viewports'],['Enter / Space','Нажать выбранную карточку или кнопку'],['↑ / ↓','Перейти к соседнему пункту открытого меню'],['Esc','Закрыть открытое меню или окно']],'Стрелки ↑ / ↓ работают внутри выбранного меню. В просмотре Generations стрелки ← / → переключают изображения.'],
['Inpaint / Outpaint / Face Swap',[['M','Включить или выключить кисть маски'],['Esc','Выключить кисть маски'],['C','Clear the mask · Inpaint / Face Swap Edit'],['Правая кнопка мыши','Стереть маску'],['Alt + right drag ↔','Размер кисти · Inpaint / Face Swap'],['Alt + right drag ↕','Мягкость кисти · Inpaint / Face Swap']],'M uses the English keyboard layout. C clears the mask in Inpaint / Face Swap Edit when no stroke is in progress. Alt + right drag requires an active mask brush in Inpaint / Face Swap.'],
['Compose & Paint',[['F2','<span>Layer name</span> · <span>Layers</span>'],['A / W','Выбрать / переместить'],['D','Деформировать'],['B / T','Кисть / текст'],['N','Создать пустой слой'],['Z / S','Вписать изображение / включить привязку'],['Ctrl/Cmd + Z','Отменить действие'],['Ctrl/Cmd + Y','Повторить действие'],['Ctrl/Cmd + J','Создать копию слоя'],['Ctrl/Cmd + I','Инвертировать маску слоя · только Compose'],['RMB','Add an excluding point · SAM Select'],['K','Toggle output-mask editing · Compose'],['C','Clear the output mask · Compose'],['Enter','Применить действие'],['Delete','Удалить выбранное'],['Esc','Отмена / снять выделение']],'In the editor, outside text fields. Compose: K toggles output-mask editing; C clears that mask only while editing it. Ctrl/Cmd+I inverts the selected layer mask.'],
['ControlNet',[['W / R','Переместить / повернуть'],['Shift + LMB','Потяни от точки: соединить с другой или создать новую в пустом месте.'],['Z','Вписать активный вид'],['Wheel / MMB','Масштаб / перемещение вида'],['Esc','Cancel the new connection']],'W и R — инструменты Rig. Клавиши работают вне текстовых полей.'],
['Room 3D',[['S','Включить / выключить привязку'],['Enter → ЛКМ / Enter','Завершить линию и выбрать сторону'],['A / W / R','Выбрать / переместить / повернуть'],['C','Список камер'],['Z','Вписать активный вид'],['Alt + W','Развернуть вид под курсором'],['Ctrl/Cmd + Z','Отменить действие'],['Ctrl/Cmd + Y','Повторить действие'],['Ctrl/Cmd + Z','Remove the last path point'],['Esc','Cancel object placement'],['MMB','Pan the 2D plan'],['Delete','Удалить выбранный объект'],['Esc','Отмена / снять выделение']],'Перед Z и Alt+W наведи курсор на нужный вид.'],
['Результаты и буфер обмена',[['Двойной клик','Открыть картинку для просмотра'],['← / →','Предыдущее / следующее изображение в Generations'],['Esc','Закрыть просмотр или панель Generations'],['Ctrl/Cmd + C','Скопировать картинку из вида под курсором'],['Ctrl/Cmd + V','Вставить картинку в слот или вид под курсором'],['Hold LMB','ControlNet: compare Reference Pose with the result'],['Hold LMB','Face Swap: compare Reference with the result'],['Release LMB','Restore the usual comparison']],'Наведи курсор на нужный слот или вид. Правый вид — только для результата.']
];
export const glyph=n=>`<i class="ph-fill ph-${n}" aria-hidden="true"></i>`;
const cardControls=[
  [
    "Карточки",
    "Choose a preset for the current mode. It fills the prompt with a ready-made instruction; Target supplies its details.",
    "stack"
  ],
  [
    "Target",
    "Name the object or change requested by the selected card. For example: sofa.",
    "crosshair"
  ],
  [
    "Target in / Target out",
    "For Replace, Target in names what to replace. Target out describes the replacement; it is optional when Reference already shows it.",
    "arrows-left-right"
  ],
  [
    "Custom prompt",
    "Write your own instruction in the prompt field. Select a card again to return to its preset instruction.",
    "edit-settings-24-filled"
  ],
  [
    "Save current prompt to card",
    "The + button saves the current instruction as a card for this mode.",
    "plus"
  ],
  [
    "Open folder",
    "Open the preset-card folder for the current mode. Your prompts.json replaces its bundled cards. Rename the file and reload the page to see new cards after an update.",
    "folder-open-filled"
  ]
];
export const areas=[
 ['Режимы','Вертикальная панель слева переключает десять режимов работы.',[2.5,8,9,56.8],'modes'],
 ['Исходники','Загрузчики находятся над настройками справа. Подписи и число слотов зависят от режима.',[78.5,8.8,18.5,11],'inputs'],
 ['Рабочий вид','Слева находится исходник или холст. Можно перетащить изображение или нажать небольшую кнопку загрузки.',[12,8,32.5,75],'workspace'],
 ['Результат','Правый вид показывает результат генерации. Загружать и перетаскивать сюда исходники нельзя. Use переносит результат в работу.',[45,8,32.5,75],'result'],
 ['Prompt & Cards','Поле внизу содержит инструкцию. Target уточняет предмет или изменение, когда это предусмотрено выбранной карточкой.',[12,83.8,85.5,12],'cards'],
 ['Open Edit','Some Multinode modes have an editor. Use it to prepare an image before generation: paint a mask, arrange layers or adjust a pose. When you are done, save your changes and close the editor.',[88,22.8,9,3.4],'editors'],
 ['Generations','Кнопка с картинками в правом верхнем углу открывает результаты и историю.',[95.5,3,2.25,3.6],'generations'],
 ['Generation settings','Параметры генерации расположены справа. Open Edit открывает инструменты; Save and close возвращает к настройкам.',[78,20.8,19.5,62.2],'generation'],
 ['Статистика','Загрузка CPU, RAM, GPU и VRAM, температура GPU. Помогает оценить нагрузку на компьютер.',[65,3.3,30,3],'statistics'],
 ['Node settings','Шестерёнка внизу слева открывает общие настройки, зависимости и Info.',[2.438,72.1,2.25,3.6],'node-settings'],
 ['Open workflow','Кнопка рядом с шестерёнкой открывает workflow текущего режима в отдельной вкладке ComfyUI для просмотра и редактирования.',[6.438,72.1,2.25,3.6],'workflow']
];
const cardsInfo=()=>`<h2>Prompt & Cards</h2><div class="if-setting-list">${cardControls.map(row=>controlEntry(...row)).join('')}</div>`;
const modesInfo=()=>`<h2>Начни с того, что хочешь сделать.</h2><p class="if-lead">Все режимы выбираются на панели слева. После выбора нод покажет нужные слоты и настройки.</p><div class="if-mode-list">${[
 ['Text to Image','Создать новую картинку по тексту. Исходник не нужен.','chat-text'],['Image to Image','Изменить загруженную картинку. При необходимости добавь образец в Reference.','images-square'],['Inpaint','Поменять только часть картинки. Загрузи исходник и закрась нужное место.','paint-brush'],['Outpaint','Дорисовать картинку за её краями. Выбери пропорции и место исходника в матрице.','frame-corners'],['Compose','Собрать несколько изображений в одну композицию. Слои настраиваются в редакторе.','stack'],['Paint','Нарисовать набросок, добавить текст или слои и получить по ним изображение.','pencil'],['Face Swap','Заменить лицо. Нужны основная картинка и образец лица.','user-circle'],['ControlNet','Задать позу или структуру будущей картинки через редактор.','person-arms-spread'],['Room 3D','Собрать комнату, расставить объекты и выбрать камеру.','house'],['Upscale','Увеличить картинку. Загрузи исходник и выбери итоговое разрешение.','arrows-out']].map(([t,p,i])=>`<article class="if-mode-row"><h3>${glyph(i)}<span>${t}</span></h3><p>${p}</p></article>`).join('')}</div><div class="if-callout">Не каждому режиму нужен Target или ручной промпт. Например, в Upscale главное — исходная картинка и настройки размера.</div>`;

const navigationControls={
 inputs:[
  ['Source','Source is the original image. Reference is an optional example of the replacement.','images'],
  ['Uploads','Context is the background scene; Reference layer is the image you want to add.','upload-simple']
 ],
 workspace:[
  ['Рабочий вид','Слева находится исходник или холст. Можно перетащить изображение или нажать небольшую кнопку загрузки.','images'],
  ['Zoom / pan','Use the wheel to zoom and the middle mouse button to pan.','arrows-out-cardinal','Wheel / MMB'],
  ['Copy / paste','Hover over the intended view or upload slot. The result view can be copied, but does not accept pasted images.','copy-outline','Ctrl/Cmd + C / Ctrl/Cmd + V']
 ],
 result:[
  ['Результат','Правый вид показывает результат генерации. Загружать и перетаскивать сюда исходники нельзя. Use переносит результат в работу.','image'],
  ['Full screen','Expand the result or return to two views. Available outside Edit. Generate and G keep this view open.','studio:arrows-out','F'],
  ['Compare','Toggle before/after comparison. Move across the image to move the dividing line.','copy-outline'],
  ['Hold LMB','While comparing in ControlNet or Face Swap, hold LMB to compare the loaded reference with the result. Release to restore the usual comparison.','hand','LMB'],
  ['Use','Click Use to take a generated image straight into your work. Or hold LMB and drag it into the desired slot. On the left viewport, Reference is at the top and Source at the bottom (Context in Compose), when the mode has both inputs.','arrow-u-up-left'],
  ['Copy','Hover over the result view to copy its image.','copy-outline','Ctrl/Cmd + C']
 ],
 generations:[
  ['Thumbnail size','Switch between compact and large thumbnails.','studio:grid-four'],
  ['Open folder','Open the output folder for the selected mode filter.','studio:folder-open'],
  ['Gallery view','Expand the gallery or return to the side panel.','studio:arrows-out'],
  ['Close Generations','Close the gallery. Esc also closes the current view.','studio:x-circle'],
  ['Current mode / All modes','Show results for this mode or all modes.','funnel'],
  ['Previous sessions','Include saved results from earlier sessions.','clock-counter-clockwise'],
  ['Masonry / Grid','In the expanded gallery: natural image proportions or an even grid.','studio:grid-four'],
  ['Preview','Double-click an image to enlarge it. Use ← / → to browse; Esc returns.','magnifying-glass'],
  ['Use','Click Use to take a generated image straight into your work. Or hold LMB and drag it into the desired slot. On the left viewport, Reference is at the top and Source at the bottom (Context in Compose), when the mode has both inputs.','arrow-u-up-left'],
  ['Image folder','Open the folder containing this image.','studio:folder-open'],
  ['Delete image permanently','Delete the file after confirmation.','studio:trash'],
  ['Load more','Show the next group of results.','plus']
 ],
 editors:[
  ['Editors','Some Multinode modes have an editor. Use it to prepare an image before generation: paint a mask, arrange layers or adjust a pose. When you are done, save your changes and close the editor.','pencil-simple'],
  ['Open Edit / Save and close','Hover over the node or select it, then press E. It opens the available editor, or saves and closes the active one. Letter shortcuts do not run while typing.','keyboard','E'],
  ['Outpaint / Upscale','These modes use Generation settings directly; they have no separate Edit window. Their maps are included here too.','sliders-horizontal']
 ],
 statistics:[['CPU / RAM','CPU load and system memory use, including other running programs.','cpu'],['GPU / VRAM','GPU load, video memory use and temperature. These figures change during generation.','chart-line']],
 'node-settings':[
  ['Node settings','Шестерёнка внизу слева открывает общие настройки, зависимости и Info.','gear'],
  ['Language','Choose the interface language. Prompts and your content stay unchanged.','translate'],
  ['Folder shortcuts','Create or open shortcuts for ComfyUI, Models, Output and Custom nodes.','folder-open-filled'],
  ['Reset flags / Restart ComfyUI','Reset supported launch flags or restart ComfyUI. Save your work first.','arrow-clockwise'],
  ['Low VRAM','May help with memory stalls by disabling Dynamic VRAM. Can be slower; restart ComfyUI after changing it.','cpu'],
  ['Export / Import','Back up or restore your preset cards.','stack'],
  ['Contacts','Copy the email address or open the RMS Tools Reddit and Civitai profiles.','envelope']
 ],
 workflow:[['Open workflow','Кнопка рядом с шестерёнкой открывает workflow текущего режима в отдельной вкладке ComfyUI для просмотра и редактирования.','git-branch']]
};
export function navigationDetails(id){
 if(id==='cards')return cardsInfo();
 if(id==='modes')return modesInfo();
 if(id==='generation')return settingsInfo();
 const area=areas.find(item=>item[3]===id);
 const rows=navigationControls[id];
 const heading=id==='editors'?`<div class="if-editor-tabs"><button class="if-editor-entry" data-editor-open>${studioIcon('arrow-right')}<span>Open</span></button></div>`:`<h2>${area[0]}</h2>`;
 return `${heading}<div class="if-setting-list">${rows.map(row=>controlEntry(...row)).join('')}</div>`;
}
export function navigationInfo(){
 return `<div class="if-navigation"><div class="if-navigation-tabs" aria-label="Workspace areas">${areas.map(([title,,rect,id],i)=>`<button data-navigation="${id}" data-rect="${rect.join(',')}" aria-pressed="${i===0}"><span>${title}</span></button>`).join('')}</div><div class="if-navigation-stage"></div></div>`;
}
export const content={
 models:()=>modelsInfo,
 dependencies:dependenciesInfo,
 overview:navigationInfo,
 shortcuts:()=>`<h2>Клавиши, которые экономят время.</h2><p class="if-lead">Они работают в своём режиме или редакторе. Когда пишешь текст, буквенные команды инструментов не нужны. Ctrl/Cmd — это Ctrl на Windows или Command на macOS.</p><div class="if-key-groups">${[
  [shortcuts[4]], [shortcuts[6]],
  [shortcuts[5],['Multinode',[...shortcuts[0][1],...shortcuts[1][1],...shortcuts[2][1]],'G, E, F: наведи курсор на нод или выдели его. F работает вне Edit.']],
  [shortcuts[3],shortcuts[7]]
 ].map(groups=>`<div class="if-key-column">${groups.map(([t,rows,note])=>`<section class="if-key-group"><h3>${t}</h3><dl>${rows.map(([k,a])=>`<div><dt>${a}</dt><dd><kbd>${k}</kbd></dd></div>`).join('')}</dl><p>${note}</p></section>`).join('')}</div>`).join('')}</div>`,
 flux:fluxInfo
};
