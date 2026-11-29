"""Shared ComfyUI updater, bundled independently in Multinode and Helper."""
from .update_service import register

__all__ = ['register']
