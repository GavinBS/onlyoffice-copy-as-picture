"""Check tracked project text, including files inside the plugin and workbook."""
import os
import re
import subprocess
from html import unescape
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
HAN = re.compile(r"[\u4e00-\u9fff]")


def check_text(name, data):
    for number, line in enumerate(data.decode("utf-8-sig").splitlines(), 1):
        if HAN.search(unescape(line)):
            raise SystemExit(f"{name}:{number}: found a character in U+4E00-U+9FFF")


def main():
    listing = subprocess.check_output(["git", "ls-files", "-z"], cwd=ROOT)
    paths = [Path(os.fsdecode(name)) for name in listing.split(b"\0") if name]
    if not paths:
        raise SystemExit("No tracked files to check.")
    members = 0
    for path in paths:
        if path.suffix in {".xlsx", ".plugin"}:
            with ZipFile(ROOT / path) as archive:
                for entry in archive.infolist():
                    if not entry.is_dir():
                        check_text(f"{path}!{entry.filename}", archive.read(entry))
                        members += 1
        else:
            check_text(path, (ROOT / path).read_bytes())
    print(f"Checked {len(paths)} tracked files, including {members} archive members.")


if __name__ == "__main__":
    main()
