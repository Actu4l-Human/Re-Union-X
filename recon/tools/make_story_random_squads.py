"""I-516: the rare enemies of the story quests that appear only sometimes (server/story_random_squads.json).

    python -I recon/tools/make_story_random_squads.py <wiki quests.json> <server folder>

The khuxwiki pages of the story quests mark with {{chance}} the squads that «can appear» (Munny / Growth / Prize Egg and the
Pretenders). The original server decided at every start which ones to take away; the stage file does not say which squads they are.
Here each marked row is looked for among the squads of the served map (server/game_data/stage_poi.json): a squad is the uid that no
enemy record uses, followed by its members (stage_poi.py). A squad becomes random only when the page and the map agree: the rows
with those members are all marked, and the map has as many squads with those members as the page. Otherwise it stays fixed, never
guessed. Output {"<stageId>": [squad uids]}, read by server.js stageRandomEnemies (same rule as the events, random_squads.json).
"""
import json
import os
import re
import sys


def norm(s):
    return re.sub(r'[^a-z]', '', s.lower())


def wiki_rows(page):
    """-> [(sorted member names, marked {{chance}})], one per squad of the page"""
    out = []
    for e in page['enemies']:
        s = '{{e|%s|%s' % (e['room'], e['note'])
        members = []
        for name, n in re.findall(r'\{\{e\|([^|}]+)\|(\d+)', s):
            members += [norm(name)] * int(n)
        out.append((tuple(sorted(members)), bool(re.search(r'\{\{\s*chance\s*\}\}', s, re.I))))
    return out


def squads(poi):
    """-> [{uid, ids}] of a served stage, None when the numbering is not squad uid + members"""
    enemies = {e['uid']: e for e in poi['enemies']}
    chests = {c['uid'] for c in poi['chests']}
    out, cur = [], None
    for uid in range(1, max(list(enemies) + [0]) + 1):
        if uid in enemies:
            if cur is None:
                return None
            cur['ids'].append(enemies[uid]['enemyId'])
        elif uid in chests:
            cur = None
        else:
            cur = {'uid': uid, 'ids': []}
            out.append(cur)
    return out


def match(rows, sq, names):
    """-> (uids that can be missing, [(members, marked rows, rows, squads of the map)] left fixed)"""
    sigs = [(s['uid'], tuple(sorted(norm(names.get(i, '?%d' % i)) for i in s['ids']))) for s in sq]
    uids, left = [], []
    for sig in sorted({r[0] for r in rows if r[1]}):
        marked = sum(r == (sig, True) for r in rows)
        total = sum(r[0] == sig for r in rows)
        found = [u for u, s in sigs if s == sig]
        if sig and marked == total == len(found):
            uids += found
        else:
            left.append((sig, marked, total, len(found)))
    return sorted(uids), left


def main(wiki, server):
    def load(*p):
        with open(os.path.join(*p), encoding='utf-8') as f:
            return json.load(f)
    pages = {v.get('number'): v for v in load(wiki).values() if v.get('title', '').startswith('Quest ')}
    poi = load(server, 'game_data', 'stage_poi.json')
    names = {r['enemyId']: r['name'] for r in load(server, 'master_data', 'enemy.json')}
    out = {}
    for r in sorted(load(server, 'master_data', 'stage.json'), key=lambda x: x['id']):
        if r['stageKind'] != 1 or str(r['id']) not in pages or str(r['stageId']) not in poi:
            continue
        rows = wiki_rows(pages[str(r['id'])])
        if not any(m for _, m in rows):
            continue
        sq = squads(poi[str(r['stageId'])])
        if sq is None:
            print('Quest %d: squads not numbered as expected, left fixed' % r['id'])
            continue
        uids, left = match(rows, sq, names)
        for x in left:
            print('Quest %d: %s left fixed (marked %d, on the page %d, on the map %d)' % (r['id'], '+'.join(x[0]) or 'empty row', *x[1:]))
        if uids:
            out[str(r['stageId'])] = uids
    with open(os.path.join(server, 'story_random_squads.json'), 'w', encoding='utf-8', newline='\n') as f:
        f.write('{\n' + ',\n'.join(' "%s": %s' % (k, json.dumps(v)) for k, v in out.items()) + '\n}\n')
    print('%d quests, %d squads that can be missing' % (len(out), sum(map(len, out.values()))))


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
