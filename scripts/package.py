"""Build and verify a reproducible ONLYOFFICE plugin using only the stdlib."""
import json
import sys
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "plugin"
OUTPUT = ROOT / "dist" / "onlyoffice-copy-as-picture.plugin"
PLUGIN_FILES = ("config.json", "icon.svg", "index.html", "capture.js", "main.js",
                "preview.html", "preview.css", "preview.js")


def package(check=False):
    data = {name: (SOURCE / name).read_bytes() for name in PLUGIN_FILES}
    manifest = json.loads(data["config.json"])
    for entry in manifest["variations"]:
        for path in [entry["url"], *entry["icons"]]:
            if path not in data:
                raise ValueError(f"Missing asset {path}")
    data["LICENSE"] = (ROOT / "LICENSE").read_bytes()
    if not check:
        OUTPUT.parent.mkdir(exist_ok=True)
        with ZipFile(OUTPUT, "w") as archive:
            for name, content in data.items():
                entry = ZipInfo(name)
                entry.create_system = 3
                entry.external_attr = 0o100644 << 16
                archive.writestr(entry, content, compress_type=ZIP_DEFLATED)
    with ZipFile(OUTPUT) as archive:
        if archive.namelist() != list(data) or archive.testzip() is not None:
            raise ValueError("Invalid archive")
        for name, content in data.items():
            if archive.read(name) != content:
                raise ValueError(f"Stale asset {name}")
    print(f"{OUTPUT.name} v{manifest['version']} ({OUTPUT.stat().st_size} bytes)")


if __name__ == "__main__":
    package("--check" in sys.argv)
