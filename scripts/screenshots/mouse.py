"""Mouse input for the screenshots, through the XTEST extension of the X server (libXtst via ctypes, no Python packages).
Coordinates are pixels of the screen.

python3 mouse.py drag <x1> <y1> <x2> <y2>     drag with the left button (e.g. a sash between two views)
python3 mouse.py click <x> <y> [left|right]  click
python3 mouse.py move <x> <y>                 move the pointer (hover)
python3 mouse.py scroll <x> <y> <notches>      turn the mouse wheel (positive: down)
python3 mouse.py type <text>                  type letters, digits and spaces with the keyboard
"""

import ctypes
import ctypes.util
import sys
import time

x11 = ctypes.CDLL(ctypes.util.find_library('X11') or 'libX11.so.6')
xtst = ctypes.CDLL(ctypes.util.find_library('Xtst') or 'libXtst.so.6')
x11.XOpenDisplay.restype = ctypes.c_void_p
x11.XOpenDisplay.argtypes = [ctypes.c_char_p]
x11.XFlush.argtypes = [ctypes.c_void_p]
x11.XCloseDisplay.argtypes = [ctypes.c_void_p]
xtst.XTestFakeMotionEvent.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_ulong]
xtst.XTestFakeButtonEvent.argtypes = [ctypes.c_void_p, ctypes.c_uint, ctypes.c_int, ctypes.c_ulong]
xtst.XTestFakeKeyEvent.argtypes = [ctypes.c_void_p, ctypes.c_uint, ctypes.c_int, ctypes.c_ulong]
x11.XStringToKeysym.restype = ctypes.c_ulong
x11.XStringToKeysym.argtypes = [ctypes.c_char_p]
x11.XKeysymToKeycode.restype = ctypes.c_ubyte
x11.XKeysymToKeycode.argtypes = [ctypes.c_void_p, ctypes.c_ulong]

BUTTONS = {'left': 1, 'right': 3}


def move(display, x, y):
    xtst.XTestFakeMotionEvent(display, -1, x, y, 0)
    x11.XFlush(display)
    time.sleep(0.03)


def button(display, number, pressed):
    xtst.XTestFakeButtonEvent(display, number, 1 if pressed else 0, 0)
    x11.XFlush(display)
    time.sleep(0.1)


def drag(display, x1, y1, x2, y2, steps=20):
    move(display, x1, y1)
    time.sleep(0.3)
    button(display, 1, True)
    for step in range(1, steps + 1):
        move(display, x1 + (x2 - x1) * step // steps, y1 + (y2 - y1) * step // steps)
    time.sleep(0.2)
    button(display, 1, False)


def type_text(display, text):
    for char in text:
        keycode = x11.XKeysymToKeycode(display, x11.XStringToKeysym(b'space' if char == ' ' else char.encode()))
        for pressed in (1, 0):
            xtst.XTestFakeKeyEvent(display, keycode, pressed, 0)
            x11.XFlush(display)
            time.sleep(0.05)


def main():
    action, numbers = sys.argv[1], [int(value) for value in sys.argv[2:6] if value.lstrip('-').isdigit()]
    display = x11.XOpenDisplay(None)
    if not display:
        sys.exit('No X display')
    if action == 'drag':
        drag(display, *numbers[:4])
    elif action == 'click':
        number = BUTTONS[sys.argv[4] if len(sys.argv) > 4 else 'left']
        move(display, *numbers[:2])
        time.sleep(0.2)
        button(display, number, True)
        button(display, number, False)
    elif action == 'move':
        move(display, *numbers[:2])
    elif action == 'scroll':
        move(display, *numbers[:2])
        time.sleep(0.2)
        for _ in range(abs(numbers[2])):
            button(display, 5 if numbers[2] > 0 else 4, True)
            button(display, 5 if numbers[2] > 0 else 4, False)
    elif action == 'type':
        type_text(display, ' '.join(sys.argv[2:]))
    else:
        sys.exit(f'Unknown action {action}')
    x11.XCloseDisplay(display)


if __name__ == '__main__':
    main()
