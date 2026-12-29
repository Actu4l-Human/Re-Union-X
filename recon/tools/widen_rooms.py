"""Rooms narrower than a wide phone screen (I-510): their picture goes on to the right, nothing else moves.

    python -I recon/tools/widen_rooms.py <rooms_gen/files> <out files>

The client shows 640 units in height, so a 19.5:9 or 20:9 phone shows 1,387 - 1,422 units in width. In a room narrower than that it
draws the picture against the right side of the screen and the player, chests and enemies somewhere else: the walkable places no
longer match the picture (Quest 180, reported on two phones with a black strip of exactly «screen - 1,140» units). Of all the
rooms only DW_0024_00_00 and DW_0024_01_00 (Quests 179 and 180) are that narrow. They are written WIDTH units wide: the rock wall
and the foreground go on mirrored, the new strip is blocked, every coordinate stays as it is.
"""
import math
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import btf  # noqa: E402

WIDTH = 1500                # 21:9 shows 1,493
ROOMS = ('DW_0024_00_00', 'DW_0024_01_00')
TILE = 256


def widen_cls(b, width=WIDTH):
    """walk mask: 1 bit per unit, 1 = blocked"""
    w, h, stride = struct.unpack_from('<3i', b, 4)
    new = (width + 7) // 8
    out = bytearray(b[:16])
    struct.pack_into('<3i', out, 4, width, h, new)
    for y in range(h):
        row = bytearray(b[16 + y * stride:16 + (y + 1) * stride]) + b'\xff' * (new - stride)
        for x in range(w, stride * 8):
            row[x >> 3] |= 0x80 >> (x & 7)
        out += row
    return bytes(out)


def widen_chp(b, cols):
    """one byte per 60-unit cell; the new cells repeat the last column (no jump lands there: _jmp has no entry for them)"""
    w, h = struct.unpack_from('<2i', b, 4)
    out = bytearray(b[:16])
    struct.pack_into('<i', out, 4, cols)
    for y in range(h):
        row = b[16 + y * w:16 + (y + 1) * w]
        out += row + row[-1:] * (cols - w)
    return bytes(out)


def widen_jmp(b, old, cols):
    """jumps are listed under the cell number row * columns + column"""
    out = bytearray(b)
    n, o = struct.unpack_from('<i', b, 4)[0], 16
    for _ in range(n):
        cell, k = struct.unpack_from('<2i', b, o)
        struct.pack_into('<i', out, o, cell // old * cols + cell % old)
        o += 8 + 20 * k
    if o != len(b):
        raise ValueError('jmp: %d bytes read of %d' % (o, len(b)))
    return bytes(out)


def widen_info(b, room, width=WIDTH):
    """BMI: size of the room (0x20) and of its foreground layer (0x48 and 0x58)"""
    w = struct.unpack_from('<I', b, 0x20)[0]
    if b[0x10:0x20].rstrip(b'\0').decode() != room or b[0x38:0x3c].lower() != b'over':
        raise ValueError('%s: unexpected BMI' % room)
    out = bytearray(b)
    for o in (0x20, 0x48, 0x58):
        if struct.unpack_from('<I', b, o)[0] != w:
            raise ValueError('%s: width at 0x%x is not %d' % (room, o, w))
        struct.pack_into('<I', out, o, width)
    return bytes(out)


def widen_layer(read, w, h, width=WIDTH):
    """layer as {tile number: image}: mirrored from its last drawn column on"""
    from PIL import Image, ImageOps
    cols, rows = math.ceil(w / TILE), math.ceil(h / TILE)
    im = Image.new('RGBA', (cols * TILE, rows * TILE))
    for i in range(cols * rows):
        im.paste(read(i + 1), (i % cols * TILE, i // cols * TILE))
    end = im.getbbox()[2]
    new = Image.new('RGBA', (math.ceil(width / TILE) * TILE, rows * TILE))
    new.paste(im.crop((0, 0, end, im.size[1])), (0, 0))
    new.paste(ImageOps.mirror(im.crop((2 * end - new.size[0], 0, end, im.size[1]))), (end, 0))
    c = new.size[0] // TILE
    return {i + 1: new.crop((i % c * TILE, i // c * TILE, i % c * TILE + TILE, i // c * TILE + TILE)) for i in range(c * rows)}


def widen(room, src, out):
    d, o = os.path.join(src, 'map', room), os.path.join(out, 'map', room)

    def get(p):
        return open(os.path.join(d, p), 'rb').read()

    def put(p, data):
        p = os.path.join(o, p)
        if os.path.exists(p) and open(p, 'rb').read() == data:
            return 0
        os.makedirs(os.path.dirname(p), exist_ok=True)
        open(p, 'wb').write(data)
        return 1
    info = get(room + '_info.bin')
    w, h = struct.unpack_from('<2I', info, 0x20)
    over_h = struct.unpack_from('<I', info, 0x5c)[0]
    chp = get(room + '_chp.bin')
    old = struct.unpack_from('<i', chp, 4)[0]
    cols = WIDTH * old // w
    n = put(room + '_info.bin', widen_info(info, room)) + put(room + '_cls.bin', widen_cls(get(room + '_cls.bin')))
    n += put(room + '_chp.bin', widen_chp(chp, cols)) + put(room + '_jmp.bin', widen_jmp(get(room + '_jmp.bin'), old, cols))
    for layer, lh in (('base1', h), ('over', over_h)):
        name = '%s_%s/%s_%s_%%03d.png' % (room, layer, room, layer)
        for i, im in widen_layer(lambda k: btf.decode(get(name % k)).convert('RGBA'), w, lh).items():
            n += put(name % i, btf.encode(im))
    return n


def main():
    src, out = sys.argv[1:3]
    for room in ROOMS:
        print('widen_rooms: %s %d units wide, %d files written' % (room, WIDTH, widen(room, src, out)))


if __name__ == '__main__':
    main()
