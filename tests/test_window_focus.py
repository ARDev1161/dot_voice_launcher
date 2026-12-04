import unittest
from types import SimpleNamespace
from host.window_focus import FocusError, WindowFocus


class Desktop:
    def __init__(self, ids=("12", "24")):
        self.foreground, self.firefox = ids
        self.previous = self.foreground
        self.moves = []
        self.denied = False
        self.commands = []
        self.now = 100
        self.matches = [self.firefox]

    def run(self, argv, **kwargs):
        assert kwargs.get("timeout") == 2
        self.commands.append(argv)
        if argv[1] == "getactivewindow":
            return SimpleNamespace(stdout=self.foreground)
        if argv[1] == "search":
            return SimpleNamespace(stdout="\n".join(self.matches))
        assert argv[1] == "windowactivate"
        self.moves.append(argv[2])
        if not self.denied:
            self.foreground = argv[2]
        return SimpleNamespace(stdout="")

    def helper(self, kind="x11", desktop="XFCE", found=True):
        return WindowFocus(
            env={"XDG_SESSION_TYPE": kind, "XDG_CURRENT_DESKTOP": desktop},
            which=(lambda name: "/bin/" + name if found else None), run=self.run,
            clock=lambda: self.now, sleep=lambda _: None,
        )


class FocusTests(unittest.TestCase):
    def test_x11_focus_and_restore(self):
        d = Desktop()
        w = d.helper()
        w.dispatch("begin")
        w.dispatch("raise")
        w.dispatch("claim")
        self.assertEqual(w.dispatch("restore"), "restored")
        self.assertEqual(d.moves, ["24", "12"])
        self.assertIn("--onlyvisible", next(cmd for cmd in d.commands if cmd[1] == "search"))

    def test_wayland_kde_uses_kwin_ids(self):
        d = Desktop(("{12345678-abcd-4000-8000-123456789abc}", "{12345678-abcd-4000-8000-123456789abd}"))
        w = d.helper("wayland", "KDE")
        w.begin()
        d.foreground = d.firefox  # browser successfully activated its own window
        w.claim()
        self.assertEqual(w.restore(), "restored")
        self.assertTrue(all(cmd[0] == "/bin/kdotool" for cmd in d.commands))
        self.assertEqual(d.moves, [d.previous])

    def test_does_not_steal_if_user_switches(self):
        d = Desktop()
        w = d.helper()
        w.begin()
        w.raise_firefox()
        w.claim()
        d.foreground = "33"
        self.assertEqual(w.restore(), "unchanged")
        self.assertEqual(d.moves, ["24"])

    def test_no_unconfirmed_or_ambiguous_window_moves(self):
        d = Desktop()
        w = d.helper()
        w.begin()
        d.matches.append("30")
        with self.assertRaises(FocusError):
            w.raise_firefox()
        self.assertEqual(w.restore(), "unchanged")
        self.assertEqual(d.moves, [])

    def test_missing_tool_and_gnome_wayland(self):
        d = Desktop()
        for kind, de, found in [("wayland", "GNOME", True), ("wayland", "KDE", False)]:
            with self.subTest(kind=kind, de=de, found=found), self.assertRaises(FocusError):
                d.helper(kind, de, found).begin()
        self.assertEqual(d.commands, [])

    def test_expired_lease_never_restores(self):
        d = Desktop()
        w = d.helper()
        w.begin()
        w.raise_firefox()
        w.claim()
        d.now += 31
        self.assertEqual(w.restore(), "unchanged")
        self.assertEqual(d.moves, ["24"])

    def test_reports_if_wm_refuses_to_restore(self):
        d = Desktop()
        w = d.helper()
        w.begin()
        w.raise_firefox()
        w.claim()
        d.denied = True
        with self.assertRaises(FocusError):
            w.restore()
