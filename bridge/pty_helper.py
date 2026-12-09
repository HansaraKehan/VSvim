# Runs a shell on a pseudo terminal. Used by the bridge for the terminal panel (no native modules needed).
# usage: pty_helper.py COLS ROWS SHELL   -- terminal output goes to stdout, input comes from stdin,
# and "COLS ROWS" lines on file descriptor 3 resize the terminal.
import fcntl, os, pty, select, signal, struct, sys, termios

cols, rows, shell = int(sys.argv[1]), int(sys.argv[2]), sys.argv[3]
pid, fd = pty.fork()
if pid == 0:
    try:
        os.execvp(shell, [shell])
    finally:
        os._exit(127)

def resize(c, r):
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', r, c, 0, 0))

resize(cols, rows)
watch = [fd, 0, 3]
buf = b''
while True:
    try:
        ready, _, _ = select.select(watch, [], [])
    except InterruptedError:
        continue
    if fd in ready:
        try:
            data = os.read(fd, 65536)
        except OSError:
            break
        if not data:
            break
        os.write(1, data)
    if 0 in ready:
        data = os.read(0, 65536)
        if not data:
            break
        os.write(fd, data)
    if 3 in ready:
        data = os.read(3, 4096)
        if not data:
            watch.remove(3)
        else:
            buf += data
            while b'\n' in buf:
                line, buf = buf.split(b'\n', 1)
                try:
                    c, r = line.split()
                    resize(int(c), int(r))
                except Exception:
                    pass
try:
    os.kill(pid, signal.SIGHUP)
except Exception:
    pass
