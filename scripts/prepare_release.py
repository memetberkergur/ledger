import argparse
import re
import shutil
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "web"
SEMVER = r"(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}"
TAG = re.compile(rf"v{SEMVER}")
FOOTER = re.compile(rf'(?<=id="app-version">)v{SEMVER}(?=</span>)')
ASSET_VERSION = re.compile(r"(?<=\?v=)\d+(?:\.\d+){0,2}(?=[\"'])")
CACHE_VERSION = re.compile(r'(?<=ledger-shell-v)\d+(?:\.\d+){0,2}(?=")')


def prepare(tag, output):
    if not TAG.fullmatch(tag):
        raise ValueError("Sürüm etiketi v1.0.0 biçiminde olmalı.")
    output = output.resolve()
    if output == WEB or WEB in output.parents:
        raise ValueError("Yayın çıktısını web klasörünün dışında oluşturun.")
    if output.exists():
        raise ValueError(f"Yayın çıktı klasörü zaten var: {output}")
    if any(path.is_symlink() for path in WEB.rglob("*")):
        raise ValueError("web klasöründeki sembolik bağlantıları kaldırın.")

    version = tag[1:]
    html, found = FOOTER.subn(tag, (WEB / "index.html").read_text(encoding="utf-8"))
    if found != 1:
        raise ValueError("Alt bilginin sürüm satırı bulunamadı.")

    shutil.copytree(WEB, output, ignore=shutil.ignore_patterns("*.pdf", "*.sqlite*", ".env*", "__pycache__"))
    (output / "index.html").write_text(html, encoding="utf-8")
    for path in [output / "index.html", *output.glob("*.js")]:
        text = path.read_text(encoding="utf-8")
        updated = ASSET_VERSION.sub(version, text)
        if path.name == "sw.js":
            updated = CACHE_VERSION.sub(version, updated)
        path.write_text(updated, encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description="Ledger yayın dosyalarını Git etiketine göre hazırlar.")
    parser.add_argument("tag")
    parser.add_argument("--output", type=Path, default=ROOT / "dist")
    args = parser.parse_args()
    try:
        prepare(args.tag, args.output)
    except (OSError, ValueError) as exc:
        parser.error(str(exc))
    print(f"Ledger {args.tag} -> {args.output}")


if __name__ == "__main__":
    main()
