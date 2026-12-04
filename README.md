# Dot Voice Launcher

Experimental Linux + Firefox add-on for an existing ChatGPT Dot conversation. Say **«Привет, Нота»** and it attempts to open a voice call in that same chat. It hangs up an owned call after **60 seconds** of silence by default, then waits again. Set 30 seconds in the popup if you prefer. This is an unofficial UI integration, not a Dot API. Firefox must be running, signed in and able to start a Dot call normally.

**Status:** prototype. The local protocol, call/idle state machine and browser flow with a simulated Dot page are tested. The live ChatGPT call, Firefox permissions and far-field wake recognition still need a manual test on the target PC. Chrome/Chromium, sleep/locked-screen wake, Flatpak/Snap Firefox and libaudition are outside v0.

## 1. Test the browser step before installing a listener

1. Clone this repository. In Firefox open `about:debugging#/runtime/this-firefox`. Click **Load Temporary Add-on** and select `extension/manifest.json`. Add-ons loaded this way are unloaded when Firefox restarts.
2. Open **your Dot chat**. Keep it in the active tab and copy the URL from the address bar. For a URL like `/dots?id=…`, the ID in the query is part of the selected chat. Do not post your URL or ID publicly.
3. Click the extension icon. Set the exact URL and temporarily set Start selector to `button#a` and End selector to `button#b`. Save with local listening unchecked.
4. Click **List visible buttons** in the popup before and during a manually started call. Identify the actual call and hang-up buttons. Copy their exact local labels or test IDs, for example `button[aria-label="EXACT LABEL"]` or `button[data-testid="EXACT-ID"]`. Those are examples, not guaranteed selector values. Open the extension popup again if it closes. Complete Firefox's normal microphone prompt during the manual test.
5. Hang up that manual call. Save the two actual selectors and click **Test start**. The extension will focus the configured tab (or open it), click once, and require the hang-up control to appear before calling it active. The bundled keyboard shortcut is Alt+Shift+J when available. If Firefox/ChatGPT insists on a trusted click despite previously allowed microphone access, treat that as a failed test; this prototype does not bypass browser or account prompts.
6. A manually opened call is never adopted or ended by the add-on.

## 2. Turn on the local wake phrase

Install normal desktop Firefox, Python 3 + venv, and the PulseAudio CLI client (`parec`, `pactl`). PipeWire with its PulseAudio compatibility service works; on Manjaro the client utilities are provided by `libpulse`. Use your ordinary mic to start.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python host/install.py
```

Download and extract one [small Vosk model](https://alphacephei.com/vosk/models) with dynamic vocabulary support. The selected model determines the spoken language; this is a single-language recognizer. Set `model_path` to the unpacked directory and `phrase` to the words you want to say, in the local file `${XDG_CONFIG_HOME:-$HOME/.config}/dot-voice-launcher/config.json`.

| Spoken language | Suggested model | Example `phrase` |
| --- | --- | --- |
| Russian | `vosk-model-small-ru-0.22` | `привет нота` (default) |
| English (US) | `vosk-model-small-en-us-0.15` | `hello nota` if recognized; otherwise `hello assistant` |
| German | `vosk-model-small-de-0.15` | `hallo computer` |
| Spanish | `vosk-model-small-es-0.42` | `hola asistente` |
| French | `vosk-model-small-fr-0.22` | `bonjour assistant` |

For other languages, use the [official model list](https://alphacephei.com/vosk/models) and choose a model that supports runtime grammar changes. Use the model's writing system: for English set `"phrase": "hello nota"`, not `"hello нота"`. Wake phrases are matched as complete phrases, without punctuation or case. A restricted grammar does not teach Vosk an unknown word, so switch to common words if a name is not recognized. Examples are suggestions, not a measured wake-word accuracy guarantee.

To select a microphone, run `pactl list short sources` and put its name in `source` (leave blank for the default mic; do not use a `.monitor` source). In Firefox select the same regular microphone for ChatGPT calls.

Enable **Listen locally for my wake phrase** and save. Wait for “Listening locally…” in the popup. Say your configured wake phrase on its own, then wait for the call to start before speaking. If you change the local config, toggle listening off and back on. To stop standby mic capture, uncheck it or unload the add-on.

The listener sends only events to Firefox, not recordings or transcripts. Firefox sends voice to ChatGPT only when the normal call is active. An owned call resets its idle timer when the mic detects speech or Firefox reports playback from the Dot tab. If the listener fails or stops producing audio, auto-hang-up stops rather than guessing that silence occurred. No cookies, sign-in credentials or personal chat URLs are packaged.

## Optional: take focus briefly and give it back

If Firefox starts ringing but only connects when you switch to it, turn on
**Briefly focus Firefox on wake, then return to the previous window** in the
extension popup. This is off by default and affects voice-triggered calls only,
not **Test start**.

- **KDE Plasma 6 on Wayland**: install [kdotool](https://github.com/jinliu/kdotool).
  It must be discoverable in Firefox's environment; check `command -v kdotool`.
  Firefox native messaging still runs as your user. No `sudo` or simulated
  key presses are required.
- **X11**: install `xdotool` from your distribution's package manager.
- **Other Wayland desktops (including GNOME)**: leave this option off. The normal
  wake phrase path still works where the browser permits it. This project does
  not try to bypass compositor restrictions.

After updating an existing installation, reload the extension at
`about:debugging#/runtime/this-firefox`; this also restarts its local listener.
If Firefox does not open the grant dialog or does not receive focus, check the
popup status. Leave just one Firefox window open for the first test. The add-on
won't press Call if Firefox never gains focus. It returns to the previous
window after a short delay, and won't switch you back if you have already
selected a different window. Some fullscreen games may still pause while focus
is briefly away. This is separate from the voice timer.

## 3. Acceptance test on the PC

- Start via Test start with listening disabled; verify a real Dot greeting or reply. Repeat after granting browser permissions.
- Enable the listener and say the phrase near the mic and then from across the room. Speak during a call and say the wake phrase again; only one call should remain open.
- During an owned call, speak or listen to a reply near the end of the timeout and verify the timer resets. Then wait in silence for 60 seconds, verify the call ends, and use the phrase again.
- A failed login, changed UI, navigation away or missing control must not start another chat or hang up a call opened manually. Audio from other apps or people can confuse the local listener; check normal household conditions.

## Development checks

```sh
node --test tests/*.test.js
python3 -m unittest discover -s tests -v
```

Not affiliated with OpenAI. See [ChatGPT's Dot calling guide](https://learn.chatgpt.com/docs/dots/channels#chatgpt-and-voice) and [Firefox native messaging](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/Native_messaging).
