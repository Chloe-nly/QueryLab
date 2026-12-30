"""Check local Markdown references, SVG structure and core repository metadata."""
import json
import re
from pathlib import Path
from urllib.parse import unquote, urlsplit
from xml.etree import ElementTree

ROOT = Path(__file__).resolve().parents[1]


def verify():
    pkg = json.loads((ROOT / "package.json").read_text())
    lock = json.loads((ROOT / "package-lock.json").read_text())
    if not pkg["version"] == lock["version"] == lock["packages"][""]["version"]:
        raise SystemExit("Package versions disagree")
    files = set(pkg["files"]) | {"package.json", "package-lock.json"}
    for name in sorted(files):
        path = ROOT / name
        if name.endswith(".md"):
            text = path.read_text(encoding="utf-8")
            for href in re.findall(r'\]\(([^)\s]+)\)', text):
                ref = urlsplit(href)
                if ref.scheme in {"http", "https"} or not ref.path:
                    continue
                target = (path.parent / unquote(ref.path)).resolve()
                if not target.is_file() or not target.is_relative_to(ROOT) or target.relative_to(ROOT).as_posix() not in files:
                    raise SystemExit(f"Unpublished local link in {name}: {href}")
        if name.endswith(".svg"):
            svg = ElementTree.parse(path).getroot()
            if svg.tag != "{http://www.w3.org/2000/svg}svg" or "viewBox" not in svg.attrib:
                raise SystemExit(f"Invalid SVG: {name}")
            for element in svg.iter():
                if element.tag.rsplit("}", 1)[-1] in {"script", "foreignObject"}:
                    raise SystemExit(f"Active content in {name}")
                for key, value in element.attrib.items():
                    if key.startswith("on") or (key.endswith("href") and not value.startswith("#")):
                        raise SystemExit(f"External or active reference in {name}")
    print("Documentation and package metadata verified.")


if __name__ == "__main__":
    verify()
