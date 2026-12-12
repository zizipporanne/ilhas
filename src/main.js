import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { PixelShader } from './utils/pixelShader.js';
import { createPS1Material } from './effects/ps1Shader.js';
import { loadElevationData } from './utils/elevationLoader.js';
import { createTerrain, getHeight } from './utils/terrain.js';
import { loadBuildings } from './utils/buildings.js';
import { initProjection, projectToWorld } from './utils/hydrography.js';
import { createSky } from './utils/sky.js';
import { createWorld, populateWorld, simulateTick, triggerDisaster, TRAITS } from './simulation/world.js';
import { loadSectorCatalog, SectorManager } from './utils/sectors.js';
import { gameRegistry, registerBuiltinGameAssets } from './registry/gameRegistry.js';

const canvas = document.querySelector('#island');
const loading = document.querySelector('#loading');
const populationNode = document.querySelector('#population');
const eventList = document.querySelector('#events');
const inspector = document.querySelector('#inspector');
const environmentStatus = document.querySelector('#environment-status');
const world = createWorld();
let selectedId = world.people[0].id;
let renderer;
let composer;
let scene;
let camera;
let controls;
let terrainMesh;
let water;
let pixelPass;
let sectorManager;
let sectorUpdateInFlight = false;
let lastSectorUpdate = 0;
let terrainDepth = 10;
let lastTick = 0;
let lastFrame = 0;
let lastShadowUpdate = 0;
const peopleMeshes = new Map();
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const landSpots = [];
const habitableLocations = [];
const terrainWidth = 10;
const seaLevel = 0;
const elevationScale = 0.0007;
const heightExaggeration = 1.8;
const waterOffset = 0.00002;
const terrainSegments = 180;
const windUniform = { value: 0 };
const vegetationColors = {
  leaves: new THREE.Color(0xb7ec91),
  bark: new THREE.Color(0xe5ca89),
  flowers: new THREE.Color(0xffe98a)
};
const geneLabels = {
  speed: 'Velocidade',
  strength: 'Força',
  fertility: 'Fertilidade',
  longevity: 'Longevidade',
  climate: 'Resistência climática'
};

registerBuiltinGameAssets(gameRegistry);

function seaSurfaceHeight() {
  return world.seaLevel * elevationScale * heightExaggeration;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
}

function normalizedToWorld(point) {
  return {
    x: (0.5 - point.x) * terrainWidth,
    z: (point.y - 0.5) * terrainDepth
  };
}

function heightAt(point) {
  if (terrainMesh) {
    const position = terrainMesh.geometry.attributes.position;
    const i = THREE.MathUtils.clamp(
      ((terrainWidth / 2 - point.x) / terrainWidth) * terrainSegments,
      0,
      terrainSegments - Number.EPSILON
    );
    const j = THREE.MathUtils.clamp(
      ((point.z + terrainDepth / 2) / terrainDepth) * terrainSegments,
      0,
      terrainSegments - Number.EPSILON
    );
    const row = Math.floor(i);
    const column = Math.floor(j);
    const tx = i - row;
    const tz = j - column;
    const a = row * (terrainSegments + 1) + column;
    const b = a + 1;
    const c = a + terrainSegments + 1;
    const d = c + 1;
    const hA = position.getY(a);
    const hB = position.getY(b);
    const hC = position.getY(c);
    const hD = position.getY(d);
    const height = tx + tz <= 1
      ? hA + (hB - hA) * tz + (hC - hA) * tx
      : hD + (hC - hD) * (1 - tz) + (hB - hD) * (1 - tx);
    return height * terrainMesh.scale.y;
  }
  return getHeight(point.x, point.z) * heightExaggeration;
}

function findSettlementLocations(count) {
  const positions = terrainMesh.geometry.attributes.position;
  const candidates = [];
  const stride = 2;
  for (let row = 0; row <= terrainSegments; row += stride) {
    for (let column = 0; column <= terrainSegments; column += stride) {
      const index = row * (terrainSegments + 1) + column;
      const point = { x: positions.getX(index), z: positions.getZ(index) };
      const height = heightAt(point);
      const meters = height / (elevationScale * heightExaggeration);
      if (height <= seaSurfaceHeight() + 0.002 || meters > 60) continue;
      candidates.push({ ...point, height, meters });
    }
  }
  if (candidates.length < count) {
    throw new Error(`Terreno seco insuficiente para posicionar ${count} criaturas.`);
  }

  let seed = 84721;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const selected = [candidates[Math.floor(random() * candidates.length)]];
  const minSpacing = 0.24;
  while (selected.length < count) {
    let best = null;
    let bestScore = -Infinity;
    for (const candidate of candidates) {
      let nearestDistance = Infinity;
      for (const location of selected) {
        nearestDistance = Math.min(
          nearestDistance,
          (candidate.x - location.x) ** 2 + (candidate.z - location.z) ** 2
        );
      }
      if (nearestDistance < minSpacing ** 2) continue;
      const score = nearestDistance - candidate.meters * 0.00002;
      if (score > bestScore) {
        best = candidate;
        bestScore = score;
      }
    }
    if (!best) break;
    selected.push(best);
  }
  selected.sort((first, second) => first.z - second.z);
  habitableLocations.push(...selected);
  return selected.map((point) => ({
    x: 0.5 - point.x / terrainWidth,
    y: point.z / terrainDepth + 0.5
  }));
}

