// Notice «Medals with special conditions» (I-530, owner 28-12-2026): the Medals no ordinary Deal gives, what each one asks and from which
// Story Quest it can be had. The texts are ours; dates come from the data (campaign_gifts.json, or `start` of the row) and the Story
// Quest from the calendar of the Shop (gacha_catalog.json story), so they follow the data. test-special-medals.js: every Medal the
// campaigns send is named here.
'use strict';
const fs = require('fs');
const path = require('path');
const { unlockQuest } = require('./pet-draw');

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthOf = (iso) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;

// [campaign id(s), Medal, condition]
const GIFTS = [
  ['## Own certain Medals', 'gifts for the Medals you have'],
  ['tva-2016', 'Terra & Ventus & Aqua', 'own **Illustrated Terra**, **Illustrated Ventus** and **Illustrated Aqua**: one copy for each of the three. No Special Attack Bonus needed'],
  ['axelart-2017', 'Fantasia Mickey B', 'own **Axel Art [EX]**'],
  ['orgxiii-2017', 'Xemnas A, Xigbar A, Xaldin A, Vexen A and the other Organization XIII Medals', 'own both **Key Art #6** and **Key Art #7**, or unlock the Special Attack Bonus of one of them'],
  ['strelitzia-2020', 'SN++ - Strelitzia', 'every 3 of the **SN++ - Illus. KH III** Medals of September 2020 you own (copies count), with 100 Trait Medals #256'],
  ['flantastic-2020', 'SN++ Flan Medals and SN++ - Flantastic Seven', 'collect 10 to 110 **Sora & Moogle B**'],
  ['momkairi-2020', 'SN++ - MoM Kairi', 'every 4 of **SN++ - Stained Glass #10**, **#11**, **#12** and **#13** you own (copies count), with 100 Trait Medals #284'],
  ['## Unlock a Special Attack Bonus', 'fill the dots of certain Medals'],
  ['mirror-2016', 'Magic Mirror x10', 'unlock the bonus of **Sora & Donald & Goofy** or **SP Axel** (10 for each)'],
  ['srk-2016', 'Sora & Riku & Kairi', 'unlock the bonus of **Illustrated Kairi**, **Illustrated Sora A** and **Illustrated Riku A**: one copy for each'],
  ['hdkm-sora-2016', 'HD King Mickey', 'unlock the bonus of **HD Sora**'],
  ['hdkm-riku-2016', 'HD King Mickey', 'unlock the bonus of **HD Riku**'],
  ['ka2-xion-2016', 'Key Art #2', 'unlock the bonus of **Illustrated Xion**; one more copy each for **HD Axel** and **Casual Roxas**'],
  ['comsr-2017', 'KH CoM Sora & Riku', 'unlock the bonus of **Illustrated Sora B** and **Illustrated Riku B**: one copy for each, both with 3 dots'],
  ['ka5-2017', 'Key Art #5', 'unlock the bonus of **Illustrated KH II Kairi** and **Illustrated KH II Sora**: one copy for each'],
  ['kh02tv-2017', 'KH 0.2 Terra & Ventus', 'unlock the bonus of **KH 0.2 Aqua**, **KH 0.2 King Mickey A** and **Key Art #8**: one copy for each'],
  ['kh02kmb-2017', 'KH 0.2 King Mickey B', 'one for every **KH 0.2 Terra**, **KH 0.2 Sora** or **Lingering Will** with the bonus unlocked'],
  ['sntva-2019', 'Supernova - Terra, Ven, Aqua', '3 Medals with 5 traits unlocked among **Supernova - HD Terra**, **HD Ventus** and **HD Aqua**'],
  ['## Draw a Deal several times', 'gifts of single Deals'],
  ['annaelsa-2018', 'Anna & Elsa', '5 VIP Draws of the **Frozen Medals Deal**, plus one Trait Medal #64 for every draw'],
  ['sntva-trait-2019', 'Trait Medal #72', 'one for every draw of the Falling Price Deals of **Supernova - HD Terra**, **HD Ventus** and **HD Aqua**'],
  [{ start: '2017-12-31' }, 'Sora & Moogle, Illustrated Moogle, KH II Sora & Moogle', 'the 10th free draw of their own Deals (New Year 2017-2018, April 2018 and later)'],
  ['## Clear quests or earn Lux', 'Story, Proud, VIP, event and raid quests'],
  ['proud-timeless-2016', 'Timeless River Mickey', 'clear any **LV 140 Proud Quest**'],
  ['story-q50-2017', 'Sora & Roxas x3', 'clear **Story Quest 50**'],
  ['story-q600-2017', 'Magic Broom', 'clear **Story Quest 600**'],
  [{ start: '2019-03-01' }, 'FFRK Kefka', 'defeat the **Mysterious Sir** Raid Boss at **LV 99**: one 6★ and one 7★ in your Present Box each time. Its Supernova comes from evolving the 7★ Medal. In the original the drop was a matter of luck {rebuilt}'],
  [{ start: '2019-03-25' }, 'Trait Medal #91', 'VIP quest «Jewels and Medals» of **KH III Pascal**'],
  [{ start: '2019-04-08' }, 'Trait Medal #96', 'VIP quest «Jewels and Medals» of **KH III Minnie**'],
  [{ start: '2019-04-22' }, 'Trait Medal #102', 'VIP quest «Jewels and Medals» of **KH III Darkside**'],
  [{ start: '2019-05-27' }, 'SN - Illustrated Goofy and Trait Medal #111', 'VIP quest «Jewels and Medals» of **SN - Illustrated Goofy**'],
  [{ start: '2019-09-16' }, 'SN+ Tsum Tsum Medals and Trait Medals #143 to #146', 'the four VIP quests «Get Tsum Tsum Medals!»'],
  [{ start: '2020-08-21' }, 'SN++ - Barley Lightfoot and Trait Medals #227, #228', 'event quest «Event & Trait Medals» (High Wizard)'],
  ['luxrank-2020-09-14', 'SN++ - Donald & Goofy and Trait Medal #238', 'earn **500 billion** Lux after the campaign starts for you; more at **1.5 trillion** and **5 trillion**. In the original they went to the best players of the Lux Ranking {not original}'],
  ['luxrank-2021-01-11', 'SN++ - MoM Komory Bat and Trait Medal #299', 'the same Lux amounts, for the Lux Ranking of January 2021 {not original}'],
  ['## Presents and login bonuses', 'nothing to do but play'],
  ['follower80k-2017', 'Fantasia Mickey B', 'present for 80,000 followers'],
  ['halloween-rt-2017', 'Fantasia Mickey B', 'present of the Halloween Screenshot Contest'],
  ['santasora-2019', 'Illustrated Santa Sora', 'present to all players for Christmas 2019'],
  [{ start: '2017-06-10' }, 'Orchestra Sora', 'special login bonus of **June 10** and **June 24, 2017** of the Story calendar: log in when your Story reaches those weeks, or at any time later'],
  ['## Moogle Shop', 'on sale in certain Story weeks'],
  [{ start: '2019-12-01' }, 'Trait Medal #163', 'on sale from **December 1** to **16, 2019** of the Story calendar, for **SN+ - KH III Anna**'],
];

