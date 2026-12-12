import { gameRegistry, registerBuiltinGameAssets } from '../registry/gameRegistry.js';

registerBuiltinGameAssets(gameRegistry);

export const TRAITS = [
  { id: 'brave', label: 'Corajoso' },
  { id: 'peaceful', label: 'Pacífico' },
  { id: 'ambitious', label: 'Ambicioso' },
  { id: 'curious', label: 'Curioso' },
  { id: 'devout', label: 'Devoto' },
  { id: 'protector', label: 'Protetor' },
  { id: 'traditionalist', label: 'Tradicionalista' }
];

const names = ['Ari', 'Nara', 'Ivo', 'Luma', 'Téo', 'Mira', 'Cael', 'Yara', 'Noa', 'Ravi', 'Lia', 'Dara'];
const colors = ['#e7b66b', '#a8c987', '#d98e72', '#82b8bb', '#c5a1d5', '#e4d27c'];
let nextId = 1;

function makePerson({ name, x, y, familyId, cultureId, religionId, parents = [], genes, traits = [] }) {
  return {
    id: `p-${nextId++}`,
    name,
    age: 8 + Math.random() * 36,
    x,
    y,
    familyId,
    cultureId,
    religionId,
    parents,
    genes: genes ?? {
      speed: randomGene(),
      strength: randomGene(),
      fertility: randomGene(),
      longevity: randomGene(),
      climate: randomGene()
    },
    traits,
    color: colors[Math.floor(Math.random() * colors.length)],
    favored: false,
    fear: 0
  };
}

function randomGene() {
  return 0.35 + Math.random() * 0.55;
}

export function createWorld() {
  nextId = 1;
  const people = names.map((name, index) => {
    const side = index < 6 ? -1 : 1;
    const offset = index % 6;
    return makePerson({
      name,
      x: 0.5 + side * (0.08 + (offset % 3) * 0.045),
      y: 0.42 + Math.floor(offset / 3) * 0.13 + Math.random() * 0.035,
      familyId: index < 4 ? 'family-a' : index < 8 ? 'family-b' : 'family-c',
      cultureId: index < 6 ? 'culture-a' : 'culture-b',
      religionId: index < 6 ? 'religion-a' : 'religion-b',
      traits: index % 4 === 0 ? ['curious'] : index % 3 === 0 ? ['devout'] : ['protector']
    });
  });
  const families = {
    'family-a': { id: 'family-a', name: 'Raiz do Cedro', members: people.filter((p) => p.familyId === 'family-a').map((p) => p.id) },
    'family-b': { id: 'family-b', name: 'Clã das Brumas', members: people.filter((p) => p.familyId === 'family-b').map((p) => p.id) },
    'family-c': { id: 'family-c', name: 'Casa da Enseada', members: people.filter((p) => p.familyId === 'family-c').map((p) => p.id) }
  };
  return {
    year: 1,
    paused: false,
    people,
    families,
    cultures: {
      'culture-a': { id: 'culture-a', name: 'Povo do Cedro', values: ['Coletivismo', 'Expansionismo'], knowledge: ['Abrigos', 'Agricultura'] },
      'culture-b': { id: 'culture-b', name: 'Povo da Enseada', values: ['Isolacionismo'], knowledge: ['Abrigos', 'Navegação'] }
    },
    religions: {
      'religion-a': { id: 'religion-a', name: 'Círculo da Floresta', dogma: 'Harmonia com a floresta', response: 'Interpreta sinais da natureza' },
      'religion-b': { id: 'religion-b', name: 'Guardiões do Mar', dogma: 'Respeito às marés', response: 'Busca abrigo e realiza rituais' }
    },
    villages: [{ x: 0.405, y: 0.48 }, { x: 0.59, y: 0.53 }],
    seaLevel: 0,
    impacts: [],
    effects: [],
    events: [{ year: 1, kind: 'social', message: 'Duas comunidades se estabelecem na ilha.' }]
  };
}

