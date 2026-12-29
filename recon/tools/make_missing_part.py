"""Part 1 of Quests 617 (stage 20320) and 661 (stage 23010): the original part, found in another stage (I-508).

    python -I recon/tools/make_missing_part.py [--out <folder>]     (default: prints only)

In the JP 4.3.1 data the STG of 20320 and 23010 declares 2 parts, but the file of part 1 is not under their name. It was left
over in the folder as part 1 of a later stage that declares fewer parts (the client never loads it there): 22010_01 is the part
of 20320, 24050_01 the part of 23010. Proof, checked here at every run:
  * teams, enemies, chests and materials are exactly the totals of the STG minus part 0;
  * its uids go on from the last uid of part 0, as in every original stage;
  * the leader of its boss team is the target of the STG, its levels are the ones of part 0, its exit leads to part 0;
  * original footage of Quest 661 (youtu.be/jQifwKK9cPg): same room (the drained canal, DB_0004_02_00) and same places.
From 20-10 to 27-12 the two parts were rebuilt from the wiki in the room of the usual door.
"""
import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mapfile  # noqa: E402
import private_tools  # noqa: E402  (local reference data folders, see private_tools.py)

JP_STAGE = private_tools.local_path('jp_data', 'stage')
SPEC = {20320: {'q': 617, 'from': (22010, 1)}, 23010: {'q': 661, 'from': (24050, 1)}}


def build(sid, stage_dir=JP_STAGE, files=None):
    """-> (bytes of part 1, info) for a stage of SPEC; ValueError when the found part does not fit."""
    files = files or mapfile.iter_stage_files(stage_dir)
    src = SPEC[sid]['from']

    def raw(key):
        return open(files[key], 'rb').read()
    stg, p0 = mapfile.parse_stg(raw((sid, None))), mapfile.parse_map(raw((sid, 0)), 0)
    data = raw(src)
    p1 = mapfile.parse_map(data, 1)
    if stg['parts'] != 2 or (sid, 1) in files:
        raise ValueError('%d: part 1 is not missing' % sid)
    if mapfile.parse_stg(raw((src[0], None)))['parts'] > src[1]:
        raise ValueError('%d part %d belongs to its own stage' % src)
    for k, total in (('teams', 'teams_total'), ('enemies', 'enemies_total'), ('chests', 'chests_total'), ('materials', 'materials_total')):
        if len(p0[k]) + len(p1[k]) != stg[total]:
            raise ValueError('%d: %s %d + %d, STG %d' % (sid, k, len(p0[k]), len(p1[k]), stg[total]))

    def uids(p):
        return [r['uid'] for k in ('teams', 'enemies', 'chests') for r in p[k]]
    if min(uids(p1)) != max(uids(p0)) + 1:
        raise ValueError('%d: uids %d after %d' % (sid, min(uids(p1)), max(uids(p0))))
    if stg['target_enemy'] not in [p1['enemies'][t['first']]['enemyId'] for t in p1['teams'] if t['boss']]:
        raise ValueError('%d: target %d is not a boss team of the part' % (sid, stg['target_enemy']))
    if {e['level'] for e in p1['enemies']} != {e['level'] for e in p0['enemies']} or [e['dest_part'] for e in p1['exits']] != [0]:
        raise ValueError('%d: levels or exit do not match part 0' % sid)
    return data, {'stageId': sid, 'q': SPEC[sid]['q'], 'from': list(src), 'room': p1['room'],
                  'teams': [[e['enemyId'] for e in p1['enemies'][t['first']:t['first'] + t['count']]] for t in p1['teams']],
                  'chests': len(p1['chests']), 'materials': len(p1['materials'])}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', help='folder for mappoi_stg<id>_01.bin')
    a = ap.parse_args()
    for sid in SPEC:
        raw, info = build(sid)
        print(json.dumps(info))
        if a.out:
            os.makedirs(a.out, exist_ok=True)
            open(os.path.join(a.out, 'mappoi_stg%05d_01.bin' % sid), 'wb').write(raw)


if __name__ == '__main__':
    main()