function addPixelatedMaterial(mesh) {
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  for (const material of materials) {
    material.flatShading = true;
    material.needsUpdate = true;
    if (material.map) {
      material.map.minFilter = THREE.NearestFilter;
      material.map.magFilter = THREE.NearestFilter;
      material.map.generateMipmaps = false;
      material.map.needsUpdate = true;
    }
    if (!material.userData?.uJitterLevel) {
      const ps1 = createPS1Material({
        color: material.color ?? 0xffffff,
        map: material.map ?? null,
        emissive: 0x31472a,
        emissiveIntensity: 0.55,
        side: material.side,
        transparent: material.transparent
      });
      ps1.userData.uJitterLevel.value = 140;
      mesh.material = ps1;
    }
  }
}

function pointInRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > lat) !== (yj > lat)
      && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function polygonArea(points) {
  let area = 0;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    area += points[j].x * points[i].z - points[i].x * points[j].z;
  }
  return Math.abs(area) * 0.5;
}

function vegetationType(properties) {
  const natural = String(properties.natural ?? '').toLowerCase();
  const landuse = String(properties.landuse ?? '').toLowerCase();
  const leisure = String(properties.leisure ?? '').toLowerCase();
  if (natural === 'wood' || landuse === 'forest' || leisure === 'nature_reserve') return 'forest';
  if (natural === 'scrub' || (natural === 'wetland' && /mangrove/i.test(properties.wetland ?? ''))) return 'scrub';
  if (leisure === 'park' || leisure === 'garden' || leisure === 'recreation_ground') return 'park';
  if (natural === 'grassland' || ['grass', 'meadow'].includes(landuse)) return 'open';
  if (['farmland', 'orchard'].includes(landuse)) return 'farmland';
  return null;
}

async function loadVegetationZones(url = '/assets/data/vegetacao.geojson') {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Não foi possível carregar as áreas de vegetação (${response.status}).`);
  const geojson = await response.json();
  const zones = [];

  for (const feature of geojson.features ?? []) {
    const type = vegetationType(feature.properties ?? {});
    if (!type) continue;
    const geometry = feature.geometry;
    if (!geometry) continue;
    const polygons = geometry.type === 'Polygon' ? [geometry.coordinates]
      : geometry.type === 'MultiPolygon' ? geometry.coordinates
        : [];

    for (const rings of polygons) {
      const outer = rings[0];
      if (!outer || outer.length < 4) continue;
    let projectedMinX = Infinity;
    let projectedMaxX = -Infinity;
    let projectedMinZ = Infinity;
    let projectedMaxZ = -Infinity;
    let minLon = Infinity;
    let maxLon = -Infinity;
    let minLat = Infinity;
    let maxLat = -Infinity;
    const projected = [];
    for (const [lon, lat] of outer) {
      const point = projectToWorld(lon, lat);
      projected.push(point);
      projectedMinX = Math.min(projectedMinX, point.x);
      projectedMaxX = Math.max(projectedMaxX, point.x);
      projectedMinZ = Math.min(projectedMinZ, point.z);
      projectedMaxZ = Math.max(projectedMaxZ, point.z);
      minLon = Math.min(minLon, lon);
      maxLon = Math.max(maxLon, lon);
      minLat = Math.min(minLat, lat);
      maxLat = Math.max(maxLat, lat);
    }
    const minX = Math.max(-terrainWidth / 2, projectedMinX);
    const maxX = Math.min(terrainWidth / 2, projectedMaxX);
    const minZ = Math.max(-terrainDepth / 2, projectedMinZ);
    const maxZ = Math.min(terrainDepth / 2, projectedMaxZ);
    if (minX >= maxX || minZ >= maxZ) continue;
    const area = Math.max(0, polygonArea(projected)
        - rings.slice(1).reduce((sum, hole) => {
          return sum + polygonArea(hole.map(([lon, lat]) => projectToWorld(lon, lat)));
        }, 0));
      if (area <= 0) continue;
      zones.push({
        type,
        rings,
        area,
        minX,
        maxX,
        minZ,
        maxZ,
        minLon,
        maxLon,
        minLat,
        maxLat
      });
    }
  }

  return zones;
}

function sampleVegetation(zones, count, random, minHeight, maxHeight) {
  const eligible = zones.filter((zone) => zone.area > 0);
  const totalArea = eligible.reduce((sum, zone) => sum + zone.area, 0);
  if (!totalArea) return [];
  let accumulated = 0;
  const weightedZones = eligible.map((zone) => {
    accumulated += zone.area;
    return { zone, cumulativeArea: accumulated };
  });
  const samples = [];
  const maxAttempts = count * 90;

  for (let attempt = 0; attempt < maxAttempts && samples.length < count; attempt++) {
    const value = random() * totalArea;
    let low = 0;
    let high = weightedZones.length - 1;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (value <= weightedZones[middle].cumulativeArea) high = middle;
      else low = middle + 1;
    }
    const zone = weightedZones[low].zone;
    const lon = zone.minLon + random() * (zone.maxLon - zone.minLon);
    const lat = zone.minLat + random() * (zone.maxLat - zone.minLat);
    if (!pointInRing(lon, lat, zone.rings[0])) continue;
    if (zone.rings.slice(1).some((hole) => pointInRing(lon, lat, hole))) continue;

    const point = projectToWorld(lon, lat);
    if (point.x < zone.minX || point.x > zone.maxX || point.z < zone.minZ || point.z > zone.maxZ) continue;
    const height = heightAt(point);
    if (height <= seaSurfaceHeight() + 0.006 || height < minHeight || height > maxHeight) continue;
    samples.push({ x: point.x, z: point.z, y: height + 0.0007 });
  }

  return samples;
}

function addWindAnimation(material) {
  if (material.userData.windAnimated) return;
  material.userData.windAnimated = true;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniform;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      '#include <common>\nuniform float uWindTime;'
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
        float foliageHeight = max(position.y, 0.0);
        transformed.x += sin(uWindTime + instanceMatrix[3].x * 0.9 + position.y * 0.55) * foliageHeight * 0.035;
        transformed.z += cos(uWindTime * 0.83 + instanceMatrix[3].z * 1.1 + position.x * 0.65) * foliageHeight * 0.022;`
    );
  };
  material.customProgramCacheKey = () => 'wind-instanced-foliage-v1';
}

