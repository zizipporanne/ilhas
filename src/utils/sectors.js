import { gameRegistry } from '../registry/gameRegistry.js';

export async function loadSectorCatalog(url = '/assets/data/sectors/catalog.json') {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Não foi possível carregar o catálogo de setores (${response.status}).`);
  const catalog = await response.json();
  if (!Array.isArray(catalog.sectors)) throw new Error('Catálogo de setores inválido.');
  for (const sector of catalog.sectors) {
    if (!gameRegistry.sectors.get(sector.id)) {
      gameRegistry.sectors.register(sector.id, sector);
    }
  }
  return catalog;
}

export class SectorManager {
  constructor({ scene, catalog, buildSector, loadRadius = 8, unloadRadius = 13, registry = gameRegistry }) {
    this.scene = scene;
    this.sectors = catalog.sectors;
    this.buildSector = buildSector;
    this.loadRadius = loadRadius;
    this.unloadRadius = unloadRadius;
    this.registry = registry;
    this.loaded = new Map();
    this.loading = new Map();
  }

  randomSector() {
    if (!this.sectors.length) return null;
    return this.sectors[Math.floor(Math.random() * this.sectors.length)];
  }

  chooseInitialSector() {
    const sector = this.randomSector();
    console.info(`🗺️ Setor inicial sorteado: ${sector?.name ?? 'nenhum'} (${sector?.id ?? '-'})`);
    return sector;
  }

  async load(sector) {
    if (this.loaded.has(sector.id)) return this.loaded.get(sector.id);
    if (this.loading.has(sector.id)) return this.loading.get(sector.id);

    const promise = (async () => {
      console.info(`⬇️ Carregando setor ${sector.name} (${sector.id})`);
      const group = await this.buildSector(sector);
      group.name = `sector-${sector.id}`;
      group.userData.sectorId = sector.id;
      this.loaded.set(sector.id, group);
      this.scene.add(group);
      this.registry.emit('sector:loaded', { sector, group });
      return group;
    })();

    this.loading.set(sector.id, promise);
    try {
      return await promise;
    } finally {
      this.loading.delete(sector.id);
    }
  }

  unload(sector) {
    const group = this.loaded.get(sector.id);
    if (!group) return;
    this.scene.remove(group);
    disposeObject(group);
    this.loaded.delete(sector.id);
    this.registry.emit('sector:unloaded', { sector, group });
    console.info(`♻️ Setor descarregado: ${sector.name} (${sector.id})`);
  }

  async update(position) {
    const visible = [];
    for (const sector of this.sectors) {
      const distance = Math.hypot(position.x - sector.x, position.z - sector.z);
      if (distance <= this.loadRadius) {
        visible.push(sector);
        if (!this.loaded.has(sector.id) && !this.loading.has(sector.id)) {
          await this.load(sector);
        }
      } else if (distance > this.unloadRadius) {
        this.unload(sector);
      }
    }
    return visible;
  }
}

export function disposeObject(root) {
  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();

  root.traverse((object) => {
    if (object.geometry) geometries.add(object.geometry);
    const materialList = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materialList) {
      if (!material) continue;
      materials.add(material);
      for (const value of Object.values(material)) {
        if (value?.isTexture) textures.add(value);
      }
    }
  });

  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
  for (const texture of textures) texture.dispose();
}
