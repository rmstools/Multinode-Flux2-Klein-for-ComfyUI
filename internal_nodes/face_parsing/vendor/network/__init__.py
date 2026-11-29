from .models.segface_celeb import SegFaceCeleb


def get_model(backbone, input_resolution, model):
    if backbone != "segface_celeb":
        raise ValueError("Only segface_celeb is vendored for RMS Human Parts")
    return SegFaceCeleb(input_resolution, model)