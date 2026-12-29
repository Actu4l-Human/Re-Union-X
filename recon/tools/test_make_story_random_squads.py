"""python -I recon/tools/test_make_story_random_squads.py"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import make_story_random_squads as m  # noqa: E402

E = lambda room, note: {'room': room, 'note': note, 'units': []}
rows = m.wiki_rows({'enemies': [E('Prize Egg', '1|s}}|Forest|{{chance}}'), E('Shadow', '2}} {{e|Red Nocturne|1}}|Forest'), E('Pretender', '1}}|Forest|{{Chance}}'),
                                E('Pretender', '1}}|Forest|Target enemy')]})
assert rows == [(('prizeegg',), True), (('rednocturne', 'shadow', 'shadow'), False), (('pretender',), True), (('pretender',), False)], rows
en = lambda uid, i: {'uid': uid, 'enemyId': i}
sq = m.squads({'enemies': [en(2, 1), en(4, 2), en(5, 2), en(6, 3), en(8, 4), en(11, 4)], 'chests': [{'uid': 9}]})
assert [s['uid'] for s in sq] == [1, 3, 7, 10], sq
names = {1: 'Prize Egg', 2: 'Shadow', 3: 'Red Nocturne', 4: 'Pretender'}
uids, left = m.match(rows, sq, names)
assert uids == [1], uids  # the egg can be missing; one of the two Pretenders is the target: both stay
assert left == [(('pretender',), 1, 2, 2)], left
assert m.match([(('prizeegg',), True)], sq + [{'uid': 12, 'ids': [1]}], names)[0] == []  # the map has one more than the page
assert m.squads({'enemies': [en(1, 1)], 'chests': []}) is None
print('OK make_story_random_squads')
