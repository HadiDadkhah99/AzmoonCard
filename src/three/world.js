import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  createBuildingModel,
  createCarModel,
  createEmergencyTriangleModel,
  createPedestrianModel,
  createSignPostModel,
  createTrafficLightModel,
  createTreeModel,
} from './models.js';
import {
  getCrosswalkTexture,
  getRoadTexture,
  getSignCanvas,
  setMaxAnisotropy,
} from './textures.js';

const SEGMENT_LEN = 76;
const ROAD_WIDTH = 14.0;
const LANE_RIGHT_X = 2.4;

// متغیرهای از پیش تخصیص‌یافته برای جلوگیری از Garbage Collection در حلقه فریم
const _camGoalPos = new THREE.Vector3();
const _camGoalLook = new THREE.Vector3();
const _curLookAt = new THREE.Vector3(0, 1.4, -10);
const _tmpVec = new THREE.Vector3();
const _tmpActorWorld = new THREE.Vector3();

const ATMOSPHERES = [
  { name: 'روز آفتابی', sky: 0x8ec5ea, fog: 0xaad4f0, sunColor: 0xfff7e6, sunIntensity: 1.55, hemiSky: 0x9bd0ff, hemiGround: 0x475569 },
  { name: 'غروب طلایی', sky: 0xe29578, fog: 0xe6a88c, sunColor: 0xffd194, sunIntensity: 1.4, hemiSky: 0xfdba74, hemiGround: 0x334155 },
  { name: 'صبح خنک', sky: 0x94b8d7, fog: 0xb0cbe0, sunColor: 0xffffff, sunIntensity: 1.45, hemiSky: 0xbae6fd, hemiGround: 0x475569 },
];

function localToWorld(sx, sz, h, lx, lz) {
  const cosH = Math.cos(h);
  const sinH = Math.sin(h);
  return {
    x: sx + lx * cosH + lz * sinH,
    z: sz - lx * sinH + lz * cosH,
  };
}

function worldToLocal(sx, sz, h, wx, wz) {
  const dx = wx - sx;
  const dz = wz - sz;
  const cosH = Math.cos(h);
  const sinH = Math.sin(h);
  return {
    lx: dx * cosH - dz * sinH,
    lz: dx * sinH + dz * cosH,
  };
}

function normalizeAngleDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function traceRoundedRect(ctx, x, y, w, h, r) {
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, r);
    return;
  }
  const rad = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
}

export class DrivingWorld {
  constructor(container, callbacks = {}) {
    this.container = container;
    this.callbacks = callbacks;

    this.isSoftwareGl = false;
    this.is2dFallback = false;
    this.canvas2d = null;
    this.ctx2d = null;
    this.cam2dPos = { x: LANE_RIGHT_X, z: -8 };
    this.cam2dYaw = 0;
    this.cam2dScale = 15;
    this.static2dRefs = [];
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.clock = new THREE.Clock();
    this.frameId = 0;
    this.disposed = false;

    this.mode = 'menu'; // 'menu' | 'driving' | 'question' | 'feedback' | 'results'
    this.deck = [];
    this.currentIdx = 0;
    this.playerCar = null;
    this.carPos = new THREE.Vector3(LANE_RIGHT_X, 0, 0);
    this.carYaw = 0;
    this.speed = 0;
    this.boostActive = false;
    this.steerInput = 0;
    this.manualLateral = 0;
    this.cameraAltView = false;
    this.yieldWaitTimer = 0;
    this.lastHudSignal = null;

    this.waypoints = [];
    this.wpIndex = 0;
    this.questionMeta = [];

    this.dynamicGroup = new THREE.Group();
    this.animatedProps = [];
    this.trafficLights = [];
    this.trafficActors = [];
    this.pedestrianActors = [];
    this.obstacleVehicles = [];
    this.skyPalette = ATMOSPHERES[0];

    this._initScene();
  }

