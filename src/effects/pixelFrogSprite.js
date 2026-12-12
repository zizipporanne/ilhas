import * as THREE from 'three';

const SIZE = 16;
const COLORS = { outline: 1, body: 2, belly: 3, white: 4, black: 5, snout: 6 };

const row = (...parts) => {
  const value = parts.join('');
  if (value.length !== SIZE) throw new Error(`Linha de sprite inválida (${value.length} pixels).`);
  return value;
};

const FRONT_16 = [
  '..OOOO....OOOO..', '.OWWWWO..OWWWWO.', '.OWPPWO..OWPPWO.', '.OWPPWOCCOWPPWO.',
  '.OWWWWOCCOWWWWO.', '..OOOOOFFOOOOO..', '.OCCCCBBBBCCCCO.', 'OCCCCCBBBBCCCCCO',
  'OCCCCBBBBBBCCCCO', 'OCCCCBBBBBBCCCCO', '.OCCCBBBBBBCCCO.', '.OCCCCBBBBCCCCO.',
  '..OCCCCCCCCCCO..', '..OO.OOOOOO.OO..', '..OO........OO..', '................'
];

const RIGHT_16 = [
  row('......', 'OOOO', '......'),
  row('.....', 'O', 'WWWW', 'O', '.....'),
  row('.....', 'O', 'WPPW', 'O', '.....'),
  row('.....', 'O', 'WPPW', 'O', '.....'),
  row('.....', 'O', 'WWWW', 'O', '.....'),
  row('....', 'OO', 'CCCCCC', 'F', '...'),
  row('...', 'O', 'CCCCCCCC', 'F', 'O', '..'),
  row('..', 'O', 'CCCCCCCCCC', 'O', '..'),
  row('.', 'O', 'CCCC', 'BBBB', 'CCCO', '.'),
  row('O', 'CCCCCC', 'BBBB', 'CCCC', 'O'),
  row('O', 'CCCCC', 'BBBBB', 'CCCC', 'O'),
  row('.', 'O', 'CCCC', 'BBBB', 'CCCC', 'O', '.'),
  row('..', 'O', 'CCCCCCCCCC', 'O', '..'),
  row('...', 'O', 'CCCCCCCC', 'O', '...'),
  row('....', 'OO', '....', 'OO', '....'),
  row('....', 'OO', '....', 'OO', '....')
];

const LEFT_16 = RIGHT_16.map((line) => [...line].reverse().join(''));

const BACK_16 = [
  '..OOOO....OOOO..', '.OCCCCO..OCCCCO.', '.OCCCCO..OCCCCO.', '..OCCCCCCCCCCO..',
  '.OCCCCCCCCCCCCO.', 'OCCCCCCCCCCCCCCO', 'OCCCCCCCCCCCCCCO', 'OCCCCCCCCCCCCCCO',
  '.OCCCCCCCCCCCCO.', '..OCCCCCCCCCCO..', '...OCCCCCCCCO...', '....OCCCCCCO....',
  '...OO......OO...', '....O......O....', '.....O....O.....', '.....OO..OO.....'
];

function parseFrame(rows) {
  if (rows.length !== SIZE || rows.some((line) => line.length !== SIZE)) {
    throw new Error('Cada pose do sapo deve medir 16×16 pixels.');
  }
  const palette = { '.': 0, O: COLORS.outline, C: COLORS.body, B: COLORS.belly, W: COLORS.white, P: COLORS.black, F: COLORS.snout };
  return Uint8Array.from(rows.join(''), (symbol) => palette[symbol]);
}

const FRONT_FRAME = parseFrame(FRONT_16);
const RIGHT_FRAME = parseFrame(RIGHT_16);
const LEFT_FRAME = parseFrame(LEFT_16);
const BACK_FRAME = parseFrame(BACK_16);

function createAtlas() {
  const profile = sideFrame();
  const frames = [frontFrame(), profile, mirror(profile), backFrame()];
  const width = SIZE * 2;
  const height = SIZE * 2;
  const data = new Uint8Array(width * height * 4);
  frames.forEach((frame, frameIndex) => {
    frame.forEach((color, index) => {
      const x = index % SIZE + (frameIndex % 2) * SIZE;
      const y = Math.floor(index / SIZE) + Math.floor(frameIndex / 2) * SIZE;
      const offset = (y * width + x) * 4;
      data[offset] = color * 32;
      data[offset + 3] = color === 0 ? 0 : 255;
    });
  });

  const atlas = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.UnsignedByteType);
  atlas.colorSpace = THREE.NoColorSpace;
  atlas.magFilter = THREE.NearestFilter;
  atlas.minFilter = THREE.NearestFilter;
  atlas.generateMipmaps = false;
  atlas.flipY = true;
  atlas.needsUpdate = true;
  return atlas;
}