async function makeVegetation({ target = scene, vegetationUrl = '/assets/data/vegetacao.geojson', seedOffset = 0 } = {}) {
  const species = Array.from(gameRegistry.vegetation.values()).map(({ file, count, heightMeters, zones }) => ({
    file, count, heightMeters, zones
  }));
  const loader = new GLTFLoader();
  let seed = 19371 + seedOffset;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const dummy = new THREE.Object3D();
  const zones = await loadVegetationZones(vegetationUrl);

  for (const kind of species) {
    const gltf = await loader.loadAsync(`/assets/models/${kind.file}.gltf`);
    gltf.scene.updateMatrixWorld(true);
    const parts = [];
    const modelBounds = new THREE.Box3();

    gltf.scene.traverse((child) => {
      if (!child.isMesh) return;
      const geometry = child.geometry.clone().applyMatrix4(child.matrixWorld);
      geometry.computeBoundingBox();
      modelBounds.union(geometry.boundingBox);
      parts.push({ geometry, material: child.material });
    });

    const modelHeight = modelBounds.max.y - modelBounds.min.y;
    if (!parts.length || !Number.isFinite(modelHeight) || modelHeight <= 0) {
      throw new Error(`O modelo de vegetação ${kind.file} não contém uma malha com altura válida.`);
    }

    for (const part of parts) {
      part.geometry.translate(
        -(modelBounds.min.x + modelBounds.max.x) / 2,
        -modelBounds.min.y,
        -(modelBounds.min.z + modelBounds.max.z) / 2
      );
      part.material.flatShading = true;
      if (part.material.color) {
        part.material.color.copy(
          /bark|wood/i.test(part.material.name) ? vegetationColors.bark
            : /flower/i.test(part.material.name) ? vegetationColors.flowers
              : vegetationColors.leaves
        );
      }
      part.material.needsUpdate = true;
      addWindAnimation(part.material);
      for (const textureName of ['map', 'alphaMap', 'normalMap']) {
        const texture = part.material[textureName];
        if (!texture) continue;
        texture.minFilter = THREE.NearestFilter;
        texture.magFilter = THREE.NearestFilter;
        texture.generateMipmaps = false;
        texture.needsUpdate = true;
      }
    }

    const plantingZones = zones.filter((zone) => kind.zones.includes(zone.type));
    const locations = sampleVegetation(plantingZones, kind.count, random, 0.003, 0.62);
    landSpots.push(...locations);

    if (!locations.length) continue;
    const scale = kind.heightMeters * 0.0007 * heightExaggeration / modelHeight;
    for (const part of parts) {
      const instances = new THREE.InstancedMesh(part.geometry, part.material, locations.length);
      locations.forEach((location, index) => {
        const variation = 0.82 + random() * 0.36;
        dummy.position.set(location.x, location.y, location.z);
        dummy.rotation.set(0, random() * Math.PI * 2, 0);
        dummy.scale.setScalar(scale * variation);
        dummy.updateMatrix();
        instances.setMatrixAt(index, dummy.matrix);
      });
      instances.instanceMatrix.needsUpdate = true;
      instances.castShadow = true;
      instances.receiveShadow = true;
      target.add(instances);
    }
  }
  console.info(`🌿 Vegetação posicionada nos polígonos do GeoJSON: ${landSpots.length} instâncias.`);
  if (!landSpots.length) throw new Error('O GeoJSON não contém polígonos de vegetação sobre terreno seco.');
}

