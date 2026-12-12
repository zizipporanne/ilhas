export class AssetRegistry {
  constructor() {
    this.assets = new Map();
  }

  register(id, asset) {
    if (!id) throw new Error('O asset precisa de um id válido.');
    if (this.assets.has(id)) throw new Error(`Asset já registrado: ${id}`);
    this.assets.set(id, { id, ...asset });
  }

  unregister(id) {
    return this.assets.delete(id);
  }

  get(id) {
    return this.assets.get(id) ?? null;
  }

  values() {
    return this.assets.values();
  }

  get size() {
    return this.assets.size;
  }
}

export class GameRegistry {
  constructor() {
    this.creatures = new AssetRegistry();
    this.disasters = new AssetRegistry();
    this.vegetation = new AssetRegistry();
    this.sectors = new AssetRegistry();
    this.listeners = new Map();
  }

  on(eventName, listener) {
    if (typeof listener !== 'function') return () => {};
    if (!this.listeners.has(eventName)) this.listeners.set(eventName, new Set());
    const listeners = this.listeners.get(eventName);
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  off(eventName, listener) {
    this.listeners.get(eventName)?.delete(listener);
  }

  emit(eventName, payload = {}) {
    for (const listener of this.listeners.get(eventName) ?? []) {
      listener(payload);
    }
  }
}

export const gameRegistry = new GameRegistry();

export function registerBuiltinGameAssets(registry = gameRegistry) {
  if (!registry.disasters.get('meteor')) {
    registry.disasters.register('meteor', { label: 'Meteoro' });
  }
  if (!registry.disasters.get('earthquake')) {
    registry.disasters.register('earthquake', { label: 'Terremoto' });
  }
  if (!registry.disasters.get('eruption')) {
    registry.disasters.register('eruption', { label: 'Erupção vulcânica' });
  }
  if (!registry.disasters.get('sea')) {
    registry.disasters.register('sea', { label: 'Subida do mar' });
  }
  if (!registry.disasters.get('lightning')) {
    registry.disasters.register('lightning', { label: 'Tempestade elétrica' });
  }

  if (!registry.creatures.get('islander')) {
    registry.creatures.register('islander', { kind: 'sprite', textureSize: [8, 12] });
  }

  const vegetationAssets = [
    ['common-tree-1', 'CommonTree_1', 368, 5, ['forest', 'park']],
    ['common-tree-3', 'CommonTree_3', 288, 5, ['forest', 'park']],
    ['pine-1', 'Pine_1', 220, 5.5, ['forest']],
    ['twisted-tree-1', 'TwistedTree_1', 100, 5.5, ['forest']],
    ['common-bush', 'Bush_Common', 230, 1.4, ['forest', 'scrub', 'park']],
    ['flower-bush', 'Bush_Common_Flowers', 128, 1.2, ['scrub', 'park', 'open']],
    ['fern-1', 'Fern_1', 172, 0.9, ['forest', 'scrub']],
    ['grass-short', 'Grass_Common_Short', 350, 0.65, ['open', 'park']],
    ['plant-1', 'Plant_1', 150, 1, ['open', 'farmland']]
  ];

  for (const [id, file, count, heightMeters, zones] of vegetationAssets) {
    if (!registry.vegetation.get(id)) {
      registry.vegetation.register(id, { file, count, heightMeters, zones });
    }
  }
}
