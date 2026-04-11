import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const VIEWPORT = {
    width: 793,
    height: 628
};

const container = document.getElementById('stage');
const dimensionLayer = document.getElementById('labels');
const statusLayer = document.getElementById('status');

if (!container || !dimensionLayer || !statusLayer) {
    throw new Error('Missing illustration container/layers in index.html');
}

container.dataset.state = 'loading';
statusLayer.style.display = 'flex';
statusLayer.textContent = 'Loading Model';

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);

const camera = new THREE.PerspectiveCamera(35, VIEWPORT.width / VIEWPORT.height, 0.1, 100);
camera.position.set(5.25, 3.65, 4.95);

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(VIEWPORT.width, VIEWPORT.height);
container.prepend(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.target.set(0.9, 0.4, -0.75);
controls.enablePan = false;
controls.enableRotate = true;
controls.enableZoom = true;
controls.minDistance = 3.5;
controls.maxDistance = 16;
controls.minPolarAngle = 0.35;
controls.maxPolarAngle = 1.45;

const illustrationGroup = new THREE.Group();
scene.add(illustrationGroup);

const axesHelper = new THREE.AxesHelper(6.5);
scene.add(axesHelper);

scene.add(new THREE.HemisphereLight(0xffffff, 0x221707, 1.35));

const fillLight = new THREE.DirectionalLight(0xfff7df, 1.4);
fillLight.position.set(4.2, 6.5, 3.2);
scene.add(fillLight);

const rimLight = new THREE.DirectionalLight(0xc9b385, 0.7);
rimLight.position.set(-5.5, 2.5, -4.5);
scene.add(rimLight);

scene.add(new THREE.AmbientLight(0x705c3a, 0.25));

const labelEntries = [];
const dimensionGroup = new THREE.Group();
scene.add(dimensionGroup);

const worldExtents = {
    leftBase: {
        minX: 0.0, maxX: 2.4,
        minY: 0.0,   maxY: 0.2,
        minZ: -0.75, maxZ: -0.25
    },
    rightBase: {
        minX: 0.0,  maxX: 3.0,
        minY: 0.0,  maxY: 0.2,
        minZ: -0.25, maxZ: 0.25
    },
    topBeam: {
        minX: 0.02, maxX: 2.02,
        minY: 0.2,   maxY: 0.4,
        minZ: -0.45,  maxZ: -0.05
    }
};

const modelUrl = (path) => new URL(`../../model/wood/${path}`, import.meta.url).href;

const textureAliases = new Map([
    ['colormap.png',   modelUrl('wood.fbm/Colormap.png')],
    ['color_a02.jpg',  modelUrl('wood.fbm/Color_A02.jpg')],
    ['normalmap.png',  modelUrl('wood.fbm/NormalMap.png')],
    ['normal_map.png', modelUrl('wood.fbm/normal_map.png')]
]);

const loaderManager = new THREE.LoadingManager();
loaderManager.setURLModifier((url) => {
    const fileName = decodeURIComponent(url).split(/[\\/]/).pop()?.toLowerCase();
    return textureAliases.get(fileName) ?? url;
});

const textureLoader = new THREE.TextureLoader(loaderManager);
const colorMap = textureLoader.load(textureAliases.get('color_a02.jpg'));
colorMap.colorSpace = THREE.SRGBColorSpace;
const normalMap = textureLoader.load(textureAliases.get('normalmap.png'));

const modelLoader = new FBXLoader(loaderManager);
modelLoader.setResourcePath(modelUrl('wood.fbm/'));
modelLoader.load(modelUrl('wood.fbx'), handleModelReady, undefined, handleModelError);

controls.update();
animate();

function handleModelReady(modelRoot) {
    const preparedModel = prepareModel(modelRoot);

    // Bottom beams are parallel and connected side-by-side (wider base), not L-shaped.
    createBeam({ name: 'leftBase',  preparedModel, length: 2.4, width: 0.5, height: 0.2, position: new THREE.Vector3(1.2, 0.0, -0.5), rotationY: 0 });
    createBeam({ name: 'rightBase', preparedModel, length: 3.0, width: 0.5, height: 0.2, position: new THREE.Vector3(1.5, 0.0,  0.0), rotationY: 0 });
    createBeam({ name: 'topBeam',   preparedModel, length: 2.0, width: 0.4, height: 0.2, position: new THREE.Vector3(1.02, 0.2, -0.25), rotationY: 0 });

    buildDimensions();
    container.dataset.state = 'ready';
    statusLayer.style.display = 'none';
    statusLayer.textContent = '';
}

function handleModelError(error) {
    console.error(error);
    container.dataset.state = 'error';
    statusLayer.style.display = 'flex';
    statusLayer.textContent = 'Failed to load the FBX wood model.';
}

function prepareModel(modelRoot) {
    const source = modelRoot.clone(true);
    source.updateMatrixWorld(true);

    // Tune materials on all meshes
    source.traverse((child) => {
        if (!child.isMesh) return;
        child.castShadow = false;
        child.receiveShadow = false;
        const isArray = Array.isArray(child.material);
        const mats = isArray ? child.material : [child.material];
        const tuned = cloneMaterials(mats).map(tuneMaterial);
        child.material = isArray ? tuned : tuned[0];
    });

    let bounds = new THREE.Box3().setFromObject(source);
    let size = bounds.getSize(new THREE.Vector3());

    const orientMatrix = buildOrientationMatrix(size);

    const flatGroup = new THREE.Group();
    source.traverse((child) => {
        if (!child.isMesh || !child.geometry) return;
        const geo = child.geometry.clone();
        const transform = new THREE.Matrix4().copy(orientMatrix).multiply(child.matrixWorld);
        geo.applyMatrix4(transform);
        flatGroup.add(new THREE.Mesh(geo, child.material));
    });

    flatGroup.updateMatrixWorld(true);
    bounds = new THREE.Box3().setFromObject(flatGroup);
    const center = new THREE.Vector3();
    bounds.getCenter(center);
    const minY = bounds.min.y;

    flatGroup.traverse((child) => {
        if (!child.isMesh || !child.geometry) return;
        child.geometry.translate(-center.x, -minY, -center.z);
    });

    flatGroup.updateMatrixWorld(true);
    bounds = new THREE.Box3().setFromObject(flatGroup);
    size = bounds.getSize(new THREE.Vector3());

    return { model: flatGroup, size };
}

function buildOrientationMatrix(naturalSize) {
    const axes = [
        { i: 0, v: naturalSize.x },
        { i: 1, v: naturalSize.y },
        { i: 2, v: naturalSize.z }
    ].sort((a, b) => b.v - a.v);

    const colX = axes[0].i;
    const colY = axes[2].i;
    const colZ = axes[1].i;

    const n = (col, row) => (col === row ? 1 : 0);
    let sz = 1;

    const makeMatrix = () => new THREE.Matrix4().set(
        n(colX, 0), n(colY, 0), sz * n(colZ, 0), 0,
        n(colX, 1), n(colY, 1), sz * n(colZ, 1), 0,
        n(colX, 2), n(colY, 2), sz * n(colZ, 2), 0,
        0, 0, 0, 1
    );

    let m = makeMatrix();
    if (m.determinant() < 0) {
        sz = -1;
        m = makeMatrix();
    }
    return m;
}

function createBeam({ name, preparedModel, length, width, height, position, rotationY }) {
    const beam = new THREE.Group();
    const instance = preparedModel.model.clone(true);

    instance.traverse((child) => {
        if (!child.isMesh) return;
        child.castShadow = false;
        child.receiveShadow = false;
        const isArray = Array.isArray(child.material);
        const mats = isArray ? child.material : [child.material];
        const cloned = cloneMaterials(mats);
        child.material = isArray ? cloned : cloned[0];
    });

    instance.scale.set(
        length / preparedModel.size.x,
        height / preparedModel.size.y,
        width  / preparedModel.size.z
    );

    beam.name = name;
    beam.position.copy(position);
    beam.rotation.y = rotationY;
    beam.add(instance);
    illustrationGroup.add(beam);
}

function tuneMaterial(material) {
    if ('map' in material) material.map = colorMap;
    if ('map' in material && material.map) {
        material.map.anisotropy = renderer.capabilities.getMaxAnisotropy();
    }
    if ('normalMap' in material) {
        material.normalMap = normalMap;
        material.normalScale = new THREE.Vector2(1.2, 1.2);
    }
    if ('roughness' in material) material.roughness  = 0.88;
    if ('metalness' in material) material.metalness  = 0.03;
    if ('shininess' in material) material.shininess  = 22;
    material.needsUpdate = true;
    return material;
}

function cloneMaterials(materials) {
    return materials.map((m) => m.clone());
}

function buildDimensions() {
    const e = worldExtents;

    addDimension({
        text: '2.4m',
        anchorStart: pt(e.leftBase.minX, e.leftBase.maxY, e.leftBase.maxZ),
        anchorEnd:   pt(e.leftBase.minX, e.leftBase.maxY, e.leftBase.minZ),
        start: pt(e.leftBase.minX - 0.07, e.leftBase.maxY + 0.01, e.leftBase.maxZ),
        end:   pt(e.leftBase.minX - 0.07, e.leftBase.maxY + 0.01, e.leftBase.minZ),
        labelOffset: new THREE.Vector3(-0.04, 0.02, 0)
    });

    addDimension({
        text: '2m',
        anchorStart: pt(e.topBeam.maxX, e.topBeam.maxY, e.topBeam.maxZ),
        anchorEnd:   pt(e.topBeam.maxX, e.topBeam.maxY, e.topBeam.minZ),
        start: pt(e.topBeam.maxX + 0.05,  e.topBeam.maxY + 0.015, e.topBeam.maxZ),
        end:   pt(e.topBeam.maxX + 0.05,  e.topBeam.maxY + 0.015, e.topBeam.minZ),
        labelOffset: new THREE.Vector3(0.03, 0.025, 0)
    });

    addDimension({
        text: '3m',
        anchorStart: pt(e.rightBase.minX, e.rightBase.maxY, e.rightBase.maxZ),
        anchorEnd:   pt(e.rightBase.maxX, e.rightBase.maxY, e.rightBase.maxZ),
        start: pt(e.rightBase.minX, e.rightBase.maxY + 0.015, e.rightBase.maxZ + 0.08),
        end:   pt(e.rightBase.maxX, e.rightBase.maxY + 0.015, e.rightBase.maxZ + 0.08),
        labelOffset: new THREE.Vector3(0, 0.03, 0.04)
    });

    addDimension({
        text: '0.5m',
        anchorStart: pt(e.leftBase.minX, e.leftBase.minY, e.leftBase.maxZ),
        anchorEnd:   pt(e.leftBase.maxX, e.leftBase.minY, e.leftBase.maxZ),
        start: pt(e.leftBase.minX, e.leftBase.minY - 0.02, e.leftBase.maxZ + 0.06),
        end:   pt(e.leftBase.maxX, e.leftBase.minY - 0.02, e.leftBase.maxZ + 0.06),
        labelOffset: new THREE.Vector3(0, 0.01, 0.02)
    });

    addDimension({
        text: '0.5m',
        anchorStart: pt(e.rightBase.maxX, e.rightBase.minY, e.rightBase.minZ),
        anchorEnd:   pt(e.rightBase.maxX, e.rightBase.minY, e.rightBase.maxZ),
        start: pt(e.rightBase.maxX + 0.04, e.rightBase.minY - 0.02, e.rightBase.minZ),
        end:   pt(e.rightBase.maxX + 0.04, e.rightBase.minY - 0.02, e.rightBase.maxZ),
        labelOffset: new THREE.Vector3(0.02, 0.01, 0)
    });

    addDimension({
        text: '0.4m',
        anchorStart: pt(e.topBeam.minX, e.topBeam.minY, e.topBeam.maxZ),
        anchorEnd:   pt(e.topBeam.maxX, e.topBeam.minY, e.topBeam.maxZ),
        start: pt(e.topBeam.minX, e.topBeam.minY - 0.01, e.topBeam.maxZ + 0.035),
        end:   pt(e.topBeam.maxX, e.topBeam.minY - 0.01, e.topBeam.maxZ + 0.035),
        labelOffset: new THREE.Vector3(0, 0.025, 0.015)
    });

    addDimension({
        text: '0.2m',
        anchorStart: pt(e.leftBase.minX, e.leftBase.minY, e.leftBase.maxZ),
        anchorEnd:   pt(e.leftBase.minX, e.leftBase.maxY, e.leftBase.maxZ),
        start: pt(e.leftBase.minX - 0.05, e.leftBase.minY, e.leftBase.maxZ + 0.02),
        end:   pt(e.leftBase.minX - 0.05, e.leftBase.maxY, e.leftBase.maxZ + 0.02),
        labelOffset: new THREE.Vector3(-0.01, 0, 0.01)
    });

    addDimension({
        text: '0.2m',
        anchorStart: pt(e.topBeam.maxX, e.topBeam.minY, e.topBeam.maxZ),
        anchorEnd:   pt(e.topBeam.maxX, e.topBeam.maxY, e.topBeam.maxZ),
        start: pt(e.topBeam.maxX + 0.045, e.topBeam.minY, e.topBeam.maxZ + 0.02),
        end:   pt(e.topBeam.maxX + 0.045, e.topBeam.maxY, e.topBeam.maxZ + 0.02),
        labelOffset: new THREE.Vector3(0.012, 0, 0.01)
    });

    addDimension({
        text: '0.2m',
        anchorStart: pt(e.rightBase.maxX, e.rightBase.minY, e.rightBase.maxZ),
        anchorEnd:   pt(e.rightBase.maxX, e.rightBase.maxY, e.rightBase.maxZ),
        start: pt(e.rightBase.maxX + 0.06, e.rightBase.minY, e.rightBase.maxZ + 0.015),
        end:   pt(e.rightBase.maxX + 0.06, e.rightBase.maxY, e.rightBase.maxZ + 0.015),
        labelOffset: new THREE.Vector3(0.014, 0, 0)
    });

    addDimension({
        text: '0.02m',
        anchorStart: pt(e.leftBase.minX,  e.topBeam.minY, e.leftBase.maxZ - 0.02),
        anchorEnd:   pt(e.topBeam.minX,   e.topBeam.minY, e.leftBase.maxZ - 0.02),
        start: pt(e.leftBase.minX,  e.topBeam.minY + 0.01, e.leftBase.maxZ - 0.08),
        end:   pt(e.topBeam.minX,   e.topBeam.minY + 0.01, e.leftBase.maxZ - 0.08),
        labelOffset: new THREE.Vector3(0, 0.015, -0.02)
    });

    addDimension({
        text: '0.54m',
        anchorStart: pt(e.leftBase.maxX,  e.leftBase.minY, e.leftBase.maxZ),
        anchorEnd:   pt(e.rightBase.minX, e.rightBase.minY, e.rightBase.minZ),
        start: pt(e.leftBase.maxX,  e.leftBase.minY - 0.015, e.leftBase.maxZ + 0.04),
        end:   pt(e.rightBase.minX, e.rightBase.minY - 0.015, e.rightBase.minZ - 0.04),
        labelOffset: new THREE.Vector3(0, 0.015, -0.01)
    });
}

function addDimension({ text, anchorStart, anchorEnd, start, end, labelOffset = new THREE.Vector3() }) {
    const mat = new THREE.LineBasicMaterial({ color: 0xffffff });
    addLine(anchorStart, start, mat);
    addLine(anchorEnd,   end,   mat);
    addLine(start, end, mat);
    addMarker(start);
    addMarker(end);

    const label = document.createElement('div');
    label.className = 'measure-label';
    label.textContent = text;
    dimensionLayer.appendChild(label);

    labelEntries.push({ element: label, start, end, offset: labelOffset });
}

function addLine(start, end, material) {
    const geo = new THREE.BufferGeometry().setFromPoints([start, end]);
    dimensionGroup.add(new THREE.Line(geo, material));
}

function addMarker(position) {
    const marker = new THREE.Mesh(
        new THREE.BoxGeometry(0.035, 0.035, 0.035),
        new THREE.MeshBasicMaterial({ color: 0xffffff })
    );
    marker.rotation.set(Math.PI * 0.25, Math.PI * 0.25, 0);
    marker.position.copy(position);
    dimensionGroup.add(marker);
}

function pt(x, y, z) {
    return new THREE.Vector3(x, y, z);
}

function animate() {
    requestAnimationFrame(animate);
    controls.update();
    updateLabels();
    renderer.render(scene, camera);
}

function updateLabels() {
    const w = renderer.domElement.clientWidth  || VIEWPORT.width;
    const h = renderer.domElement.clientHeight || VIEWPORT.height;

    for (const entry of labelEntries) {
        const anchor = entry.start.clone().lerp(entry.end, 0.5).add(entry.offset);
        const projA = anchor.clone().project(camera);
        const projS = entry.start.clone().project(camera);
        const projE = entry.end.clone().project(camera);

        if (projA.z < -1 || projA.z > 1) {
            entry.element.style.display = 'none';
            continue;
        }

        const ax = (projA.x *  0.5 + 0.5) * w;
        const ay = (projA.y * -0.5 + 0.5) * h;
        const sx = (projS.x *  0.5 + 0.5) * w;
        const sy = (projS.y * -0.5 + 0.5) * h;
        const ex = (projE.x *  0.5 + 0.5) * w;
        const ey = (projE.y * -0.5 + 0.5) * h;
        const angle = Math.atan2(ey - sy, ex - sx) * (180 / Math.PI);

        entry.element.style.display    = 'block';
        entry.element.style.left       = `${ax}px`;
        entry.element.style.top        = `${ay}px`;
        entry.element.style.transform  = `translate(-50%, -50%) rotate(${angle}deg)`;
    }
}

window.addEventListener('resize', () => {
    camera.aspect = VIEWPORT.width / VIEWPORT.height;
    camera.updateProjectionMatrix();
    renderer.setSize(VIEWPORT.width, VIEWPORT.height);
});