function nearestLandPosition(point) {
  const origin = normalizedToWorld(point);
  const direct = { ...origin, y: heightAt(origin) };
  if (direct.y > seaSurfaceHeight() + 0.004) return direct;

  let nearest = null;
  let nearestDistance = Infinity;
  for (const spot of landSpots) {
    const distance = (spot.x - origin.x) ** 2 + (spot.z - origin.z) ** 2;
    if (distance < nearestDistance) {
      nearest = spot;
      nearestDistance = distance;
    }
  }
  return nearest ? { ...nearest } : { ...origin, y: seaSurfaceHeight() + 0.01 };
}

function nearestHabitableLocation(point) {
  let nearest = null;
  let nearestDistance = Infinity;
  for (const location of habitableLocations) {
    const height = heightAt(location);
    if (height <= seaSurfaceHeight() + 0.002) continue;
    const distance = (location.x - point.x) ** 2 + (location.z - point.z) ** 2;
    if (distance < nearestDistance) {
      nearest = { ...location, height };
      nearestDistance = distance;
    }
  }
  return nearest;
}

function createCreatureTexture(color) {
  const canvas = document.createElement('canvas');
  canvas.width = 8;
  canvas.height = 12;
  const context = canvas.getContext('2d');
  const pixel = (x, y, width, height, fill) => {
    context.fillStyle = fill;
    context.fillRect(x, y, width, height);
  };
  pixel(2, 0, 4, 1, '#49352f');
  pixel(1, 1, 6, 2, '#614236');
  pixel(2, 2, 4, 3, '#f1c79f');
  pixel(2, 3, 1, 1, '#352f35');
  pixel(5, 3, 1, 1, '#352f35');
  pixel(3, 4, 2, 1, '#d78d7b');
  pixel(0, 5, 8, 3, color);
  pixel(1, 5, 6, 1, '#ffffff');
  pixel(0, 6, 1, 2, '#f1c79f');
  pixel(7, 6, 1, 2, '#f1c79f');
  pixel(1, 8, 3, 3, '#39404a');
  pixel(4, 8, 3, 3, '#39404a');
  pixel(1, 11, 3, 1, '#27323a');
  pixel(4, 11, 3, 1, '#27323a');

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  return texture;
}

function createCreature(person) {
  const group = new THREE.Group();
  group.name = `creature-${person.id}`;
  const shadowMaterial = new THREE.MeshBasicMaterial({ color: 0x101a18, transparent: true, opacity: 0.42, depthWrite: false });
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.00065, 6), shadowMaterial);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.0001;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: createCreatureTexture(person.color),
    transparent: true,
    alphaTest: 0.1,
    depthWrite: false
  }));
  sprite.center.set(0.5, 0);
  sprite.position.y = 0.00012;
  const highlight = new THREE.Mesh(
    new THREE.RingGeometry(0.00085, 0.00115, 8),
    new THREE.MeshBasicMaterial({ color: 0xf3db87, side: THREE.DoubleSide })
  );
  highlight.rotation.x = -Math.PI / 2;
  highlight.position.y = 0.00016;
  highlight.visible = person.id === selectedId;
  const hitTarget = new THREE.Mesh(
    new THREE.BoxGeometry(0.0008, 0.0015, 0.0008),
    new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })
  );
  hitTarget.position.y = 0.0008;
  sprite.userData.personId = person.id;
  group.userData.creatureSprite = sprite;
  group.userData.shadow = shadow;
  group.userData.selectionRing = highlight;
  group.userData.hitTarget = hitTarget;
  group.add(shadow, sprite, highlight, hitTarget);
  group.traverse((child) => {
    if (child.isMesh) child.userData.personId = person.id;
  });
  const location = nearestLandPosition(person);
  group.position.set(location.x, location.y, location.z);
  group.scale.setScalar(1);
  scene.add(group);
  peopleMeshes.set(person.id, group);
}

function makeVillageBuildings() {
  const wallMaterial = new THREE.MeshLambertMaterial({ color: 0xb9e8d1, flatShading: true });
  const roofMaterial = new THREE.MeshLambertMaterial({ color: 0xf0d18a, flatShading: true });
  const wallGeometry = new THREE.BoxGeometry(0.0038, 0.0028, 0.0035);
  const roofGeometry = new THREE.ConeGeometry(0.0025, 0.0018, 4);
  const dummy = new THREE.Object3D();
  let seed = 32871;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (const village of world.villages) {
    const center = normalizedToWorld(village);
    for (let index = 0; index < 13; index++) {
      const position = {
        x: center.x + (random() - 0.5) * 0.55,
        z: center.z + (random() - 0.5) * 0.55
      };
      const y = heightAt(position);
      if (y < seaSurfaceHeight() + 0.004) continue;
      const scale = 0.75 + random() * 0.6;
      dummy.position.set(position.x, y + 0.0014 * scale, position.z);
      dummy.scale.setScalar(scale);
      dummy.rotation.y = Math.floor(random() * 4) * Math.PI / 2;
      dummy.updateMatrix();
      const wall = new THREE.Mesh(wallGeometry, wallMaterial);
      wall.position.copy(dummy.position);
      wall.rotation.y = dummy.rotation.y;
      wall.scale.setScalar(scale);
      wall.castShadow = true;
      const roof = new THREE.Mesh(roofGeometry, roofMaterial);
      roof.position.set(position.x, y + 0.0037 * scale, position.z);
      roof.rotation.y = Math.PI / 4;
      roof.scale.setScalar(scale);
      roof.castShadow = true;
      scene.add(wall, roof);
    }
  }
}

