import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const canvas = document.querySelector('#scene');
const loaderBox = document.querySelector('#loader');
const progressBar = document.querySelector('#progress');
const errorBox = document.querySelector('#error');
const errorMessage = document.querySelector('#error-message');
const soundWave = document.querySelector('#sound-wave');
const audioIcon = document.querySelector('#audio-icon');
const photoInput = document.querySelector('#photo-file');
const videoInput = document.querySelector('#video-file');
const dialog = document.querySelector('#screen-dialog');
const toastBox = document.querySelector('#toast');
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const clickable = [];
const screenMeshes = { left: [], right: [] };
let camera;
let controls;
let renderer;
let scene;
let model;
let frame = 0;
let draggingFrom = null;
let pendingTarget = 'left';
let loadedTextures = [];
let videoTexture = null;
let videoObjectUrl = '';
let toastTimer = 0;
let mediaDbPromise;
let ambienceContext;
let ambienceNodes = [];
let tvKind = '';
let tvAudioUrl = '';
let tvVideoUrl = '';
let tvAudioTexture = null;
let tvAudioCanvas = null;
let tvAudioContextSource = null;
let tvAnalyser = null;
let tvFrequencyData = null;

async function toggleAmbience() {
  if (ambienceNodes.length) {
    ambienceNodes.forEach((node) => { try { node.stop?.(); } catch {} node.disconnect?.(); });
    ambienceNodes = [];
    audioIcon.textContent = '▶';
    document.querySelector('#audio-toggle').setAttribute('aria-label', 'Lancer l’ambiance douce');
    soundWave.classList.remove('playing');
    return;
  }
  try {
    const AudioContextType = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextType) throw new Error('audio unavailable');
    ambienceContext ||= new AudioContextType();
    await ambienceContext.resume();
    const master = ambienceContext.createGain();
    master.gain.value = 0.18;
    master.connect(ambienceContext.destination);
    const low = ambienceContext.createOscillator();
    const lowGain = ambienceContext.createGain();
    low.type = 'sine'; low.frequency.value = 110; lowGain.gain.value = 0.12;
    low.connect(lowGain).connect(master); low.start();
    const high = ambienceContext.createOscillator();
    const highGain = ambienceContext.createGain();
    high.type = 'sine'; high.frequency.value = 164.81; highGain.gain.value = 0.055;
    high.connect(highGain).connect(master); high.start();
    const buffer = ambienceContext.createBuffer(1, ambienceContext.sampleRate * 3, ambienceContext.sampleRate);
    const channel = buffer.getChannelData(0);
    let brown = 0;
    for (let i = 0; i < channel.length; i++) { brown = (brown + 0.018 * (Math.random() * 2 - 1)) / 1.018; channel[i] = brown * 3.2; }
    const noise = ambienceContext.createBufferSource();
    const filter = ambienceContext.createBiquadFilter();
    const noiseGain = ambienceContext.createGain();
    noise.buffer = buffer; noise.loop = true; filter.type = 'lowpass'; filter.frequency.value = 420; noiseGain.gain.value = 0.24;
    noise.connect(filter).connect(noiseGain).connect(master); noise.start();
    ambienceNodes = [low, lowGain, high, highGain, noise, filter, noiseGain, master];
    audioIcon.textContent = 'Ⅱ';
    document.querySelector('#audio-toggle').setAttribute('aria-label', 'Mettre l’ambiance en pause');
    soundWave.classList.add('playing');
  } catch {
    toast('L’ambiance sonore n’est pas disponible sur cet appareil.');
  }
}

const screenNames = {
  left: 'gaming-room_monitor_screen_landschaft_glow',
  right: 'gaming-room_monitor_screen_planet_glow'
};
const tvScreenName = 'rm10_fernseher_television_screen_glass_x';
let tvScreenMeshes = [];

function toast(message) {
  toastBox.textContent = message;
  toastBox.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastBox.classList.remove('show'), 2400);
}

function mediaDb() {
  if (!('indexedDB' in window)) return Promise.reject(new Error('Stockage indisponible'));
  if (!mediaDbPromise) mediaDbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open('nyota-cozy-room-media', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('files');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return mediaDbPromise;
}

async function saveMedia(key, file) {
  const db = await mediaDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('files', 'readwrite');
    tx.objectStore('files').put({ blob: file, name: file.name || '', type: file.type || '' }, key);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}

async function readMedia(key) {
  const db = await mediaDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction('files', 'readonly').objectStore('files').get(key);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error);
  });
}

