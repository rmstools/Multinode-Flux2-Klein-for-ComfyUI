"""Build an inspectable release candidate from the working tree, without Git staging.

Only runtime directories and named public documents are shipped. Tests and design
studies stay in the source checkout. No files in the checkout are deleted/changed.
The resulting ZIP is a candidate, not evidence of runtime or license approval.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import zipfile

ROOT = Path(__file__).resolve().parents[1]
PUBLIC_FILES = (
    "__init__.py", "startup_banner.py", "bridge_nodes.py", "browser_images.py", "browser_branding.py", "dependencies.py", "registry.py",
    "model_dependencies.json", "README.md", "LICENSE",
    "THIRD_PARTY_NOTICES.md", "requirements.txt", "COPYRIGHT",
    "MODEL_LICENSES.md", "Install_Dependencies.bat",
)
RUNTIME_DIRS = ("internal_nodes", "web", "workflows", "licenses", "rms_launch", "rms_update")
FONT_LICENSES = {
    "Michroma-Regular.ttf": "Michroma-OFL.txt",
    "Allura-Regular.ttf": "Allura-OFL.txt",
    "Audiowide-Regular.ttf": "Audiowide-OFL.txt",
    "Comfortaa.ttf": "Comfortaa-OFL.txt",
    "Lobster-Regular.ttf": "Lobster-OFL.txt",
    "MarckScript-Regular.ttf": "MarckScript-OFL.txt",
    "RubikMonoOne-Regular.ttf": "RubikMonoOne-OFL.txt",
    "RussoOne-Regular.ttf": "RussoOne-OFL.txt",
    "Unbounded.ttf": "Unbounded-OFL.txt",
    "YesevaOne-Regular.ttf": "YesevaOne-OFL.txt",
}


def release_files(root: Path = ROOT) -> list[Path]:
    root = root.resolve()
    paths = [root / name for name in PUBLIC_FILES]
    for dirname in RUNTIME_DIRS:
        directory = root / dirname
        if not directory.is_dir():
            raise ValueError(f"Missing runtime directory: {dirname}")
        paths.extend(p for p in directory.rglob("*") if p.is_file())
    result = []
    for path in sorted(set(paths)):
        relative = path.relative_to(root)
        if not path.resolve().is_relative_to(root) or path.is_symlink():
            raise ValueError(f"Release input escapes checkout or is a symlink: {relative}")
        if not path.is_file():
            raise ValueError(f"Missing release input: {relative}")
        if "__pycache__" in relative.parts or path.suffix in {".pyc", ".pyo", ".tmp"}:
            continue
        if path.name.startswith(".") or path.name in {"Thumbs.db", "desktop.ini"}:
            continue
        if path.suffix.lower() in {".pt", ".pth", ".safetensors", ".onnx", ".ckpt"}:
            raise ValueError(f"Model weights must not be distributed: {relative}")
        if relative.parts[:3] == ("internal_nodes", "assets", "fonts"):
            if path.name not in {*FONT_LICENSES, *FONT_LICENSES.values()}:
                continue  # User-added fonts need their own distribution permission.
        result.append(path)
    for font, license_name in FONT_LICENSES.items():
        for name in (font, license_name):
            if root / "internal_nodes/assets/fonts" / name not in result:
                raise ValueError(f"Missing bundled font/license: {name}")
    for name in ("rms_update/build_release.py", "licenses/sources/three-0.170.0.tgz", "licenses/sources/README.md"):
        if root / name not in result:
            raise ValueError(f"Missing reproduction material: {name}")
    vendor = root / "licenses/sources/three-0.170.0.tgz"
    if hashlib.sha256(vendor.read_bytes()).hexdigest() != "4a608a355dcaba72e0e5383cdc814303f5b6060b43c238cdf6932dceb699238d":
        raise ValueError("Three.js upstream source checksum mismatch")
    return result


def build_release(destination: Path, root: Path = ROOT, *, source: bool = False, version: str | None = None, repository: str | None = None) -> dict:
    root, destination = root.resolve(), destination.resolve()
    # Keep archive data outside its own inputs, and never replace an earlier build.
    if destination.is_relative_to(root) and not destination.is_relative_to(root / "dev/packages"):
        raise ValueError("Place the archive outside the checkout or under dev/packages/")
    files = release_files(root)
    # --source is a compatibility alias: the installable package includes
    # editable product source and required vendor sources; never maintainer tools.
    manifest = {"format": "rms-multinode-release-v1", "files": []}
    if version or repository:
        if not version or not repository:
            raise ValueError("An update package needs version and repository.")
        import sys
        sys.path.insert(0, str(ROOT))
        from rms_update.core import manifest as validate_manifest
        manifest.update(product="RMS_Multinode", update_protocol=1, version=version, repository=repository)
        if destination.name != f"RMS_Multinode-{version}.zip":
            raise ValueError("Update package filename must be RMS_Multinode-VERSION.zip")
    destination.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(destination, "x", zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
        for path in files:
            relative = path.relative_to(root).as_posix()
            data = path.read_bytes()
            manifest["files"].append({"path": relative, "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()})
            info = zipfile.ZipInfo("RMS_Multinode/" + relative, date_time=(2026, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            archive.writestr(info, data)
        if version:
            validate_manifest(manifest)
        info = zipfile.ZipInfo("RMS_Multinode/RELEASE_MANIFEST.json", date_time=(2026, 1, 1, 0, 0, 0))
        info.compress_type = zipfile.ZIP_DEFLATED
        archive.writestr(info, json.dumps(manifest, ensure_ascii=False, indent=2).encode("utf-8"))
    with zipfile.ZipFile(destination) as archive:
        if archive.testzip():
            raise ValueError("Archive integrity check failed")
    return manifest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="New ZIP path (existing files are never overwritten)")
    parser.add_argument("--source", action="store_true", help="Compatibility alias: the package already includes product source")
    parser.add_argument("--version", help="Stable update release, e.g. 1.0.1")
    parser.add_argument("--repository", help="Confirmed rmstools/repository; never inferred")
    args = parser.parse_args()
    manifest = build_release(args.output, source=args.source, version=args.version, repository=args.repository)
    print(f"Candidate: {args.output.resolve()}")
    print(f"{len(manifest['files'])} files; {args.output.stat().st_size / 1048576:.2f} MiB compressed")


if __name__ == "__main__":
    main()