export function populateWorld(world, locations) {
  const familyIds = Object.keys(world.families);
  for (const family of Object.values(world.families)) family.members = [];

  const groupedLocations = familyIds.map(() => []);
  locations.forEach((location, index) => {
    const groupIndex = Math.min(familyIds.length - 1, Math.floor(index * familyIds.length / locations.length));
    const familyId = familyIds[groupIndex];
    const cultureId = groupIndex === 1 ? 'culture-b' : 'culture-a';
    const religionId = groupIndex === 1 ? 'religion-b' : 'religion-a';
    const person = world.people[index] ?? makePerson({
      name: names[index % names.length],
      x: location.x,
      y: location.y,
      familyId,
      cultureId,
      religionId,
      traits: index % 4 === 0 ? ['curious'] : index % 3 === 0 ? ['devout'] : ['protector']
    });

    person.x = location.x;
    person.y = location.y;
    person.familyId = familyId;
    person.cultureId = cultureId;
    person.religionId = religionId;
    world.people[index] = person;
    world.families[familyId].members.push(person.id);
    groupedLocations[groupIndex].push(location);
  });
  world.people.length = locations.length;
  world.villages = groupedLocations.map((members) => ({
    x: members.reduce((sum, point) => sum + point.x, 0) / members.length,
    y: members.reduce((sum, point) => sum + point.y, 0) / members.length
  }));
}

function addEvent(world, kind, message) {
  world.events.unshift({ year: world.year, kind, message });
  world.events.length = Math.min(world.events.length, 20);
}

function inheritGene(first, second, mutation = 0.04) {
  return Math.max(0.1, Math.min(1, (first + second) / 2 + (Math.random() - 0.5) * mutation));
}

function createChild(world, parent, partner) {
  const family = world.families[parent.familyId];
  const childFamilyId = parent.traits.includes('ambitious') && Math.random() > 0.72
    ? `family-${nextId}`
    : parent.familyId;
  if (!world.families[childFamilyId]) {
    world.families[childFamilyId] = {
      id: childFamilyId,
      name: `${family.name} - novo ramo`,
      members: []
    };
  }
  const child = makePerson({
    name: names[Math.floor(Math.random() * names.length)],
    x: (parent.x + partner.x) / 2 + (Math.random() - 0.5) * 0.025,
    y: (parent.y + partner.y) / 2 + (Math.random() - 0.5) * 0.025,
    familyId: childFamilyId,
    cultureId: parent.cultureId,
    religionId: parent.religionId,
    parents: [parent.id, partner.id],
    genes: Object.fromEntries(Object.keys(parent.genes).map((gene) => [gene, inheritGene(parent.genes[gene], partner.genes[gene])])),
    traits: [...new Set([...parent.traits, ...partner.traits].filter(() => Math.random() > 0.4))]
  });
  child.age = 0;
  world.people.push(child);
  world.families[childFamilyId].members.push(child.id);
  addEvent(world, 'social', `${child.name} nasceu na família ${world.families[childFamilyId].name}.`);
}

