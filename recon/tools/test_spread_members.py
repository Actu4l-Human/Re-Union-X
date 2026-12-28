"""spread_members.cls_of keeps at most CLS_KEEP rooms in memory and reads a dropped one again the same.
    python recon/tools/test_spread_members.py"""
import os
import struct
import sys
import tempfile

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import spread_members as sm  # noqa: E402


def room(base, name, k):
    d = os.path.join(base, 'map', name)
    os.makedirs(d)
    grid = np.zeros((16, 32), np.uint8)
    grid[:, k % 32] = 1
    open(os.path.join(d, name + '_cls.bin'), 'wb').write(struct.pack('<4i', 0, 32, 16, 4) + np.packbits(grid, axis=1).tobytes())


with tempfile.TemporaryDirectory() as t:
    names = ['R%02d' % k for k in range(sm.CLS_KEEP + 5)]
    for k, n in enumerate(names):
        room(t, n, k)
    first = [a.copy() for a in sm.cls_of(names[0], [t])]
    assert not first[0][:, 0].any() and first[0][:, 1:].all()
    for n in names[1:]:
        sm.cls_of(names[1], [t])                                   # used all the time: never dropped
        sm.cls_of(n, [t])
        assert len(sm._cls) <= sm.CLS_KEEP
    assert names[0] not in sm._cls and names[1] in sm._cls
    assert all((a == b).all() for a, b in zip(first, sm.cls_of(names[0], [t])))
    assert sm.cls_of('missing', [t]) is None and len(sm._cls) <= sm.CLS_KEEP
print('test_spread_members: OK')
