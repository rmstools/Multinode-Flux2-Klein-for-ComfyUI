import { fluxChart } from './info_flux.js?v=20261115-model-links';
import { studioIcon } from './studio_icons.js';
// Presentation only; generation controls remain owned by their modes.
const assets=new URL('./info-assets/',import.meta.url).href;
const definitions=rows=>`<dl class="if-definitions">${rows.map(([name,text])=>`<div><dt>${name}</dt><dd>${text}</dd></div>`).join('')}</dl>`;
const copy={
  "flux": "More about FLUX.2",
  "fluxLead": "FLUX.2 is a family of models with different sizes and purposes. Base versions are a good starting point for LoRA training and fine-tuning. Distilled versions are designed for fast everyday generation and editing with just a few steps.",
  "main": "Main choice",
  "alt": "Alternative",
  "mainNote": "Our main setup uses Klein 9B Distilled and the Qwen3 8B text encoder in INT8 ConvRot. It offers strong image quality with manageable VRAM use. Start here if your hardware allows it.",
  "altNote": "For limited VRAM, try Klein 9B Distilled GGUF Q4_K_M with Qwen3 8B GGUF Q4_K_M, or the smaller Q3_K_M. Results can be close to INT8, though fine details may differ. This setup can reduce VRAM use, but may run slower and use more RAM.",
  "choiceNote": "For Multinode, we chose Klein 9B Distilled as our balance of quality, speed and hardware requirements. 4B is lighter, but we prefer 9B for the quality of our editing tasks. The larger Dev 32B branch needs considerably more memory.",
  "memoryNote": "In our RTX 3090 tests, Q4_K_M + Qwen3 Q3_K_M reduced peak VRAM by about 28–48% compared with the INT8 pair. Savings depend on the mode, resolution and RAM offloading; other GPUs may show a smaller difference.",
  "next": "Generation settings"
};
export const settingsLessons=[
  {
    "title": "Generation settings",
    "icon": "sliders-horizontal",
    "intro": "Shared controls are explained once. Each mode shows only the controls it supports.",
    "rows": [
      [
        "Width",
        "Width of the working canvas in pixels.",
        "arrows-horizontal"
      ],
      [
        "Height",
        "Height of the working canvas in pixels.",
        "arrows-vertical"
      ],
      [
        "Aspect ratio",
        "Width-to-height ratio of the working canvas.",
        "ratio-preview"
      ],
      [
        "Output size",
        "Output long edge in pixels. Original keeps the source size.",
        "resize"
      ],
      [
        "Sampler size",
        "Generated crop long edge. Source size stays unchanged.",
        "resize"
      ],
      [
        "Steps",
        "Number of sampling steps. More steps take longer.",
        "steps"
      ],
      [
        "Context area",
        "How much surroundings the model sees around the mask.",
        "binoculars"
      ],
      [
        "Batch",
        "Images queued per Generate click.",
        "copy-outline"
      ],
      [
        "Seed",
        "Random changes the seed; Fixed reuses it.",
        "shuffle"
      ],
      [
        "Snap",
        "Center crop to multiples of 16 pixels. Off restores the full frame.",
        "crop"
      ],
      [
        "Metadata",
        "Save settings in the image for later reuse.",
        "note"
      ],
      [
        "Mask expand",
        "Expand the painted mask before generation.",
        "selection-plus"
      ],
      [
        "Mask blend",
        "Soften the mask edge for a smooth blend.",
        "drop"
      ],
      [
        "Open Edit / Save and close",
        "Open the editor; save and close to apply changes.",
        "pencil-simple",
        "E"
      ],
      [
        "Generate / Stop",
        "Start or stop generation. Close the editor first.",
        "studio:magic-wand",
        "G · Generate"
      ]
    ]
  },
  {
    "title": "Inpaint",
    "mode": "inpaint",
    "intro": "Поменять только часть картинки. Загрузи исходник и закрась нужное место.",
    "rows": [
      [
        "Brush size",
        "Diameter of the mask brush.",
        "paint-brush"
      ],
      [
        "Brush softness",
        "Softness of the painted brush edge.",
        "drop"
      ],
      [
        "Mask display opacity",
        "Visibility of the mask overlay; does not change generation.",
        "eye"
      ],
      [
        "Keep mask after generation",
        "Keep the mask for another run; off clears it after a successful batch.",
        "check-square"
      ]
    ]
  },
  {
    "title": "Outpaint",
    "mode": "outpaint",
    "intro": "Дорисовать картинку за её краями. Выбери пропорции и место исходника в матрице.",
    "rows": [
      [
        "Anchor",
        "Place the source in the centre, at an edge or in a corner.",
        "grid-nine"
      ],
      [
        "Feather",
        "Soften the join between the source and the extended image.",
        "feather"
      ],
      [
        "T / B / L / R",
        "Extend the top, bottom, left or right edge in pixels.",
        "arrows-out"
      ]
    ]
  },
  {
    "title": "ControlNet",
    "mode": "controlnet",
    "intro": "Задать позу или структуру будущей картинки через редактор.",
    "rows": [
      [
        "Reference Pose",
        "Source is the image being changed. Reference Pose supplies the pose or depth guide.",
        "images"
      ],
      [
        "Rig",
        "Use joints and their connections to guide the pose. Edit them in Open Edit.",
        "person-arms-spread"
      ],
      [
        "Depth",
        "Use a depth map to guide the scene structure. Choose a LoRA compatible with this mode.",
        "stack"
      ],
      [
        "Detect body",
        "Include body landmarks in the pose guide.",
        "person"
      ],
      [
        "Detect hands",
        "Include hand and finger landmarks in the pose guide.",
        "hand"
      ],
      [
        "Detect face",
        "Include facial landmarks in the pose guide.",
        "smiley"
      ],
      [
        "Remove depth bg",
        "Remove the background from the depth guide.",
        "selection-background"
      ],
      [
        "Skeleton opacity",
        "Visibility of the skeleton overlay in the editor.",
        "eye"
      ],
      [
        "Background",
        "Opacity of the background in the Depth map.",
        "selection-background"
      ],
      [
        "Blur",
        "Blur applied to the Depth map.",
        "drop"
      ],
      [
        "Reference opacity",
        "Opacity of the reference image beneath the guide.",
        "eye"
      ]
    ]
  },
  {
    "title": "Room 3D",
    "mode": "room_3d",
    "intro": "Собрать комнату, расставить объекты и выбрать камеру.",
    "rows": [
      [
        "Project",
        "Choose a saved Room 3D scene.",
        "folder-open"
      ],
      [
        "Save",
        "Save changes to the current Room 3D project.",
        "studio:floppy-disk"
      ],
      [
        "New project",
        "Create a new named Room 3D scene.",
        "studio:file-plus"
      ],
      [
        "Duplicate project",
        "Create an independent copy of the selected project.",
        "studio:copy"
      ],
      [
        "Rename project",
        "Change the selected project name.",
        "studio:pencil-simple"
      ],
      [
        "Delete project",
        "Delete the selected saved project after confirmation.",
        "studio:trash"
      ],
      [
        "Import project",
        "Open a saved .rmsroom project archive.",
        "studio:upload-simple"
      ],
      [
        "Export project",
        "Save the project as a .rmsroom archive for transfer.",
        "studio:download-simple"
      ],
      [
        "Projects folder",
        "Open the directory containing saved Room 3D projects.",
        "studio:folder-open"
      ],
      [
        "Export scene",
        "Export scene geometry as OBJ + MTL or GLB.",
        "studio:cube"
      ]
    ]
  },
  {
    "title": "Upscale",
    "mode": "upscale",
    "intro": "Enlarge a source image. 6K and 8K are experimental: they need more resources and may change fine detail.",
    "rows": [
      [
        "Input size",
        "Image size sent to the upscaler. The fewer clear details it receives, the more it tends to invent. At 512 it usually adds more new detail; at 1024 the result stays closer to the original.",
        "resize"
      ],
      [
        "Choose folder",
        "Process a folder of source images instead of loading each one manually.",
        "folder-open-filled"
      ],
      [
        "Source folder",
        "Save upscaled images beside their source files. Available only when the original folder is known.",
        "folder-open"
      ],
      [
        "Keep name",
        "Use the original name with an added (upscale) suffix. Existing files are not overwritten.",
        "text-t"
      ]
    ]
  }
];