export function normalizeRyb(ryb) {
  const weights = ryb.map((value) => Math.max(0, value));
  const maximum = Math.max(...weights);
  return maximum > 0 ? weights.map((value) => value / maximum) : [0, 0, 0];
}

export function mixRybGenes(first, second) {
  return normalizeRyb(first.map((value, index) => (value + second[index]) * 0.5));
}

export function rybToLinearRgb(ryb) {
  const [red, yellow, blue] = normalizeRyb(ryb);
  const redYellow = Math.min(red, yellow);
  const yellowBlue = Math.min(yellow, blue);
  const redBlue = Math.min(red, blue);
  const pigments = [
    [red - Math.max(redYellow, redBlue), [1, 0, 0]],
    [yellow - Math.max(redYellow, yellowBlue), [1, 1, 0]],
    [blue - Math.max(yellowBlue, redBlue), [0, 0, 1]],
    [redYellow, [1, 0.28, 0]],
    [yellowBlue, [0.08, 0.7, 0.08]],
    [redBlue, [0.5, 0.08, 0.72]]
  ];
  const total = pigments.reduce((sum, [weight]) => sum + weight, 0);
  if (total === 0) return [1, 1, 1];
  return [0, 1, 2].map((channel) => (
    pigments.reduce((sum, [weight, color]) => sum + weight * color[channel], 0) / total
  ));
}

const vertexShader = `
  attribute vec3 aBodyColor;
  attribute float aLightFactor;
  varying vec2 vUv;
  varying vec3 vWorldNormal;
  varying vec3 vBodyColor;
  varying float vLightFactor;

  void main() {
    vec4 worldPosition = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vUv = uv;
    vBodyColor = aBodyColor;
    vWorldNormal = normalize(mat3(modelMatrix * instanceMatrix) * vec3(0.0, 0.0, 1.0));
    vLightFactor = clamp(aLightFactor, -1.0, 1.0);
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const fragmentShader = `
  uniform sampler2D uAtlas;
  uniform vec2 uCellOffset;
  uniform vec3 uOutlineColor;
  uniform vec3 uSnoutColor;
  uniform vec3 uLightDirection;
  uniform vec3 uLightColor;
  uniform float uLightIntensity;
  uniform float uAmbientIntensity;
  uniform float uLightMixStrength;
  varying vec2 vUv;
  varying vec3 vWorldNormal;
  varying vec3 vBodyColor;
  varying float vLightFactor;

  void main() {
    vec2 atlasUv = uCellOffset + vUv * 0.5;
    vec4 mask = texture2D(uAtlas, atlasUv);
    if (mask.a < 0.5) discard;
    float colorIndex = floor(mask.r * 255.0 / 32.0 + 0.5);
    float outlineMask = step(0.5, colorIndex) - step(1.5, colorIndex);
    float bodyMask = step(1.5, colorIndex) - step(2.5, colorIndex);
    float bellyMask = step(2.5, colorIndex) - step(3.5, colorIndex);
    float whiteMask = step(3.5, colorIndex) - step(4.5, colorIndex);
    float blackMask = step(4.5, colorIndex) - step(5.5, colorIndex);
    float snoutMask = step(5.5, colorIndex) - step(6.5, colorIndex);
    float bodyAndBelly = bodyMask + bellyMask;
    vec3 bellyColor = mix(vBodyColor, vec3(1.0), 0.68);

    vec3 color = uOutlineColor * outlineMask
      + vBodyColor * bodyMask
      + bellyColor * bellyMask
      + vec3(1.0) * whiteMask
      + uSnoutColor * snoutMask;
    float diffuse = max(dot(normalize(vWorldNormal), normalize(uLightDirection)), 0.0);
    vec3 lighting = max(
      vec3(uAmbientIntensity) + uLightColor * (diffuse * uLightIntensity),
      vec3(0.78)
    );
    color *= mix(vec3(1.0), lighting, bodyAndBelly);
    vec3 targetTone = mix(vec3(0.0), vec3(1.0), step(0.0, vLightFactor));
    float mixAmount = abs(vLightFactor) * clamp(uLightMixStrength, 0.0, 1.0) * bodyAndBelly;
    color = mix(color, targetTone, mixAmount);
    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
  }
