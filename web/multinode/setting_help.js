import { translate, sourceAttribute, getLanguage } from './localization.js';
import { resolutionHint } from './memory_guidance.js';

// English source descriptions are resolved through the shared UI dictionaries.
const HELP = {
  'Ratio': 'Width-to-height ratio of the working canvas.',
  'Snap': 'Crops width and height down to multiples of 16 pixels, trimming opposite edges evenly around the center. Off restores the full frame.',
  'Resize to (Sampler)': 'Long edge of the generated crop. The source keeps its size.',
  'Resize to (Input)': 'Source size before upscaling. Smaller values reduce processing load.',
  'Resize to (Output)': 'Long edge of the output image. Original keeps the native size.',
  'Steps': 'Number of sampling steps. More steps take longer.',
  'Context area': 'How much surrounding image the model sees around the mask.',
  'Seed': 'Choose whether the seed stays fixed or changes between images.',
  'Seed value': 'Starting noise seed. Reuse it to compare changes with the same settings.',
  'Batch': 'Number of images queued with one click on Generate.',
  'Metadata': 'Save settings inside the image so they can be restored later.',
  'Models': 'Choose the generation and preprocessing models.',
  'LoRA': 'Choose additional LoRAs and adjust their strength.',
  'LoRA enabled': 'Enable or disable all selected LoRAs.',
  'LoRA model': 'An additional model adjustment for style or a specific task.',
  'LoRA strength': 'How strongly this LoRA affects the result. Zero disables its effect.',
  'Diffusion model': 'Main model that generates the image.',
  'CLIP': 'Text encoder that turns the prompt into model conditioning.',
  'VAE': 'Converts images into model latents and back into pixels.',
  'DiT model': 'Upscaling model that reconstructs image detail.',
  'RMBG model': 'Model used to separate the foreground from its background.',
  'Detect model': 'Model used to find and select objects in the editor.',
  'Pose estimator': 'Model used to detect body, hand and face landmarks.',
  'Depth engine': 'Method used to build the depth map.',
  'Depth model': 'Model weights used to estimate depth from the image.',
  'Face BBox detector': 'Finds the face before its mask is prepared.',
  'Detailed face detector': 'Refines the face mask along facial contours.',
  'Detect body': 'Include body landmarks in the pose guide.',
  'Detect hands': 'Include hand and finger landmarks in the pose guide.',
  'Detect face': 'Include facial landmarks in the pose guide.',
  'Remove depth bg': 'Remove the background from the depth guide.',
  'Max persons': 'Maximum number of people to detect in the source.',
  'Resolution': 'Resolution used for pose detection.',
  'Mask expand': 'Grow the painted mask outward before generation.',
  'Mask blend': 'Soften the mask edge to blend the edit into the source.',
  'Feather': 'Soften the join between the source and the extended image.',
  'Width': 'Width of the working canvas in pixels.',
  'Height': 'Height of the working canvas in pixels.',
  'Extend top': 'Pixels added above the source image.',
  'Extend bottom': 'Pixels added below the source image.',
  'Extend left': 'Pixels added to the left of the source image.',
  'Extend right': 'Pixels added to the right of the source image.',
  'Extend vertically': 'Pixels added to both the top and bottom.',
  'Extend horizontally': 'Pixels added to both the left and right.',
  'Project': 'Choose a saved Room 3D scene.',
  'Brush size': 'Diameter of the mask brush.',
  'Brush softness': 'Softness of the painted brush edge.',
  'Mask display opacity': 'Visibility of the mask overlay; does not change generation.',
  'Keep mask after generation': 'Keep the mask for another run; off clears it after a successful batch.',
  'Source folder': 'Save upscaled images beside their source files. Available only when the original folder is known.',
  'Keep name': 'Use the original name with an added (upscale) suffix. Existing files are not overwritten.',
  'System stats': 'Show CPU, RAM, GPU and video-memory usage.',
  'Sampler preview': 'Show intermediate images while generation runs.',
  'Low VRAM': 'Disables Dynamic VRAM. May reduce memory-related stalls, but can be slower. Restart ComfyUI to apply.',
};

export function settingHelp(element) {
  if (element.dataset.memoryLevel) return resolutionHint(element.dataset.memoryLevel, getLanguage().language);
  let label = element.dataset.settingHelp || sourceAttribute(element, 'aria-label');
  if (element.classList.contains('ro-lora-enabled')) label = 'LoRA enabled';
  if (/^(Output|Canvas) width$/.test(label)) label = 'Width';
  if (/^(Output|Canvas) height$/.test(label)) label = 'Height';
  if (label === 'Saved projects') label = 'Project';
  if (label === 'VAE model') label = 'VAE';
  if (/^LoRA \d+ strength$/.test(label)) label = 'LoRA strength';
  else if (/^LoRA \d+$/.test(label)) label = 'LoRA model';
  const text = HELP[label];
  return text ? translate(text) : '';
}
