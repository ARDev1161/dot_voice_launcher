"""Install the Firefox manifest only, for this Linux user. No sudo."""
import json
import os
import stat
import sys
from pathlib import Path

root = Path(__file__).resolve().parent
if sys.prefix == sys.base_prefix:
    raise SystemExit("Run with .venv/bin/python host/install.py")
dest = Path.home() / ".mozilla/native-messaging-hosts"
dest.mkdir(parents=True, exist_ok=True)
# Firefox requires an executable path; use a wrapper with the venv interpreter.
import shlex
wrapper = root / "run-host.local"
wrapper.write_text("#!/bin/sh\nexec " + shlex.quote(sys.executable) + " " +
                   shlex.quote(str(root / "launcher.py")) + "\n")
wrapper.chmod(stat.S_IRUSR | stat.S_IWUSR | stat.S_IXUSR)
manifest = dest / "dot_voice_launcher.json"
manifest.write_text(json.dumps({
    "name": "dot_voice_launcher", "description": "Local wake phrase and speech detector",
    "path": str(wrapper), "type": "stdio",
    "allowed_extensions": ["dot-voice-launcher@ardev1161.github.io"],
}, indent=2) + "\n")
config_dir = Path(os.environ.get("XDG_CONFIG_HOME", Path.home() / ".config")) / "dot-voice-launcher"
config_dir.mkdir(parents=True, exist_ok=True, mode=0o700)
config = config_dir / "config.json"
try:
    with config.open("x") as out:
        json.dump({"model_path": "", "phrase": "привет нота", "source": ""}, out, ensure_ascii=False, indent=2)
except FileExistsError:
    pass
print(f"Firefox manifest: {manifest}\nLocal config: {config}")
