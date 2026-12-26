// Save editor: the Spirit. Name, training and parts. Its rank and points follow from its Medals and their traits (pet.js).
'use strict';
const { collection, number } = require('./save-editor');

const NAME_MAX = 32; // pet.js respondName
const PART = ['', 'Mask', 'Hat', 'Ears', 'Face', 'Necklace', 'Legs', 'Backpack', 'Body', 'Tail', 'Special', 'Mouth']; // petParts.partsType

module.exports = (ctx) => {
  const { player, masterRows, game } = ctx;
  const unlocked = () => game.petUnlocked();

  function page() {
    if (!unlocked()) return { title: 'Spirit', ic: 'mog', note: 'Your Spirit joins you later in the story.', sections: [] };
    const gear = game.pet().petSubslotData(), parts = game.pet().ownedParts(), spirit = player.pet;
    const outfits = new Set(Object.values(spirit.coordinates || {}).flatMap((c) => Object.values(c)).filter((v) => typeof v === 'number'));
    const given = new Set(parts.map((p) => p.petPartsId).filter((id) => !(id in spirit.parts))); // those of every Spirit
    const ready = !(spirit.training?.readyAt > ctx.now());
    return { title: 'Spirit', ic: 'mog', sections: [
      { id: 'spirit', ic: 'mog', title: 'Your Spirit', fields: [
        { id: 'name', kind: 'text', name: 'Name', value: spirit.name, min: 1, max: NAME_MAX, set: (v) => { spirit.name = v; return `Your Spirit is ${v}.`; } },
        { id: 'train', kind: 'button', name: 'Spirit Training', text: 'You can train again at once.', label: 'Ready now', off: ready ? 'It is ready.' : undefined,
          set: () => { spirit.training.readyAt = 0; return 'You can train again.'; } },
      ], note: `Rank ${gear.rank}, ${number(gear.pt)} points: they come from the Medals of its Gear.` },
      { id: 'parts', ic: 'unlocked', title: 'Parts', fields: collection({ id: 'part', one: 'a part',
        all: masterRows('petParts').filter((r) => !given.has(r.petPartsId)).map((r) => ({ id: r.petPartsId, name: r.name, text: PART[r.partsType] })),
        has: new Set(Object.keys(spirit.parts).map(Number)), fixed: outfits, why: 'Not the ones in its outfits.',
        add: (v) => game.pet().grantPart(v), remove: (v) => { delete spirit.parts[v]; } }) },
    ] };
  }
  return { id: 'spirit', name: 'Spirit', ic: 'mog', about: () => (unlocked() ? 'Name, training and parts' : 'Not with you yet'), page: (item) => (item ? null : page()) };
};
