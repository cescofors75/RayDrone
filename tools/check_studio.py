"""Offline smoke tests for the actual AudioWorklet, stereo WAV and Lab CSV."""
import csv
import io
import math
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import wave

from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def exercise(browser, url, width, height):
    mobile = width < 600
    page = browser.new_page(viewport={"width": width, "height": height},
                            locale="es-ES", is_mobile=mobile, has_touch=mobile)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(url)
    page.wait_for_function("!document.querySelector('#play').disabled")
    page.click("#play")
    page.wait_for_function("ctx.state === 'running' && latestPerf?.voices===36")
    assert page.evaluate("latestPerf.simulatedRays") == 2000
    for mode in ["medium", "professional", "basic"]:
        page.click(f'button[data-environment="{mode}"]')
        assert page.evaluate("document.body.dataset.environment") == mode
        assert page.evaluate("document.documentElement.scrollWidth") <= width
        assert page.evaluate("isPlaying")
    page.click("#rec")
    page.wait_for_function("recFrames > 0")
    with page.expect_download() as download:
        page.click("#rec")
    with wave.open(str(download.value.path())) as wav:
        assert wav.getnchannels() == 2 and wav.getsampwidth() == 2
        assert wav.getframerate() == page.evaluate("ctx.sampleRate")
        assert wav.getnframes() >= wav.getframerate()
        pcm = wav.readframes(wav.getnframes())
        assert len(pcm) == wav.getnframes()*4 and any(pcm)
    page.click("#play")
    if mobile:
        # Keep the Lab tests entirely offline. Inspect buffers without playing.
        page.evaluate("ctx.suspend()")
        for focus in [45, 110, None]:
            if focus is None:
                silence = io.BytesIO()
                with wave.open(silence, "wb") as w:
                    w.setparams((1, 2, 44100, 0, "NONE", "NONE"))
                    w.writeframes(bytes(88200))
                page.set_input_files("#file", {"name": "silence.wav", "mimeType": "audio/wav",
                                               "buffer": silence.getvalue()})
                page.wait_for_function("duration===1")
            page.evaluate("t=>{focusSec=t;return labRunTest()}", focus or .5)
            page.wait_for_function("!labRun.disabled", timeout=120000)
            assert page.evaluate("labNoisyBtn.disabled") == (focus is None)
            assert not page.evaluate("labCsvBtn.disabled")
            if focus:
                peak = page.evaluate("Math.max(...Object.values(labClips).flatMap(a=>Array.from(a, Math.abs)))")
                assert 0 < peak <= .700001
            with page.expect_download() as download:
                page.evaluate("labExportCsv()")
            data = download.value.path().read_text()
            assert "NaN" not in data and "Infinity" not in data
            assert f"focus_s={focus or .5:.3f}" in data
            rows = list(csv.reader(s for s in data.splitlines() if not s.startswith("#")))
            assert len(rows) == 15
            for i, row in enumerate(rows[1:]):
                assert int(row[0]) == 2**i and len(row) == 6
                assert all(math.isfinite(float(x)) and float(x) >= 0 for x in row[1:])
            if focus:
                assert float(rows[-1][1]) > 0
            else:
                assert data.count("=NA") == 5
    assert not errors, errors
    page.close()
    print(f"Chromium {width}x{height} OK", flush=True)


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[1] / "wasm"
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=root)) as srv:
        Thread(target=srv.serve_forever, daemon=True).start()
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),
                                         args=["--autoplay-policy=no-user-gesture-required"])
            for width, height in [(1440, 900), (390, 844)]:
                exercise(browser, f"http://127.0.0.1:{srv.server_port}/", width, height)
            browser.close()
        srv.shutdown()
