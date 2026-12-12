import fs from 'node:fs';
import path from 'node:path';
import proj4 from 'proj4';

const UTM_23S = '+proj=utm +zone=23 +south +datum=WGS84 +units=m +no_defs';
const WGS84 = 'EPSG:4326';
const bbox = [141467.00721777894, 6906494.069032205, 172160.21775734622, 6980662.0820357];
const spanX = bbox[2] - bbox[0];
const spanY = bbox[3] - bbox[1];
const centerX = (bbox[0] + bbox[2]) / 2;
const centerY = (bbox[1] + bbox[3]) / 2;
const sizeX = 10;
const sizeZ = sizeX * spanY / spanX;

const names = [
  ['noroeste', 'Nordeste'], ['norte', 'Norte'], ['nordeste', 'Nordeste'],
  ['oeste', 'Oeste'], ['centro', 'Centro'], ['leste', 'Leste'],
  ['sudoeste', 'Sudoeste'], ['sul', 'Sul'], ['sudeste', 'Sudeste']
];

function collectPoints(coordinates) {
  if (!Array.isArray(coordinates)) return [];
  if (typeof coordinates[0] === 'number' && typeof coordinates[1] === 'number') return [coordinates];
  return coordinates.flatMap(collectPoints);
}

function featureCenter(feature) {
  const points = collectPoints(feature.geometry?.coordinates);
  if (!points.length) return null;
  let lon = 0;
  let lat = 0;
  for (const point of points) { lon += point[0]; lat += point[1]; }
  const [utmX, utmY] = proj4(WGS84, UTM_23S, [lon / points.length, lat / points.length]);
  return { utmX, utmY };
}

const outDir = 'public/assets/data/sectors';
fs.mkdirSync(outDir, { recursive: true });
const sectors = [];

for (let row = 0; row < 3; row++) {
  for (let column = 0; column < 3; column++) {
    const index = row * 3 + column;
    const minX = bbox[0] + (column / 3) * spanX;
    const maxX = bbox[0] + ((column + 1) / 3) * spanX;
    const minY = bbox[1] + (row / 3) * spanY;
    const maxY = bbox[1] + ((row + 1) / 3) * spanY;
    const utmCenterX = (minX + maxX) / 2;
    const utmCenterY = (minY + maxY) / 2;
    const x = -((utmCenterX - centerX) / spanX) * sizeX;
    const z = ((utmCenterY - centerY) / spanY) * sizeZ;
    const id = names[index][0];
    sectors.push({
      id,
      name: `Setor ${names[index][1]}`,
      x: Number(x.toFixed(4)),
      z: Number(z.toFixed(4)),
      bounds: { minX, maxX, minY, maxY },
      data: {
        buildings: `/assets/data/sectors/${id}-edificacoes.geojson`,
        vegetation: `/assets/data/sectors/${id}-vegetacao.geojson`,
        hydrography: `/assets/data/sectors/${id}-hidrografia.geojson`
      }
    });
  }
}

for (const sourceName of ['edificacoes', 'vegetacao', 'hidrografia']) {
  const sourcePath = `public/assets/data/${sourceName}.geojson`;
  const geojson = JSON.parse(fs.readFileSync(sourcePath, 'utf8'));
  for (const sector of sectors) {
    const { minX, maxX, minY, maxY } = sector.bounds;
    const features = geojson.features.filter((feature) => {
      const center = featureCenter(feature);
      return center && center.utmX >= minX && center.utmX <= maxX && center.utmY >= minY && center.utmY <= maxY;
    });
    const sectorGeojson = { ...geojson, features };
    fs.writeFileSync(
      path.join(outDir, `${sector.id}-${sourceName}.geojson`),
      JSON.stringify(sectorGeojson)
    );
  }
}

for (const sector of sectors) delete sector.bounds;
fs.writeFileSync(path.join(outDir, 'catalog.json'), JSON.stringify({ loadRadius: 8, unloadRadius: 13, sectors }, null, 2));
console.log(`Criados ${sectors.length} setores com dados separados.`);
