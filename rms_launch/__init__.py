"""Shared RMS launch tools. Canonical source: RMS_Multinode/rms_launch.

Bundled unchanged in Helper; neither extension requires the other at runtime.
"""
from .service import register
from .recovery_service import register as register_recovery

__all__ = ["register", "register_recovery"]