function createImpactMarker(type, point) {
  const location = nearestLandPosition(point);
  const color = type === 'eruption' ? 0xff6b36 : type === 'lightning' ? 0xece9a5 : 0xe8a95c;
  const marker = new THREE.Group();
  marker.position.set(location.x, location.y + 0.03, location.z);
  const core = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.1, 0),
    new THREE.MeshBasicMaterial({ color, wireframe: true })
  );
  core.position.y = 0.11;
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.12, 0.2, 8),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, side: THREE.DoubleSide })
  );
  ring.rotation.x = -Math.PI / 2;
  marker.add(core, ring);
  marker.userData.ring = ring;
  marker.userData.bornAt = performance.now();
  scene.add(marker);
  return marker;
}

function damageTerrain(type, point) {
  if (!terrainMesh) return;
  const position = terrainMesh.geometry.attributes.position;
  const origin = normalizedToWorld(point);
  for (let index = 0; index < position.count; index++) {
    const x = position.getX(index);
    const z = position.getZ(index);
    const dx = x - origin.x;
    const dz = z - origin.z;
    const distance = Math.hypot(dx, dz);
    let change = 0;
    if (type === 'meteor') {
      change = -0.035 * Math.max(0, 1 - distance / 0.22)
        + 0.014 * Math.max(0, 1 - Math.abs(distance - 0.24) / 0.055);
    } else if (type === 'eruption') {
      change = 0.055 * Math.exp(-distance * 24);
    } else if (type === 'earthquake') {
      const fissure = Math.abs(dx * 0.65 + dz * 0.76);
      change = -0.018 * Math.exp(-fissure * 100) * Math.exp(-distance * 1.4);
    }
    if (change) position.setY(index, position.getY(index) + change * heightExaggeration);
  }
  position.needsUpdate = true;
  terrainMesh.geometry.computeVertexNormals();
  gameRegistry.emit('terrain:modified', { type, point: { x: point.x, y: point.y }, terrainMesh });
}

function setupPostprocessing() {
  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  pixelPass = new ShaderPass(PixelShader);
  pixelPass.uniforms.pixelSize.value = 5;
  pixelPass.uniforms.brightness.value = 1;
  pixelPass.uniforms.contrast.value = 1.03;
  pixelPass.uniforms.outlineStrength.value = 0.065;
  composer.addPass(pixelPass);
}

function createOceanGeometry() {
  const halfWidth = terrainWidth * 1.5;
  const halfDepth = terrainDepth * 1.5;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    -halfWidth, 0, -halfDepth,
    halfWidth, 0, -halfDepth,
    halfWidth, 0, halfDepth,
    -halfWidth, 0, halfDepth
  ], 3));
  geometry.setIndex([0, 3, 1, 1, 3, 2]);
  geometry.computeVertexNormals();
  return geometry;
}

function resize() {
  if (!renderer) return;
  const width = Math.max(1, canvas.clientWidth);
  const height = Math.max(1, canvas.clientHeight);
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  if (composer) composer.setSize(width, height);
  if (pixelPass) pixelPass.uniforms.resolution.value.set(width, height);
}

function hashSectorSeed(sectorId) {
  let hash = 2166136261;
  for (const char of sectorId) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

async function buildSectorGroup(sector) {
  const group = new THREE.Group();
  const seedOffset = hashSectorSeed(sector.id) % 100000;

  try {
    await makeVegetation({
      target: group,
      vegetationUrl: sector.data.vegetation,
      seedOffset
    });
  } catch (error) {
    console.warn(`Sem vegetação carregável no setor ${sector.id}:`, error.message);
  }

  try {
    const buildings = await loadBuildings(sector.data.buildings, {
      color: 0xc5ead5,
      yOffset: 0.00005,
      verticalScale: heightExaggeration,
      sampleSurfaceHeight: (x, z) => heightAt({ x, z })
    });
    buildings.traverse((object) => {
      if (!object.isMesh) return;
      object.castShadow = true;
      object.receiveShadow = false;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) {
        material.flatShading = true;
        material.needsUpdate = true;
      }
    });
    group.add(buildings);
  } catch (error) {
    console.warn(`Sem edificações carregáveis no setor ${sector.id}:`, error.message);
  }

  return group;
}