function fitTexture(texture, sourceWidth, sourceHeight, aspect) {
  const imageAspect = sourceWidth / Math.max(1, sourceHeight);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  if (imageAspect > aspect) {
    const width = aspect / imageAspect;
    texture.repeat.set(width, 1);
    texture.offset.set((1 - width) / 2, 0);
  } else {
    const height = imageAspect / aspect;
    texture.repeat.set(1, height);
    texture.offset.set(0, (1 - height) / 2);
  }
  texture.needsUpdate = true;
}

function screenAspect(mesh) {
  mesh.geometry.computeBoundingBox();
  const box = mesh.geometry.boundingBox;
  if (!box) return 16 / 9;
  const size = box.getSize(new THREE.Vector3());
  const sides = [size.x, size.y, size.z].sort((a, b) => b - a);
  return sides[1] > 0.00001 ? sides[0] / sides[1] : 16 / 9;
}

function applyTexture(meshes, texture, width, height) {
  if (!meshes.length) return;
  const aspect = screenAspect(meshes[0]);
  fitTexture(texture, width, height, aspect);
  texture.colorSpace = THREE.SRGBColorSpace;
  meshes.forEach((mesh) => {
    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    list.forEach((material) => {
      material.map = texture;
      material.color.set(0xffffff);
      material.emissive.set(0xffffff);
      material.emissiveMap = texture;
      material.emissiveIntensity = 0.17;
      material.needsUpdate = true;
    });
  });
  loadedTextures.push(texture);
}

function setPhoto(file, target) {
  if (!file || !file.type.startsWith('image/')) return;
  const url = URL.createObjectURL(file);
  const image = new Image();
  image.onload = () => {
    const texture = new THREE.Texture(image);
    texture.needsUpdate = true;
    texture.flipY = true;
    const targets = target === 'both' ? [...screenMeshes.left, ...screenMeshes.right] : screenMeshes[target];
    applyTexture(targets, texture, image.naturalWidth, image.naturalHeight);
    toast(target === 'both' ? 'Photo placée sur les deux écrans' : 'Photo placée sur l’écran');
    URL.revokeObjectURL(url);
  };
  image.onerror = () => { URL.revokeObjectURL(url); toast('Cette image n’a pas pu être ouverte.'); };
  image.src = url;
}

function setVideo(file) {
  if (!file) return;
  if (file.type.startsWith('audio/') || /\.(mp3|m4a|aac|wav|ogg|flac)$/i.test(file.name)) return setAudio(file);
  if (!file.type.startsWith('video/') && !/\.(mp4|m4v|mov|webm|3gp|mkv|avi|mpg|mpeg|ogv|ts)$/i.test(file.name)) {
    toast('Choisis un fichier audio ou vidéo.');
    return;
  }
  const video = document.querySelector('#tv-video');
  const audio = document.querySelector('#tv-audio');
  audio.pause(); audio.removeAttribute('src');
  if (tvAudioUrl) URL.revokeObjectURL(tvAudioUrl);
  if (tvVideoUrl) URL.revokeObjectURL(tvVideoUrl);
  tvVideoUrl = URL.createObjectURL(file);
  videoObjectUrl = tvVideoUrl;
  video.src = tvVideoUrl;
  video.loop = true;
  video.muted = true;
  video.playsInline = true;
  video.onloadedmetadata = async () => {
    videoTexture?.dispose();
    videoTexture = new THREE.VideoTexture(video);
    videoTexture.minFilter = THREE.LinearFilter;
    videoTexture.magFilter = THREE.LinearFilter;
    videoTexture.generateMipmaps = false;
    applyTexture(tvScreenMeshes, videoTexture, video.videoWidth, video.videoHeight);
    document.querySelector('#tv-controls').hidden = false;
    document.querySelector('#tv-label').textContent = file.name || 'Ta vidéo';
    tvKind = 'video';
    try { await video.play(); document.querySelector('#tv-play').textContent = 'Ⅱ'; toast('Vidéo affichée sur le téléviseur'); }
    catch { toast('Appuie sur lecture pour démarrer la vidéo.'); }
  };
  video.onerror = () => toast('Format ou codec non pris en charge par ce téléphone. Essaie MP4 H.264.');
  video.load();
}

