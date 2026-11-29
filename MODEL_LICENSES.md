# Separately supplied models

Multinode ships code and interface assets, without model weights. GPL-3.0-only
does not grant rights to the models users install, or override their usage and
redistribution terms. Download locations and revisions are in
`model_dependencies.json`. Check the original model's terms as well as the
conversion/mirror; a mirror's license label alone is not sufficient.

| Model family | Terms to check |
|---|---|
| FLUX.2 Klein 9B | [BFL noncommercial license](https://huggingface.co/black-forest-labs/FLUX.2-klein-9B/blob/main/LICENSE.md); 4B has different terms. |
| FLUX VAE / converted Qwen encoder | Check the exact conversion's provenance and original BFL/Qwen terms. The selected VAE mirror has inconsistent model-card attribution. The INT8 ConvRot FLUX/Qwen files come from [this conversion repository](https://huggingface.co/Winnougan/Klein9b-Distilled-Base-INT8-Convrot); its Apache label does not replace original model terms. Neither VAE nor encoder is certified here for redistribution. |
| RMS rmsedit / rmsharmonize | Published separately as [RMSedit](https://huggingface.co/rmstools/RMSedit-FLUX.2-klein-9B-fill-replace-lora) and [RMSharmonize](https://huggingface.co/rmstools/RMSharmonize-FLUX.2-klein-9B-harmonization-lora), with model cards, licenses and notices in their repositories. The maintainer confirms personal training on FLUX.2 Klein **Base 9B**, using locally generated and self-processed images, without merging third-party LoRAs. File metadata identifies `flux2_klein_9b` and Ostris AI Toolkit 0.13.23. The [base-model license](https://huggingface.co/black-forest-labs/FLUX.2-klein-base-9B/blob/main/LICENSE.md) still applies to derivatives; these weights are not GPL-licensed by this repository. |
| RefControl depth / pose, Pixa Outpaint, BFS FaceSwap | Check the LoRA's model card and the applicable base-model conditions. A LoRA's MIT/Apache label does not remove base-model restrictions. |
| DWPose | [Official model repository](https://github.com/IDEA-Research/DWPose); converted ONNX/TorchScript artifacts also require provenance. |
| YOLO-NAS | [Deci model license](https://github.com/Deci-AI/super-gradients/blob/master/LICENSE.YOLONAS.md); do not infer unrestricted rights from the FP16 mirror's Apache label. |
| YOLOv8 face checkpoints | Check original training/model rights, including [Ultralytics model licensing](https://www.ultralytics.com/license). The RMS inference code does not change checkpoint terms. |
| SegFace | [Official SegFace repository](https://github.com/Kartik-3004/SegFace) and the selected checkpoint's conditions. |
| Depth Anything 3 Mono Large | [Official model](https://huggingface.co/depth-anything/DA3MONO-LARGE), Apache-2.0. This applies to the selected Mono Large variant; other DA3 variants may differ. |
| RMBG-2.0 | [BRIA model terms](https://huggingface.co/briaai/RMBG-2.0). Using ComfyUI's background-removal implementation does not change BRIA's weight license. |
| BiRefNet | [Official repository](https://github.com/ZhengPeng7/BiRefNet), MIT; check provenance of third-party ONNX exports. |
| SAM 3.1 | [Meta SAM 3.1 model terms](https://huggingface.co/facebook/sam3.1), SAM License; [Comfy-Org conversion](https://huggingface.co/Comfy-Org/sam3.1). Separate from the ComfyUI code implementing inference. |
| SeedVR2 | [Official repository](https://github.com/ByteDance-Seed/SeedVR), and the selected checkpoint's license. |

Only use or redistribute a model when its terms permit your intended use.
These model conditions do not change Multinode's own software license.
