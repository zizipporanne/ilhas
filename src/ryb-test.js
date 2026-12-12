import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createPixelFrogSprite } from './effects/pixelFrogSprite.js';

const canvas = document.querySelector('#scene');
const status = document.querySelector('#status');
const mixInput = document.querySelector('#mix');
const mixValue = document.querySelector('#mix-value');
const exposureInput = document.querySelector('#exposure');
const exposureValue = document.querySelector('#exposure-value');

let renderer;
let layer;
let currentExposure = 0;

try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xa6a6a6);
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
  camera.position.set(0, 1.8, 5.2);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 1.2, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.minDistance = 3;
  controls.maxDistance = 12;

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(18, 18),
    new THREE.MeshStandardMaterial({ color: 0x999999, roughness: 0.95 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.02;
  floor.receiveShadow = true;
  scene.add(floor);

  layer = createPixelFrogSprite({ scene }, {
    lightHeight: 4.5,
    lightRadius: 3.5,
    lightOrbitSpeed: 0.2,
    size: 2.8,
    ambientIntensity: 0.9
  });

  function resize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
  }

  status.textContent = 'SAPO VERMELHO · PIXEL ART 24×24 · 4 DIREÇÕES';

  mixInput.addEventListener('input', () => {
    const strength = Number(mixInput.value) / 100;
    layer.setLightMixStrength(strength);
    mixValue.value = strength.toFixed(2);
    mixValue.textContent = strength.toFixed(2);
  });

  exposureInput.addEventListener('input', () => {
    currentExposure = Number(exposureInput.value) / 100;
    layer.setExposure(currentExposure);
    exposureValue.value = `${currentExposure >= 0 ? '+' : ''}${currentExposure.toFixed(2)}`;
    exposureValue.textContent = exposureValue.value;
  });

  resize();
  window.addEventListener('resize', resize);
  let previousTime = 0;
  renderer.setAnimationLoop((time) => {
    const deltaTime = previousTime ? Math.min((time - previousTime) / 1000, 0.05) : 0;
    previousTime = time;
    layer.update(deltaTime, camera);
    controls.update();
    renderer.render(scene, camera);
  });

  status.textContent = 'SAPO VERMELHO · PIXEL ART 24×24 · 4 DIREÇÕES';

  window.addEventListener('beforeunload', () => {
    renderer.setAnimationLoop(null);
    controls.dispose();
    layer.dispose();
    floor.geometry.dispose();
    floor.material.dispose();
    renderer.dispose();
  }, { once: true });
} catch (error) {
  status.classList.add('error');
  status.textContent = `Falha ao iniciar WebGL: ${error.message}`;
  console.error('Falha ao iniciar teste RYB:', error);
}