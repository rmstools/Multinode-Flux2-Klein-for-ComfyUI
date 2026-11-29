// Explanations only. Installation and live availability belong to Settings.
export const dependencyGroups = ['Base models', 'Upscale', 'Detection & masks', 'LoRAs'];
export const dependencyGuide = [
  { id: 'flux2_klein_9b', group: 0, label: 'FLUX.2 Klein 9B (INT8 ConvRot)', use: 'Image generation',
    text: 'Creates or changes the picture.',
    flow: ['Qwen 3 8B', 'FLUX.2 Klein 9B', 'FLUX.2 VAE'], related: ['qwen3_8b_flux2', 'flux2_vae'] },
  { id: 'flux2_vae', group: 0, label: 'FLUX.2 VAE', use: 'Image generation',
    text: 'Prepares pictures for FLUX and converts the generated result back into a visible image.',
    flow: ['Image', 'FLUX.2 VAE', 'FLUX.2 Klein 9B', 'FLUX.2 VAE', 'Result'], related: ['flux2_klein_9b'] },
  { id: 'qwen3_8b_flux2', group: 0, label: 'Qwen 3 8B text encoder (INT8 ConvRot)', use: 'Image generation',
    text: 'Reads your prompt and converts it into instructions FLUX understands.',
    flow: ['Prompt', 'Qwen 3 8B', 'FLUX.2 Klein 9B'], related: ['flux2_klein_9b', 'flux2_vae'] },
  { id: 'seedvr2_7b_int8', group: 1, label: 'SeedVR2 7B DiT (INT8, ComfyUI)', use: 'Upscale',
    text: 'Enlarges an existing picture and reconstructs detail. Works with SeedVR2 VAE.',
    flow: ['Image', 'SeedVR2 VAE', 'SeedVR2 7B', 'SeedVR2 VAE', 'Result'], related: ['seedvr2_vae_fp16'] },
  { id: 'seedvr2_vae_fp16', group: 1, label: 'SeedVR2 VAE (FP16)', use: 'Upscale',
    text: 'Prepares a picture for SeedVR2 and converts its enlarged result back into an ordinary image. Both SeedVR2 files are needed.',
    flow: ['Image', 'SeedVR2 VAE', 'SeedVR2 7B', 'SeedVR2 VAE', 'Result'], related: ['seedvr2_7b_int8'] },
  { id: 'faceswap_yolov8m_detector', group: 2, label: 'YOLOv8-M face detector', use: 'Face Swap · Auto mask',
    text: 'Finds the face and marks its location with a rectangle. It passes this area to SegFace to prepare the mask.',
    flow: ['Source', 'YOLOv8-M', 'SegFace', 'Mask'], related: ['faceswap_segface_swinb_lapa'] },
  { id: 'faceswap_segface_swinb_lapa', group: 2, label: 'SegFace Swin-B LaPa 512', use: 'Face Swap · Auto mask',
    text: 'Examines the area found by YOLOv8-M and identifies parts of the head. Multinode combines them into an editable mask, including hair, ears and neck.',
    flow: ['Source', 'YOLOv8-M', 'SegFace', 'Mask'], related: ['faceswap_yolov8m_detector'] },
  { id: 'compositor_sam3', group: 2, label: 'SAM 3.1 (ComfyUI)', use: 'Compose · Smart selection',
    text: 'Helps select an object by clicking on it in the editor. Returns a mask you can refine.',
    flow: ['Image', 'Selection points', 'SAM 3.1', 'Mask'], related: [] },
  { id: 'dwpose_bbox', group: 2, label: 'DWPose person detector (YOLO-NAS)', use: 'ControlNet · Pose',
    text: 'First finds where people are in the picture and marks their boundaries. DWPose then looks inside those areas for body, hand and face points.',
    flow: ['Reference Pose', 'YOLO-NAS', 'DWPose', 'Rig'], related: ['dwpose_estimator'] },
  { id: 'dwpose_estimator', group: 2, label: 'DWPose pose model', use: 'ControlNet · Pose',
    text: 'Finds body, hand and face points inside the person areas supplied by YOLO-NAS. Multinode connects the points into a skeleton.',
    flow: ['Reference Pose', 'YOLO-NAS', 'DWPose', 'Rig'], related: ['dwpose_bbox'] },
  { id: 'depth_anything_3_mono_large', group: 2, label: 'Depth Anything 3 Mono Large (ComfyUI)', use: 'ControlNet · Depth',
    text: 'Estimates what is near or far in the picture and turns this into a depth map. This map guides the spatial structure of the generated image.',
    flow: ['Reference Pose', 'Depth Anything 3', 'Depth map'], related: ['refcontrol_depth_lora'] },
  { id: 'rmbg_2', group: 2, label: 'RMBG-2.0 (ComfyUI)', use: 'Background removal',
    text: 'Separates the foreground object from its background. Use it to cut out an object for your composition.',
    flow: ['Image', 'RMBG-2.0', 'Foreground mask'], related: [] },
  { id: 'rmsedit_lora', group: 3, label: 'rmsedit LoRA (FLUX.2 Klein 9B)', use: 'Compose',
    text: "Our LoRA for editing painted areas in Compose. Select flux2_klein_rmsedit.safetensors in LoRA 1 under Models / LoRA. It is used when the canvas contains painted mask content, including Replace, Fill and Custom prompt. Install the local file in ComfyUI/models/loras.",
    flow: ['Compose', 'rmsedit + FLUX.2 Klein 9B', 'Result'], related: ['flux2_klein_9b'] },
  { id: 'rmsharmonize_lora', group: 3, label: 'rmsharmonize LoRA (FLUX.2 Klein 9B)', use: 'Compose',
    text: "Our LoRA for integrating a composition into the scene in Compose. Select flux2_klein_rmsharmonize.safetensors in LoRA 2 under Models / LoRA. It is used when the canvas has no painted mask content. LoRA 3 remains available in either branch. Install the local file in ComfyUI/models/loras.",
    flow: ['Compose', 'rmsharmonize + FLUX.2 Klein 9B', 'Result'], related: ['flux2_klein_9b'] },
  { id: 'pixa_outpaint_lora', group: 3, label: 'Pixa Outpaint LoRA (FLUX.2 Klein 9B)', use: 'Outpaint',
    text: 'An add-on for FLUX.2 Klein 9B that helps extend a picture beyond its edges.',
    flow: ['FLUX.2 Klein 9B + Pixa Outpaint', 'Extended image'], related: ['flux2_klein_9b'] },
  { id: 'refcontrol_depth_lora', group: 3, label: 'RefControl Depth LoRA', use: 'ControlNet · Depth',
    text: 'Teaches FLUX.2 Klein 9B to use a depth map as a guide. Depth Anything 3 makes the map first; this LoRA helps generate the final picture with the same spatial structure.',
    flow: ['Depth Anything 3', 'Depth map', 'RefControl Depth + FLUX', 'Result'], related: ['depth_anything_3_mono_large', 'flux2_klein_9b'] },
  { id: 'refcontrol_pose_lora', group: 3, label: 'RefControl Pose LoRA', use: 'ControlNet · Pose',
    text: 'Helps FLUX.2 Klein 9B generate a person in the pose shown by a skeleton.',
    flow: ['Rig', 'RefControl Pose + FLUX', 'Result'], related: ['flux2_klein_9b'] },
  { id: 'faceswap_bfs_head_lora', group: 3, label: 'BFS Head V1 LoRA (FLUX.2 Klein 9B)', use: 'Face Swap',
    text: 'Helps FLUX.2 Klein 9B replace the head using the reference picture.',
    flow: ['Source + Reference + Mask', 'BFS Head + FLUX', 'Result'], related: ['flux2_klein_9b'] },
];