`;

export function createPixelFrogSprite(ctx, options = {}) {
  if (!ctx?.scene?.add || !ctx?.scene?.remove) {
    throw new TypeError('createPixelFrogSprite requer ctx.scene.');
  }

  const {
    ryb = [1, 0, 0],
    position = [0, 1.2, 0],
    size = 2.4,
    lightColor = 0xfff0cc,
    lightIntensity = 0.5,
    ambientColor = 0xffffff,
    ambientIntensity = 0.9,
    lightHeight = 4.5,
    lightRadius = 3.5,
    lightOrbitSpeed = 0.3,
    lightMixStrength = 0.65
  } = options;

  const atlas = createAtlas();
  const geometry = new THREE.PlaneGeometry(1, 1);
  const bodyColorAttribute = new THREE.InstancedBufferAttribute(
    new Float32Array(rybToLinearRgb(ryb)),
    3
  );
  const lightFactorAttribute = new THREE.InstancedBufferAttribute(new Float32Array([0]), 1);
  bodyColorAttribute.needsUpdate = true;
  lightFactorAttribute.needsUpdate = true;
  geometry.setAttribute('aBodyColor', bodyColorAttribute);
  geometry.setAttribute('aLightFactor', lightFactorAttribute);
  const uniforms = {
    uAtlas: { value: atlas },
    uCellOffset: { value: new THREE.Vector2(0, 0.5) },
    uOutlineColor: { value: new THREE.Color(0x1c0c48) },
    uSnoutColor: { value: new THREE.Color(0x93432c) },
    uLightDirection: { value: new THREE.Vector3(0, 0.5, 1).normalize() },
    uLightColor: { value: new THREE.Color(lightColor) },
    uLightIntensity: { value: lightIntensity },
    uAmbientIntensity: { value: ambientIntensity },
    uLightMixStrength: { value: THREE.MathUtils.clamp(lightMixStrength, 0, 1) }
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide
  });
  const mesh = new THREE.InstancedMesh(geometry, material, 1);
  mesh.name = 'Red 24px pixel frog';
  mesh.frustumCulled = false;
  mesh.position.fromArray(position);
  mesh.scale.set(size, size, 1);
  mesh.setMatrixAt(0, new THREE.Matrix4());
  mesh.instanceMatrix.needsUpdate = true;

  const group = new THREE.Group();
  const directionalLight = new THREE.DirectionalLight(lightColor, lightIntensity);
  directionalLight.position.set(0, lightHeight, lightRadius);
  const ambientLight = new THREE.AmbientLight(ambientColor, ambientIntensity);
  group.add(mesh, ambientLight, directionalLight.target, directionalLight);
  ctx.scene.add(group);

  let elapsedTime = 0;
  const cameraPosition = new THREE.Vector3();
  const spritePosition = new THREE.Vector3();
  const lightPosition = new THREE.Vector3();
  const lightTarget = new THREE.Vector3();
  const cellOffsets = [
    new THREE.Vector2(0, 0.5),
    new THREE.Vector2(0.5, 0.5),
    new THREE.Vector2(0, 0),
    new THREE.Vector2(0.5, 0)
  ];
  const forward = new THREE.Vector3(0, 0, 1);
  const toCamera = new THREE.Vector3();

  function syncLight() {
    directionalLight.getWorldPosition(lightPosition);
    directionalLight.target.getWorldPosition(lightTarget);
    uniforms.uLightDirection.value.subVectors(lightPosition, lightTarget).normalize();
    uniforms.uLightColor.value.copy(directionalLight.color);
    uniforms.uLightIntensity.value = directionalLight.intensity;
    uniforms.uAmbientIntensity.value = ambientLight.intensity;
  }

  function update(dt, camera) {
    if (Number.isFinite(dt) && dt > 0) {
      elapsedTime += dt;
      const angle = elapsedTime * lightOrbitSpeed;
      directionalLight.position.set(
        Math.sin(angle) * lightRadius,
        lightHeight,
        Math.cos(angle) * lightRadius
      );
    }
    if (camera) {
      camera.getWorldPosition(cameraPosition);
      mesh.getWorldPosition(spritePosition);
      toCamera.set(
        cameraPosition.x - spritePosition.x,
        0,
        cameraPosition.z - spritePosition.z
      ).normalize();
      const facing = forward.dot(toCamera);
      const crossY = forward.z * toCamera.x - forward.x * toCamera.z;
      const frame = facing > 0.707
        ? 0
        : facing < -0.707
          ? 3
          : crossY >= 0 ? 1 : 2;
      uniforms.uCellOffset.value.copy(cellOffsets[frame]);
      mesh.quaternion.copy(camera.quaternion);
    }
    syncLight();
  }

  function setLightFactor(value) {
    lightFactorAttribute.array[0] = THREE.MathUtils.clamp(value, -1, 1);
    lightFactorAttribute.needsUpdate = true;
  }

  function setGenome(nextRyb) {
    bodyColorAttribute.array.set(rybToLinearRgb(nextRyb));
    bodyColorAttribute.needsUpdate = true;
  }

  function setLightMixStrength(value) {
    uniforms.uLightMixStrength.value = THREE.MathUtils.clamp(value, 0, 1);
  }

  function dispose() {
    ctx.scene.remove(group);
    geometry.dispose();
    material.dispose();
    atlas.dispose();
  }

  syncLight();
  return {
    mesh,
    update,
    dispose,
    setLightFactor,
    setExposure: setLightFactor,
    setGenome,
    setLightMixStrength
  };
}