export function simulateTick(world) {
  world.year += 0.25;
  for (const person of world.people) {
    person.age += 0.25;
    person.fear = Math.max(0, person.fear - 0.08);
    let dx = (Math.random() - 0.5) * (person.traits.includes('curious') ? 0.009 : 0.004);
    let dy = (Math.random() - 0.5) * (person.traits.includes('curious') ? 0.009 : 0.004);
    if (person.fear > 0.2 && world.impacts.length) {
      const source = world.impacts[world.impacts.length - 1];
      dx += Math.sign(person.x - source.x) * person.fear * 0.008;
      dy += Math.sign(person.y - source.y) * person.fear * 0.008;
    }
    const nextX = Math.max(0.08, Math.min(0.92, person.x + dx));
    const nextY = Math.max(0.1, Math.min(0.9, person.y + dy));
    const offsetX = (nextX - 0.5) / 0.42;
    const offsetY = (nextY - 0.5) / 0.36;
    if (offsetX * offsetX + offsetY * offsetY < 0.82) {
      person.x = nextX;
      person.y = nextY;
    }
  }

  if (world.people.length < 120 && Math.random() < 0.16) {
    const adults = world.people.filter((person) => person.age >= 18 && person.age < person.genes.longevity * 90);
    if (adults.length > 1) {
      const parent = adults[Math.floor(Math.random() * adults.length)];
      const partner = adults.find((person) => person.id !== parent.id && person.cultureId === parent.cultureId);
      if (partner && Math.random() < Math.min(0.14, 0.035 + parent.genes.fertility * 0.04)) createChild(world, parent, partner);
    }
  }

  if (Math.random() < 0.08 && world.people.length > 1) {
    const source = world.people[Math.floor(Math.random() * world.people.length)];
    const neighbor = world.people.find((person) => person.id !== source.id && person.cultureId !== source.cultureId && Math.hypot(person.x - source.x, person.y - source.y) < 0.2);
    if (neighbor && source.traits.includes('curious') && Math.random() < 0.18) {
      neighbor.cultureId = source.cultureId;
      addEvent(world, 'social', `${neighbor.name} adotou costumes do povo ${world.cultures[source.cultureId].name}.`);
    }
  }

  world.effects = world.effects.filter((effect) => performance.now() - effect.startedAt < 1200);
}

export function triggerDisaster(world, type, point) {
  const label = gameRegistry.disasters.get(type)?.label;
  if (!label) return null;
  const impact = { type, x: point.x, y: point.y, strength: 1 };
  if (type === 'sea') world.seaLevel = Math.min(30, world.seaLevel + 0.5);
  world.impacts.push(impact);
  world.effects.push({ x: point.x, y: point.y, startedAt: performance.now() });

  const affected = world.people.filter((person) => Math.hypot((person.x - point.x) * 1.4, person.y - point.y) < 0.12);
  for (const person of affected) {
    const isDevout = person.traits.includes('devout');
    const believes = world.religions[person.religionId];
    const alignedBelief = (type === 'sea' && believes.dogma.toLowerCase().includes('mar'))
      || (['eruption', 'meteor'].includes(type) && /vulc[aã]o|fogo/i.test(believes.dogma))
      || (type === 'lightning' && /tempestade|raio/i.test(believes.dogma));
    const fearIncrease = person.traits.includes('brave') ? 0.2 : isDevout && alignedBelief ? 0.16 : 0.55;
    person.fear = Math.min(1, person.fear + fearIncrease * (1 - person.genes.climate * 0.25));
    if (isDevout) {
      const response = alignedBelief ? 'preparou uma oferenda' : person.traits.includes('peaceful') ? 'procurou acalmar a comunidade' : 'interpretou como um sinal';
      addEvent(world, 'belief', `${person.name} ${response} de ${believes.name} após ${label.toLowerCase()}.`);
    }
    if (type === 'lightning' && !person.traits.includes('protector') && Math.random() < 0.08) {
      addEvent(world, 'danger', `A tempestade separou ${person.name} do grupo.`);
    }
  }

  if (type === 'earthquake' && Math.random() < 0.35) {
    addEvent(world, 'terrain', 'Uma fissura alterou o relevo e isolou uma parte da ilha.');
  } else if (type === 'eruption' || type === 'meteor') {
    addEvent(world, 'terrain', `${label} modificou o terreno e deixou uma nova marca na ilha.`);
  } else if (type === 'sea') {
    addEvent(world, 'terrain', 'O mar avançou sobre as áreas baixas da costa.');
  } else {
    addEvent(world, 'danger', 'Raios e trovões assustaram as comunidades da ilha.');
  }
  gameRegistry.emit('disaster:triggered', { type, label, point: { x: point.x, y: point.y }, world });
  return label;
}
