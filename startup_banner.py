"""Standalone RMS startup banner; each pack ships this file and shares process state."""
import os
import re
import sys
from threading import Lock
from types import ModuleType

_state = ModuleType("_rms_startup_banner_state")
_state.lock = Lock()
_state.logo_printed = False
_state = sys.modules.setdefault(_state.__name__, _state)

_ACCENT = "\033[38;2;185;222;128m"  # Multinode #b9de80
_LIGHT = "\033[38;2;210;210;206m"  # Prompt panel #d2d2ce
_LINE = _ACCENT + "━" * 72 + "\033[0m"

# SVG outline on a 36 x 18 cell grid: console cells are about twice as tall as wide.
# Half-block glyphs keep the contour visible when the console buffer is resized.
_LOGO_ROWS = (
    "█▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀█▄▄▄",
    "█                       ▀▀█▄",
    "█                           ▀█▄",
    "█                             ▀█",
    "▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀██▄▄         █",
    "                      ▀█▄        █",
    "                        █▄       ▀█     " + _LIGHT + "RMS",
    "                         █        █",
    "                          ▀▀▀▀▀▀▀▀▀",
    "█▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀█",
    "█                        █              " + _LIGHT + "Tools for ComfyUI",
    "█                       ▄█",
    "█                      ▄█  ▄▄▄▄▄▄▄",
    "█                     ▄█  █▀     ▀█",
    "█                   ▄█▀   █       █",
    "█                 ▄█▀     █       █",
    "█           ▄▄▄▄▀▀        █▄     ▄█",
    "▀▀▀▀▀▀▀▀▀▀▀▀▀▀             ▀▀▀▀▀▀▀",
)
_LOGO = "".join(_ACCENT + "   " + row + "\033[0m\n" for row in _LOGO_ROWS)
_ANSI = re.compile(r"\x1b\[[0-9;]*m")
_PLAIN_LOGO = _ANSI.sub("", _LOGO).translate(str.maketrans("▀▄█", "###"))


def _console_supports_color():
    """Enable native Windows VT output; pipes/stripping wrappers need real glyphs."""
    try:
        if "NO_COLOR" in os.environ:
            return False
        # Colorama can keep stripping true-color escapes even after VT is enabled.
        converter = getattr(sys.stdout, "_StreamWrapper__convertor", None)
        if converter and (converter.strip or converter.convert):
            return False
        if sys.platform != "win32":
            return sys.stdout.isatty() and os.environ.get("TERM") != "dumb"
        import ctypes
        from ctypes import wintypes
        import msvcrt
        kernel = ctypes.WinDLL("kernel32", use_last_error=True)
        kernel.GetConsoleMode.argtypes = (wintypes.HANDLE, ctypes.POINTER(wintypes.DWORD))
        kernel.SetConsoleMode.argtypes = (wintypes.HANDLE, wintypes.DWORD)
        # Manager reports isatty=False even when its fileno points to a console.
        handle = msvcrt.get_osfhandle(sys.stdout.fileno())
        mode = wintypes.DWORD()
        return bool(kernel.GetConsoleMode(handle, ctypes.byref(mode))
                    and kernel.SetConsoleMode(handle, mode.value | 0x0001 | 0x0004))
    except (AttributeError, ImportError, OSError, ValueError):
        return False


def _print(text):
    if not _console_supports_color():
        text = _ANSI.sub("", text.replace(_LOGO, _PLAIN_LOGO))
    try:
        print(text)
    except UnicodeEncodeError:
        print(_ANSI.sub("", text.replace(_LOGO, _PLAIN_LOGO)).replace("━", "-"))


def print_logo():
    with _state.lock:
        if _state.logo_printed:
            return
        _print(_LINE + "\n\n" + _LOGO)
        _state.logo_printed = True


def print_pack(name, status, description):
    print_logo()
    with _state.lock:
        _print(f"{_ACCENT}  {name} | {status}\033[0m\n"
               f"  {description}\n" + _LINE)