async function setAudio(file) {
  const audio = document.querySelector('#tv-audio');
  const video = document.querySelector('#tv-video');
  video.pause(); video.removeAttribute('src');
  if (tvVideoUrl) URL.revokeObjectURL(tvVideoUrl);
  if (tvAudioUrl) URL.revokeObjectURL(tvAudioUrl);
  tvAudioUrl = URL.createObjectURL(file);
  audio.src = tvAudioUrl;
  audio.oncanplay = async () => {
    try {
      ambienceContext ||= new (window.AudioContext || window.webkitAudioContext)();
      await ambienceContext.resume();
      if (!tvAudioContextSource) {
        tvAudioContextSource = ambienceContext.createMediaElementSource(audio);
        tvAnalyser = ambienceContext.createAnalyser();
        tvAnalyser.fftSize = 128;
        tvFrequencyData = new Uint8Array(tvAnalyser.frequencyBinCount);
        tvAudioContextSource.connect(tvAnalyser).connect(ambienceContext.destination);
      }
    } catch { /* Native element playback can still work without the visual analyser. */ }
    if (!tvAudioCanvas) {
      tvAudioCanvas = document.createElement('canvas');
      tvAudioCanvas.width = 640; tvAudioCanvas.height = 360;
      tvAudioTexture = new THREE.CanvasTexture(tvAudioCanvas);
    }
    tvKind = 'audio';
    document.querySelector('#tv-controls').hidden = false;
    document.querySelector('#tv-label').textContent = file.name || 'Ta musique';
    applyTexture(tvScreenMeshes, tvAudioTexture, 640, 360);
    try { await audio.play(); document.querySelector('#tv-play').textContent = 'Ⅱ'; toast('Audio lancé sur ton coin cozy'); }
    catch { toast('Appuie sur lecture pour lancer le fichier.'); }
  };
  audio.onerror = () => toast('Fichier audio non pris en charge par ce téléphone.');
  audio.load();
}

function drawAudioScreen() {
  if (tvKind !== 'audio' || !tvAudioCanvas || !tvAudioTexture) return;
  const context = tvAudioCanvas.getContext('2d');
  context.fillStyle = '#101a16'; context.fillRect(0, 0, 640, 360);
  const glow = context.createRadialGradient(320, 210, 10, 320, 210, 280);
  glow.addColorStop(0, '#405b49'); glow.addColorStop(1, '#101a16');
  context.fillStyle = glow; context.fillRect(0, 0, 640, 360);
  tvAnalyser?.getByteFrequencyData(tvFrequencyData);
  const count = 36;
  for (let i = 0; i < count; i++) {
    const sample = tvFrequencyData ? tvFrequencyData[Math.floor(i / count * tvFrequencyData.length)] / 255 : 0;
    const wave = Math.sin(performance.now() / 460 + i * 0.38) * 0.5 + 0.5;
    const height = 20 + sample * 190 + wave * 36;
    const x = 45 + i * 15;
    context.fillStyle = `rgba(223,194,139,${0.48 + sample * 0.5})`;
    context.beginPath(); context.roundRect(x, 270 - height, 6, height, 4); context.fill();
  }
  tvAudioTexture.needsUpdate = true;
}

