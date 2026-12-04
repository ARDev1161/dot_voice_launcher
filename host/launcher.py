"""Firefox native host. PCM and transcripts never leave this process."""
import json
import os
import re
import struct
import subprocess
import sys
import threading
import time
from pathlib import Path

RATE = 16000
FRAME = 640  # 20ms mono s16le
ROOT = Path(os.environ.get("XDG_CONFIG_HOME", Path.home() / ".config")) / "dot-voice-launcher"
MAX_MSG = 65536
WIRE_LOCK = threading.Lock()

def read_exact(stream, size):
    buf = bytearray()
    while len(buf) < size:
        part = stream.read(size - len(buf))
        if not part:
            return None
        buf.extend(part)
    return bytes(buf)

def read_message(stream):
    head = read_exact(stream, 4)
    if head is None:
        return None
    size, = struct.unpack("=I", head)
    if not 0 < size <= MAX_MSG:
        raise ValueError("Invalid native message size")
    body = read_exact(stream, size)
    if body is None:
        return None
    return json.loads(body)

def send(event, stream=None, **fields):
    stream = stream if stream is not None else sys.stdout.buffer
    data = json.dumps({"event": event, **fields}).encode()
    with WIRE_LOCK:
        stream.write(struct.pack("=I", len(data)) + data)
        stream.flush()

def normalize(s):
    return " ".join(re.findall(r"[^\W_]+", s.casefold()))

def is_wake(result, phrase):
    return bool(phrase) and normalize(result) == phrase

def main():
    from vosk import KaldiRecognizer, Model, SetLogLevel
    import webrtcvad
    from window_focus import FocusError, WindowFocus

    cfg = json.loads((ROOT / "config.json").read_text("utf8"))
    phrase = normalize(cfg.get("phrase", "привет нота"))
    if not phrase:
        raise ValueError("The wake phrase is empty.")
    model = Path(cfg["model_path"]).expanduser()
    if not model.is_dir():
        raise ValueError("Set model_path to the extracted Vosk model directory.")
    SetLogLevel(-1)
    recog = KaldiRecognizer(Model(str(model)), RATE, json.dumps([phrase, "[unk]"], ensure_ascii=False))
    vad = webrtcvad.Vad(2)
    mode = threading.Event()
    window_focus = WindowFocus()
    command = ["parec", "--raw", "--format=s16le", "--channels=1", "--rate=16000", "--latency-msec=50"]
    if cfg.get("source"):
        command.append("--device=" + str(cfg["source"]))
    with subprocess.Popen(command, stdout=subprocess.PIPE, bufsize=0) as mic:
        def commands():
            try:
                while (data := read_message(sys.stdin.buffer)) is not None:
                    if isinstance(data, dict) and type(data.get("call")) is bool:
                        mode.set() if data["call"] else mode.clear()
                    if isinstance(data, dict) and type(data.get("focusId")) is int:
                        rid = data["focusId"]
                        try:
                            outcome = window_focus.dispatch(data.get("focus"))
                            send("focus", focusId=rid, outcome=outcome)
                        except FocusError as exc:
                            send("focus", focusId=rid, error=str(exc))
            except (OSError, ValueError):
                pass
            finally:
                try:
                    window_focus.restore()
                except FocusError:
                    pass
                try:
                    mic.terminate()
                except ProcessLookupError:
                    pass

        threading.Thread(target=commands, daemon=True).start()
        active = False
        last_alive = last_speech = 0.0
        last_wake = -10.0
        ready = False
        while (pcm := read_exact(mic.stdout, FRAME)) is not None:
            if not ready:
                send("ready")
                ready = True
            now = time.monotonic()
            if now-last_alive >= 1:
                send("alive")
                last_alive = now
            current = mode.is_set()
            if current != active:
                recog.Reset()
                active = current
            if active:
                if vad.is_speech(pcm, RATE) and now-last_speech >= 0.35:
                    send("speech")
                    last_speech = now
            elif recog.AcceptWaveform(pcm):
                result = json.loads(recog.Result()).get("text", "")
                if is_wake(result, phrase) and now-last_wake >= 4:
                    send("wake")
                    last_wake = now
        code = mic.wait()
        if code not in (0, -15):
            raise RuntimeError("parec stopped. Check the selected PipeWire/PulseAudio microphone.")

if __name__ == "__main__":
    try:
        main()
    except BrokenPipeError:
        pass
    except Exception as exc:
        # Never include recognized words or microphone samples in status messages.
        try:
            send("error", message=str(exc))
        except BrokenPipeError:
            pass
        sys.exit(1)