async function setupScene() {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.toneMapping = THREE.NoToneMapping;

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x69c8e8);
  scene.fog = new THREE.Fog(0xb4e9e9, 15, 44);
  camera = new THREE.PerspectiveCamera(48, 1, 0.05, 120);
  camera.position.set(0, 15, 15);
  controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 0.06, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.065;
  controls.minDistance = 2.2;
  controls.maxDistance = 35;
  controls.maxPolarAngle = Math.PI * 0.48;

  scene.add(new THREE.AmbientLight(0xffffff, 0.6));
  scene.add(new THREE.HemisphereLight(0xd7f8ff, 0x607a45, 1.8));
  const sun = new THREE.DirectionalLight(0xfff3c1, 2.4);
  sun.position.set(-8, 14, 8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(512, 512);
  sun.shadow.camera.left = -7;
  sun.shadow.camera.right = 7;
  sun.shadow.camera.top = 15;
  sun.shadow.camera.bottom = -15;
  sun.shadow.camera.near = 0.1;
  sun.shadow.camera.far = 42;
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.00012;
  sun.shadow.normalBias = 0.015;
  scene.add(sun);

  const sky = createSky();
  sky.traverse((object) => {
    if (object.material?.uniforms?.topColor) {
      object.material.uniforms.topColor.value.set(0x4ab7ec);
      object.material.uniforms.bottomColor.value.set(0xc8f1ed);
    }
  });
  scene.add(sky);

  const elevationData = await loadElevationData('/V4_1_-48.48_-27.59.tif');
  if (!elevationData) throw new Error('Não foi possível carregar o modelo de elevação da região.');
  terrainDepth = terrainWidth * (elevationData.bbox[3] - elevationData.bbox[1]) / (elevationData.bbox[2] - elevationData.bbox[0]);
  initProjection(elevationData.bbox);
  world.seaLevel = seaLevel;

  const terrain = createTerrain(elevationData, { pixelated: true });
  terrainMesh = terrain.children.find((child) => child.isMesh);
  terrainMesh.name = 'Santa Catarina terrain';
  terrainMesh.scale.y = heightExaggeration;
  terrainMesh.castShadow = false;
  terrainMesh.receiveShadow = true;
  terrainMesh.geometry.computeVertexNormals();
  addPixelatedMaterial(terrainMesh);
  scene.add(terrain);
  populateWorld(world, findSettlementLocations(72));
  updateInspector();
  updateSummary();

  water = new THREE.Mesh(
    createOceanGeometry(),
    new THREE.MeshBasicMaterial({ color: 0x31c8d7 })
  );
  water.name = 'ocean';
  water.renderOrder = 1;
  water.position.y = seaSurfaceHeight() + waterOffset;
  scene.add(water);

  const catalog = await loadSectorCatalog();
  sectorManager = new SectorManager({
    scene,
    catalog,
    buildSector: buildSectorGroup,
    loadRadius: catalog.loadRadius,
    unloadRadius: catalog.unloadRadius,
    registry: gameRegistry
  });

  const initialSector = sectorManager.chooseInitialSector();
  if (initialSector) {
    controls.target.set(initialSector.x, seaSurfaceHeight() + 0.06, initialSector.z);
    camera.position.set(initialSector.x, 15, initialSector.z + 15);
  }
  await sectorManager.load(initialSector);

  makeVillageBuildings();
  for (const person of world.people) createCreature(person);
  setupPostprocessing();
  renderer.shadowMap.needsUpdate = true;
  resize();
  loading.hidden = true;
  environmentStatus.textContent = `SETOR ${initialSector?.name?.replace('Setor ', '').toUpperCase() ?? '-'} · RELEVO 3D · ${sectorManager.loaded.size} SETOR CARREGADO`;
}

function updateCreaturePositions() {
  for (const person of world.people) {
    let group = peopleMeshes.get(person.id);
    if (!group) {
      createCreature(person);
      group = peopleMeshes.get(person.id);
    }
    let target = normalizedToWorld(person);
    let height = heightAt(target);
    if (height <= seaSurfaceHeight() + 0.002) {
      const refuge = nearestHabitableLocation(target);
      if (!refuge) {
        group.visible = false;
        continue;
      }
      person.x = 0.5 - refuge.x / terrainWidth;
      person.y = refuge.z / terrainDepth + 0.5;
      target = refuge;
      height = refuge.height;
    }
    group.visible = true;
    group.position.set(target.x, height, target.z);
    group.userData.selectionRing.visible = person.id === selectedId;
    group.userData.fear = person.fear;
  }
}

