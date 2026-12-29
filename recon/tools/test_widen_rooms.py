"""python -I recon/tools/test_widen_rooms.py: narrow rooms made wider (I-510), on the real files of rooms_gen."""
import os
import struct
import sys
import tempfile

from PIL import Image, ImageChops

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import btf  # noqa: E402
import widen_rooms as W  # noqa: E402

SRC = r'D:\Progetto_Restauro_KH_UX\rooms_gen\files'


def bit(b, x, y):
    s = struct.unpack_from('<i', b, 12)[0]
    return b[16 + y * s + (x >> 3)] >> (7 - (x & 7)) & 1


def jumps(b, cols):
    r, o = {}, 16
    for _ in range(struct.unpack_from('<i', b, 4)[0]):
        cell, k = struct.unpack_from('<2i', b, o)
        r[divmod(cell, cols)] = b[o + 8:o + 8 + 20 * k]
        o += 8 + 20 * k
    return r


with tempfile.TemporaryDirectory() as out:
    for room in W.ROOMS:
        assert W.widen(room, SRC, out) and W.widen(room, SRC, out) == 0, 'second run writes nothing'
        a, b = (os.path.join(p, 'map', room, room) for p in (SRC, out))
        old, new = ([open(p + '_%s.bin' % k, 'rb').read() for k in ('info', 'cls', 'chp', 'jmp')] for p in (a, b))
        assert struct.unpack_from('<2I', new[0], 0x20) == (1500, 960) and len(new[0]) == len(old[0])
        assert struct.unpack_from('<3i', new[1], 4) == (1500, 960, 188) and len(new[1]) == 16 + 188 * 960
        for y in range(0, 960, 7):
            assert all(bit(old[1], x, y) == bit(new[1], x, y) for x in range(0, 1140, 3)), 'walkable places unchanged'
            assert all(bit(new[1], x, y) for x in range(1140, 1500, 5)), 'the new strip is blocked'
        assert struct.unpack_from('<2i', new[2], 4) == (25, 16) and len(new[2]) == 16 + 25 * 16
        assert all(new[2][16 + 25 * r + c] == old[2][16 + 19 * r + c] for r in range(16) for c in range(19))
        assert jumps(old[3], 19) == jumps(new[3], 25), 'every jump under the same cell'
        for layer, n in (('base1', 24), ('over', 12)):
            t = [btf.decode(open('%s_%s/%s_%s_%03d.png' % (b, layer, room, layer, i + 1), 'rb').read()).convert('RGBA') for i in range(n)]
            assert not os.path.exists('%s_%s/%s_%s_%03d.png' % (b, layer, room, layer, n + 1))
            o1 = btf.decode(open('%s_%s/%s_%s_001.png' % (a, layer, room, layer), 'rb').read()).convert('RGBA')
            black = Image.new('RGBA', (256, 256), (0, 0, 0, 255))
            d = ImageChops.difference(Image.alpha_composite(black, t[0]), Image.alpha_composite(black, o1))
            assert max(m for _, m in d.getextrema()) <= 2, (room, layer, d.getextrema())
            if layer == 'base1':
                assert t[5].getchannel('A').crop((0, 0, 200, 256)).getextrema()[0] == 255, 'the wall goes on to the new edge'
print('OK test_widen_rooms')
