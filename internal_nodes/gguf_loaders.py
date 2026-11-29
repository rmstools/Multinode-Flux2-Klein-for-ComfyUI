"""Multinode's GGUF boundary; native ComfyUI still owns model execution."""
import torch
import folder_paths
import comfy.sd
import comfy.model_management
from comfy_api.latest import io


def _filenames(category):
    key = "rms_multinode_gguf_" + category
    folder_paths.folder_names_and_paths[key] = (folder_paths.get_folder_paths(category), {".gguf"})
    return folder_paths.get_filename_list(key)


def _path(category, name):
    if not isinstance(name, str) or not name.lower().endswith(".gguf"):
        raise ValueError("Select a GGUF model file.")
    return folder_paths.get_full_path_or_raise(category, name)


def _runtime():
    # Optional backend: safetensors workflows also work before requirements
    # have been updated. Installer/updater installs gguf from requirements.txt.
    try:
        from .gguf_runtime.loader import gguf_sd_loader, gguf_clip_loader
        from .gguf_runtime.ops import GGMLOps
        from .gguf_runtime.patcher import GGUFModelPatcher
    except ModuleNotFoundError as error:
        if error.name != "gguf":
            raise
        raise RuntimeError("GGUF support needs the Multinode Python dependencies. Run Install_Dependencies.bat and restart ComfyUI.") from error
    return gguf_sd_loader, gguf_clip_loader, GGMLOps, GGUFModelPatcher


class RMSMultinodeGGUFModelLoader(io.ComfyNode):
    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="RMSMultinodeGGUFModelLoader",
            display_name="GGUF Model (Multinode)", category="RMS/Multinode/internal",
            inputs=[io.Combo.Input("unet_name", options=_filenames("diffusion_models"))],
            outputs=[io.Model.Output()],
        )

    @classmethod
    def execute(cls, unet_name):
        path = _path("diffusion_models", unet_name)
        load, _, operations, patcher = _runtime()
        state_dict, extra = load(path)
        # GGML weights need their own patcher; native dynamic storage handles
        # regular tensors, not packed GGML blocks. This affects this model only.
        model = comfy.sd.load_diffusion_model_state_dict(
            state_dict, model_options={"custom_operations": operations},
            metadata=extra["metadata"], disable_dynamic=True,
        )
        if model is None:
            raise ValueError(f"ComfyUI could not identify the GGUF diffusion model: {unet_name}")
        return io.NodeOutput(patcher.wrap(model))


class RMSMultinodeGGUFCLIPLoader(io.ComfyNode):
    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="RMSMultinodeGGUFCLIPLoader",
            display_name="GGUF Qwen (Multinode)", category="RMS/Multinode/internal",
            inputs=[
                io.Combo.Input("clip_name", options=_filenames("text_encoders")),
                io.Combo.Input("type", options=["flux2"]),
                io.Combo.Input("device", options=["default", "cpu"], default="default", optional=True),
            ], outputs=[io.Clip.Output()],
        )

    @classmethod
    def execute(cls, clip_name, type="flux2", device="default"):
        path = _path("text_encoders", clip_name)
        if type != "flux2" or device not in {"default", "cpu"}:
            raise ValueError("Use the FLUX.2 Qwen encoder with device default or cpu.")
        _, load, operations, patcher = _runtime()
        options = {"custom_operations": operations, "initial_device": comfy.model_management.text_encoder_offload_device()}
        if device == "cpu":
            options["load_device"] = options["offload_device"] = options["initial_device"] = torch.device("cpu")
        clip = comfy.sd.load_text_encoder_state_dicts(
            state_dicts=[load(path)], clip_type=comfy.sd.CLIPType.FLUX2,
            embedding_directory=folder_paths.get_folder_paths("embeddings"),
            model_options=options, disable_dynamic=True,
        )
        clip.patcher = patcher.wrap(clip.patcher)
        return io.NodeOutput(clip)


NODE_CLASS_MAPPINGS = {
    "RMSMultinodeGGUFModelLoader": RMSMultinodeGGUFModelLoader,
    "RMSMultinodeGGUFCLIPLoader": RMSMultinodeGGUFCLIPLoader,
}
NODE_DISPLAY_NAME_MAPPINGS = {
    "RMSMultinodeGGUFModelLoader": "GGUF Model (Multinode)",
    "RMSMultinodeGGUFCLIPLoader": "GGUF Qwen (Multinode)",
}
