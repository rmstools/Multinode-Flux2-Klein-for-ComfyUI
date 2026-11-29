"""Multinode's optional, local-only update interface. No Manager dependency."""

def register(server, node, comfy, port):
    from .service import register as register_service
    return register_service(server, node, comfy, port)