export function dependencyDetails(id) {
  const item = dependencyGuide.find(entry => entry.id === id);
  return `<small>${item.use}</small><h3 data-no-i18n>${item.label}</h3><p>${item.text}</p>
    <h4>How it works</h4><ol class="if-dependency-flow">${item.flow.map(step => `<li><span>${step}</span></li>`).join('')}</ol>
    ${item.related.length ? `<h4>Works with</h4><div class="if-map-tabs if-dependency-related">${item.related.map(key => `<button type="button" data-dependency="${key}" data-no-i18n>${dependencyGuide.find(entry => entry.id === key).label}</button>`).join('')}</div>` : ''}`;
}

export function dependenciesInfo() {
  return `<div class="if-page-intro"><h2>What each dependency is for.</h2><p class="if-lead">Choose an entry to see what it does and which models work together. You only need extra weights for the features you use.</p></div>
    <section class="if-callout"><h3>Multinode setup</h3><p>Crop, stitch and FaceSwap mask detection are built in. RMS Node Pack and RMS Helper are optional.</p><p>On Windows, run Install_Dependencies.bat from the Multinode folder. Use a current ComfyUI version and install Multinode's requirements.txt with ComfyUI's Python. Model weights and LoRAs are installed separately for the modes you use.</p></section>
    <div class="if-dependency-guide"><nav class="if-dependency-index" aria-label="Dependencies">${dependencyGroups.map((group, index) => `<section><h3>${group}</h3><div class="if-map-tabs">${dependencyGuide.filter(item => item.group === index).map(item => `<button type="button" data-dependency="${item.id}" aria-pressed="${item.id === dependencyGuide[0].id}"><span data-no-i18n>${item.label}</span></button>`).join('')}</div></section>`).join('')}</nav>
    <article class="if-card if-dependency-detail" aria-live="polite">${dependencyDetails(dependencyGuide[0].id)}</article></div>
    <div class="if-callout">Install and check files in Node settings → Dependencies. Installed means the file was found; select the model in Generation settings where a choice is available. Model weights are downloaded separately from Multinode.</div>`;
}
