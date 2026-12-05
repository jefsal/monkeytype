"""drives the built app in a real pty, incl. terminal restoration"""

import codecs
import os
import pty
import re
import select
import signal
import struct
import subprocess
import termios
import time
from fcntl import ioctl
from pathlib import Path

MAIN = Path(__file__).parent.parent / "dist/src/main.js"
LEAVE = "\x1b[?7h\x1b[?25h\x1b[?1049l"
CRASH = "data:text/javascript,setTimeout(()=>{throw new Error('boom')},300)"


class App:
    def __init__(self, *args, node_args=(), rows=24):
        self.master, self.slave = pty.openpty()
        ioctl(self.slave, termios.TIOCSWINSZ, struct.pack("4H", rows, 80, 0, 0))
        self.before = termios.tcgetattr(self.slave)
        self.output = ""
        self.decoder = codecs.getincrementaldecoder("utf-8")()  # reads can split a char
        self.process = subprocess.Popen(
            ["node", *node_args, MAIN, *args],
            stdin=self.slave,
            stdout=self.slave,
            stderr=self.slave,
            start_new_session=True,
        )

    def read(self, seconds=0.05):
        while select.select([self.master], [], [], seconds)[0]:
            self.output += self.decoder.decode(os.read(self.master, 65536))

    def wait(self, pattern, timeout=5):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            self.read()
            match = re.search(pattern, self.screen(), re.S)
            if match:
                return match
        raise AssertionError(f"{pattern!r} not in {self.screen()!r}")

    def screen(self):
        frame = self.output.rpartition("\x1b[H")[2]
        text = re.sub(r"\x1b\[[\d;?]*[A-Za-z]", "", frame).replace("\r", "")
        return "\n".join(line.strip() for line in text.splitlines()).strip()

    def send(self, keys):
        os.write(self.master, keys.encode())

    def words(self):
        return self.wait(r"^0/\d+\n\n(.*?)\n\n")[1].split()

    def check_exit(self, code):
        actual = self.process.wait(5)
        self.read()
        assert actual == code, f"exit code {actual}, expected {code}"
        assert LEAVE in self.output, "screen not restored"
        assert termios.tcgetattr(self.slave) == self.before, "tty not restored"
        os.close(self.master)
        os.close(self.slave)


def test_words_run():
    app = App("--words", "5")
    for char in " ".join(app.words()):
        app.send(char)
        time.sleep(0.03)
    app.wait(r"^\d+ wpm  100% accuracy\n\nraw \d+  consistency \d+%")
    app.send("ignored\t")
    assert len(app.words()) == 5
    app.send("\x1b")
    app.check_exit(0)


def test_errors_and_deletes():
    app = App("--words", "2")
    first, second = app.words()
    app.send("# ")
    app.wait(r"^1/2")
    app.send("\x7f")
    app.wait(r"^0/2")
    app.send(f"\x17{first} {second}")
    app.wait(r"wpm  \d\d% accuracy")
    app.send("\x03")
    app.check_exit(0)
    left = app.output.partition(LEAVE)[2]
    assert re.fullmatch(r"\d+ wpm  \d\d% accuracy\r\n", left), "score was lost"


def test_delete_keys():
    app = App("--words", "2")
    first, second = app.words()
    for key, left in (("\x7f", "#"), ("\b", "#"), ("\x17", ""), ("\x1b\x7f", "")):
        app.send(f"\x17{first}##")
        app.wait(f"{first}## {second}")
        app.send(key)
        app.wait(f"{first}{left} {second}")
    app.send("\x03")
    app.check_exit(0)


def test_restart():
    app = App("--words", "50")
    before = app.words()
    app.send("# # ")
    app.wait(r"^2/50(?!.*tab restart)")
    app.send("\t")
    app.wait(r"^0/50.*tab restart")
    assert app.words() != before
    app.send("\x03")
    app.check_exit(0)


def test_timed_run():
    app = App("--time", "1")
    app.wait(r"^1\n")
    time.sleep(1.2)  # the clock waits for the first key
    app.wait(r"^1\n")
    app.send("a")
    app.wait(r"^\d+ wpm")
    app.send("\x1b")
    app.check_exit(0)


def resize(app, rows, cols=80):
    ioctl(app.slave, termios.TIOCSWINSZ, struct.pack("4H", rows, cols, 0, 0))
    app.process.send_signal(signal.SIGWINCH)


def test_chart():
    app = App("--words", "8")
    for char in " ".join(app.words()):
        app.send(char)
        time.sleep(0.12)
    score = r"^\d+ wpm  100% accuracy\n\nraw \d+  consistency \d+%\n\n"
    app.wait(score + r"\d+┤[⠀-⣿]+\n(│[⠀-⣿]+\n){6}0┤[⠀-⣿]+\n└─+\n0 +\d\.?\d?s\n\ntab restart")
    resize(app, 9)
    app.wait(score + r"tab restart  esc quit$")
    assert "└" not in app.screen()
    resize(app, 24, 30)
    app.wait(score + r"\d+┤.*└.*\n\ntab restart  esc quit$")
    app.send("\t")
    app.wait(r"^0/8\n.*tab restart")
    assert "┤" not in app.screen()
    app.send("\x03")
    app.check_exit(0)


def test_resize():
    app = App(rows=2)
    app.wait(r"^\w+ ")
    assert "\x1b[7m" in app.output, "caret is cropped"
    resize(app, 24)
    app.wait(r"^30\n.*tab restart")
    app.send("\x03")
    app.check_exit(0)


def test_signals():
    for sig in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
        app = App()
        app.wait(r"^30\n")
        app.process.send_signal(sig)
        app.check_exit(128 + sig)


def test_crash():
    app = App(node_args=["--import", CRASH])
    app.wait(r"^30\n")
    app.check_exit(1)
    assert "boom" in app.output.partition(LEAVE)[2], "error was hidden"


def test_closed_terminal():
    app = App()
    app.wait(r"^30\n")
    os.close(app.slave)
    os.close(app.master)
    app.process.wait(5)


for name, check in list(globals().items()):
    if name.startswith("test_"):
        check()
        print("ok", name)