function onCanvasTap(clientX, clientY) {
  const bounds = canvas.getBoundingClientRect();
  pointer.x = ((clientX - bounds.left) / bounds.width) * 2 - 1;
  pointer.y = -((clientY - bounds.top) / bounds.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const hit = raycaster.intersectObjects(clickable, false)[0]?.object;
  if (!hit) return;
  if (hit.name === screenNames.left) { pendingTarget = 'left'; photoInput.click(); }
  else if (hit.name === screenNames.right) { pendingTarget = 'right'; photoInput.click(); }
  else if (hit.name.toLowerCase().includes('television') || hit.name.toLowerCase().includes('fernseher') || hit.name.toLowerCase().includes('_tv_')) videoInput.click();
  else if (hit.name.includes('pc_tower')) dialog.showModal();
}

function addScene() {
  errorBox.hidden = true;
  loaderBox.classList.remove('done');
  if (renderer) {
    cancelAnimationFrame(frame);
    controls?.dispose();
    renderer.dispose();
    renderer.forceContextLoss?.();
    renderer = null;
    scene = null;
    model = null;
    clickable.length = 0;
    tvScreenMeshes = [];
    screenMeshes.left = [];
    screenMeshes.right = [];
    loadedTextures.forEach((texture) => texture.dispose());
    loadedTextures = [];
  }
  try {
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x1b2923, 0.12);
    camera = new THREE.PerspectiveCamera(36, window.innerWidth / window.innerHeight, 0.01, 200);
    scene.add(new THREE.HemisphereLight(0xc7dcda, 0x382a25, 1.45));
    const warm = new THREE.DirectionalLight(0xffd29b, 2.1); warm.position.set(-4, 6, 5); scene.add(warm);
    const cool = new THREE.DirectionalLight(0x94b9cc, 1.0); cool.position.set(4, 2, -4); scene.add(cool);
    const fire = new THREE.PointLight(0xffac62, 1.6, 12); fire.position.set(0, 1.4, 2.5); scene.add(fire);
    new GLTFLoader().load('./assets/gaming-room.glb', (gltf) => {
      model = gltf.scene;
      scene.add(model);
      const bounds = new THREE.Box3().setFromObject(model);
      const size = bounds.getSize(new THREE.Vector3());
      const center = bounds.getCenter(new THREE.Vector3());
      const largest = Math.max(size.x, size.y, size.z, 0.01);
      model.scale.setScalar(2.45 / largest);
      model.position.sub(center.multiplyScalar(model.scale.x));
      const radius = Math.max(size.x, size.y, size.z) * model.scale.x * 0.5;
      const verticalFit = radius / Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
      const horizontalFov = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)) * camera.aspect);
      const horizontalFit = radius / Math.max(0.01, Math.tan(horizontalFov * 0.5));
      const distance = Math.max(2.15, verticalFit, horizontalFit) * 1.06;
      camera.position.set(0, radius * 0.12, distance);
      camera.lookAt(0, 0, 0);
      model.traverse((object) => {
        if (!object.isMesh) return;
        if (object.name === screenNames.left) screenMeshes.left.push(object);
        if (object.name === screenNames.right) screenMeshes.right.push(object);
        const lowerName = object.name.toLowerCase();
        if (lowerName.includes('television_screen') || lowerName.includes('fernseher_television_screen')) tvScreenMeshes.push(object);
        if (lowerName.includes('television') || lowerName.includes('fernseher') || lowerName.includes('_tv_') || lowerName.includes('pc_tower')) clickable.push(object);
        if (object.name === screenNames.left || object.name === screenNames.right) clickable.push(object);
      });
      controls = new OrbitControls(camera, canvas);
      controls.enableDamping = true;
      controls.dampingFactor = 0.065;
      controls.enablePan = false;
      controls.enableZoom = true;
      controls.minDistance = distance * 0.55;
      controls.maxDistance = distance * 1.8;
      controls.zoomSpeed = 0.75;
      controls.rotateSpeed = 0.52;
      controls.autoRotate = true;
      controls.autoRotateSpeed = 0.22;
      controls.target.set(0, 0, 0);
      controls.update();
      loaderBox.classList.add('done');
      document.querySelector('#hint').style.opacity = '1';
      setTimeout(() => { document.querySelector('#hint').style.opacity = '.65'; }, 5000);
      animate();
      void restoreMedia();
    }, (event) => {
      if (event.total) progressBar.style.width = Math.min(100, Math.round(event.loaded / event.total * 100)) + '%';
    }, (error) => {
      console.error(error);
      errorMessage.textContent = 'Le fichier 3D est inaccessible. Vérifie la connexion et réessaie.';
      loaderBox.classList.add('done');
      errorBox.hidden = false;
    });
  } catch (error) {
    console.error(error);
    loaderBox.classList.add('done');
    errorMessage.textContent = 'Cet appareil ne peut pas démarrer le rendu WebGL.';
    errorBox.hidden = false;
  }
}

function animate() {
  frame = requestAnimationFrame(animate);
  controls?.update();
  drawAudioScreen();
  renderer?.render(scene, camera);
}