function storyRows(file = path.join(__dirname, 'game_data', 'gacha_catalog.json')) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')).story || []; } catch { return []; }
}

function build({ campaigns = require('./campaign-gifts').load(), story = storyRows() } = {}) {
  const byId = new Map(campaigns.map((c) => [c.id, c]));
  const body = ['Some Medals never came from an ordinary Deal: the original game sent them when you met a condition, or gave them in one quest or on certain days. This list says what each one asks and **from which Story Quest** you can get it.',
    'The rewards of campaigns go to your **Present Box** by themselves. A campaign starts when the **Shop week** of your Story reaches its date and then **never ends** {not original}. Medals you already own count.',
    'When a Story Quest covers several weeks of the calendar, the Shop week changes with the real weeks: a campaign may start a few weeks after you reach that quest.'];
  for (const [key, medal, text] of GIFTS) {
    if (typeof key === 'string' && key.startsWith('## ')) { body.push(`${key} | ${medal}`); continue; }
    const start = typeof key === 'string' ? (byId.get(key) || {}).start : key.start;
    if (!start) throw new Error(`special medals notice: campaign ${key} not in campaign_gifts.json`);
    const when = story.length ? `from Story Quest **${unlockQuest(story, start)}** (${monthOf(start)})` : monthOf(start);
    body.push(`**${medal}**: ${text}. ${when[0].toUpperCase()}${when.slice(1)}.`);
  }
  body.push('## Good to know', 'VIP quests, event quests and raids of past weeks can be **kept** from their catalogues in **Quests**, so you can play them later.',
    'Login bonuses of Story weeks already passed are given at your **next login**, also in a save that starts later in the Story (such as an Endgame save).',
    'Moogle Shop sales follow the Story calendar: a save that starts **after** their dates does not find them.',
    'Jewels, titles, Gems and tickets of the campaigns are listed in the **Campaign Rewards** notice.');
  return { date: '12/28', tag: 'IMPORTANT', title: 'Medals with special conditions', body };
}
module.exports = { GIFTS, build };
