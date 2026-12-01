from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
import json


base = Path(__file__).resolve().parents[1]
package = base / "package.json"
manifest = json.loads(package.read_text(encoding="utf-8"))
manifest.pop("devDependencies", None)
manifest.pop("engines", None)
manifest.pop("scripts", None)
manifest["dependencies"].pop("three")
if not (base / "node_modules" / "@cloudbase" / "node-sdk" / "package.json").is_file():
    raise SystemExit("Run npm ci before packaging the CloudBase function")
bootstrap = """#!/bin/bash
set -eu
cd "$(dirname "$0")"
export HOST=0.0.0.0
export PORT=9000
export NODE_ENV=production
if [ -x /var/lang/node20/bin/node ]; then
  exec /var/lang/node20/bin/node server/index.mjs
fi
exec node server/index.mjs
"""

with ZipFile(base / "butter-cloudbase.zip", "w", ZIP_DEFLATED) as zipfile:
    zipfile.writestr("package.json", json.dumps(manifest))
    entry = ZipInfo("scf_bootstrap")
    entry.create_system = 3
    entry.external_attr = 0o100755 << 16
    zipfile.writestr(entry, bootstrap)
    for path in sorted((base / "server").glob("*")):
        if path.is_file():
            zipfile.write(path, path.relative_to(base).as_posix())
    zipfile.write(base / "public" / "physics.mjs", "public/physics.mjs")
    # Bundle runtime packages so that the HTTP function can start without a cloud install.
    dependency_names = [key.removeprefix("node_modules/") for key in
                        json.loads((base / "package-lock.json").read_text(encoding="utf-8"))["packages"]
                        if key.startswith("node_modules/") and key != "node_modules/three"]
    written = set()
    for name in dependency_names:
        if name.startswith("@esbuild/") or name == "esbuild":
            continue
        for path in (base / "node_modules" / name).rglob("*"):
            if path.is_file() and not path.is_symlink():
                archive_path = path.relative_to(base).as_posix()
                if archive_path not in written:
                    zipfile.write(path, archive_path)
                    written.add(archive_path)

print(base / "butter-cloudbase.zip")