function updateInspector() {
  const person = world.people.find((entry) => entry.id === selectedId);
  if (!person) {
    selectedId = world.people[0]?.id ?? null;
    if (!selectedId) {
      inspector.innerHTML = '<p class="empty">Nenhuma criatura nesta ilha.</p>';
      return;
    }
    return updateInspector();
  }
  const family = world.families[person.familyId];
  const culture = world.cultures[person.cultureId];
  const religion = world.religions[person.religionId];
  inspector.innerHTML = `
    <div class="person-heading">
      <div class="avatar" style="--person-color:${person.color}"></div>
      <div><label for="person-name">Criatura selecionada</label><input id="person-name" maxlength="24" value="${escapeHtml(person.name)}"></div>
      <button class="favorite ${person.favored ? 'active' : ''}" type="button" aria-label="Marcar como favorito">${person.favored ? '★' : '☆'}</button>
    </div>
    <div class="fact-grid">
      <div><span>Idade</span><strong class="person-age">${Math.floor(person.age)} anos</strong></div>
      <div><span>Família</span><strong class="family-name">${escapeHtml(family.name)}</strong></div>
      <div><span>Pais</span><strong>${person.parents.length ? person.parents.map((id) => escapeHtml(world.people.find((p) => p.id === id)?.name ?? 'Partiu')).join(' + ') : 'Fundador(a)'}</strong></div>
      <div><span>Estado</span><strong class="person-state">${person.fear > 0.25 ? 'Assustada' : 'Tranquila'}</strong></div>
    </div>
    <section class="detail-section">
      <h3>Linhagem</h3>
      <input class="wide-input" data-field="family" value="${escapeHtml(family.name)}" aria-label="Nome da família">
    </section>
    <section class="detail-section">
      <h3>Genes herdados</h3>
      <div class="gene-list">${Object.entries(person.genes).map(([gene, value]) => `<div><span>${geneLabels[gene]}</span><strong>${Math.round(value * 100)}%</strong><i><b style="width:${Math.round(value * 100)}%"></b></i></div>`).join('')}</div>
    </section>
    <section class="detail-section">
      <h3>Traços de personalidade</h3>
      <div class="trait-list">${TRAITS.map((trait) => `<button type="button" class="trait ${person.traits.includes(trait.id) ? 'selected' : ''}" data-trait="${trait.id}">${trait.label}</button>`).join('')}</div>
    </section>
    <section class="detail-section">
      <h3>Cultura <span class="tag">${culture.knowledge.length} conhecimentos</span></h3>
      <input class="wide-input" data-field="culture" value="${escapeHtml(culture.name)}" aria-label="Nome da cultura">
      <div class="inline-facts"><span>${escapeHtml(culture.values.join(' · '))}</span><span>${escapeHtml(culture.knowledge.join(' · '))}</span></div>
    </section>
    <section class="detail-section">
      <h3>Religião</h3>
      <input class="wide-input" data-field="religion" value="${escapeHtml(religion.name)}" aria-label="Nome da religião">
      <div class="inline-facts"><span>Dogma: ${escapeHtml(religion.dogma)}</span><span>Resposta: ${escapeHtml(religion.response)}</span></div>
    </section>
    <button class="edit-group" type="button" data-edit-group="culture">↗ Editar valores culturais</button>
    <button class="edit-group" type="button" data-edit-group="religion">↗ Editar dogma religioso</button>
  `;
}

function updateSummary() {
  populationNode.textContent = world.people.length;
  document.querySelector('#families').textContent = Object.keys(world.families).length;
  document.querySelector('#cultures').textContent = Object.keys(world.cultures).length;
  document.querySelector('#tick').textContent = String(Math.floor(world.year)).padStart(3, '0');
  eventList.innerHTML = world.events.slice(0, 4).map((event) => `
    <li><span class="event-dot ${event.kind}"></span><span>${escapeHtml(event.message)}</span><small>${Math.floor(event.year)}</small></li>
  `).join('');
}

inspector.addEventListener('input', (event) => {
  const person = world.people.find((entry) => entry.id === selectedId);
  if (!person) return;
  if (event.target.id === 'person-name') person.name = event.target.value.slice(0, 24);
  if (event.target.dataset.field === 'culture') world.cultures[person.cultureId].name = event.target.value.slice(0, 30);
  if (event.target.dataset.field === 'religion') world.religions[person.religionId].name = event.target.value.slice(0, 30);
  if (event.target.dataset.field === 'family') {
    world.families[person.familyId].name = event.target.value.slice(0, 30);
    inspector.querySelector('.family-name').textContent = world.families[person.familyId].name;
  }
});

inspector.addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  const person = world.people.find((entry) => entry.id === selectedId);
  if (!person) return;
  if (button.dataset.trait) {
    person.traits = person.traits.includes(button.dataset.trait)
      ? person.traits.filter((trait) => trait !== button.dataset.trait)
      : [...person.traits, button.dataset.trait];
    updateInspector();
  } else if (button.classList.contains('favorite')) {
    person.favored = !person.favored;
    updateInspector();
  } else if (button.dataset.editGroup === 'culture') {
    const culture = world.cultures[person.cultureId];
    culture.values = culture.values.includes('Expansionismo')
      ? ['Coletivismo', 'Isolacionismo']
      : ['Coletivismo', 'Expansionismo'];
    updateInspector();
  } else if (button.dataset.editGroup === 'religion') {
    const religion = world.religions[person.religionId];
    religion.dogma = religion.dogma === 'Harmonia com a floresta' ? 'Proteção dos viajantes' : 'Harmonia com a floresta';
    updateInspector();
  }
});