export const fluxTerms=[
  [
    "4B / 9B / 32B",
    "Roughly how many billions of parameters the model has. Like different-sized engines, they need different resources."
  ],
  [
    "Base / Distilled",
    "Base is mainly for fine-tuning and training LoRAs. It can generate images too, but takes more steps. For everyday work in Multinode, choose Distilled: it finishes in fewer steps."
  ],
  [
    "KV",
    "A distilled 9B variant that reuses reference calculations between steps. An editing optimisation, not a quantization."
  ],
  [
    "BF16 / FP8 / INT8 / NVFP4",
    "Ways to store model numbers. Roughly like keeping more or fewer decimal places: smaller files may lose accuracy."
  ],
  [
    "GGUF · Q8 → Q4 → Q2",
    "GGUF is a file format with its own quantizations. Fewer bits usually means a smaller file. Q4_K_M is a recipe, not the same thing as NVFP4."
  ],
  [
    "GB ≠ VRAM",
    "File size is not GPU memory use. Text encoder, VAE, image size and the workflow need memory too."
  ],
  [
    "API",
    "Runs on provider servers. These weights are not available here for local download."
  ]
];

export function mapImage(image){
 const url=`${assets}${image}.png?v=20261128-info-frames`;
 return `<div class="if-map-image"><img src="${url}" alt="Multinode"><div class="if-highlight" aria-hidden="true"></div></div>`;
}
const saveControls=[['Save and close','Apply your edits and return to generation settings.','pencil-simple','E']];
const brushControls=[
 ['Brush size','Diameter of the mask brush.','paint-brush','Alt + RMB ↔'],
 ['Brush softness','Softness of the painted brush edge.','drop','Alt + RMB ↕'],
 ['Mask display opacity','Visibility of the mask overlay; does not change generation.','eye']
];
const maskTools=[
 ['Brush','Paint the area to change.','paint-brush','LMB'],
 ['Eraser','Erase part of the mask.','eraser','RMB'],
 ['Clear mask','Remove the whole mask. Available when no stroke is in progress.','studio:trash','C']
];
const layerControls=[
 ['Context Mask','Paint which parts of the composition generation may change.','broom','K · Compose'],
 ['Clear context mask','Clear this mask while Context Mask editing is active.','studio:trash','C · Compose'],
 ['Properties','Open position, size, rotation, opacity and blend settings for the selected layer.','sliders-horizontal'],
 ['Save PNG','Save the assembled image to disk. This is separate from saving and closing the editor.','studio:floppy-disk'],
 ['Open folder','Open the folder used by Save PNG.','folder-open-filled'],
 ['Duplicate','Make a copy of the selected layer.','copy-outline','Ctrl/Cmd + J'],
 ['Empty Layer','Add a transparent layer for drawing.','stack-plus','N'],
 ['Layers','Click to select; drag to reorder; the eye toggles visibility. Double-click the name or press F2 to rename.','stack','F2'],
 ['Layer mask','Click the mask thumbnail to paint where this layer is visible. In Compose, invert the active layer mask with Ctrl/Cmd + I.','selection','Ctrl/Cmd + I · Compose']
];
const composeTools=[
 ['Select','Select objects on the canvas. Hold the tool button to choose rectangular selection.','cursor','A'],
 ['Move','Move the selected object.','arrows-out-cardinal','W'],
 ['Brush','Draw on a layer or its selected mask.','paint-brush','B'],
 ['Remove BG','Remove the selected image background using the chosen RMBG model.','selection-background'],
 ['Lasso','Draw a freehand selection.','selection'],
 ['SAM Select','Select an object with points or a box using the segmentation model.','magic-wand'],
 ['Add an excluding point · SAM Select','Right-click the area to exclude it from the selection.','magic-wand','RMB'],
 ['Line','Place points to draw a line; Enter finishes it. Hold the tool button for Rectangle.','line-segment','Enter'],
 ['Deform','Reshape the selected layer with handles.','bounding-box','D'],
 ['Mirror','Flip the layer horizontally; hold the button for the vertical option.','flip-horizontal'],
 ['Crop','Crop the selected layer. Enter applies; Esc cancels.','crop','Enter / Esc'],
 ['Gradient','Draw a colour or transparency transition.','circle-half'],
 ['Text','Add or edit text on the canvas.','text-t','T']
];
const viewControls=[
 ['Undo / Redo','Step back or restore a change inside this editor.','arrow-u-up-left','Ctrl/Cmd + Z / Ctrl/Cmd + Y'],
 ['Fit','Fit the whole canvas into the view.','arrows-in','Z'],
 ['Framing','Set the output frame. Enter applies; Esc cancels and returns to Select. The accent reset icon restores the full frame.','crop','Enter / Esc'],
 ['Snap','Toggle snapping while positioning objects.','magnet','S']
];
const composeAreas=[
 ['Canvas','Arrange pictures and see the composition here.',[12,8,53.5,89.4],[
  ['Zoom / pan','Use the wheel to zoom and the middle mouse button to pan.','arrows-out-cardinal','Wheel / MMB'],
  ['Selection','Select a layer or draw a selection with Lasso or rectangular selection. Esc clears the selected area.','selection','Esc'],
  ['Delete','Delete the selected object or selected content.','studio:trash','Delete']]],
 ['Tools','Pick a tool, then work on the canvas. Some buttons reveal another tool when held.',[67.25,8,9.75,32.6],composeTools],
 ['Tool settings','The options here follow the active tool.',[68.375,41.2,7.5,34.4],[
  ['Colour','Choose a colour in the palette, enter HEX or sample it with the eyedropper.','palette'],
  ['Size / Soft / Opacity','Set brush diameter, edge softness and stroke opacity. The lock keeps softness in pixels when size changes.','paint-brush'],
  ['Text / Shapes','Text shows font and size; shapes show fill and outline options.','text-t'],
  ['Background colour','Change the canvas background colour.','square']]],
 ['Uploads','Context is the background scene; Reference layer is the image you want to add.',[78.5,8.8,18.5,11],[
  ['Upload / paste','Click or drop a file into a slot. Hover over the intended slot before pasting an image.','upload-simple','Ctrl/Cmd + V']]],
 ['Layers','The toolbar manages masks, layer properties and image files. The list below controls layer order and visibility.',[78.5,28,18.5,16.9],layerControls],
 ['Save and close','Apply your edits and return to generation settings.',[88,22.8,9,3.4],saveControls],
 ['View and history','These controls affect the canvas view and editor history.',[67.25,83,9.75,14.4],viewControls]
];
export const editorGroups=[
 {id:'compose',title:'Compose',image:'compose-edit',areas:composeAreas},
 {id:'paint',title:'Paint',image:'paint-edit',areas:[
  composeAreas[0],
  ['Tools',composeAreas[1][1],[67.25,8,9.75,27.4],composeTools.filter(row=>!['Remove BG','SAM Select','Add an excluding point · SAM Select'].includes(row[0]))],
  ['Tool settings',composeAreas[2][1],[68.375,36,7.5,34.4],composeAreas[2][3]],
  ['Layers',composeAreas[4][1],[78.5,15.2,18.5,14.5],layerControls.map(([name,text,icon,key])=>[name,name==='Layer mask'?'Click the mask thumbnail to paint where this layer is visible.':text,icon,['Context Mask','Clear context mask','Layer mask'].includes(name)?'':key])],
  ['Save and close',composeAreas[5][1],[88,10,9,3.4],saveControls],
  ['View and history',composeAreas[6][1],[67.25,80.4,9.75,17],[...viewControls,['Canvas size','Set the drawing canvas dimensions.','resize']]]
 ]},
 {id:'inpaint',title:'Inpaint',image:'inpaint-overview',areas:[
  ['Mask canvas','Paint over the part you want to change. The rest of the image stays outside the mask.',[12,8,65.5,89.4],[maskTools[0],maskTools[1]]],
  ['Uploads','Source is the original image. Reference is an optional example of the replacement.',[78.5,8.8,18.5,11],composeAreas[3][3]],
  ['Mask tools','Choose the brush, eraser or clear the mask.',[78.5,27.6,18.5,3.2],maskTools],
  ['Brush settings','Adjust the brush size, edge softness and mask display opacity.',[78.5,32.2,18.5,10.2],brushControls],
  ['Keep mask','Keep the painted area after generation to try another result.',[78.5,47.1,18.5,2],[settingsLessons[1].rows[3]]],
  ['Save and close',composeAreas[5][1],[88,22.8,9,3.4],saveControls]
 ]},
 {id:'outpaint',title:'Outpaint',image:'outpaint-overview',areas:[
  ['Anchor','Outpaint is configured here, without a separate Edit window.',[88,8.8,9,11],[['Anchor','Place the source in the centre, at an edge or in a corner.','arrows-out-cardinal']]],
  ['Feather','Soften the join between the source and the extended image.',[79.25,36.2,16.875,5],settingsLessons[2].rows],
  ['Canvas','Choose the final canvas size and the space to add around the source.',[79.25,26.2,16.875,10],settingsLessons[0].rows.slice(0,3)]
 ]},
 {id:'faceswap',title:'Face Swap',image:'faceswap-overview',areas:[
  ['Mask canvas','Mark the face area to replace or correct the automatically detected mask.',[12,8,65.5,89.4],[maskTools[0],maskTools[1]]],
  ['Uploads','Source is the target picture; Reference supplies the new face.',[78.5,8.8,18.5,11],composeAreas[3][3]],
  ['Auto / Manual mask','Choose how to define the replacement area.',[78.5,27.6,18.5,3.2],[
   ['Auto mask','Detect the face in Source automatically. Use the available face controls to adjust the area.','scan'],
   ['Manual mask','Paint or correct the replacement area yourself.','paint-brush']]],
  ['Mask tools','Choose the brush, eraser or clear the mask.',[78.5,32.2,18.5,3.2],maskTools],
  ['Brush settings','Adjust the brush size, edge softness and mask display opacity.',[78.5,36.8,18.5,10.2],brushControls],
  ['Save and close',composeAreas[5][1],[88,22.8,9,3.4],saveControls]
 ]},
 {id:'controlnet',title:'ControlNet',image:'control-editor-map',areas:[
  ['Editor view','Inspect the reference and edit the pose in Rig mode. Depth uses a map of the scene depth.',[12,8,65.25,89.4],[
   ['Connect joints','Drag from a joint to connect to another joint, or release in empty space to add one. Esc cancels the new connection.','person-arms-spread','Shift + LMB / Esc'],
   ['Zoom / pan','Use the wheel to zoom and the middle mouse button to pan.','arrows-out-cardinal','Wheel / MMB'],
   ['Fit','Fit the active view.','arrows-in','Z']]],
  ['Uploads','Source is the picture to change; Reference Pose supplies the pose or structure.',[78.5,8.8,18.5,11],[settingsLessons[3].rows[0],...composeAreas[3][3]]],
  ['Rig / Depth','Choose how to guide the image: editable pose points or a depth map.',[78.5,27.6,18.5,3.2],settingsLessons[3].rows.slice(1,3)],
  ['Pose tools','Move or rotate the selected pose part in Rig mode.',[78.5,32.2,18.5,3.2],[
   ['Move','Drag pose points to change their position.','arrows-out-cardinal','W'],
   ['Rotate','Rotate the selected pose part.','studio:one-third-rotation-two-tone','R']]],
  ['Opacity','Adjust the visibility of the skeleton and reference separately.',[78.5,36.8,18.5,6.6],[
   settingsLessons[3].rows[7],settingsLessons[3].rows[10]]],
  ['Detection','Choose which landmarks to extract from the reference.',[78.5,44,18.5,12.3],settingsLessons[3].rows.slice(3,6)],
  ['Recompute','Recalculate the active guide from the reference using the current settings. This replaces manual pose edits.',[85.75,22.8,1.875,3.4],[]],
  ['Save and close',composeAreas[5][1],[88,22.8,9,3.4],saveControls],
  ['Depth settings','These controls appear when Depth is selected.',[78.5,32.2,18.5,18.5],[['Depth opacity','Opacity of the active Depth guide in the editor.','eye'],...['Background','Blur','Reference opacity','Remove depth bg'].map(name=>settingsLessons[3].rows.find(row=>row[0]===name))],'control-depth-map']
 ]},
 {id:'room',mode:'room_3d',title:'Room 3D',image:'room_3d-edit',areas:[
  ['2D plan','Build walls and place objects from above. Load a floor plan and set its scale first.',[12,8,32.5,89.4],[
   ['Select / Move / Rotate','Select and transform plan objects.','arrows-out-cardinal','A / W / R'],
   ['Snap','Toggle snapping on the plan.','magnet','S'],
   ['Pan the 2D plan','Use the wheel to zoom and the middle mouse button to pan.','arrows-out-cardinal','MMB'],
   ['Remove the last path point','While drawing a floor, ceiling or furniture outline, undo removes its last point.','arrow-u-up-left','Ctrl/Cmd + Z'],
   ['Cancel object placement','Cancel the object being placed and return to Select.','cursor','Esc'],
   ['Finish a wall','Press Enter to finish the line, then click or press Enter to choose its side.','wall','Enter → LMB / Enter'],
   ['Fit / expand view','Hover over the 2D view first.','arrows-out','Z / Alt + W']]],
  ['3D view','See the room in volume and choose the camera composition.',[45,8,32.5,89.4],[
   ['Camera navigation','Drag with LMB to orbit, MMB to pan, or RMB to zoom. The wheel also zooms.','video-camera'],
   ['Fit / expand view','Hover over the 3D view first.','arrows-out','Z / Alt + W'],
   ['Cameras','Open the camera list.','video-camera','C']]],
  ['Editor modes','Seven sections organise the Room 3D controls.',[78.5,14,18.5,2.6],[
   ['Plan controls','Load a plan, set its scale and adjust the plan display.','ruler'],
   ['Building tools','Create walls, floor, ceiling, windows, doors and openings.','wall'],
   ['Primitives','Place furniture and simple shapes in the room.','armchair'],
   ['Cameras','Create cameras and adjust the shot.','video-camera','C'],
   ['Color','Set object and geometry colours.','palette'],
   ['Display Mode','Choose the preview style and options for edges, skirting, curtains and snapping.','cube'],
   ['Info','Open the detailed Room 3D instructions.','info']]],
  ['Active controls','Tools and object parameters change with the selected Room 3D section.',[78.5,17.4,18.5,8.4],[
   ['Building tools','Create walls, floor, ceiling, windows, doors and openings.','wall'],
   ['Selection','Select an object to adjust its dimensions and position. Delete removes it; Esc cancels the active action or clears selection.','cursor','Delete / Esc']]],
  ['View and history','Optional Settings and the arrows below affect the current editor.',[78.5,26.8,18.5,16.5],[
   ['Optional Settings','Open view options such as Camera View and Ceiling Display as Box.','gear'],
   ['Undo / Redo','Step back or restore a change inside this editor.','arrow-u-up-left','Ctrl/Cmd + Z / Ctrl/Cmd + Y']]],
  ['Save and close',composeAreas[5][1],[88,10,9,3.4],saveControls],
  ['Projects','After closing Edit, manage saved scenes in Generation settings.',[79.25,13.4,16.875,10],settingsLessons[4].rows,'room-projects']
 ]},
 {id:'upscale',title:'Upscale',image:'upscale-overview',areas:[
  ['Input size','Upscale uses these settings without a separate Edit window.',[78.75,26.2,17.875,4.9],[settingsLessons[5].rows[0]]],
  ['Choose folder','Process a folder of source images instead of loading each one manually.',[88,8.8,9,11],settingsLessons[5].rows.slice(1)],
  ['Output size','Choose the final image size.',[78.75,31.2,17.875,4.9],[['Output size',settingsLessons[5].intro,'resize'],['Generate','Start upscaling when the Generate button is available.','studio:magic-wand','G']]]
 ]}
];
export function editorPage(id){
 const group=editorGroups.find(g=>g.id===id)||editorGroups[0];
 return `<div class="if-map">${mapImage(group.image)}<div class="if-map-side"><div class="if-editor-tabs" aria-label="Editors"><button class="if-editor-entry" data-navigation-back title="Back to navigation">${studioIcon('arrow-left')}<span>Back</span></button>${editorGroups.map(g=>`<button data-editor="${g.id}" aria-pressed="${g.id===group.id}">${g.title}</button>`).join('')}</div><div class="if-map-tabs">${group.areas.map(([title,,rect,,image],i)=>`<button data-area="${i}" data-image="${assets}${image||group.image}.png?v=20261128-info-frames" data-rect="${rect.join(',')}" aria-pressed="${i===0}"><b>${i+1}</b><span>${title}</span></button>`).join('')}</div><div class="if-map-description" tabindex="0" aria-label="Selected area"><div class="if-map-notes">${group.areas.map(([title,note,,rows=[]],i)=>`<div class="if-map-note" data-map-note="${i}" ${i?'hidden':''}><strong>${title}</strong><p>${note}</p>${rows.length?`<div class="if-area-controls">${rows.map(row=>controlEntry(...row)).join('')}</div>`:''}</div>`).join('')}</div></div></div></div>`;
}
export const editorsInfo=()=>`<div class="if-editor-detail">${editorPage('compose')}</div>`;
export function controlIcon(name){
 if(name.startsWith('studio:'))return studioIcon(name.slice(7));
 if(name==='ratio-preview')return '<svg viewBox="0 0 32 32" fill="none" aria-hidden="true"><rect x="7" y="4" width="18" height="24" stroke="currentColor" stroke-width="1.2"/></svg>';
 if(['copy-outline','folder-open-filled','edit-settings-24-filled'].includes(name))return studioIcon(name);
 return `<i class="ph-light ph-${name}" aria-hidden="true"></i>`;
}
export const controlEntry=(name,text,icon,key)=>`<article class="if-setting-card"><span class="if-control-icon">${controlIcon(icon)}</span><div><h3>${name}</h3><p>${text}</p>${key?`<kbd>${key}</kbd>`:''}</div></article>`;
export function settingDetail(group,index=0){
 return controlEntry(...settingsLessons[group].rows[index]);
}
export function settingsPage(group=0){
 const lesson=settingsLessons[group];
 return `${lesson.mode?`<p>${lesson.intro}</p>`:''}<div class="if-setting-list">${lesson.rows.map((_,i)=>settingDetail(group,i)).join('')}</div>`;
}
export const settingsInfo=()=>`<h2>Generation settings</h2><div class="if-settings-page">${settingsPage()}</div>`;
export const fluxInfo=()=>`<h2>${copy.flux}</h2><div class="if-flux-intro"><p>${copy.fluxLead}</p><p>${copy.choiceNote}</p></div><div class="if-model-picks"><article><small>${copy.main}</small><h3>FLUX.2 Klein 9B · INT8 ConvRot</h3><p>${copy.mainNote}</p></article><article><small>${copy.alt}</small><h3>FLUX.2 Klein 9B · GGUF Q4_K_M</h3><p>${copy.altNote}</p></article></div><p class="if-flux-note">${copy.memoryNote}</p>${fluxChart()}<div class="if-flux-glossary">${fluxTerms.map(term=>definitions([term])).join('')}</div><div class="if-next-row"><button data-navigation="generation"><span>${copy.next}</span> →</button></div>`;