  _detectSoftwareGlFromContext(gl) {
    try {
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param) || '');
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    } catch {
      return true;
    }
  }

  _createWebGLRenderer() {
    const attempts = [
      () =>
        new THREE.WebGLRenderer({
          antialias: true,
          powerPreference: 'high-performance',
        }),
      () =>
        new THREE.WebGLRenderer({
          antialias: false,
          powerPreference: 'default',
        }),
      () =>
        new THREE.WebGLRenderer({
          antialias: false,
          failIfMajorPerformanceCaveat: false,
        }),
      () => {
        const canvas = document.createElement('canvas');
        const gl =
          canvas.getContext('webgl2', { antialias: false, failIfMajorPerformanceCaveat: false }) ||
          canvas.getContext('webgl2');
        if (!gl) return null;
        return new THREE.WebGLRenderer({ canvas, context: gl, antialias: false });
      },
    ];

    for (const create of attempts) {
      try {
        const renderer = create();
        if (renderer) return renderer;
      } catch {
        // امتحان حالت بعدی
      }
    }
    return null;
  }

  _init2dFallback(width, height) {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.floor(width * dpr));
    canvas.height = Math.max(1, Math.floor(height * dpr));
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';

    this.container.appendChild(canvas);
    this.canvas2d = canvas;
    this.ctx2d = ctx;
    this.is2dFallback = true;
    return true;
  }

  _initScene() {
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;

    this.renderer = this._createWebGLRenderer();
    if (!this.renderer) {
      const ok2d = this._init2dFallback(width, height);
      if (!ok2d) {
        this.callbacks.onWebGLError?.(new Error('WebGL and 2D Canvas unavailable'));
        return;
      }
    } else {
      this.isSoftwareGl = this._detectSoftwareGlFromContext(this.renderer.getContext());
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.08;
      this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
      this.renderer.setSize(width, height);
      this.renderer.shadowMap.enabled = !this.isSoftwareGl;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

      setMaxAnisotropy(this.renderer.capabilities.getMaxAnisotropy());

      this.renderer.domElement.addEventListener('webglcontextlost', (e) => {
        e.preventDefault();
        this._stopLoop();
      });
      this.renderer.domElement.addEventListener('webglcontextrestored', () => {
        this._startLoop();
      });

      this.container.appendChild(this.renderer.domElement);
    }

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(this.skyPalette.sky);
    this.scene.fog = new THREE.Fog(this.skyPalette.fog, 55, 220);

    if (this.renderer) {
      try {
        const pmrem = new THREE.PMREMGenerator(this.renderer);
        this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
        pmrem.dispose();
      } catch {
        // ادامه بدون محیط بازتابی PMREM در دستگاه‌های محدود
      }
    }

    // near = 0.6 برای دقت بسیار بالاتر بافر عمق و حذف کامل لرزش (Z-fighting)
    this.camera = new THREE.PerspectiveCamera(54, width / height, 0.6, 320);
    this.camera.position.set(LANE_RIGHT_X + 0.5, 3.2, 8);
    this.camera.lookAt(LANE_RIGHT_X, 1.3, -14);

    this.hemiLight = new THREE.HemisphereLight(
      this.skyPalette.hemiSky,
      this.skyPalette.hemiGround,
      0.75,
    );
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(this.skyPalette.sunColor, this.skyPalette.sunIntensity);
    this.sunLight.position.set(24, 38, 22);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.width = 1024;
    this.sunLight.shadow.mapSize.height = 1024;
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 110;
    const d = 32;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.02;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this._createEndlessTerrain();

    this.playerCar = createCarModel({
      color: 0xe2e8f0,
      isSoftwareGl: this.isSoftwareGl,
    });
    this.playerCar.position.copy(this.carPos);
    this.scene.add(this.playerCar);

    this.scene.add(this.dynamicGroup);
    this._buildPreviewScenery();

    if (this.renderer && !this.isSoftwareGl) {
      try {
        this.renderer.compile(this.scene, this.camera);
      } catch {
        // ادامه در صورت محدودیت کامپایل اولیه
      }
    }

    this._onResize = () => this._handleResize();
    window.addEventListener('resize', this._onResize);

    this._startLoop();
  }

  _createEndlessTerrain() {
    const groundGeo = new THREE.PlaneGeometry(540, 540);
    const groundMat = new THREE.MeshStandardMaterial({
      color: 0x3b4938,
      roughness: 0.95,
      metalness: 0.0,
    });
    this.groundMesh = new THREE.Mesh(groundGeo, groundMat);
    this.groundMesh.rotation.x = -Math.PI / 2;
    this.groundMesh.position.y = -0.18; // ۱۸ سانتی‌متر پایین‌تر از سطح آسفالت برای جلوگیری کامل از تداخل
    this.groundMesh.receiveShadow = !this.isSoftwareGl;
    this.scene.add(this.groundMesh);

    this.mountainsGroup = new THREE.Group();
    const mtnMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.96, metalness: 0.0 });
    for (let i = 0; i < 16; i++) {
      const h = 18 + (i % 4) * 9;
      const r = 24 + (i % 3) * 10;
      const cone = new THREE.Mesh(new THREE.ConeGeometry(r, h, 5), mtnMat);
      const angle = (i / 16) * Math.PI * 2;
      cone.position.set(Math.cos(angle) * 185, h * 0.42, Math.sin(angle) * 185);
      cone.rotation.y = i * 0.7;
      this.mountainsGroup.add(cone);
    }
    this.scene.add(this.mountainsGroup);
  }

  _buildPreviewScenery() {
    this._clearDynamicWorld();
    const previewGroup = new THREE.Group();
    this._addRoadSlice(previewGroup, 0, 120, 'dashed', 2, 'urban');
    const demoSign = createSignPostModel('stop', 'octagon', this.isSoftwareGl);
    demoSign.position.set(ROAD_WIDTH / 2 + 1.25, 0, -18);
    previewGroup.add(demoSign);
    this.static2dRefs.push({ type: 'sign', obj: demoSign, signKey: 'stop', shape: 'octagon' });

    const demoTree1 = createTreeModel(1.1);
    demoTree1.position.set(-ROAD_WIDTH / 2 - 3.6, 0, -12);
    const demoTree2 = createTreeModel(0.95);
    demoTree2.position.set(ROAD_WIDTH / 2 + 3.8, 0, -28);
    previewGroup.add(demoTree1, demoTree2);
    this.static2dRefs.push(
      { type: 'tree', obj: demoTree1, radius: 1.4 },
      { type: 'tree', obj: demoTree2, radius: 1.25 },
    );
    this.dynamicGroup.add(previewGroup);
    this.dynamicGroup.updateMatrixWorld(true);
  }

  _disposeObject3D(obj) {
    obj.traverse((child) => {
      if (child.isMesh) {
        child.geometry?.dispose();
        if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
        else if (child.material && !child.material.map) {
          child.material.dispose();
        }
      }
    });
  }

  _clearDynamicWorld() {
    this._disposeObject3D(this.dynamicGroup);
    this.dynamicGroup.clear();
    this.static2dRefs = [];
    this.animatedProps = [];
    this.trafficLights = [];
    this.trafficActors = [];
    this.pedestrianActors = [];
    this.obstacleVehicles = [];
  }

  _removeTrafficActor(actor) {
    if (!actor || actor.removed) return;
    actor.removed = true;
    actor.active = false;
    actor.mesh.parent?.remove(actor.mesh);
    this._disposeObject3D(actor.mesh);
    this.obstacleVehicles = this.obstacleVehicles.filter((o) => o.mesh !== actor.mesh);
  }

  _chooseTurn(curHeading, requestedTurn) {
    const eps = 0.1;
    if (Math.abs(curHeading) < eps) {
      if (requestedTurn === 'left' || requestedTurn === 'right' || requestedTurn === 'straight') {
        return requestedTurn;
      }
      const choices = ['straight', 'left', 'right'];
      return choices[Math.floor(Math.random() * choices.length)];
    }
    if (curHeading > eps) {
      return requestedTurn === 'straight' ? 'straight' : 'right';
    }
    return requestedTurn === 'straight' ? 'straight' : 'left';
  }

  loadExamRoute(questionsDeck) {
    this.deck = questionsDeck;
    this.currentIdx = 0;
    this.carPos.set(LANE_RIGHT_X, 0, 0);
    this.carYaw = 0;
    this.speed = 0;
    this.manualLateral = 0;
    this.cameraAltView = false;
    this.yieldWaitTimer = 0;
    this.playerCar.position.copy(this.carPos);
    this.playerCar.rotation.y = 0;
    this.playerCar.userData.setTurnSignal(null);
    this.playerCar.userData.setBraking(false);

    const atmo = ATMOSPHERES[Math.floor(Math.random() * ATMOSPHERES.length)];
    this.skyPalette = atmo;
    this.scene.background.setHex(atmo.sky);
    this.scene.fog.color.setHex(atmo.fog);
    this.sunLight.color.setHex(atmo.sunColor);
    this.sunLight.intensity = atmo.sunIntensity;
    this.hemiLight.color.setHex(atmo.hemiSky);
    this.hemiLight.groundColor.setHex(atmo.hemiGround);

    this._clearDynamicWorld();
    this.waypoints = [];
    this.wpIndex = 0;
    this.questionMeta = [];

    let curX = 0;
    let curZ = 0;
    let curHeading = 0;

    const introGroup = new THREE.Group();
    this._addRoadSlice(introGroup, 14, 14, 'dashed', 2, 'urban');
    this.dynamicGroup.add(introGroup);

    this.waypoints.push({ x: LANE_RIGHT_X, z: 0, turnSignal: null, speedScale: 1 });

    for (let i = 0; i < questionsDeck.length; i++) {
      const q = questionsDeck[i];
      const nextCursor = this._buildQuestionSegment(q, i, curX, curZ, curHeading);
      curX = nextCursor.x;
      curZ = nextCursor.z;
      curHeading = nextCursor.heading;
    }

    const outroGroup = new THREE.Group();
    outroGroup.position.set(curX, 0, curZ);
    outroGroup.rotation.y = curHeading;
    this._addRoadSlice(outroGroup, 0, 75, 'dashed', 2, 'urban');
    this.dynamicGroup.add(outroGroup);

    const endPt = localToWorld(curX, curZ, curHeading, LANE_RIGHT_X, -45);
    this.waypoints.push({ x: endPt.x, z: endPt.z, turnSignal: null, speedScale: 1 });

    this.dynamicGroup.updateMatrixWorld(true);
    this.mode = 'driving';
  }

  _addRoadSlice(parent, startZ, length, lineType = 'dashed', lanes = 2, roadStyle = 'urban') {
    const width = lanes >= 4 ? 16.5 : ROAD_WIDTH;
    this.static2dRefs.push({
      type: 'road',
      obj: parent,
      lx: 0,
      lz: startZ - length / 2,
      width,
      length,
      rotY: 0,
      lineType,
      lanes,
      roadStyle,
    });
    const roadGeo = new THREE.PlaneGeometry(width, length);
    const repeatY = Math.max(1, Math.round(length / 36));
    const roadMat = new THREE.MeshStandardMaterial({
      map: getRoadTexture(lineType, lanes, repeatY),
      roughness: 0.88,
      metalness: 0.02,
    });
    const road = new THREE.Mesh(roadGeo, roadMat);
    road.rotation.x = -Math.PI / 2;
    road.position.set(0, 0.0, startZ - length / 2);
    road.receiveShadow = !this.isSoftwareGl;
    parent.add(road);

    if (roadStyle === 'highway') {
      const railMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.75, roughness: 0.35 });
      const railGeo = new THREE.BoxGeometry(0.14, 0.45, length);
      [-width / 2 - 0.5, width / 2 + 0.5].forEach((rx) => {
        const rail = new THREE.Mesh(railGeo, railMat);
        rail.position.set(rx, 0.45, startZ - length / 2);
        parent.add(rail);
      });
    } else {
      const curbMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.88 });
      const curbGeo = new THREE.BoxGeometry(1.6, 0.16, length);
      [-width / 2 - 0.8, width / 2 + 0.8].forEach((cx) => {
        const curb = new THREE.Mesh(curbGeo, curbMat);
        curb.position.set(cx, 0.06, startZ - length / 2);
        curb.receiveShadow = !this.isSoftwareGl;
        parent.add(curb);
      });
    }
  }

  _decorateRoadside(parent, segStartZ, length, isHighway = false, idx = 0) {
    const palette = [0x475569, 0x64748b, 0x52525b, 0x3f4f63];
    for (let zOff = 8; zOff < length - 14; zOff += 18) {
      const z = segStartZ - zOff;
      const sL = 0.9 + ((idx + zOff) % 3) * 0.14;
      const treeL = createTreeModel(sL);
      treeL.position.set(-ROAD_WIDTH / 2 - 2.6, 0, z);
      parent.add(treeL);

      const sR = 0.95 + ((idx + zOff + 1) % 3) * 0.12;
      const treeR = createTreeModel(sR);
      treeR.position.set(ROAD_WIDTH / 2 + 2.6, 0, z - 6);
      parent.add(treeR);

      this.static2dRefs.push(
        { type: 'tree', obj: treeL, radius: 1.25 * sL },
        { type: 'tree', obj: treeR, radius: 1.25 * sR },
      );

      if (!isHighway && zOff % 36 === 8) {
        const bH = 8 + ((idx + zOff) % 4) * 3.2;
        const cL = palette[(idx + zOff) % palette.length];
        const bldgL = createBuildingModel(7, bH, 9, cL);
        bldgL.position.set(-ROAD_WIDTH / 2 - 9.8, 0, z - 4);
        parent.add(bldgL);

        const cR = palette[(idx + zOff + 1) % palette.length];
        const bldgR = createBuildingModel(7, bH * 0.85, 9, cR);
        bldgR.position.set(ROAD_WIDTH / 2 + 9.8, 0, z - 8);
        parent.add(bldgR);

        this.static2dRefs.push(
          { type: 'building', obj: bldgL, w: 7, d: 9, color: cL },
          { type: 'building', obj: bldgR, w: 7, d: 9, color: cR },
        );
      }
    }
  }

  _pushLocalWp(sx, sz, h, lx, lz, opts = {}) {
    const w = localToWorld(sx, sz, h, lx, lz);
    this.waypoints.push({
      x: w.x,
      z: w.z,
      turnSignal: opts.turnSignal || null,
      speedScale: opts.speedScale ?? 1,
      questionTriggerIdx: opts.questionTriggerIdx ?? null,
    });
    return this.waypoints.length - 1;
  }

  _buildQuestionSegment(q, idx, sx, sz, h) {
    const segGroup = new THREE.Group();
    segGroup.position.set(sx, 0, sz);
    segGroup.rotation.y = h;
    this.dynamicGroup.add(segGroup);

    const cfg = q.sceneConfig || {};
    const scenarioLocalZ = -50;
    const stopLocalZ = scenarioLocalZ + 12.5;

    let exitTurn = 'straight';
    let nextHeading = h;
    let nextCursorLocal = { lx: 0, lz: -SEGMENT_LEN };

    const pushWp = (lx, lz, opts) => this._pushLocalWp(sx, sz, h, lx, lz, opts);

    if (q.scenarioType === 'sign') {
      const isHwy = cfg.roadType === 'highway';
      this._addRoadSlice(segGroup, 0, SEGMENT_LEN, 'dashed', 2, isHwy ? 'highway' : 'urban');
      this._decorateRoadside(segGroup, 0, SEGMENT_LEN, isHwy, idx);

      const sign = createSignPostModel(cfg.signKey, cfg.shape || 'circle', this.isSoftwareGl);
      sign.position.set(ROAD_WIDTH / 2 + 1.15, 0, scenarioLocalZ + 2);
      sign.rotation.y = -0.18;
      segGroup.add(sign);
      this.static2dRefs.push({
        type: 'sign',
        obj: sign,
        signKey: cfg.signKey,
        shape: cfg.shape || 'circle',
      });

      pushWp(LANE_RIGHT_X, -20);
      const triggerWpIdx = pushWp(LANE_RIGHT_X, stopLocalZ + 2, { questionTriggerIdx: idx });
      pushWp(LANE_RIGHT_X, -SEGMENT_LEN);

      this.questionMeta[idx] = {
        triggerWpIdx,
        sx,
        sz,
        h,
        scenarioLocalZ,
        scenarioType: 'sign',
        signKey: cfg.signKey,
      };
    } else if (q.scenarioType === 'intersection') {
      exitTurn = this._chooseTurn(h, cfg.playerTurn);
      const turnSignalBefore = exitTurn === 'left' ? 'left' : exitTurn === 'right' ? 'right' : null;
      const halfBox = 10.0; // نصف عرض صفحه چهارراه (بدون همپوشانی با جاده‌های ورودی و خروجی)

      // جاده ورودی تا لبه تقاطع (0 تا scenarioLocalZ + halfBox = -40)
      this._addRoadSlice(segGroup, 0, Math.abs(scenarioLocalZ + halfBox), 'dashed', 2, 'urban');
      this._decorateRoadside(segGroup, 0, 36, false, idx);

      // صفحه تقاطع ۴ طرفه با رنگ یکدست هم‌تراز آسفالت
      const interMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(halfBox * 2, halfBox * 2),
        new THREE.MeshStandardMaterial({ color: 0x2b313c, roughness: 0.88, metalness: 0.02 }),
      );
      interMesh.rotation.x = -Math.PI / 2;
      interMesh.position.set(0, 0.0, scenarioLocalZ);
      interMesh.receiveShadow = !this.isSoftwareGl;
      segGroup.add(interMesh);

      // بال‌های عرضی چپ و راست بیرون از مربع مرکزی (بدون همپوشانی روی هم)
      const wingMat = new THREE.MeshStandardMaterial({
        map: getRoadTexture('dashed', 2, 1),
        roughness: 0.88,
        metalness: 0.02,
      });
      const wingGeo = new THREE.PlaneGeometry(ROAD_WIDTH, 28);
      const leftWing = new THREE.Mesh(wingGeo, wingMat);
      leftWing.rotation.x = -Math.PI / 2;
      leftWing.rotation.z = Math.PI / 2;
      leftWing.position.set(-halfBox - 14, 0.0, scenarioLocalZ);
      leftWing.receiveShadow = !this.isSoftwareGl;

      const rightWing = new THREE.Mesh(wingGeo, wingMat);
      rightWing.rotation.x = -Math.PI / 2;
      rightWing.rotation.z = -Math.PI / 2;
      rightWing.position.set(halfBox + 14, 0.0, scenarioLocalZ);
      rightWing.receiveShadow = !this.isSoftwareGl;
      segGroup.add(leftWing, rightWing);

      // بال خروجی مستقیم
      this._addRoadSlice(segGroup, scenarioLocalZ - halfBox, 28, 'dashed', 2, 'urban');

      if (exitTurn === 'right') {
        this._decorateRoadside(
          (() => {
            const g = new THREE.Group();
            g.position.set(halfBox, 0, scenarioLocalZ);
            g.rotation.y = -Math.PI / 2;
            segGroup.add(g);
            return g;
          })(),
          0,
          24,
          false,
          idx + 3,
        );
        nextHeading = h - Math.PI / 2;
        nextCursorLocal = { lx: halfBox + 28, lz: scenarioLocalZ };
      } else if (exitTurn === 'left') {
        this._decorateRoadside(
          (() => {
            const g = new THREE.Group();
            g.position.set(-halfBox, 0, scenarioLocalZ);
            g.rotation.y = Math.PI / 2;
            segGroup.add(g);
            return g;
          })(),
          0,
          24,
          false,
          idx + 5,
        );
        nextHeading = h + Math.PI / 2;
        nextCursorLocal = { lx: -halfBox - 28, lz: scenarioLocalZ };
      } else {
        nextCursorLocal = { lx: 0, lz: scenarioLocalZ - halfBox - 28 };
      }

      // خط ایست با polygonOffset
      const stopLine = new THREE.Mesh(
        new THREE.PlaneGeometry(ROAD_WIDTH * 0.42, 0.45),
        new THREE.MeshBasicMaterial({
          color: 0xf8fafc,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
        }),
      );
      stopLine.rotation.x = -Math.PI / 2;
      stopLine.position.set(LANE_RIGHT_X, 0.03, scenarioLocalZ + halfBox + 0.5);
      segGroup.add(stopLine);

      this.static2dRefs.push(
        { type: 'square', obj: segGroup, lx: 0, lz: scenarioLocalZ, size: halfBox * 2 },
        {
          type: 'road',
          obj: segGroup,
          lx: -halfBox - 14,
          lz: scenarioLocalZ,
          width: ROAD_WIDTH,
          length: 28,
          rotY: Math.PI / 2,
          lineType: 'dashed',
          lanes: 2,
          roadStyle: 'urban',
        },
        {
          type: 'road',
          obj: segGroup,
          lx: halfBox + 14,
          lz: scenarioLocalZ,
          width: ROAD_WIDTH,
          length: 28,
          rotY: -Math.PI / 2,
          lineType: 'dashed',
          lanes: 2,
          roadStyle: 'urban',
        },
        {
          type: 'stopLine',
          obj: segGroup,
          lx: LANE_RIGHT_X,
          lz: scenarioLocalZ + halfBox + 0.5,
          width: ROAD_WIDTH * 0.42,
        },
      );

      if (cfg.kind === 'main_vs_side' && cfg.yieldForPlayer) {
        const ySign = createSignPostModel('yield', 'inverted_triangle', this.isSoftwareGl);
        ySign.position.set(ROAD_WIDTH / 2 + 1.1, 0, scenarioLocalZ + halfBox + 0.8);
        segGroup.add(ySign);
        this.static2dRefs.push({
          type: 'sign',
          obj: ySign,
          signKey: 'yield',
          shape: 'inverted_triangle',
        });
      }

      const carColors = [0xdc2626, 0x2563eb, 0xfacc15];
      let hasPriorityTraffic = false;
      const shoulderOffset = ROAD_WIDTH / 2 - 1.25;

      if (cfg.rightCar || cfg.crossCar) {
        const rCar = createCarModel({
          color: carColors[0],
          isSoftwareGl: this.isSoftwareGl,
          turnSignal: cfg.rightCarTurn || null,
        });
        rCar.rotation.y = Math.PI / 2;
        rCar.position.set(halfBox + 2.5, 0, scenarioLocalZ - 2.3);
        segGroup.add(rCar);
        this.trafficActors.push({
          mesh: rCar,
          questionIdx: idx,
          dir: new THREE.Vector3(-1, 0, 0),
          speed: 11.0,
          active: false,
          hasPriority: true,
          junctionType: 'rightCar',
          scenarioLocalZ,
          halfBox,
          pullOverWing: exitTurn === 'left' ? 'negX' : null,
          pullOverStartZ: scenarioLocalZ - 2.3,
          pullOverShoulderZ: scenarioLocalZ - shoulderOffset,
          pullOverStartX: -halfBox - 1.0,
          pullOverParkX: -halfBox - 14.5,
        });
        hasPriorityTraffic = true;
      }

      if (cfg.leftCar) {
        const isEmerg = cfg.kind === 'emergency';
        const leftPriority = isEmerg || !!cfg.policeOfficer;
        const lCar = createCarModel({
          color: isEmerg ? 0xf8fafc : carColors[1],
          isEmergency: isEmerg,
          isSoftwareGl: this.isSoftwareGl,
          turnSignal: cfg.leftCarTurn || null,
        });
        lCar.rotation.y = -Math.PI / 2;
        lCar.position.set(-halfBox - 2.5, 0, scenarioLocalZ + 2.3);
        segGroup.add(lCar);
        this.trafficActors.push({
          mesh: lCar,
          questionIdx: idx,
          dir: new THREE.Vector3(1, 0, 0),
          speed: 11.0,
          active: false,
          hasPriority: leftPriority,
          waitForPlayerToClear: !leftPriority,
          junctionType: 'leftCar',
          scenarioLocalZ,
          halfBox,
          pullOverWing: leftPriority && exitTurn === 'right' ? 'posX' : null,
          pullOverStartZ: scenarioLocalZ + 2.3,
          pullOverShoulderZ: scenarioLocalZ + shoulderOffset,
          pullOverStartX: halfBox + 1.0,
          pullOverParkX: halfBox + 14.5,
        });
        if (leftPriority) hasPriorityTraffic = true;
      }

      if (cfg.frontCar) {
        const fCar = createCarModel({
          color: carColors[2],
          isTaxi: true,
          isSoftwareGl: this.isSoftwareGl,
          turnSignal: cfg.frontCarTurn || null,
        });
        fCar.rotation.y = Math.PI;
        fCar.position.set(-LANE_RIGHT_X, 0, scenarioLocalZ - halfBox - 2.5);
        segGroup.add(fCar);
        const frontPriority = exitTurn === 'left' && cfg.frontCarTurn !== 'left';
        this.trafficActors.push({
          mesh: fCar,
          questionIdx: idx,
          dir: new THREE.Vector3(0, 0, 1),
          speed: 11.0,
          active: false,
          hasPriority: frontPriority,
          waitForPlayerToClear: !frontPriority,
          junctionType: 'frontCar',
          scenarioLocalZ,
          halfBox,
          turnAfter: cfg.frontCarTurn || null,
          turnZ: scenarioLocalZ - 2.0,
          pullOverWing: null,
        });
        if (frontPriority) hasPriorityTraffic = true;
      }

      pushWp(LANE_RIGHT_X, -20, { turnSignal: turnSignalBefore });
      const triggerWpIdx = pushWp(LANE_RIGHT_X, scenarioLocalZ + halfBox + 2.2, {
        turnSignal: turnSignalBefore,
        questionTriggerIdx: idx,
      });

      if (exitTurn === 'right') {
        const r = halfBox - LANE_RIGHT_X;
        const cx = halfBox;
        const cz = scenarioLocalZ + halfBox;
        for (let s = 1; s <= 14; s++) {
          const a = (s / 14) * (Math.PI / 2);
          pushWp(cx - r * Math.cos(a), cz - r * Math.sin(a), {
            turnSignal: 'right',
            speedScale: 0.65,
          });
        }
        pushWp(halfBox + 28, scenarioLocalZ + LANE_RIGHT_X, { turnSignal: null });
      } else if (exitTurn === 'left') {
        const r = halfBox + LANE_RIGHT_X;
        const cx = -halfBox;
        const cz = scenarioLocalZ + halfBox;
        for (let s = 1; s <= 16; s++) {
          const a = (s / 16) * (Math.PI / 2);
          pushWp(cx + r * Math.cos(a), cz - r * Math.sin(a), {
            turnSignal: 'left',
            speedScale: 0.68,
          });
        }
        pushWp(-halfBox - 28, scenarioLocalZ - LANE_RIGHT_X, { turnSignal: null });
      } else {
        pushWp(LANE_RIGHT_X, scenarioLocalZ - halfBox - 28, { turnSignal: null });
      }

      this.questionMeta[idx] = {
        triggerWpIdx,
        sx,
        sz,
        h,
        scenarioLocalZ,
        scenarioType: 'intersection',
        exitTurn,
        halfBox,
        yieldWait: hasPriorityTraffic ? 0.5 : 0,
      };
    } else if (q.scenarioType === 'roundabout') {
      exitTurn = this._chooseTurn(h, cfg.exitTurn);
      const rbZ = scenarioLocalZ;
      const plazaR = 15.0;

      // جاده ورودی دقیقاً تا لبه دایره میدان (بدون همپوشانی زیر صفحه میدان)
      this._addRoadSlice(segGroup, 0, Math.abs(rbZ + plazaR), 'dashed', 2, 'urban');
      this._decorateRoadside(segGroup, 0, 32, false, idx);

      const plaza = new THREE.Mesh(
        new THREE.CircleGeometry(plazaR + 0.5, 44),
        new THREE.MeshStandardMaterial({ color: 0x2b313c, roughness: 0.88, metalness: 0.02 }),
      );
      plaza.rotation.x = -Math.PI / 2;
      plaza.position.set(0, 0.0, rbZ);
      plaza.receiveShadow = !this.isSoftwareGl;
      segGroup.add(plaza);

      const island = new THREE.Mesh(
        new THREE.CylinderGeometry(5.4, 5.6, 0.36, 32),
        new THREE.MeshStandardMaterial({ color: 0x2d6a4f, roughness: 0.85 }),
      );
      island.position.set(0, 0.18, rbZ);
      segGroup.add(island);

      const monument = new THREE.Mesh(
        new THREE.CylinderGeometry(0.65, 1.0, 3.6, 8),
        new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.3, metalness: 0.4 }),
      );
      monument.position.set(0, 2.0, rbZ);
      segGroup.add(monument);

      const rbSign = createSignPostModel('roundabout_sign', 'circle', this.isSoftwareGl);
      rbSign.position.set(ROAD_WIDTH / 2 + 1.1, 0, rbZ + plazaR + 1.0);
      segGroup.add(rbSign);
      this.static2dRefs.push(
        { type: 'roundabout', obj: segGroup, lx: 0, lz: rbZ, plazaR, islandR: 5.5 },
        { type: 'sign', obj: rbSign, signKey: 'roundabout_sign', shape: 'circle' },
      );

      // جاده‌های خروجی از لبه بیرونی میدان
      this._addRoadSlice(segGroup, rbZ - plazaR, 26, 'dashed', 2, 'urban');
      if (exitTurn === 'right') {
        const rExit = new THREE.Group();
        rExit.position.set(plazaR, 0, rbZ);
        rExit.rotation.y = -Math.PI / 2;
        this._addRoadSlice(rExit, 0, 26, 'dashed', 2, 'urban');
        segGroup.add(rExit);
        nextHeading = h - Math.PI / 2;
        nextCursorLocal = { lx: plazaR + 26, lz: rbZ };
      } else if (exitTurn === 'left') {
        const lExit = new THREE.Group();
        lExit.position.set(-plazaR, 0, rbZ);
        lExit.rotation.y = Math.PI / 2;
        this._addRoadSlice(lExit, 0, 26, 'dashed', 2, 'urban');
        segGroup.add(lExit);
        nextHeading = h + Math.PI / 2;
        nextCursorLocal = { lx: -plazaR - 26, lz: rbZ };
      } else {
        nextCursorLocal = { lx: 0, lz: rbZ - plazaR - 26 };
      }

      if (cfg.circulatingCar) {
        const cCar = createCarModel({
          color: 0xef4444,
          isSoftwareGl: this.isSoftwareGl,
          turnSignal: 'left',
        });
        segGroup.add(cCar);
        this.animatedProps.push({
          type: 'orbit',
          mesh: cCar,
          cx: 0,
          cz: rbZ,
          radius: 9.6,
          angle: 2.35,
          questionIdx: idx,
        });
      }

      pushWp(LANE_RIGHT_X, -20);
      const triggerWpIdx = pushWp(LANE_RIGHT_X, rbZ + plazaR + 1.5, {
        questionTriggerIdx: idx,
        turnSignal: exitTurn === 'right' ? 'right' : 'left',
      });

      const ringR = 9.6;
      const startTheta = Math.PI * 0.42;
      let endTheta = -Math.PI * 0.42;
      if (exitTurn === 'right') endTheta = -Math.PI * 0.04;
      else if (exitTurn === 'left') endTheta = -Math.PI * 0.92;

      const steps = exitTurn === 'right' ? 12 : exitTurn === 'left' ? 24 : 18;
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const theta = startTheta + (endTheta - startTheta) * t;
        const lx = Math.cos(theta) * ringR;
        const lz = rbZ + Math.sin(theta) * ringR;
        const sig = t > 0.68 ? 'right' : exitTurn === 'right' ? 'right' : 'left';
        pushWp(lx, lz, { turnSignal: sig, speedScale: 0.64 });
      }

      if (exitTurn === 'right') {
        pushWp(plazaR + 26, rbZ + LANE_RIGHT_X, { turnSignal: null });
      } else if (exitTurn === 'left') {
        pushWp(-plazaR - 26, rbZ - LANE_RIGHT_X, { turnSignal: null });
      } else {
        pushWp(LANE_RIGHT_X, rbZ - plazaR - 26, { turnSignal: null });
      }

      this.questionMeta[idx] = {
        triggerWpIdx,
        sx,
        sz,
        h,
        scenarioLocalZ: rbZ,
        scenarioType: 'roundabout',
        yieldWait: cfg.circulatingCar ? 0.95 : 0,
      };
    } else if (q.scenarioType === 'traffic_light') {
      this._addRoadSlice(segGroup, 0, SEGMENT_LEN, 'solid', 2, 'urban');
      this._decorateRoadside(segGroup, 0, SEGMENT_LEN, false, idx);

      const zebra = new THREE.Mesh(
        new THREE.PlaneGeometry(ROAD_WIDTH, 4.2),
        new THREE.MeshStandardMaterial({
          map: getCrosswalkTexture(),
          transparent: true,
          depthWrite: false,
          roughness: 0.85,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -2,
        }),
      );
      zebra.rotation.x = -Math.PI / 2;
      zebra.position.set(0, 0.03, scenarioLocalZ + 2);
      segGroup.add(zebra);

      const tLight = createTrafficLightModel(cfg.lightState || 'red', this.isSoftwareGl);
      tLight.position.set(ROAD_WIDTH / 2 + 0.9, 0, scenarioLocalZ - 1.5);
      segGroup.add(tLight);
      this.trafficLights.push(tLight);
      this.static2dRefs.push(
        {
          type: 'crosswalk',
          obj: segGroup,
          lx: 0,
          lz: scenarioLocalZ + 2,
          width: ROAD_WIDTH,
          length: 4.2,
        },
        { type: 'trafficLight', obj: tLight },
      );

      if (cfg.pedestrians) {
        const ped1 = createPedestrianModel(0x38bdf8);
        ped1.position.set(5.4, 0, scenarioLocalZ + 2.0);
        ped1.rotation.y = -Math.PI / 2;
        const ped2 = createPedestrianModel(0xfbbf24);
        ped2.position.set(-5.4, 0, scenarioLocalZ + 2.6);
        ped2.rotation.y = Math.PI / 2;
        segGroup.add(ped1, ped2);

        const curbLimit = ROAD_WIDTH / 2 + 1.25;
        this.pedestrianActors.push(
          {
            mesh: ped1,
            questionIdx: idx,
            dirX: -1,
            targetX: -curbLimit,
            active: false,
            cleared: false,
          },
          {
            mesh: ped2,
            questionIdx: idx,
            dirX: 1,
            targetX: curbLimit,
            active: false,
            cleared: false,
          },
        );
      }

      pushWp(LANE_RIGHT_X, -20);
      const triggerWpIdx = pushWp(LANE_RIGHT_X, scenarioLocalZ + 7.8, { questionTriggerIdx: idx });
      pushWp(LANE_RIGHT_X, -SEGMENT_LEN);

      this.questionMeta[idx] = {
        triggerWpIdx,
        sx,
        sz,
        h,
        scenarioLocalZ,
        scenarioType: 'traffic_light',
      };
    } else if (q.scenarioType === 'highway') {
      const hwyLen = 96; // قطعه بلندتر برای سبقت نرم و کاملاً طبیعی
      const hwyScenarioZ = -42;
      const lineType = cfg.lineType || 'dashed';
      const lanes = cfg.highwayType === 'freeway' || cfg.highwayType === 'highway' ? 4 : 2;
      this._addRoadSlice(segGroup, 0, hwyLen, lineType, lanes, 'highway');
      this._decorateRoadside(segGroup, 0, hwyLen, true, idx);

      const canOvertake = lineType === 'dashed' || lineType === 'solid_and_dashed';
      let aheadActor = null;

      if (cfg.carAhead) {
        const aheadCar = createCarModel({
          color: 0x3b82f6,
          isSoftwareGl: this.isSoftwareGl,
        });
        aheadCar.position.set(LANE_RIGHT_X, 0, hwyScenarioZ + 2.0);
        segGroup.add(aheadCar);

        this.obstacleVehicles.push({ mesh: aheadCar, radius: 2.15 });

        aheadActor = {
          mesh: aheadCar,
          questionIdx: idx,
          dir: new THREE.Vector3(0, 0, -1),
          speed: canOvertake ? 6.5 : 22.0,
          keepAhead: !canOvertake,
          active: false,
        };
        this.trafficActors.push(aheadActor);
      }

      pushWp(LANE_RIGHT_X, -18);
      const triggerWpIdx = pushWp(LANE_RIGHT_X, hwyScenarioZ + 12.0, {
        questionTriggerIdx: idx,
      });

      if (cfg.carAhead && canOvertake) {
        // منحنی S شکل بسیار نرم با گام‌های ریز برای سبقت طبیعی بدون چرخش تند
        const startZ = hwyScenarioZ + 10.0;
        const passLaneX = -LANE_RIGHT_X;
        const shiftLen = 20.0;
        for (let s = 1; s <= 10; s++) {
          const t = s / 10;
          const ease = 0.5 - 0.5 * Math.cos(Math.PI * t);
          pushWp(
            THREE.MathUtils.lerp(LANE_RIGHT_X, passLaneX, ease),
            startZ - shiftLen * t,
            { turnSignal: 'left', speedScale: 1.05 },
          );
        }
        // حرکت مستقیم در لاین سبقت کنار و جلوتر از خودرو
        pushWp(passLaneX, startZ - shiftLen - 14.0, { turnSignal: null, speedScale: 1.15 });
        // بازگشت نرم به لاین راست
        const backStartZ = startZ - shiftLen - 14.0;
        for (let s = 1; s <= 10; s++) {
          const t = s / 10;
          const ease = 0.5 - 0.5 * Math.cos(Math.PI * t);
          pushWp(
            THREE.MathUtils.lerp(passLaneX, LANE_RIGHT_X, ease),
            backStartZ - shiftLen * t,
            { turnSignal: 'right', speedScale: 1.0 },
          );
        }
      }
      pushWp(LANE_RIGHT_X, -hwyLen, { turnSignal: null });
      nextCursorLocal = { lx: 0, lz: -hwyLen };

      this.questionMeta[idx] = {
        triggerWpIdx,
        sx,
        sz,
        h,
        scenarioLocalZ: hwyScenarioZ,
        scenarioType: 'highway',
        aheadActor,
      };
    } else {
      // safety / technical / parking: جاده عریض‌تر است تا خودروهای پارک‌شده کنار جدول هیچ مزاحمتی نداشته باشند
      this._addRoadSlice(segGroup, 0, SEGMENT_LEN, 'dashed', 2, 'urban');
      this._decorateRoadside(segGroup, 0, SEGMENT_LEN, false, idx);

      const shoulderX = ROAD_WIDTH / 2 - 1.25; // ۵.۷۵ متر، کاملاً در شانه کناری بدون نیاز به سبقت
      if (cfg.propType === 'triangle') {
        const brokenCar = createCarModel({
          color: 0x94a3b8,
          isSoftwareGl: this.isSoftwareGl,
          turnSignal: 'hazard',
        });
        brokenCar.position.set(shoulderX, 0, scenarioLocalZ - 6);
        segGroup.add(brokenCar);
        this.trafficActors.push({ mesh: brokenCar, questionIdx: idx, dir: new THREE.Vector3(), active: false });

        const tri = createEmergencyTriangleModel();
        tri.position.set(shoulderX, 0, scenarioLocalZ + 3.5);
        segGroup.add(tri);
        this.static2dRefs.push({ type: 'triangle', obj: tri });

        this.obstacleVehicles.push({ mesh: brokenCar, radius: 1.4 });
      } else {
        const parked = createCarModel({
          color: 0x10b981,
          isSoftwareGl: this.isSoftwareGl,
        });
        parked.position.set(shoulderX, 0, scenarioLocalZ + 1);
        segGroup.add(parked);

        this.obstacleVehicles.push({ mesh: parked, radius: 1.4 });
      }

      // خودرو بدون نیاز به تغییر مسیر یا سبقت، صاف در لاین خود حرکت می‌کند
      pushWp(LANE_RIGHT_X, -20);
      const triggerWpIdx = pushWp(LANE_RIGHT_X, scenarioLocalZ + 12.0, { questionTriggerIdx: idx });
      pushWp(LANE_RIGHT_X, -SEGMENT_LEN);

      this.questionMeta[idx] = {
        triggerWpIdx,
        sx,
        sz,
        h,
        scenarioLocalZ,
        scenarioType: 'safety',
      };
    }

    const nextWorld = localToWorld(sx, sz, h, nextCursorLocal.lx, nextCursorLocal.lz);
    return {
      x: nextWorld.x,
      z: nextWorld.z,
      heading: nextHeading,
    };
  }

  setBoost(active) {
    this.boostActive = active;
  }

  setSteer(dir) {
    this.steerInput = dir;
  }

  toggleCameraAngle() {
    this.cameraAltView = !this.cameraAltView;
  }

  resumeAfterAnswer() {
    this.mode = 'driving';
    this.cameraAltView = false;
    const meta = this.questionMeta[this.currentIdx];
    this.yieldWaitTimer = meta?.yieldWait || 0;

    for (const actor of this.trafficActors) {
      if (actor.questionIdx === this.currentIdx && !actor.removed) {
        actor.active = true;
      }
    }
    for (const ped of this.pedestrianActors) {
      if (ped.questionIdx === this.currentIdx) {
        ped.active = true;
      }
    }
    this.currentIdx += 1;
  }

  showResultsMode() {
    this.mode = 'results';
    this.speed = 0;
    this.playerCar.userData.setTurnSignal(null);
    this.playerCar.userData.setBraking(false);
  }

  showMenuMode() {
    this.mode = 'menu';
    this.speed = 0;
    this.carPos.set(LANE_RIGHT_X, 0, 0);
    this.carYaw = 0;
    this.playerCar.position.copy(this.carPos);
    this.playerCar.rotation.y = 0;
    this.playerCar.userData.setTurnSignal(null);
    this.playerCar.userData.setBraking(false);
    this._buildPreviewScenery();
  }

  _emitSignal(sig) {
    if (sig !== this.lastHudSignal) {
      this.lastHudSignal = sig;
      this.callbacks.onTurnSignalChange?.(sig);
    }
  }

  _startLoop() {
    if (this.frameId || this.disposed) return;
    this.clock.start();
    const tick = () => {
      if (this.disposed) return;
      const dt = Math.min(this.clock.getDelta(), 0.08);
      const elapsed = this.clock.getElapsedTime();
      this._update(dt, elapsed);

      if (this.is2dFallback) {
        this._render2d(elapsed);
        this.frameId = requestAnimationFrame(tick);
      } else {
        this.renderer.render(this.scene, this.camera);
        if (this.isSoftwareGl) {
          this._afterDraw(tick);
        } else {
          this.frameId = requestAnimationFrame(tick);
        }
      }
    };
    tick();
  }

  _afterDraw(cb) {
    const gl = this.renderer.getContext();
    const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
    if (!sync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  _stopLoop() {
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.frameId = 0;
  }

  /**
   * محاسبه نقطه هدف جلوتر در مسیر (Look-Ahead) برای چرخش بسیار نرم و طبیعی خودرو
   */
  _getLookAheadTarget(distAhead = 6.5) {
    let curX = this.carPos.x;
    let curZ = this.carPos.z;
    let remaining = distAhead;
    for (let i = this.wpIndex; i < this.waypoints.length; i++) {
      const w = this.waypoints[i];
      const segLen = Math.hypot(w.x - curX, w.z - curZ);
      if (segLen >= remaining && segLen > 0.001) {
        const t = remaining / segLen;
        return {
          x: curX + (w.x - curX) * t,
          z: curZ + (w.z - curZ) * t,
        };
      }
      remaining -= segLen;
      curX = w.x;
      curZ = w.z;
    }
    const last = this.waypoints[this.waypoints.length - 1] || this.carPos;
    return { x: last.x, z: last.z };
  }

  _update(dt, elapsed) {
    for (const tl of this.trafficLights) {
      tl.userData.updateLight(elapsed);
    }

    for (const prop of this.animatedProps) {
      if (prop.type === 'orbit') {
        prop.angle -= dt * 0.42;
        prop.mesh.position.x = prop.cx + Math.cos(prop.angle) * prop.radius;
        prop.mesh.position.z = prop.cz + Math.sin(prop.angle) * prop.radius;
        prop.mesh.rotation.y = -prop.angle;
        prop.mesh.userData?.spinWheels?.(dt * prop.radius * 0.42);
        prop.mesh.userData?.updateLights?.(elapsed);
      }
    }

    // حرکت و انیمیشن عابران پیاده روی خط‌کشی عابر
    for (const ped of this.pedestrianActors) {
      if (ped.cleared) {
        ped.mesh.userData?.updateWalk?.(elapsed, false);
        continue;
      }
      if (ped.active && this.mode === 'driving') {
        ped.mesh.position.x += ped.dirX * dt * 3.3;
        ped.mesh.userData?.updateWalk?.(elapsed, true);
        if (
          (ped.dirX < 0 && ped.mesh.position.x <= ped.targetX) ||
          (ped.dirX > 0 && ped.mesh.position.x >= ped.targetX)
        ) {
          ped.mesh.position.x = ped.targetX;
          ped.cleared = true;
          ped.mesh.userData?.updateWalk?.(elapsed, false);
        }
      } else if (ped.questionIdx === this.currentIdx) {
        // هنگام نزدیک‌شدن یا خواندن سؤال، عابران به‌آرامی روی خط‌کشی حرکت کنند تا ثابت نباشند
        const nextX = ped.mesh.position.x + ped.dirX * dt * 0.45;
        if ((ped.dirX < 0 && nextX > -3.0) || (ped.dirX > 0 && nextX < 3.0)) {
          ped.mesh.position.x = nextX;
          ped.mesh.userData?.updateWalk?.(elapsed, true);
        } else {
          ped.mesh.userData?.updateWalk?.(elapsed, false);
        }
      }
    }

    // جهت جلوی خودروی بازیکن در جهان برای تشخیص خودروهای پشت‌سر
    const playerFwdX = -Math.sin(this.carYaw);
    const playerFwdZ = -Math.cos(this.carYaw);

    const prevIdx = this.currentIdx - 1;
    const prevMeta = prevIdx >= 0 ? this.questionMeta[prevIdx] : null;
    let playerClearedJunction = false;
    if (prevMeta && prevMeta.scenarioType === 'intersection') {
      const pl = worldToLocal(prevMeta.sx, prevMeta.sz, prevMeta.h, this.carPos.x, this.carPos.z);
      if (prevMeta.exitTurn === 'right') playerClearedJunction = pl.lx > prevMeta.halfBox + 2.0;
      else if (prevMeta.exitTurn === 'left') playerClearedJunction = pl.lx < -prevMeta.halfBox - 2.0;
      else playerClearedJunction = pl.lz < prevMeta.scenarioLocalZ - prevMeta.halfBox - 2.0;
    }

    for (let i = this.trafficActors.length - 1; i >= 0; i--) {
      const actor = this.trafficActors[i];
      if (actor.removed) continue;

      actor.mesh.getWorldPosition(_tmpActorWorld);
      const relX = _tmpActorWorld.x - this.playerCar.position.x;
      const relZ = _tmpActorWorld.z - this.playerCar.position.z;
      const distSq = relX * relX + relZ * relZ;
      const alongForward = relX * playerFwdX + relZ * playerFwdZ;

      // حذف خودکار خودروهای سبقت‌گرفته‌شده یا عبورکرده پس از خارج شدن از دید پشت خودرو
      if (actor.questionIdx < this.currentIdx && alongForward < -15 && distSq > 225) {
        this._removeTrafficActor(actor);
        continue;
      }

      if (actor.active && !actor.parked && this.mode === 'driving') {
        // خودرویی که حق تقدم ندارد باید پشت خط ایست منتظر عبور کامل خودروی ما بماند
        if (actor.waitForPlayerToClear && !actor.releasedAfterPlayer) {
          if (actor.questionIdx < prevIdx || (actor.questionIdx === prevIdx && playerClearedJunction)) {
            actor.releasedAfterPlayer = true;
            actor.mesh.userData?.setBraking?.(false);
          } else {
            actor.mesh.userData?.setBraking?.(true);
            actor.mesh.userData?.updateLights?.(elapsed);
            continue;
          }
        }

        if (actor.turnAfter === 'left' && actor.mesh.position.z >= actor.turnZ) {
          actor.dir.lerp(_tmpVec.set(1, 0, 0), 1 - Math.exp(-4.5 * dt)).normalize();
          actor.mesh.rotation.y = Math.atan2(-actor.dir.x, -actor.dir.z);
        }

        let spd = actor.keepAhead ? Math.max(actor.speed || 22.0, this.speed + 4.0) : (actor.speed || 9.0);

        // اگر خودروی دارای حق تقدم پس از عبور در خروجی هم‌مسیر ما قرار گرفت، با راهنمای راست به کنار برود و پارک کند
        if (actor.pullOverWing === 'negX' && actor.mesh.position.x <= actor.pullOverStartX) {
          actor.pullingOver = true;
          actor.mesh.userData?.setTurnSignal?.('right');
          const span = Math.abs(actor.pullOverParkX - actor.pullOverStartX);
          const t = THREE.MathUtils.clamp((actor.pullOverStartX - actor.mesh.position.x) / span, 0, 1);
          const ease = 0.5 - 0.5 * Math.cos(Math.PI * t);
          actor.mesh.position.z = THREE.MathUtils.lerp(actor.pullOverStartZ, actor.pullOverShoulderZ, ease);
          actor.mesh.rotation.y = Math.PI / 2 - Math.sin(Math.PI * t) * 0.28;
          spd = THREE.MathUtils.lerp(actor.speed || 11.0, 4.0, t * t);
          if (t >= 1) {
            actor.parked = true;
            actor.active = false;
            actor.mesh.rotation.y = Math.PI / 2;
            actor.mesh.userData?.setTurnSignal?.(null);
            actor.mesh.userData?.setBraking?.(true);
          }
        } else if (actor.pullOverWing === 'posX' && actor.mesh.position.x >= actor.pullOverStartX) {
          actor.pullingOver = true;
          actor.mesh.userData?.setTurnSignal?.('right');
          const span = Math.abs(actor.pullOverParkX - actor.pullOverStartX);
          const t = THREE.MathUtils.clamp((actor.mesh.position.x - actor.pullOverStartX) / span, 0, 1);
          const ease = 0.5 - 0.5 * Math.cos(Math.PI * t);
          actor.mesh.position.z = THREE.MathUtils.lerp(actor.pullOverStartZ, actor.pullOverShoulderZ, ease);
          actor.mesh.rotation.y = -Math.PI / 2 - Math.sin(Math.PI * t) * 0.28;
          spd = THREE.MathUtils.lerp(actor.speed || 11.0, 4.0, t * t);
          if (t >= 1) {
            actor.parked = true;
            actor.active = false;
            actor.mesh.rotation.y = -Math.PI / 2;
            actor.mesh.userData?.setTurnSignal?.(null);
            actor.mesh.userData?.setBraking?.(true);
          }
        }

        // اگر خودرو پشت سر بازیکن است و نزدیک می‌شود، متوقف شود تا هرگز از روی خودروی بازیکن رد نشود
        const isBehindClose = !actor.pullingOver && alongForward < -1.5 && distSq < 85;
        if (!isBehindClose && !actor.parked) {
          actor.mesh.position.addScaledVector(actor.dir, dt * spd);
          actor.mesh.userData?.spinWheels?.(dt * spd);
        }
      }
      actor.mesh.userData?.updateLights?.(elapsed);
    }

    this.playerCar.userData?.updateLights?.(elapsed);

    if (this.mode === 'menu' || this.mode === 'results') {
      const orbitA = elapsed * 0.18;
      _camGoalPos.set(
        this.carPos.x + Math.sin(orbitA) * 7.5,
        3.1,
        this.carPos.z + Math.cos(orbitA) * 7.5,
      );
      _camGoalLook.set(this.carPos.x, 1.1, this.carPos.z - 5);
      this.camera.position.lerp(_camGoalPos, 1 - Math.exp(-3 * dt));
      _curLookAt.lerp(_camGoalLook, 1 - Math.exp(-4 * dt));
      this.camera.lookAt(_curLookAt);
      this._emitSignal(null);
      return;
    }

    if (this.mode === 'driving') {
      if (this.wpIndex >= this.waypoints.length) {
        this.mode = 'results';
        this.callbacks.onRouteFinished?.();
        return;
      }

      let blockingWait = false;
      for (const ped of this.pedestrianActors) {
        if (ped.questionIdx === prevIdx && ped.active && !ped.cleared) {
          blockingWait = true;
          break;
        }
      }
      if (!blockingWait) {
        for (const actor of this.trafficActors) {
          if (actor.questionIdx !== prevIdx || !actor.active || actor.parked || actor.removed) continue;
          // فقط زمانی صبر کنیم که حق تقدم با خودروی دیگر باشد
          if (!actor.hasPriority) continue;
          if (actor.pullOverWing) {
            if (Math.abs(actor.mesh.position.z - actor.scenarioLocalZ) < 4.4) {
              blockingWait = true;
              break;
            }
          } else if (actor.junctionType === 'rightCar' && actor.mesh.position.x > -4.5) {
            blockingWait = true;
            break;
          } else if (actor.junctionType === 'leftCar' && actor.mesh.position.x < 4.5) {
            blockingWait = true;
            break;
          } else if (actor.junctionType === 'frontCar' && actor.mesh.position.z < actor.scenarioLocalZ + 5.5) {
            blockingWait = true;
            break;
          }
        }
      }

      if (this.yieldWaitTimer > 0 || blockingWait) {
        if (this.yieldWaitTimer > 0) this.yieldWaitTimer -= dt;
        this.speed = THREE.MathUtils.damp(this.speed, 0, 10, dt);
        this.playerCar.userData.setBraking(true);
        this.callbacks.onSpeedChange?.(0);
        return;
      }

      const wp = this.waypoints[this.wpIndex];
      const dx = wp.x - this.carPos.x;
      const dz = wp.z - this.carPos.z;
      const distToWp = Math.hypot(dx, dz);

      const curMeta = this.questionMeta[this.currentIdx];
      let distToTrigger = 999;
      if (curMeta) {
        const trigWp = this.waypoints[curMeta.triggerWpIdx];
        distToTrigger = Math.hypot(trigWp.x - this.carPos.x, trigWp.z - this.carPos.z);
      }

      const baseSpeed = (this.boostActive ? 32 : 17.5) * (wp.speedScale || 1);
      const desiredSpeed =
        distToTrigger < 12 ? Math.max(2.6, distToTrigger * 1.15) : baseSpeed;

      const isSlowing = desiredSpeed < this.speed - 0.5;
      this.playerCar.userData.setBraking(isSlowing);
      this.speed = THREE.MathUtils.damp(this.speed, desiredSpeed, 4.5, dt);

      const step = Math.min(distToWp, this.speed * dt);
      if (distToWp > 0.01) {
        this.carPos.x += (dx / distToWp) * step;
        this.carPos.z += (dz / distToWp) * step;

        // نگاه به ۶.۵ متر جلوتر روی مسیر برای چرخش بسیار روان و طبیعی فرمان
        const lookPt = this._getLookAheadTarget(6.5);
        const ldx = lookPt.x - this.carPos.x;
        const ldz = lookPt.z - this.carPos.z;
        if (Math.hypot(ldx, ldz) > 0.25) {
          const targetYaw = Math.atan2(-ldx, -ldz);
          const yawDiff = normalizeAngleDiff(targetYaw, this.carYaw);
          this.carYaw += yawDiff * (1 - Math.exp(-5.0 * dt));
        }
      }

      if (Math.abs(this.steerInput) > 0.01 && distToTrigger > 14 && (wp.speedScale ?? 1) >= 0.95) {
        this.manualLateral = THREE.MathUtils.clamp(
          this.manualLateral - this.steerInput * 3.8 * dt,
          -4.2,
          1.4,
        );
      } else {
        this.manualLateral = THREE.MathUtils.damp(this.manualLateral, 0, 4.5, dt);
      }

      const rightX = Math.cos(this.carYaw);
      const rightZ = -Math.sin(this.carYaw);
      let renderX = this.carPos.x + rightX * this.manualLateral;
      let renderZ = this.carPos.z + rightZ * this.manualLateral;

      for (const obs of this.obstacleVehicles) {
        let ox = obs.x;
        let oz = obs.z;
        if (obs.mesh) {
          obs.mesh.getWorldPosition(_tmpVec);
          ox = _tmpVec.x;
          oz = _tmpVec.z;
        }
        const odx = renderX - ox;
        const odz = renderZ - oz;
        const oDist = Math.hypot(odx, odz);
        const minSafe = obs.radius + 1.35;
        if (oDist < minSafe && oDist > 0.001) {
          const push = minSafe - oDist;
          renderX += (odx / oDist) * push;
          renderZ += (odz / oDist) * push;
        }
      }

      this.playerCar.position.set(renderX, 0, renderZ);
      this.playerCar.rotation.y = this.carYaw + this.steerInput * 0.08;
      this.playerCar.userData?.spinWheels?.(step);

      const activeSignal =
        wp.turnSignal || (this.steerInput > 0.1 ? 'left' : this.steerInput < -0.1 ? 'right' : null);
      this.playerCar.userData.setTurnSignal(activeSignal);
      this._emitSignal(activeSignal);

      const fwdX = -Math.sin(this.carYaw);
      const fwdZ = -Math.cos(this.carYaw);
      this.groundMesh.position.set(renderX + fwdX * 40, -0.18, renderZ + fwdZ * 40);
      this.mountainsGroup.position.set(renderX, 0, renderZ);
      this.sunLight.position.set(renderX + 24, 38, renderZ + 22);
      this.sunLight.target.position.set(renderX + fwdX * 12, 0, renderZ + fwdZ * 12);

      this.callbacks.onSpeedChange?.(Math.round(this.speed * 3.6));

      _camGoalPos.set(renderX - fwdX * 8.2, 3.55, renderZ - fwdZ * 8.2);
      _camGoalLook.set(renderX + fwdX * 14, 1.35, renderZ + fwdZ * 14);
      this.camera.position.lerp(_camGoalPos, 1 - Math.exp(-5.5 * dt));
      _curLookAt.lerp(_camGoalLook, 1 - Math.exp(-6.5 * dt));
      this.camera.lookAt(_curLookAt);

      if (distToWp <= 0.65) {
        if (wp.questionTriggerIdx !== null && wp.questionTriggerIdx === this.currentIdx) {
          this.speed = 0;
          this.boostActive = false;
          this.mode = 'question';
          this.playerCar.userData.setBraking(true);
          this.callbacks.onSpeedChange?.(0);
          this.wpIndex += 1;
          this.callbacks.onReachQuestion?.(this.currentIdx);
          return;
        }
        this.wpIndex += 1;
        if (this.wpIndex >= this.waypoints.length) {
          this.mode = 'results';
          this.callbacks.onRouteFinished?.();
        }
      }
    } else if (this.mode === 'question' || this.mode === 'feedback') {
      this.speed = THREE.MathUtils.damp(this.speed, 0, 8, dt);
      const meta = this.questionMeta[this.currentIdx];
      const q = this.deck[this.currentIdx];
      if (!meta) return;

      const { sx, sz, h, scenarioLocalZ } = meta;
      const fwdX = -Math.sin(h);
      const fwdZ = -Math.cos(h);

      if (this.cameraAltView) {
        const camW = localToWorld(sx, sz, h, LANE_RIGHT_X, scenarioLocalZ + 11.0);
        const lookW = localToWorld(sx, sz, h, 0.5, scenarioLocalZ - 2.0);
        _camGoalPos.set(camW.x, 1.85, camW.z);
        _camGoalLook.set(lookW.x, 2.1, lookW.z);
      } else if (q?.scenarioType === 'sign') {
        const camW = localToWorld(sx, sz, h, ROAD_WIDTH / 2 - 1.2, scenarioLocalZ + 9.2);
        const lookW = localToWorld(sx, sz, h, ROAD_WIDTH / 2 + 0.55, scenarioLocalZ + 1.5);
        _camGoalPos.set(camW.x, 2.35, camW.z);
        _camGoalLook.set(lookW.x, 2.45, lookW.z);
      } else if (q?.scenarioType === 'intersection' || q?.scenarioType === 'roundabout') {
        const camW = localToWorld(sx, sz, h, 0, scenarioLocalZ + 23.0);
        const lookW = localToWorld(sx, sz, h, 0, scenarioLocalZ - 1.5);
        _camGoalPos.set(camW.x, 15.0, camW.z);
        _camGoalLook.set(lookW.x, 0.3, lookW.z);
      } else if (q?.scenarioType === 'traffic_light') {
        const camW = localToWorld(sx, sz, h, LANE_RIGHT_X - 0.8, scenarioLocalZ + 12.5);
        const lookW = localToWorld(sx, sz, h, 1.4, scenarioLocalZ - 1.0);
        _camGoalPos.set(camW.x, 2.8, camW.z);
        _camGoalLook.set(lookW.x, 3.25, lookW.z);
      } else {
        _camGoalPos.set(this.playerCar.position.x - fwdX * 6.5, 3.2, this.playerCar.position.z - fwdZ * 6.5);
        const lookW = localToWorld(sx, sz, h, 0.5, scenarioLocalZ);
        _camGoalLook.set(lookW.x, 1.4, lookW.z);
      }

      this.camera.position.lerp(_camGoalPos, 1 - Math.exp(-5.5 * dt));
      _curLookAt.lerp(_camGoalLook, 1 - Math.exp(-5.5 * dt));
      this.camera.lookAt(_curLookAt);
    }
  }

  _extractWorldPose(obj) {
    const e = obj.matrixWorld.elements;
    return {
      x: e[12],
      z: e[14],
      yaw: Math.atan2(-e[2], e[0]),
    };
  }

  _draw2dCar(ctx, x, z, yaw, userData, elapsed, camX, camZ, camYaw, scale, cx, cy) {
    const dx = x - camX;
    const dz = z - camZ;
    const cosC = Math.cos(camYaw);
    const sinC = Math.sin(camYaw);
    const camRight = dx * cosC - dz * sinC;
    const camFwd = -dx * sinC - dz * cosC;
    const sx = cx + camRight * scale;
    const sy = cy - camFwd * scale;

    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(camYaw - yaw);

    const w = 1.9 * scale;
    const h = 4.3 * scale;
    const hexColor = `#${((userData?.bodyColor ?? 0xe2e8f0) >>> 0).toString(16).padStart(6, '0')}`;

    // سایه خودرو
    ctx.fillStyle = 'rgba(2, 6, 23, 0.45)';
    ctx.beginPath();
    traceRoundedRect(ctx, -w * 0.56, -h * 0.52 + 2, w * 1.12, h * 1.04, 6);
    ctx.fill();

    // بدنه
    ctx.fillStyle = hexColor;
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    traceRoundedRect(ctx, -w / 2, -h / 2, w, h, 5);
    ctx.fill();
    ctx.stroke();

    // شیشه جلو و عقب
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    traceRoundedRect(ctx, -w * 0.38, -h * 0.28, w * 0.76, h * 0.54, 3);
    ctx.fill();

    // سقف
    ctx.fillStyle = hexColor;
    ctx.beginPath();
    traceRoundedRect(ctx, -w * 0.34, -h * 0.14, w * 0.68, h * 0.34, 2);
    ctx.fill();

    // علامت تاکسی یا چراغ گردان امدادی
    if (userData?.isTaxi) {
      ctx.fillStyle = '#facc15';
      ctx.fillRect(-w * 0.18, -h * 0.04, w * 0.36, h * 0.1);
    }
    if (userData?.isEmergency) {
      const phase = Math.floor(elapsed * 6) % 2 === 0;
      ctx.fillStyle = phase ? '#ff2424' : '#7f1d1d';
      ctx.fillRect(-w * 0.28, -h * 0.05, w * 0.26, h * 0.1);
      ctx.fillStyle = phase ? '#1e3a8a' : '#3b82f6';
      ctx.fillRect(w * 0.02, -h * 0.05, w * 0.26, h * 0.1);
    }

    // چراغ جلو
    ctx.fillStyle = '#fef3c7';
    ctx.fillRect(-w * 0.38, -h * 0.51, w * 0.24, 3);
    ctx.fillRect(w * 0.14, -h * 0.51, w * 0.24, 3);

    // چراغ ترمز عقب
    ctx.fillStyle = userData?.isBraking ? '#ff2d2d' : '#991b1b';
    ctx.fillRect(-w * 0.38, h * 0.47, w * 0.24, 3.5);
    ctx.fillRect(w * 0.14, h * 0.47, w * 0.24, 3.5);

    // چراغ‌های راهنما
    const blinkOn = Math.floor(elapsed * 3.2) % 2 === 0;
    const sig = userData?.turnSignal;
    if (blinkOn && (sig === 'left' || sig === 'hazard')) {
      ctx.fillStyle = '#ffa500';
      ctx.beginPath();
      ctx.arc(-w * 0.45, -h * 0.44, 3.5, 0, Math.PI * 2);
      ctx.arc(-w * 0.45, h * 0.44, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
    if (blinkOn && (sig === 'right' || sig === 'hazard')) {
      ctx.fillStyle = '#ffa500';
      ctx.beginPath();
      ctx.arc(w * 0.45, -h * 0.44, 3.5, 0, Math.PI * 2);
      ctx.arc(w * 0.45, h * 0.44, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  _render2d(elapsed) {
    if (!this.ctx2d || !this.canvas2d) return;
    const ctx = this.ctx2d;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = this.canvas2d.width / dpr;
    const height = this.canvas2d.height / dpr;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // تعیین مرکز و زاویه دوربین متناسب با وضعیت آزمون
    let goalX = this.playerCar.position.x;
    let goalZ = this.playerCar.position.z;
    let goalYaw = this.carYaw;
    let goalScale = Math.max(10, Math.min(width, height) / 42);

    if (this.mode === 'menu' || this.mode === 'results') {
      goalX = LANE_RIGHT_X;
      goalZ = -10;
      goalYaw = 0;
      goalScale = Math.max(11, Math.min(width, height) / 36);
    } else if (this.mode === 'driving') {
      const fwdX = -Math.sin(this.carYaw);
      const fwdZ = -Math.cos(this.carYaw);
      goalX = this.playerCar.position.x + fwdX * 14;
      goalZ = this.playerCar.position.z + fwdZ * 14;
      goalYaw = this.carYaw;
      goalScale = Math.max(10, Math.min(width, height) / 44);
    } else if (this.mode === 'question' || this.mode === 'feedback') {
      const meta = this.questionMeta[this.currentIdx];
      const q = this.deck[this.currentIdx];
      if (meta) {
        const focusLocalZ =
          q?.scenarioType === 'intersection' || q?.scenarioType === 'roundabout'
            ? meta.scenarioLocalZ + 3
            : meta.scenarioLocalZ + 6;
        const fw = localToWorld(meta.sx, meta.sz, meta.h, 0, focusLocalZ);
        goalX = fw.x;
        goalZ = fw.z;
        goalYaw = meta.h;
        goalScale =
          q?.scenarioType === 'intersection' || q?.scenarioType === 'roundabout'
            ? Math.max(8, Math.min(width, height) / 52)
            : Math.max(10.5, Math.min(width, height) / 40);
        if (this.cameraAltView) {
          goalScale *= 1.25;
        }
      }
    }

    this.cam2dPos.x += (goalX - this.cam2dPos.x) * 0.16;
    this.cam2dPos.z += (goalZ - this.cam2dPos.z) * 0.16;
    this.cam2dYaw += normalizeAngleDiff(goalYaw, this.cam2dYaw) * 0.16;
    this.cam2dScale += (goalScale - this.cam2dScale) * 0.16;

    const camX = this.cam2dPos.x;
    const camZ = this.cam2dPos.z;
    const camYaw = this.cam2dYaw;
    const scale = this.cam2dScale;
    const cx = width * 0.5;
    const cy = this.mode === 'question' || this.mode === 'feedback' ? height * 0.34 : height * 0.56;

    const toScreen = (wx, wz) => {
      const dx = wx - camX;
      const dz = wz - camZ;
      const cosC = Math.cos(camYaw);
      const sinC = Math.sin(camYaw);
      const camRight = dx * cosC - dz * sinC;
      const camFwd = -dx * sinC - dz * cosC;
      return { x: cx + camRight * scale, y: cy - camFwd * scale };
    };

    // پس‌زمینه زمین
    ctx.fillStyle = '#334136';
    ctx.fillRect(0, 0, width, height);

    const maxRangeSq = 140 * 140;

    // ۱. کشیدن جاده‌ها، چهارراه‌ها و میادین
    for (const item of this.static2dRefs) {
      if (item.type !== 'road' && item.type !== 'square' && item.type !== 'roundabout') continue;
      const pose = this._extractWorldPose(item.obj);
      const wPos =
        item.lx !== undefined ? localToWorld(pose.x, pose.z, pose.yaw, item.lx, item.lz) : pose;
      const dSq = (wPos.x - camX) ** 2 + (wPos.z - camZ) ** 2;
      if (dSq > maxRangeSq) continue;

      const sp = toScreen(wPos.x, wPos.z);
      ctx.save();
      ctx.translate(sp.x, sp.y);
      ctx.rotate(camYaw - pose.yaw - (item.rotY || 0));

      if (item.type === 'road') {
        const rw = item.width * scale;
        const rl = item.length * scale;
        // جدول یا گاردریل
        if (item.roadStyle === 'highway') {
          ctx.fillStyle = '#cbd5e1';
          ctx.fillRect(-rw / 2 - 0.65 * scale, -rl / 2, 0.25 * scale, rl);
          ctx.fillRect(rw / 2 + 0.4 * scale, -rl / 2, 0.25 * scale, rl);
        } else {
          ctx.fillStyle = '#94a3b8';
          ctx.fillRect(-rw / 2 - 1.5 * scale, -rl / 2, 1.5 * scale, rl);
          ctx.fillRect(rw / 2, -rl / 2, 1.5 * scale, rl);
        }
        // آسفالت
        ctx.fillStyle = '#2b313c';
        ctx.fillRect(-rw / 2, -rl / 2, rw, rl);
        // خطوط حاشیه
        ctx.fillStyle = '#e2e8f0';
        ctx.fillRect(-rw / 2 + 0.35 * scale, -rl / 2, 0.22 * scale, rl);
        ctx.fillRect(rw / 2 - 0.57 * scale, -rl / 2, 0.22 * scale, rl);

        // خط‌کشی میانی
        if (item.lanes >= 4) {
          ctx.fillStyle = '#facc15';
          ctx.fillRect(-0.25 * scale, -rl / 2, 0.16 * scale, rl);
          ctx.fillRect(0.09 * scale, -rl / 2, 0.16 * scale, rl);
          ctx.fillStyle = '#f1f5f9';
          for (let y = -rl / 2 + 1.5 * scale; y < rl / 2; y += 7.5 * scale) {
            ctx.fillRect(-rw * 0.25, y, 0.2 * scale, 4 * scale);
            ctx.fillRect(rw * 0.25, y, 0.2 * scale, 4 * scale);
          }
        } else if (item.lineType === 'double_solid') {
          ctx.fillStyle = '#facc15';
          ctx.fillRect(-0.28 * scale, -rl / 2, 0.18 * scale, rl);
          ctx.fillRect(0.1 * scale, -rl / 2, 0.18 * scale, rl);
        } else if (item.lineType === 'solid') {
          ctx.fillStyle = '#f8fafc';
          ctx.fillRect(-0.12 * scale, -rl / 2, 0.24 * scale, rl);
        } else if (item.lineType === 'solid_and_dashed') {
          ctx.fillStyle = '#f8fafc';
          ctx.fillRect(-0.3 * scale, -rl / 2, 0.2 * scale, rl);
          for (let y = -rl / 2 + 1.5 * scale; y < rl / 2; y += 7.5 * scale) {
            ctx.fillRect(0.1 * scale, y, 0.2 * scale, 4 * scale);
          }
        } else {
          ctx.fillStyle = '#f8fafc';
          for (let y = -rl / 2 + 1.5 * scale; y < rl / 2; y += 7.5 * scale) {
            ctx.fillRect(-0.12 * scale, y, 0.24 * scale, 4 * scale);
          }
        }
      } else if (item.type === 'square') {
        const s = item.size * scale;
        ctx.fillStyle = '#2b313c';
        ctx.fillRect(-s / 2, -s / 2, s, s);
      } else if (item.type === 'roundabout') {
        ctx.fillStyle = '#2b313c';
        ctx.beginPath();
        ctx.arc(0, 0, (item.plazaR + 0.5) * scale, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#2d6a4f';
        ctx.beginPath();
        ctx.arc(0, 0, item.islandR * scale, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#e2e8f0';
        ctx.beginPath();
        ctx.arc(0, 0, 1.1 * scale, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // ۲. خطوط ایست، خط عابر پیاده و ساختمان‌ها و درختان
    for (const item of this.static2dRefs) {
      if (
        item.type !== 'stopLine' &&
        item.type !== 'crosswalk' &&
        item.type !== 'tree' &&
        item.type !== 'building'
      ) {
        continue;
      }
      const pose = this._extractWorldPose(item.obj);
      const wPos =
        item.lx !== undefined ? localToWorld(pose.x, pose.z, pose.yaw, item.lx, item.lz) : pose;
      const dSq = (wPos.x - camX) ** 2 + (wPos.z - camZ) ** 2;
      if (dSq > maxRangeSq) continue;

      const sp = toScreen(wPos.x, wPos.z);
      ctx.save();
      ctx.translate(sp.x, sp.y);
      ctx.rotate(camYaw - pose.yaw);

      if (item.type === 'stopLine') {
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect((-item.width * scale) / 2, -0.25 * scale, item.width * scale, 0.5 * scale);
      } else if (item.type === 'crosswalk') {
        const cw = item.width * scale;
        const cl = item.length * scale;
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(-cw * 0.46, cl * 0.36, cw * 0.92, 0.35 * scale);
        for (let sx = -cw * 0.44; sx < cw * 0.42; sx += 1.45 * scale) {
          ctx.fillRect(sx, -cl * 0.4, 0.85 * scale, cl * 0.65);
        }
      } else if (item.type === 'tree') {
        ctx.fillStyle = '#2d6a4f';
        ctx.beginPath();
        ctx.arc(0, 0, item.radius * scale, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#40916c';
        ctx.beginPath();
        ctx.arc(0.2 * scale, -0.2 * scale, item.radius * 0.68 * scale, 0, Math.PI * 2);
        ctx.fill();
      } else if (item.type === 'building') {
        const bw = item.w * scale;
        const bd = item.d * scale;
        ctx.fillStyle = `#${(item.color >>> 0).toString(16).padStart(6, '0')}`;
        ctx.fillRect(-bw / 2, -bd / 2, bw, bd);
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = 2;
        ctx.strokeRect(-bw / 2, -bd / 2, bw, bd);
      }
      ctx.restore();
    }

    // ۳. مثلث خطر، تابلوها و چراغ راهنمایی
    for (const item of this.static2dRefs) {
      if (item.type !== 'sign' && item.type !== 'trafficLight' && item.type !== 'triangle') continue;
      const pose = this._extractWorldPose(item.obj);
      const dSq = (pose.x - camX) ** 2 + (pose.z - camZ) ** 2;
      if (dSq > maxRangeSq) continue;

      const sp = toScreen(pose.x, pose.z);
      ctx.save();
      ctx.translate(sp.x, sp.y);

      if (item.type === 'triangle') {
        ctx.fillStyle = '#f97316';
        ctx.beginPath();
        ctx.moveTo(0, -0.7 * scale);
        ctx.lineTo(-0.65 * scale, 0.55 * scale);
        ctx.lineTo(0.65 * scale, 0.55 * scale);
        ctx.closePath();
        ctx.fill();
      } else if (item.type === 'sign') {
        const signCanvas = getSignCanvas(item.signKey);
        const size = Math.max(28, 2.2 * scale);
        ctx.fillStyle = 'rgba(15, 23, 42, 0.75)';
        ctx.beginPath();
        ctx.arc(0, 0, size * 0.56, 0, Math.PI * 2);
        ctx.fill();
        if (signCanvas) {
          ctx.drawImage(signCanvas, -size / 2, -size / 2, size, size);
        }
      } else if (item.type === 'trafficLight') {
        const state = item.obj.userData?.state || 'red';
        const blinkOn = Math.floor(elapsed * 2.2) % 2 === 0;
        const rOn = state === 'red' || (state === 'flashing_red' && blinkOn);
        const yOn = state === 'yellow' || (state === 'flashing_yellow' && blinkOn);
        const gOn = state === 'green';

        const boxW = Math.max(14, 1.1 * scale);
        const boxH = boxW * 2.4;
        ctx.fillStyle = '#0b0f17';
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        traceRoundedRect(ctx, -boxW / 2, -boxH / 2, boxW, boxH, 4);
        ctx.fill();
        ctx.stroke();

        const r = boxW * 0.28;
        ctx.fillStyle = rOn ? '#ff1e1e' : '#331111';
        ctx.beginPath();
        ctx.arc(0, -boxH * 0.28, r, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = yOn ? '#ffd000' : '#332808';
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = gOn ? '#10e848' : '#0a2b14';
        ctx.beginPath();
        ctx.arc(0, boxH * 0.28, r, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }

    // ۴. عابران پیاده
    for (const ped of this.pedestrianActors) {
      ped.mesh.getWorldPosition(_tmpActorWorld);
      const sp = toScreen(_tmpActorWorld.x, _tmpActorWorld.z);
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, Math.max(4, 0.45 * scale), 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // ۵. خودروهای ترافیک، پارک‌شده و میدان
    this.dynamicGroup.updateMatrixWorld(true);
    const drawnMeshes = new Set();

    for (const actor of this.trafficActors) {
      if (actor.removed) continue;
      drawnMeshes.add(actor.mesh);
      const pose = this._extractWorldPose(actor.mesh);
      const dSq = (pose.x - camX) ** 2 + (pose.z - camZ) ** 2;
      if (dSq > maxRangeSq) continue;
      this._draw2dCar(ctx, pose.x, pose.z, pose.yaw, actor.mesh.userData, elapsed, camX, camZ, camYaw, scale, cx, cy);
    }

    for (const obs of this.obstacleVehicles) {
      if (!obs.mesh || drawnMeshes.has(obs.mesh)) continue;
      drawnMeshes.add(obs.mesh);
      const pose = this._extractWorldPose(obs.mesh);
      const dSq = (pose.x - camX) ** 2 + (pose.z - camZ) ** 2;
      if (dSq > maxRangeSq) continue;
      this._draw2dCar(ctx, pose.x, pose.z, pose.yaw, obs.mesh.userData, elapsed, camX, camZ, camYaw, scale, cx, cy);
    }

    for (const prop of this.animatedProps) {
      if (prop.type === 'orbit' && prop.mesh && !drawnMeshes.has(prop.mesh)) {
        const pose = this._extractWorldPose(prop.mesh);
        const dSq = (pose.x - camX) ** 2 + (pose.z - camZ) ** 2;
        if (dSq > maxRangeSq) continue;
        this._draw2dCar(ctx, pose.x, pose.z, pose.yaw, prop.mesh.userData, elapsed, camX, camZ, camYaw, scale, cx, cy);
      }
    }

    // ۶. خودروی بازیکن
    this._draw2dCar(
      ctx,
      this.playerCar.position.x,
      this.playerCar.position.z,
      this.playerCar.rotation.y,
      this.playerCar.userData,
      elapsed,
      camX,
      camZ,
      camYaw,
      scale,
      cx,
      cy,
    );

    ctx.restore();
  }

  _handleResize() {
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    if (this.camera) {
      this.camera.aspect = width / height;
      this.camera.updateProjectionMatrix();
    }
    if (this.is2dFallback && this.canvas2d) {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.canvas2d.width = Math.max(1, Math.floor(width * dpr));
      this.canvas2d.height = Math.max(1, Math.floor(height * dpr));
      return;
    }
    if (!this.renderer || !this.camera) return;
    this.renderer.setSize(width, height);
  }

  dispose() {
    this.disposed = true;
    this._stopLoop();
    window.removeEventListener('resize', this._onResize);
    this._clearDynamicWorld();
    this.renderer?.dispose();
    if (this.canvas2d) {
      this.canvas2d.remove();
      this.canvas2d = null;
      this.ctx2d = null;
    }
  }
}
