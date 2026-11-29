# Third-party components

The project GPL-3.0-only license applies to Multinode's original code. It does not replace
the following component licenses, model licenses or rights in user-loaded images.

| Component | Bundled use | License |
|---|---|---|
| [ComfyUI-GGUF](https://github.com/city96/ComfyUI-GGUF), (c) City96 | Adapted GGML inference subset in `internal_nodes/gguf_runtime/`; FLUX diffusion weights and Qwen3 encoder | [Apache 2.0](licenses/ComfyUI-GGUF-Apache-2.0.txt); [source hashes and modifications](licenses/gguf-sources.json) |
| [Three.js r170](https://github.com/mrdoob/three.js/tree/r170) | `web/multinode/vendor/three/`, Room 3D | [MIT](licenses/three-LICENSE.txt) |
| [Phosphor Icons](https://github.com/phosphor-icons) | Light, Thin and Fill webfonts; selected inline SVGs | MIT; license included in each `web/multinode/vendor/phosphor-*/LICENSE` |
| [Oxanium](https://github.com/sevmeyer/oxanium) | Local font for the generation timer and system stats in `web/multinode/vendor/oxanium/` | [SIL OFL 1.1](web/multinode/vendor/oxanium/OFL.txt) |
| [Bootstrap Icons](https://github.com/twbs/icons) | Selected inline SVGs in `studio_icons.js` | [MIT](licenses/bootstrap-icons-LICENSE.txt) |
| [Fluent System Icons](https://github.com/microsoft/fluentui-system-icons) | Selected inline SVGs in `studio_icons.js` | [MIT](licenses/fluent-icons-LICENSE.txt) |
| [Tabler Icons](https://github.com/tabler/tabler-icons) | Selected inline SVGs in `studio_icons.js` and `room_icons.js` | MIT: [studio icons](licenses/tabler-icons-LICENSE.txt), [Room 3D icons](licenses/tabler-room-icons-LICENSE.txt) |
| [Material Design Icons](https://github.com/Templarian/MaterialDesign-SVG) | Selected Room 3D SVGs in `room_icons.js` | [Apache 2.0](licenses/mdi-icons-LICENSE.txt) |
| [Material Symbols](https://github.com/google/material-design-icons) | Selected Room 3D SVGs in `room_icons.js` | [Apache 2.0](licenses/material-symbols-LICENSE.txt) |
| [IconPark](https://github.com/bytedance/IconPark) | Selected inline SVGs in `studio_icons.js` | [Apache 2.0](licenses/iconpark-LICENSE.txt) |
| [OpenPose Studio](https://github.com/andreszs/ComfyUI-OpenPose-Studio) | Adapted body, hand and face drawing primitives in `internal_nodes/controlnet_editor.py`; copyright (c) 2026 andreszs | [MIT](licenses/OpenPose-Studio-MIT.txt) |

Room 3D icon sources, pinned revisions, original hashes and adaptations are recorded in
[room icon sources](licenses/room-icon-sources.json).

Inline icons have been adapted for the shared wrapper, `currentColor`, size and
duotone presentation. Their original authors retain their copyrights. Phosphor
copyright notices also cover the inline Phosphor selections.
The bundled Phosphor CSS font source lists have been limited to the shipped
WOFF2 files; unavailable legacy font fallbacks were removed.

Ten bundled text fonts use SIL Open Font License 1.1: Comfortaa, Lobster,
Marck Script, Rubik Mono One, Russo One, Unbounded, Yeseva One, Michroma, Allura
and Audiowide. The individual
copyright and license files are alongside them in `internal_nodes/assets/fonts/`.
The release builder ships only these font files and their notices. Other fonts
added to a local installation are not automatically licensed for redistribution.
Pinned sources and SHA-256 hashes for Michroma, Allura and Audiowide are recorded
in [font sources](licenses/font-sources.json). Their font files are unmodified.

The procedural Room 3D furniture is built from local geometry in
`web/multinode/room_furniture.js`; it does not bundle downloaded furniture meshes.

RMBG-2.0 inference uses ComfyUI's built-in background-removal implementation.
Multinode does not bundle a BiRefNet implementation or execute model-directory
Python files. BRIA weights retain their separate terms.

Pose estimation uses the RMS adapter in `internal_nodes/pose_inference.py` and
does not import the ControlNet Aux DWPose/OpenPose implementation. Model tensor
formats and the OpenPose keypoint JSON format remain supported. Depth estimation
and interactive SAM selection use ComfyUI built-in DA3 and SAM3 implementations.
No Aux or SAM1/SAM2 Python package is loaded by Multinode.

Model weights and external custom-node packs are installed separately. Consult
their upstream licenses before use or redistribution; this repository's license
does not grant rights to them. `model_dependencies.json` records download sources.

## Separately installed runtimes

| Used for | Project / authors | License information |
|---|---|---|
| Host, built-in background removal, SeedVR2, DA3 and SAM3 | [ComfyUI](https://github.com/Comfy-Org/ComfyUI), ComfyUI contributors; SeedVR by ByteDance | GPL-3.0; third-party components retain their notices, including SeedVR Apache-2.0. |

These packages are not included in the Multinode archive and are not RMS-authored
code. Install the packages and requirements needed by the selected feature using
their upstream instructions. Each component retains its own copyright and license.
Separate installation does not override license conditions or certify all optional
features of another package. Model conditions are listed separately in
[MODEL_LICENSES.md](MODEL_LICENSES.md).

The maintainer confirms that the original 40 bundled example images, including
pictures within interface screenshots, are RMS/user-created and authorized for
public distribution. Additional local UI captures use the same authorized
preview material; the current inventory covers all 98 shipped raster assets.
File hashes and provenance are recorded in [image provenance](licenses/image-provenance.json).

## Bundled RMS utilities and FaceSwap inference

Crop/stitch and face inference originate from RMS, copyright (c) 2026 RMS, under [MIT](licenses/RMS-MIT.txt). FaceSwap calls a private Python module; models are not bundled. Upstream source hashes are recorded in [face-parsing-sources.json](licenses/face-parsing-sources.json).

`internal_nodes/face_parsing/face_detector.py` is RMS's local PyTorch implementation of the
YOLOv8 face checkpoint graph. It uses restricted checkpoint deserialization and
does not import or execute Ultralytics Python code. Names inside checkpoint
metadata describe the serialized format; they do not introduce a library
dependency. Detector weights remain separately supplied and separately licensed.

## SegFace

`internal_nodes/face_parsing/vendor/network/models/segface_celeb.py`, `segface_lapa.py`,
`segface_helen.py` and `utils_models.py` come from
[Kartik-3004/SegFace](https://github.com/Kartik-3004/SegFace/tree/9416628e7b5a3e4b9a1068b8467bdc0cf0be7a7d),
copyright (c) 2024 Kartik Narayan, under [MIT](licenses/SegFace-MIT.txt).

RMS changes the three SegFace model constructors to use `weights=None` instead
of downloading pretrained classification weights: RMS loads the face checkpoint
separately. Package initializers are limited to the models used by RMS.
`utils_models.py` matches the referenced version after newline normalization.
The transformer file has additional upstream provenance described below.

## Segment Anything components included through SegFace

`internal_nodes/face_parsing/vendor/network/models/transformer.py` retains its Meta copyright
header and combines `MLPBlock`/`LayerNorm2d` from `common.py` with the transformer
classes from [facebookresearch/segment-anything](https://github.com/facebookresearch/segment-anything/tree/dca509fe793f601edb92606367a655c15ac00fdf/segment_anything/modeling).
All five class ASTs match that revision. The original files are licensed under
[Apache License 2.0](licenses/Segment-Anything-Apache-2.0.txt).
The LayerNorm2d attribution to Detectron2/ConvNeXt is preserved in the source.
The referenced [ConvNeXt revision](https://github.com/facebookresearch/ConvNeXt/tree/d1fa8f6fef0a165b27399986cc2bdacc92777e40)
also supplies a [Meta MIT notice](licenses/ConvNeXt-MIT.txt), included here.
RMS retains the combined arrangement supplied by SegFace.

Multinode also uses package-relative imports in the three SegFace modules to avoid sharing the global `network` package or modifying `sys.path`.
