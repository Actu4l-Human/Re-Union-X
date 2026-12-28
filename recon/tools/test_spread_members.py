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
# a start on a blocked pixel goes to the nearest point with START_CLEAR around it; a walkable one stays, also close to a wall
from scipy import ndimage  # noqa: E402
free = np.zeros((300, 300), bool)
free[50:250, 50:250] = True
edt = ndimage.distance_transform_edt(free)
assert sm.free_start([51, 60], free, edt) == [51, 60]
x, y = sm.free_start([260, 150], free, edt)
assert free[y, x] and edt[y, x] >= sm.START_CLEAR and abs(x - 230) <= 1 and abs(y - 150) <= 1
try:
    sm.free_start([700, 700], free, edt)
    raise SystemExit('a start far from the room must stop the build')
except ValueError:
    pass
# a team with no member within WALL_MAX of walkable ground: its first member goes to the nearest point with START_CLEAR around it;
# a team with one member near enough stays, and so does a lone enemy up to WALL_MAX inside the wall


def team(*pts):
    return {'rec': [0, len(pts), 128, 0] + [0] * 13, 'members': [[x, y, 137] for x, y in pts]}


t = team((290, 150))
assert sm.free_team(t, free, edt) == 1
x, y = t['members'][0][:2]
assert abs(x - 230) <= 1 and y == 150 and edt[y, x] >= sm.START_CLEAR and t['members'][0][2] == 137
for pts in ([(265, 150)], [(290, 150), (200, 150)], [(290, 150), (265, 150)], [(100, 100)]):
    t = team(*pts)
    assert sm.free_team(t, free, edt) == 0 and [tuple(e[:2]) for e in t['members']] == pts
print('test_spread_members: OK')
