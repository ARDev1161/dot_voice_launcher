"""Opt-in desktop focus control; no simulated key or mouse inputs."""
import os
import re
import shutil
import subprocess
import time


class FocusError(RuntimeError):
    pass


class WindowFocus:
    def __init__(self, env=None, which=shutil.which, run=subprocess.run, clock=time.monotonic, sleep=time.sleep):
        self.env = os.environ if env is None else env
        self.which, self.run, self.clock, self.sleep = which, run, clock, sleep
        self.previous = self.target = None
        self.deadline = 0

    def invoke(self, *args):
        try:
            return self.run(
                [self.tool, *args], check=True, text=True, capture_output=True, timeout=2
            ).stdout.strip()
        except (OSError, subprocess.SubprocessError) as exc:
            raise FocusError("Could not query or activate the desktop window.") from exc

    @staticmethod
    def window_id(value):
        if re.fullmatch(r"[1-9][0-9]*|\{[0-9A-Fa-f-]{36}\}", value):
            return value
        raise FocusError("The desktop did not return a valid window ID.")

    def active(self):
        return self.window_id(self.invoke("getactivewindow"))

    def firefox_windows(self):
        flags = ["--onlyvisible"] if self.kind == "xdotool" else []
        result = self.invoke("search", *flags, "--class", r"^(org[.]mozilla[.])?[Ff]irefox(-esr)?$")
        return {self.window_id(line) for line in result.splitlines() if line.strip()}

    def begin(self):
        if self.previous:
            self.restore()
        session = self.env.get("XDG_SESSION_TYPE", "").casefold()
        desktop = self.env.get("XDG_CURRENT_DESKTOP", "").casefold().split(":")
        if session == "wayland" and "kde" in desktop:
            self.kind = "kdotool"
        elif session == "x11" or (not session and self.env.get("DISPLAY") and
                                  not self.env.get("WAYLAND_DISPLAY")):
            self.kind = "xdotool"
        else:
            raise FocusError("Temporary focus supports KDE Plasma Wayland and X11; disable it on other desktops.")
        self.tool = self.which(self.kind)
        if not self.tool:
            raise FocusError(f"Install {self.kind} or turn off temporary window focus.")
        self.previous = self.active()
        self.target = None
        self.deadline = self.clock() + 30
        return "saved"

    def raise_firefox(self):
        self.require_lease()
        if self.active() != self.previous:
            raise FocusError("Focus changed meanwhile; no window was activated.")
        choices = self.firefox_windows()
        if len(choices) != 1:
            raise FocusError("Open one Firefox window or focus the configured Dot chat manually.")
        self.target = next(iter(choices))
        self.invoke("windowactivate", self.target)
        return "requested"

    def require_lease(self):
        if not self.previous or self.clock() > self.deadline:
            raise FocusError("Window focus request expired.")

    def claim(self):
        # Cross-check that the Firefox window is still focused after the
        # extension observed document.hasFocus() in the configured chat.
        self.require_lease()
        focused = self.active()
        if focused not in self.firefox_windows() or (self.target and self.target != focused):
            raise FocusError("The configured Firefox page did not keep focus.")
        self.target = focused
        return "focused"

    def restore(self):
        old, target = self.previous, self.target
        self.previous = self.target = None
        if not old or not target or old == target or self.clock() > self.deadline:
            return "unchanged"
        if self.active() != target:
            return "unchanged"
        self.invoke("windowactivate", old)
        for _ in range(3):
            focused = self.active()
            if focused == old:
                return "restored"
            if focused != target:
                return "unchanged"
            self.sleep(0.08)
        raise FocusError("The desktop did not restore the previous window.")

    def dispatch(self, action):
        method = {
            "begin": self.begin, "raise": self.raise_firefox,
            "claim": self.claim, "restore": self.restore,
        }.get(action) if isinstance(action, str) else None
        if not method:
            raise FocusError("Unknown window focus operation.")
        return method()
