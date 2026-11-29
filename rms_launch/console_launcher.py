"""Windows console identity for ComfyUI started through a Helper shortcut."""
import ctypes
from ctypes import wintypes
import os
from pathlib import Path
import subprocess
import sys
import uuid


class GUID(ctypes.Structure):
    _fields_ = [("data1", wintypes.DWORD), ("data2", wintypes.WORD), ("data3", wintypes.WORD), ("data4", ctypes.c_ubyte * 8)]


class PROPERTYKEY(ctypes.Structure):
    _fields_ = [("fmtid", GUID), ("pid", wintypes.DWORD)]


class VariantData(ctypes.Union):
    _fields_ = [("text", wintypes.LPWSTR), ("pair", ctypes.c_void_p * 2), ("number", ctypes.c_longlong)]


class PROPVARIANT(ctypes.Structure):
    _fields_ = [("vt", wintypes.WORD), ("reserved", wintypes.WORD * 3), ("data", VariantData)]


PROPERTY_STORE_IID = GUID.from_buffer_copy(uuid.UUID("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99").bytes_le)
APP_ID_KEY = PROPERTYKEY(GUID.from_buffer_copy(uuid.UUID("9f4c2855-9f79-4b39-a8d0-e1d42de1d5f3").bytes_le), 5)


def _write_app_id(store, app_id, commit=False):
    table = ctypes.cast(store, ctypes.POINTER(ctypes.POINTER(ctypes.c_void_p))).contents
    set_value = ctypes.WINFUNCTYPE(ctypes.HRESULT, ctypes.c_void_p, ctypes.POINTER(PROPERTYKEY), ctypes.POINTER(PROPVARIANT))(table[6])
    release = ctypes.WINFUNCTYPE(wintypes.ULONG, ctypes.c_void_p)(table[2])
    value = PROPVARIANT()
    value.vt = 31  # VT_LPWSTR; SetValue copies the string owned by this Python value.
    value.data.text = app_id
    try:
        result = set_value(store, ctypes.byref(APP_ID_KEY), ctypes.byref(value))
        if result < 0:
            raise OSError(f"Could not set console identity: {result:#x}")
        if commit:
            result = ctypes.WINFUNCTYPE(ctypes.HRESULT, ctypes.c_void_p)(table[7])(store)
            if result < 0:
                raise OSError(f"Could not save shortcut identity: {result:#x}")
    finally:
        release(store)


def set_shortcut_app_id(path, app_id):
    ole32 = ctypes.OleDLL("ole32")
    ole32.CoInitialize(None)
    try:
        shell32 = ctypes.OleDLL("shell32")
        shell32.SHGetPropertyStoreFromParsingName.argtypes = (wintypes.LPCWSTR, ctypes.c_void_p, wintypes.DWORD, ctypes.POINTER(GUID), ctypes.POINTER(ctypes.c_void_p))
        store = ctypes.c_void_p()
        shell32.SHGetPropertyStoreFromParsingName(str(path), None, 2, ctypes.byref(PROPERTY_STORE_IID), ctypes.byref(store))
        _write_app_id(store, app_id, commit=True)
    finally:
        ole32.CoUninitialize()


def brand_console(app_id):
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.GetConsoleWindow.restype = wintypes.HWND
    window = kernel32.GetConsoleWindow()
    user32 = ctypes.WinDLL("user32", use_last_error=True)
    user32.IsWindowVisible.argtypes = (wintypes.HWND,)
    if not window or not user32.IsWindowVisible(window):
        # Windows Terminal owns its outer window; never change that shared host.
        return []
    ole32 = ctypes.OleDLL("ole32")
    ole32.CoInitialize(None)
    try:
        shell32 = ctypes.OleDLL("shell32")
        shell32.SHGetPropertyStoreForWindow.argtypes = (wintypes.HWND, ctypes.POINTER(GUID), ctypes.POINTER(ctypes.c_void_p))
        store = ctypes.c_void_p()
        shell32.SHGetPropertyStoreForWindow(window, ctypes.byref(PROPERTY_STORE_IID), ctypes.byref(store))
        _write_app_id(store, app_id)
    finally:
        ole32.CoUninitialize()
    user32.LoadImageW.argtypes = (wintypes.HINSTANCE, wintypes.LPCWSTR, wintypes.UINT, ctypes.c_int, ctypes.c_int, wintypes.UINT)
    user32.LoadImageW.restype = wintypes.HANDLE
    user32.SendMessageW.argtypes = (wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM)
    user32.SendMessageW.restype = wintypes.LPARAM
    icon_path = Path(__file__).parent / "icons" / "ComfyUI.ico"
    icons = []
    for kind, metric in ((0, 49), (1, 11)):  # ICON_SMALL / ICON_BIG; SM_CXSMICON / SM_CXICON.
        size = user32.GetSystemMetrics(metric)
        icon = user32.LoadImageW(None, str(icon_path), 1, size, size, 0x10)
        if not icon:
            raise ctypes.WinError(ctypes.get_last_error())
        icons.append(icon)
        user32.SendMessageW(window, 0x80, kind, icon)  # WM_SETICON
    return icons


def main():
    if len(sys.argv) == 4 and sys.argv[1] == "--shortcut":
        set_shortcut_app_id(sys.argv[2], sys.argv[3])
        return 0
    if len(sys.argv) != 3:
        return 2
    launcher = Path(sys.argv[1]).resolve(strict=True)
    if launcher.suffix.lower() not in {".bat", ".cmd"}:
        return 2
    try:
        icons = brand_console(sys.argv[2])
    except OSError as error:
        print(f"[Helper] Console icon unavailable: {error}", file=sys.stderr)
        icons = []
    environment = os.environ.copy()
    environment["RMS_HELPER_LAUNCHER"] = str(launcher)
    # Expand the path once inside quotes; %, !, &, and parentheses in paths stay literal.
    command = '"' + os.environ["COMSPEC"] + '" /d /v:off /s /c ""%RMS_HELPER_LAUNCHER%""'
    try:
        child = subprocess.Popen(command, cwd=launcher.parent, env=environment)
        while True:
            try:
                return child.wait()
            except KeyboardInterrupt:
                # CMD receives the same Ctrl+C and owns its batch termination prompt.
                continue
    finally:
        user32 = ctypes.WinDLL("user32")
        user32.DestroyIcon.argtypes = (wintypes.HICON,)
        for icon in icons:
            user32.DestroyIcon(icon)


if __name__ == "__main__":
    raise SystemExit(main())
