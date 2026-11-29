from __future__ import annotations

import ctypes
from ctypes import wintypes
import os
import sys
import uuid


class GUID(ctypes.Structure):
    _fields_ = [("data1", ctypes.c_uint32), ("data2", ctypes.c_uint16), ("data3", ctypes.c_uint16), ("data4", ctypes.c_ubyte * 8)]

    @classmethod
    def parse(cls, value):
        return cls.from_buffer_copy(uuid.UUID(value).bytes_le)


def _method(instance, index, result_type, *argument_types):
    table = ctypes.cast(instance, ctypes.POINTER(ctypes.POINTER(ctypes.c_void_p))).contents
    return ctypes.WINFUNCTYPE(result_type, ctypes.c_void_p, *argument_types)(table[index])


def _check(result):
    if result < 0:
        raise OSError(f"Windows folder dialog failed (0x{result & 0xffffffff:08x})")


def choose_folder(directory):
    if os.name != "nt":
        raise OSError("The Windows folder dialog is only available on Windows")
    ole = ctypes.WinDLL("ole32")
    shell = ctypes.WinDLL("shell32")
    ole.CoInitializeEx.argtypes = [ctypes.c_void_p, wintypes.DWORD]
    ole.CoInitializeEx.restype = ctypes.c_long
    ole.CoCreateInstance.argtypes = [ctypes.POINTER(GUID), ctypes.c_void_p, wintypes.DWORD, ctypes.POINTER(GUID), ctypes.POINTER(ctypes.c_void_p)]
    ole.CoCreateInstance.restype = ctypes.c_long
    ole.CoTaskMemFree.argtypes = [ctypes.c_void_p]
    shell.SHCreateItemFromParsingName.argtypes = [wintypes.LPCWSTR, ctypes.c_void_p, ctypes.POINTER(GUID), ctypes.POINTER(ctypes.c_void_p)]
    shell.SHCreateItemFromParsingName.restype = ctypes.c_long
    _check(ole.CoInitializeEx(None, 2))  # COINIT_APARTMENTTHREADED
    dialog = ctypes.c_void_p()
    initial_folder = ctypes.c_void_p()
    selected_folder = ctypes.c_void_p()
    path = ctypes.c_void_p()
    try:
        clsid = GUID.parse("dc1c5a9c-e88a-4dde-a5a1-60f82a20aef7")
        dialog_iid = GUID.parse("d57c7288-d4ad-4768-be02-9d969532d960")
        item_iid = GUID.parse("43826d1e-e718-42ee-bc55-a1e261c37bfe")
        _check(ole.CoCreateInstance(ctypes.byref(clsid), None, 1, ctypes.byref(dialog_iid), ctypes.byref(dialog)))
        # IFileDialog vtable: GetOptions=10, SetOptions=9, SetFolder=12,
        # SetTitle=17, SetOkButtonLabel=18, Show=3, GetResult=20.
        options = wintypes.DWORD()
        _check(_method(dialog, 10, ctypes.c_long, ctypes.POINTER(wintypes.DWORD))(dialog, ctypes.byref(options)))
        flags = (options.value | 0x40 | 0x8) & ~0x200  # Filesystem, no chdir, single selection.
        _check(_method(dialog, 9, ctypes.c_long, wintypes.DWORD)(dialog, flags | 0x20))
        _check(_method(dialog, 17, ctypes.c_long, wintypes.LPCWSTR)(dialog, "Multinode — папка для пакетного апскейла"))
        _check(_method(dialog, 18, ctypes.c_long, wintypes.LPCWSTR)(dialog, "Выбрать папку"))
        if directory and os.path.isdir(directory):
            _check(shell.SHCreateItemFromParsingName(directory, None, ctypes.byref(item_iid), ctypes.byref(initial_folder)))
            _check(_method(dialog, 12, ctypes.c_long, ctypes.c_void_p)(dialog, initial_folder))
        # Keep the picker above the browser that initiated it.
        user = ctypes.WinDLL("user32")
        user.GetForegroundWindow.restype = wintypes.HWND
        result = _method(dialog, 3, ctypes.c_long, wintypes.HWND)(dialog, user.GetForegroundWindow())
        if result & 0xffffffff == 0x800704c7:  # ERROR_CANCELLED
            return ""
        _check(result)
        _check(_method(dialog, 20, ctypes.c_long, ctypes.POINTER(ctypes.c_void_p))(dialog, ctypes.byref(selected_folder)))
        # IShellItem::GetDisplayName(SIGDN_FILESYSPATH).
        _check(_method(selected_folder, 5, ctypes.c_long, wintypes.DWORD, ctypes.POINTER(ctypes.c_void_p))(
            selected_folder, 0x80058000, ctypes.byref(path)
        ))
        return ctypes.wstring_at(path)
    finally:
        if path:
            ole.CoTaskMemFree(path)
        for instance in (selected_folder, initial_folder, dialog):
            if instance:
                _method(instance, 2, wintypes.ULONG)(instance)
        ole.CoUninitialize()


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
    try:
        sys.stdout.write(choose_folder(sys.argv[1] if len(sys.argv) > 1 else ""))
    except OSError as error:
        sys.stderr.write(str(error))
        sys.exit(1)