let pointerDown = null;
canvas.addEventListener('pointerdown', (event) => {
  pointerDown = { x: event.clientX, y: event.clientY };
});

canvas.addEventListener('pointerup', (event) => {
  if (!pointerDown || Math.hypot(event.clientX - pointerDown.x, event.clientY - pointerDown.y) > 5 || !camera) {
    pointerDown = null;
    return;
  }
  pointerDown = null;
  const rect = canvas.getBoundingClientRect();
  pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObjects([...peopleMeshes.values()], true);
  const personId = hits.find((hit) => hit.object.userData.personId)?.object.userData.personId;
  if (!personId) return;
  selectedId = personId;
  updateInspector();
  updateCreaturePositions();
});

document.querySelectorAll('[data-disaster]').forEach((button) => {
  button.addEventListener('click', () => {
    if (!scene) return;
    const person = world.people.find((entry) => entry.id === selectedId);
    const point = person ?? { x: 0.5, y: 0.5 };
    const result = triggerDisaster(world, button.dataset.disaster, point);
    if (!result) return;
    damageTerrain(button.dataset.disaster, point);
    if (button.dataset.disaster === 'sea' && water) {
      water.position.y = seaSurfaceHeight() + waterOffset;
    }
    createImpactMarker(button.dataset.disaster, point);
    updateSummary();
    updateInspector();
    button.blur();
  });
});

document.querySelector('#play').addEventListener('click', (event) => {
  world.paused = !world.paused;
  event.currentTarget.textContent = world.paused ? '▶ Continuar' : 'Ⅱ Pausar';
});

const uiToggle = document.querySelector('#toggle-ui');

function toggleUi() {
  const hidden = document.body.classList.toggle('ui-hidden');
  uiToggle.textContent = hidden ? 'MOSTRAR UI' : 'OCULTAR UI';
  uiToggle.setAttribute('aria-pressed', String(hidden));
}

uiToggle.addEventListener('click', toggleUi);
window.addEventListener('keydown', (event) => {
  if (event.key.toLowerCase() !== 'h' || event.target instanceof HTMLInputElement) return;
  toggleUi();
});

function animate(timestamp) {
  requestAnimationFrame(animate);
  if (!renderer || !composer) return;
  windUniform.value = timestamp / 1000;
  if (timestamp - lastShadowUpdate > 350) {
    renderer.shadowMap.needsUpdate = true;
    lastShadowUpdate = timestamp;
  }
  if (timestamp - lastTick > 500 && !world.paused) {
    simulateTick(world);
    updateCreaturePositions();
    lastTick = timestamp;
    updateSummary();
    const person = world.people.find((entry) => entry.id === selectedId);
    const age = inspector.querySelector('.person-age');
    const state = inspector.querySelector('.person-state');
    if (person && age) age.textContent = `${Math.floor(person.age)} anos`;
    if (person && state) state.textContent = person.fear > 0.25 ? 'Assustada' : 'Tranquila';
  }
  if (timestamp - lastFrame > 30) {
    controls.update();
    if (timestamp - lastSectorUpdate > 1000 && !sectorUpdateInFlight && sectorManager) {
      sectorUpdateInFlight = true;
      lastSectorUpdate = timestamp;
      sectorManager.update(camera.position).catch((error) => {
        console.warn('Falha ao atualizar setores:', error);
      }).finally(() => {
        sectorUpdateInFlight = false;
      });
    }
    for (const group of peopleMeshes.values()) {
      const distance = Math.max(camera.position.distanceTo(group.position), 0.5);
      const viewHeight = 2 * distance * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      const desiredPixels = Math.max(pixelPass.uniforms.pixelSize.value * 2, 12);
      const desiredHeight = desiredPixels * viewHeight / renderer.domElement.height;
      const markerScale = desiredHeight / 0.0015;
      group.userData.creatureSprite.scale.set(desiredHeight * 8 / 12, desiredHeight, 1);
      group.userData.shadow.scale.setScalar(markerScale);
      group.userData.selectionRing.scale.setScalar(markerScale);
      group.userData.hitTarget.scale.set(
        desiredHeight * 8 / 12 / 0.0008,
        desiredHeight / 0.0015,
        desiredHeight * 8 / 12 / 0.0008
      );
    }
    for (const marker of scene.children.filter((child) => child.userData.bornAt)) {
      const age = (timestamp - marker.userData.bornAt) / 1000;
      marker.scale.setScalar(1 + Math.min(age, 2) * 0.2);
      marker.userData.ring.material.opacity = Math.max(0.25, 0.85 - age * 0.15);
      marker.rotation.y += 0.008;
    }
    composer.render();
    lastFrame = timestamp;
  }
}

window.addEventListener('resize', resize);
updateInspector();
updateSummary();
setupScene().catch((error) => {
  console.error('Falha ao iniciar a ilha 3D:', error);
  loading.textContent = `Não foi possível abrir o terreno: ${error.message}`;
  loading.classList.add('error');
});
requestAnimationFrame(animate);
