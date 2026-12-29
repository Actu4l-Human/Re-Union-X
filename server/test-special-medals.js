// I-530: Medals that were never given (gifts, Lux ranking tiers, raid level drop, VIP quests, event, shop) and their notice:
// node server/test-special-medals.js
'use strict';
const assert = require('assert');
const cg = require('./campaign-gifts');
const S = require('./special-medals-notice');
const rows = (f) => { const d = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, f), 'utf8')); return Array.isArray(d) ? d : Object.values(d).find(Array.isArray); };
const medal = rows('master_data/medal.json'), name = new Map(medal.map((m) => [m.medalId, `${m.name} ${m.rare}`]));
const real = cg.compile(cg.load(), { medals: medal, materials: rows('master_data/material.json'), titles: rows('master_data/title.json'), skills: rows('master_data/skill.json'),
  stages: rows('master_data/stage.json'), drawIdOf: () => 1, tickets: ['draw', 'holiday', 'spooky', 'moogle'] });
const of = (id) => [real.campaigns.find((c) => c.id === id)];
const idOf = (n) => medal.find((m) => `${m.name} ${m.rare}` === n).medalId;
const sent = (id, state, g) => cg.due(of(id), { medals: [], drawCount: () => 0, cleared: new Set(), ...state }, g).flatMap((x) => x.rows.map((r) => [name.get(r.id), r.num, r.dots || 0]));
const bonus = (n) => ({ userMedalId: n, medalId: idOf(`${n} 6`), guiltFactor: 100, traits: 0 });
let g = {};
assert.deepStrictEqual(sent('comsr-2017', { medals: [{ ...bonus('Illustrated Sora B'), guiltFactor: 0 }] }, g), [], 'own only: nothing');
assert.deepStrictEqual(sent('comsr-2017', { medals: [bonus('Illustrated Sora B')] }, g), [['KH CoM Sora & Riku 6', 1, 3]]);
assert.deepStrictEqual(sent('comsr-2017', { medals: [bonus('Illustrated Sora B'), bonus('Illustrated Riku B')] }, g), [['KH CoM Sora & Riku 6', 1, 3]]);
assert.deepStrictEqual(sent('comsr-2017', { medals: [bonus('Illustrated Sora B'), bonus('Illustrated Riku B')] }, g), []);
g = {};
assert.deepStrictEqual(sent('santasora-2019', {}, g), [['Illustrated Santa Sora 7', 1, 0]]);
assert.deepStrictEqual(sent('santasora-2019', {}, g), []);
// Lux tiers: counted from the first check, whatever the save already has; each tier once
g = {}; const T = 1e12, base = 25 * T;
const lux = (n) => sent('luxrank-2020-09-14', { lux: base + n }, g);
assert.deepStrictEqual(lux(0), []); assert.deepStrictEqual(lux(0.4 * T), []);
assert.deepStrictEqual(lux(0.5 * T), [['SN++ - Donald & Goofy 7', 1, 0], ['Trait Medal #238 6', 30, 0]]);
assert.deepStrictEqual(lux(0.6 * T), []);
assert.deepStrictEqual(lux(6 * T), [['Trait Medal #238 6', 10, 0], ['SN++ - Donald & Goofy 7', 1, 0]]);
g = {}; sent('luxrank-2021-01-11', { lux: 0 }, g);
assert.deepStrictEqual(sent('luxrank-2021-01-11', { lux: 6 * T }, g), [['SN++ - MoM Komory Bat 7', 1, 0], ['Trait Medal #299 6', 30, 0]]);
// raid: the LV 99 row of the Mysterious Sir week
const raids = rows('game_data/raids.json').filter((e) => (e.levelDrops || []).some((d) => d.level === 99 && /Kefka/.test(d.items.join())));
assert.deepStrictEqual(raids.map((e) => e.censusId), ['WW-W-2019-03-01']);
const rw = rows('master_data/raidReward.json').find((r) => r.raidRewardId === raids[0].levelDrops[0].rewardId);
assert.deepStrictEqual(rw.id.slice(0, rw.validReward).map((i) => name.get(i)), ['FFRK Kefka 6', 'FFRK Kefka 7']);
// VIP weeks: three objectives of each quest
const st = new Map(rows('master_data/stage.json').map((s) => [s.stageId, s])), sp = rows('game_data/special.json');
const vip = (key) => { const e = sp.find((x) => x.key === key); assert(e, key); const s = st.get(e.stages[0].stageId);
  assert.strictEqual(e.stages.length, 1); return [e.campaign.start, e.campaign.end, s.name, e.stages[0].room, e.stages[0].target, ...[0, 1, 2].map((i) => `${s.submissionRewardType[i] === 2 ? 'Jewel' : name.get(s.submissionItemId[i])} x${s.submissionItemNum[i]}`)]; };