async function restoreMedia() {
  for (const side of ['left', 'right']) {
    try {
      const saved = await readMedia('photo-' + side);
      if (saved?.blob) setPhoto(new File([saved.blob], saved.name || 'photo', { type: saved.type || 'image/jpeg' }), side);
    } catch { /* Private browser storage can be unavailable; current session interactions still work. */ }
  }
  try {
    const savedVideo = await readMedia('room-video');
    if (savedVideo?.blob) setVideo(new File([savedVideo.blob], savedVideo.name || 'video.mp4', { type: savedVideo.type || 'video/mp4' }));
  } catch { /* Ignore unavailable or full device storage. */ }
}

function resize() {
  if (!renderer || !camera) return;
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight, false);
}

canvas.addEventListener('pointerdown', (event) => { draggingFrom = { x: event.clientX, y: event.clientY }; document.querySelector('#room').classList.add('dragging'); });
canvas.addEventListener('pointerup', (event) => {
  document.querySelector('#room').classList.remove('dragging');
  if (!draggingFrom) return;
  const distance = Math.hypot(event.clientX - draggingFrom.x, event.clientY - draggingFrom.y);
  if (distance < 9) onCanvasTap(event.clientX, event.clientY);
  draggingFrom = null;
});
canvas.addEventListener('pointercancel', () => { draggingFrom = null; });
window.addEventListener('resize', resize);
photoInput.addEventListener('change', async () => {
  const file = photoInput.files?.[0];
  if (file) {
    const targets = pendingTarget === 'both' ? ['left', 'right'] : [pendingTarget];
    await Promise.all(targets.map((side) => saveMedia('photo-' + side, file).catch(() => undefined)));
    setPhoto(file, pendingTarget);
  }
  photoInput.value = '';
});
videoInput.addEventListener('change', async () => { const file = videoInput.files?.[0]; if (file) { await saveMedia('room-video', file).catch(() => toast('Vidéo disponible pour cette session uniquement.')); setVideo(file); } videoInput.value = ''; });
document.querySelector('#media-camera').addEventListener('change', (event) => { setPhoto(event.target.files?.[0], pendingTarget); event.target.value = ''; });
dialog.querySelectorAll('[data-target]').forEach((button) => button.addEventListener('click', () => { pendingTarget = button.dataset.target; dialog.close(); photoInput.click(); }));
document.querySelector('#sheet-cancel').addEventListener('click', () => dialog.close());
document.querySelector('#audio-toggle').addEventListener('click', toggleAmbience);
document.querySelector('#tv-play').addEventListener('click', async () => {
  const media = tvKind === 'audio' ? document.querySelector('#tv-audio') : document.querySelector('#tv-video');
  if (media.paused) { try { await media.play(); document.querySelector('#tv-play').textContent = 'Ⅱ'; } catch { toast('Appuie encore pour lancer le fichier.'); } }
  else { media.pause(); document.querySelector('#tv-play').textContent = '▶'; }
});
document.querySelector('#tv-sound').addEventListener('click', () => { const media = tvKind === 'audio' ? document.querySelector('#tv-audio') : document.querySelector('#tv-video'); media.muted = !media.muted; document.querySelector('#tv-sound').textContent = media.muted ? 'Son' : 'Muet'; });
document.querySelector('#tv-close').addEventListener('click', () => { const video = document.querySelector('#tv-video'); const audio = document.querySelector('#tv-audio'); video.pause(); audio.pause(); video.removeAttribute('src'); audio.removeAttribute('src'); video.load(); audio.load(); if (tvVideoUrl) URL.revokeObjectURL(tvVideoUrl); if (tvAudioUrl) URL.revokeObjectURL(tvAudioUrl); tvVideoUrl = ''; tvAudioUrl = ''; tvKind = ''; document.querySelector('#tv-controls').hidden = true; if (videoTexture) { videoTexture.dispose(); videoTexture = null; } if (tvAudioTexture) { tvAudioTexture.dispose(); tvAudioTexture = null; } toast('Lecture refermée'); });
document.querySelector('#retry').addEventListener('click', addScene);
document.querySelector('#back').addEventListener('click', () => {
  if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage('nyota-cozy-close');
  else if (history.length > 1) history.back();
  else toast('Tu peux revenir à NYOT.AI avec le bouton retour du téléphone.');
});
window.addEventListener('pagehide', () => { cancelAnimationFrame(frame); controls?.dispose(); renderer?.dispose(); ambienceContext?.close(); });
addScene();
