"""Optional repository-scoped read access, encrypted for the current Windows user.

No credentials live in the node, update jobs, ZIPs or browser state. Run this
file directly on each test PC to enter a read-only fine-grained GitHub token.
Public releases and loopback tests need no stored token.
"""
import argparse
import ctypes
from ctypes import wintypes
import getpass
import hashlib
import os
from pathlib import Path
import re
import tempfile
import warnings


def repository_name(repository):
    if not isinstance(repository, str) or not re.fullmatch(r'rmstools/[A-Za-z0-9_.-]+', repository):
        raise ValueError('Expected an RMS Tools repository: rmstools/repository-name.')
    return repository.lower()


def validate_token(token):
    if not isinstance(token, str) or not re.fullmatch(r'[A-Za-z0-9_]{20,255}', token):
        raise ValueError('Invalid access token. Enter the token only, without spaces.')
    return token


def credential_path(repository):
    repository = repository_name(repository)
    local = os.environ.get('LOCALAPPDATA')
    if not local or not Path(local).is_absolute():
        raise ValueError('Windows local application data is unavailable.')
    name = hashlib.sha256(repository.encode('ascii')).hexdigest() + '.bin'
    return Path(local) / 'RMS Tools/Multinode/read-access' / name


def crypt(data, repository, *, decrypt=False):
    if os.name != 'nt':
        raise ValueError('Private release credentials require Windows.')

    class Blob(ctypes.Structure):
        _fields_ = [('size', wintypes.DWORD), ('data', ctypes.POINTER(ctypes.c_ubyte))]

    def blob(value):
        buffer = ctypes.create_string_buffer(value)
        return Blob(len(value), ctypes.cast(buffer, ctypes.POINTER(ctypes.c_ubyte)))

    source = blob(data)
    entropy = blob(('RMS-Multinode-read-v1:' + repository_name(repository)).encode('ascii'))
    result = Blob()
    library = ctypes.WinDLL('crypt32', use_last_error=True)
    function = library.CryptUnprotectData if decrypt else library.CryptProtectData
    function.argtypes = [ctypes.POINTER(Blob), ctypes.c_void_p, ctypes.POINTER(Blob),
                         ctypes.c_void_p, ctypes.c_void_p, wintypes.DWORD, ctypes.POINTER(Blob)]
    function.restype = wintypes.BOOL
    # UI forbidden; deliberately do NOT use CRYPTPROTECT_LOCAL_MACHINE.
    if not function(ctypes.byref(source), None, ctypes.byref(entropy), None, None, 1, ctypes.byref(result)):
        raise ValueError('Windows could not unlock/save private release access. Configure it again for this Windows user.')
    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    kernel.LocalFree.argtypes = [ctypes.c_void_p]
    kernel.LocalFree.restype = ctypes.c_void_p
    try:
        return ctypes.string_at(result.data, result.size)
    finally:
        kernel.LocalFree(result.data)


def load(repository):
    if os.name != 'nt':
        return None
    path = credential_path(repository)
    try:
        with path.open('rb') as stream:
            data = stream.read(16385)
    except FileNotFoundError:
        return None
    if not data or len(data) > 16384:
        raise ValueError('Invalid private release access file. Configure access again.')
    try:
        return validate_token(crypt(data, repository, decrypt=True).decode('ascii'))
    except (UnicodeError, ValueError):
        raise ValueError('Private release access could not be read. Configure it again on this PC.') from None


def save(repository, token):
    encrypted = crypt(validate_token(token).encode('ascii'), repository)
    path = credential_path(repository)
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, name = tempfile.mkstemp(prefix='.access-', dir=path.parent)
    try:
        with os.fdopen(fd, 'wb') as stream:
            stream.write(encrypted)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(name, path)
    finally:
        Path(name).unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--repository', required=True)
    parser.add_argument('--remove', action='store_true', help='Remove only this repository\'s saved access')
    args = parser.parse_args()
    repository_name(args.repository)
    if args.remove:
        credential_path(args.repository).unlink(missing_ok=True)
        print('Private release access removed for ' + args.repository)
        return
    print('Repository: ' + args.repository)
    print('Use a fine-grained token limited to this repository, Contents: Read-only.')
    print('The token stays encrypted under your Windows account. Do not send it in chat.')
    with warnings.catch_warnings():
        warnings.simplefilter('error', getpass.GetPassWarning)
        token = getpass.getpass('Read-only token (input hidden): ')
    save(args.repository, token)
    del token
    print('Access saved. In Multinode, click Check now (checks have a 60-second cooldown).')


if __name__ == '__main__':
    try:
        main()
    except (ValueError, OSError, EOFError, getpass.GetPassWarning) as error:
        print('Could not configure private release access: ' + str(error))
        raise SystemExit(1)