const J = 'VIP! Jewels and Medals', B = "Bag O' Coins", F = 'Fountain Square';
assert.deepStrictEqual(vip('vip-medal@2019-03-25'), ['2019-03-25', '2019-04-07', J, F, B, 'Jewel x1400', 'KH III Pascal 6 x4', 'Trait Medal #91 6 x1']);
assert.deepStrictEqual(vip('vip-medal@2019-04-08#2'), ['2019-04-08', '2019-04-21', J, F, B, 'Jewel x1400', 'KH III Minnie 6 x4', 'Trait Medal #96 6 x1']);
assert.deepStrictEqual(vip('vip-medal@2019-04-22#2'), ['2019-04-22', '2019-05-05', J, F, B, 'Jewel x1400', 'KH III Darkside 6 x4', 'Trait Medal #102 6 x1']);
assert.deepStrictEqual(vip('vip-medal@2019-05-27'), ['2019-05-27', '2019-06-09', J, F, B, 'Jewel x1400', 'SN - Illustrated Goofy 7 x1', 'Trait Medal #111 6 x5']);
[['', 'Bazaar', 'Pooh & Pals', 143], ['#2', 'Coliseum Entrance', 'Mickey & Minnie', 144], ['#3', "White Rabbit's House", 'Mickey & Pals', 145], ['#4', 'Rooftop', 'Sora & Riku', 146]].forEach(([k, room, n, tm]) =>
  assert.deepStrictEqual(vip('vip-medal@2019-09-16' + k), ['2019-09-16', '2019-09-22', 'VIP! Medal Quest', room, B, `SN+ - Tsum ${n} 7 x1`, `Trait Medal #${tm} 6 x5`, 'Moogle 6 x1']));
// event and shop
const on = rows('game_data/events.json').find((e) => e.censusId === 'EV-1247');
assert(on && on.available, 'Onward served');
const os = rows('master_data/stage.json').filter((s) => s.submissionItemId && s.submissionItemId.some((i, k) => s.submissionRewardType[k] === 3 && name.get(i) === 'Trait Medal #228 6'));
assert.strictEqual(os.length, 1); assert.deepStrictEqual(os[0].submissionItemId.map((i) => name.get(i)), ['SN++ - Barley Lightfoot 7', 'Trait Medal #228 6', 'Trait Medal #227 6']);
const shop = rows('moogleshop_source.json').filter((r) => r.item && r.item.itemId === 9000163);
assert.deepStrictEqual(shop.map((r) => [r.window, r.price, r.item.itemNum, name.get(r.item.itemId)]), [[['2019-12-01', '2019-12-16'], 800, 15, 'Trait Medal #163 6']]);
// notice: every Medal a campaign sends is named (fodder of a set by its set), each row with its Story Quest
const n = S.build(), text = n.body.join('\n');
const set = { 'orgxiii-2017': 'Xemnas A', 'flantastic-2020': 'Flantastic Seven' };
for (const c of real.campaigns) {
  const ids = [...c.reward, ...(c.condition.tiers || []).flatMap((t) => t.reward)].filter((r) => r.type === 3).map((r) => medal.find((m) => m.medalId === r.id).name);
  for (const m of ids) assert(text.includes(set[c.id] || m) || (/^Trait Medal/.test(m) && text.includes(m.replace('Trait Medal ', ''))), `notice: ${c.id} ${m}`);
}
assert(n.body.filter((l) => /From Story Quest \*\*\d+\*\*/.test(l)).length === S.GIFTS.filter(([k]) => typeof k !== 'string' || !k.startsWith('## ')).length);
console.log(text.split('\n').filter((l) => /Terra & Ventus & Aqua|CoM|Kefka/.test(l)).join('\n')); console.log('special medals: OK');
