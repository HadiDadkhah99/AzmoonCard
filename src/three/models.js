import * as THREE from 'three';
import {
  getContactShadowTexture,
  getSignTexture,
} from './textures.js';

const sharedMaterials = {
  rubber: new THREE.MeshStandardMaterial({ color: 0x161920, roughness: 0.88, metalness: 0.05 }),
  rim: new THREE.MeshStandardMaterial({ color: 0xd1d5db, roughness: 0.25, metalness: 0.88 }),
  chrome: new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.16, metalness: 0.94 }),
  darkTrim: new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.65, metalness: 0.15 }),
  pole: new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.3, metalness: 0.85 }),
  concrete: new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.92, metalness: 0.02 }),
  trunk: new THREE.MeshStandardMaterial({ color: 0x5c3d28, roughness: 0.9, metalness: 0.0 }),
  foliage1: new THREE.MeshStandardMaterial({ color: 0x2d6a4f, roughness: 0.82, metalness: 0.0 }),
  foliage2: new THREE.MeshStandardMaterial({ color: 0x40916c, roughness: 0.78, metalness: 0.0 }),
  headlight: new THREE.MeshStandardMaterial({
    color: 0xfffbeb,
    emissive: 0xfef3c7,
    emissiveIntensity: 1.3,
    roughness: 0.2,
  }),
};

function addContactShadow(group, width, depth, opacity = 0.5) {
  const geo = new THREE.PlaneGeometry(width, depth);
  const mat = new THREE.MeshBasicMaterial({
    map: getContactShadowTexture(),
    transparent: true,
    opacity,
    depthWrite: false,
  });
  const shadow = new THREE.Mesh(geo, mat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.015;
  group.add(shadow);
  return shadow;
}

/**
 * مدل سه‌بعدی خودروی چندبخشی با چراغ راهنمای مستقل چپ و راست، چراغ ترمز و چرخ‌های متحرک
 */
export function createCarModel({
  color = 0xf8fafc,
  isTaxi = false,
  isEmergency = false,
  isSoftwareGl = false,
  turnSignal = null, // 'left' | 'right' | 'hazard' | null
} = {}) {
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshPhysicalMaterial({
    color,
    roughness: 0.22,
    metalness: 0.35,
    clearcoat: 0.9,
    clearcoatRoughness: 0.12,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0f172a,
    roughness: 0.08,
    metalness: 0.1,
    clearcoat: 1.0,
    transparent: true,
    opacity: isSoftwareGl ? 0.65 : 0.82,
  });

  // ۱. شاسی اصلی
  const chassisShape = new THREE.Shape();
  chassisShape.moveTo(-2.15, 0.26);
  chassisShape.lineTo(2.15, 0.26);
  chassisShape.lineTo(2.18, 0.58);
  chassisShape.lineTo(1.95, 0.78);
  chassisShape.lineTo(1.22, 0.84);
  chassisShape.lineTo(-1.35, 0.86);
  chassisShape.lineTo(-2.08, 0.78);
  chassisShape.lineTo(-2.18, 0.52);
  chassisShape.closePath();

  const chassisGeo = new THREE.ExtrudeGeometry(chassisShape, {
    depth: 1.72,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.05,
    bevelSegments: 2,
  });
  chassisGeo.center();
  chassisGeo.rotateY(Math.PI / 2);
  const chassis = new THREE.Mesh(chassisGeo, bodyMat);
  chassis.position.y = 0.56;
  chassis.castShadow = !isSoftwareGl;
  chassis.receiveShadow = !isSoftwareGl;
  group.add(chassis);

  // ۲. کابین شیشه‌ای
  const cabinShape = new THREE.Shape();
  cabinShape.moveTo(-1.18, 0);
  cabinShape.lineTo(1.06, 0);
  cabinShape.lineTo(0.62, 0.54);
  cabinShape.lineTo(-0.78, 0.54);
  cabinShape.closePath();

  const cabinGeo = new THREE.ExtrudeGeometry(cabinShape, {
    depth: 1.44,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.04,
    bevelSegments: 2,
  });
  cabinGeo.center();
  cabinGeo.rotateY(Math.PI / 2);
  const cabin = new THREE.Mesh(cabinGeo, glassMat);
  cabin.position.set(0, 1.12, 0.1);
  cabin.castShadow = !isSoftwareGl;
  group.add(cabin);

  // ۳. سقف
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.46, 0.07, 1.44), bodyMat);
  roof.position.set(0, 1.42, 0.14);
  group.add(roof);

  // ۴. سپرها و جلوپنجره
  const bumperGeo = new THREE.BoxGeometry(1.82, 0.22, 0.14);
  const frontBumper = new THREE.Mesh(bumperGeo, sharedMaterials.darkTrim);
  frontBumper.position.set(0, 0.34, -2.2);
  const rearBumper = new THREE.Mesh(bumperGeo, sharedMaterials.darkTrim);
  rearBumper.position.set(0, 0.34, 2.2);
  const grille = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.18, 0.06), sharedMaterials.chrome);
  grille.position.set(0, 0.56, -2.23);
  group.add(frontBumper, rearBumper, grille);

  // ۵. چراغ‌های جلو و چراغ ترمز عقب (دارای حالت روشن‌تر هنگام ترمز)
  const lampGeo = new THREE.BoxGeometry(0.32, 0.14, 0.08);
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0xb91c1c,
    emissive: 0xdc2626,
    emissiveIntensity: 0.9,
    roughness: 0.25,
    toneMapped: false,
  });
  [-0.58, 0.58].forEach((x) => {
    const hl = new THREE.Mesh(lampGeo, sharedMaterials.headlight);
    hl.position.set(x, 0.6, -2.21);
    const tl = new THREE.Mesh(lampGeo, tailMat);
    tl.position.set(x, 0.62, 2.21);
    group.add(hl, tl);
  });

  // ۷. آینه‌های بغل
  const mirrorGeo = new THREE.BoxGeometry(0.18, 0.11, 0.14);
  [-0.96, 0.96].forEach((x) => {
    const mirror = new THREE.Mesh(mirrorGeo, bodyMat);
    mirror.position.set(x, 0.96, -0.62);
    group.add(mirror);
  });

  // ۸. چراغ‌های راهنمای مستقل چپ و راست (جلو، عقب و آینه بغل)
  const leftBlinkerMat = new THREE.MeshStandardMaterial({
    color: 0x452203,
    emissive: 0xffa500,
    emissiveIntensity: 0.0,
    roughness: 0.2,
    toneMapped: false,
  });
  const rightBlinkerMat = new THREE.MeshStandardMaterial({
    color: 0x452203,
    emissive: 0xffa500,
    emissiveIntensity: 0.0,
    roughness: 0.2,
    toneMapped: false,
  });

  const cornerBlinkerGeo = new THREE.BoxGeometry(0.16, 0.15, 0.16);
  const sideBlinkerGeo = new THREE.BoxGeometry(0.08, 0.06, 0.12);

  // سمت چپ خودرو (در جهت -Z، سمت چپ برابر با -X است)
  const lbFront = new THREE.Mesh(cornerBlinkerGeo, leftBlinkerMat);
  lbFront.position.set(-0.84, 0.61, -2.2);
  const lbRear = new THREE.Mesh(cornerBlinkerGeo, leftBlinkerMat);
  lbRear.position.set(-0.84, 0.62, 2.2);
  const lbMirror = new THREE.Mesh(sideBlinkerGeo, leftBlinkerMat);
  lbMirror.position.set(-1.02, 0.96, -0.62);

  // سمت راست خودرو (+X)
  const rbFront = new THREE.Mesh(cornerBlinkerGeo, rightBlinkerMat);
  rbFront.position.set(0.84, 0.61, -2.2);
  const rbRear = new THREE.Mesh(cornerBlinkerGeo, rightBlinkerMat);
  rbRear.position.set(0.84, 0.62, 2.2);
  const rbMirror = new THREE.Mesh(sideBlinkerGeo, rightBlinkerMat);
  rbMirror.position.set(1.02, 0.96, -0.62);

  group.add(lbFront, lbRear, lbMirror, rbFront, rbRear, rbMirror);

  // ۹. چهار چرخ مرکب
  const wheels = [];
  const tireGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 20);
  tireGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.255, 12);
  rimGeo.rotateZ(Math.PI / 2);

  const wheelPositions = [
    [-0.9, 0.34, -1.35],
    [0.9, 0.34, -1.35],
    [-0.9, 0.34, 1.35],
    [0.9, 0.34, 1.35],
  ];
  for (const [wx, wy, wz] of wheelPositions) {
    const wGroup = new THREE.Group();
    wGroup.position.set(wx, wy, wz);
    wGroup.add(new THREE.Mesh(tireGeo, sharedMaterials.rubber));
    wGroup.add(new THREE.Mesh(rimGeo, sharedMaterials.rim));
    group.add(wGroup);
    wheels.push(wGroup);
  }

  // ۱۰. تاکسی یا چراغ گردان امدادی
  let emergencyLenses = null;
  if (isTaxi) {
    const taxiSign = new THREE.Mesh(
      new THREE.BoxGeometry(0.54, 0.18, 0.24),
      new THREE.MeshStandardMaterial({
        color: 0xfef08a,
        emissive: 0xfacc15,
        emissiveIntensity: 0.7,
        roughness: 0.3,
      }),
    );
    taxiSign.position.set(0, 1.54, 0.1);
    group.add(taxiSign);
  }

  if (isEmergency) {
    const barBase = new THREE.Mesh(
      new THREE.BoxGeometry(0.96, 0.08, 0.24),
      sharedMaterials.darkTrim,
    );
    barBase.position.set(0, 1.48, 0.12);
    group.add(barBase);

    const redBeaconMat = new THREE.MeshStandardMaterial({
      color: 0xff1a1a,
      emissive: 0xff1a1a,
      emissiveIntensity: 1.2,
      roughness: 0.15,
      toneMapped: false,
    });
    const blueBeaconMat = new THREE.MeshStandardMaterial({
      color: 0x2563eb,
      emissive: 0x3b82f6,
      emissiveIntensity: 1.2,
      roughness: 0.15,
      toneMapped: false,
    });
    const leftBeacon = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.12, 0.2), redBeaconMat);
    leftBeacon.position.set(-0.28, 1.56, 0.12);
    const rightBeacon = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.12, 0.2), blueBeaconMat);
    rightBeacon.position.set(0.28, 1.56, 0.12);
    group.add(leftBeacon, rightBeacon);
    emergencyLenses = { redBeaconMat, blueBeaconMat };
  }

  addContactShadow(group, 2.4, 4.9, 0.52);

  group.userData = {
    wheels,
    emergencyLenses,
    turnSignal,
    bodyColor: color,
    isTaxi,
    isEmergency,
    isBraking: false,
    setTurnSignal(sig) {
      this.turnSignal = sig;
    },
    setBraking(braking) {
      this.isBraking = !!braking;
      tailMat.emissiveIntensity = braking ? 2.2 : 0.75;
    },
    updateLights(elapsed) {
      const blinkOn = Math.floor(elapsed * 3.2) % 2 === 0;
      const showLeft = this.turnSignal === 'left' || this.turnSignal === 'hazard';
      const showRight = this.turnSignal === 'right' || this.turnSignal === 'hazard';

      leftBlinkerMat.color.setHex(showLeft && blinkOn ? 0xffb300 : 0x452203);
      leftBlinkerMat.emissiveIntensity = showLeft && blinkOn ? 1.4 : 0.0;

      rightBlinkerMat.color.setHex(showRight && blinkOn ? 0xffb300 : 0x452203);
      rightBlinkerMat.emissiveIntensity = showRight && blinkOn ? 1.4 : 0.0;

      if (emergencyLenses) {
        const phase = Math.floor(elapsed * 6) % 2 === 0;
        emergencyLenses.redBeaconMat.emissiveIntensity = phase ? 1.6 : 0.1;
        emergencyLenses.blueBeaconMat.emissiveIntensity = phase ? 0.1 : 1.6;
      }
    },
    spinWheels(dist) {
      const angle = dist / 0.34;
      for (const w of wheels) w.rotation.x -= angle;
    },
  };

  return group;
}

function normalizeShapeUVs(geo) {
  geo.computeBoundingBox();
  const min = geo.boundingBox.min;
  const max = geo.boundingBox.max;
  const spanX = max.x - min.x || 1;
  const spanY = max.y - min.y || 1;
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    uv.setXY(i, (x - min.x) / spanX, (y - min.y) / spanY);
  }
  uv.needsUpdate = true;
}

function createSignPlateShape(shapeType) {
  const s = new THREE.Shape();
  const r = 0.72;

  if (shapeType === 'octagon') {
    for (let i = 0; i < 8; i++) {
      const a = Math.PI / 8 + (i * Math.PI) / 4;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i === 0) s.moveTo(x, y);
      else s.lineTo(x, y);
    }
    s.closePath();
  } else if (shapeType === 'triangle') {
    s.moveTo(0, r * 1.05);
    s.lineTo(-r * 1.05, -r * 0.85);
    s.lineTo(r * 1.05, -r * 0.85);
    s.closePath();
  } else if (shapeType === 'inverted_triangle') {
    s.moveTo(0, -r * 1.05);
    s.lineTo(-r * 1.05, r * 0.85);
    s.lineTo(r * 1.05, r * 0.85);
    s.closePath();
  } else if (shapeType === 'rect') {
    s.moveTo(-r * 0.92, -r * 0.92);
    s.lineTo(r * 0.92, -r * 0.92);
    s.lineTo(r * 0.92, r * 0.92);
    s.lineTo(-r * 0.92, r * 0.92);
    s.closePath();
  } else {
    s.absarc(0, 0, r, 0, Math.PI * 2, false);
  }
  return s;
}

/**
 * تابلوی راهنمایی سه‌بعدی با میله پشت صفحه (هرگز روی صفحه تابلو نمی‌افتد)
 */
export function createSignPostModel(signKey, shapeType = 'circle', isSoftwareGl = false) {
  const group = new THREE.Group();

  // ۱. پایه بتنی زمینی
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.24, 0.22, 12),
    sharedMaterials.concrete,
  );
  base.position.set(0, 0.11, -0.09);
  group.add(base);

  // ۲. میله فلزی کاملاً پشت صفحه تابلو (در z = -0.09)
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.055, 0.055, 2.85, 12),
    sharedMaterials.pole,
  );
  pole.position.set(0, 1.48, -0.09);
  pole.castShadow = !isSoftwareGl;
  group.add(pole);

  // ۳. بست اتصال پشت تابلو
  const clamp = new THREE.Mesh(
    new THREE.BoxGeometry(0.16, 0.36, 0.08),
    sharedMaterials.darkTrim,
  );
  clamp.position.set(0, 2.85, -0.04);
  group.add(clamp);

  // ۴. صفحه پشتی فلزی پخ‌خورده (در z = 0..0.04)
  const plateShape = createSignPlateShape(shapeType);
  const backGeo = new THREE.ExtrudeGeometry(plateShape, {
    depth: 0.035,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.012,
    bevelSegments: 1,
  });
  const backMesh = new THREE.Mesh(backGeo, sharedMaterials.pole);
  backMesh.position.set(0, 2.9, 0.0);
  backMesh.castShadow = !isSoftwareGl;
  group.add(backMesh);

  // ۵. روی تابلو کاملاً در جلوی صفحه (در z = +0.055)
  const faceGeo = new THREE.ShapeGeometry(plateShape, 24);
  normalizeShapeUVs(faceGeo);
  const faceMat = new THREE.MeshStandardMaterial({
    map: getSignTexture(signKey),
    roughness: 0.38,
    metalness: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const faceMesh = new THREE.Mesh(faceGeo, faceMat);
  faceMesh.position.set(0, 2.9, 0.056);
  group.add(faceMesh);

  addContactShadow(group, 0.9, 0.9, 0.38);
  return group;
}

/**
 * چراغ راهنمایی سه‌رنگ سه‌بعدی با رنگ‌های خالص قرمز، زرد و سبز (بدون رنگ‌پریدگی ACES)
 */
export function createTrafficLightModel(initialState = 'red', isSoftwareGl = false) {
  const group = new THREE.Group();

  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22, 0.28, 0.24, 12),
    sharedMaterials.concrete,
  );
  base.position.y = 0.12;
  group.add(base);

  const mast = new THREE.Mesh(
    new THREE.CylinderGeometry(0.09, 0.11, 5.2, 12),
    sharedMaterials.pole,
  );
  mast.position.y = 2.7;
  mast.castShadow = !isSoftwareGl;
  group.add(mast);

  const arm = new THREE.Mesh(
    new THREE.CylinderGeometry(0.065, 0.075, 4.4, 10),
    sharedMaterials.pole,
  );
  arm.rotation.z = Math.PI / 2;
  arm.position.set(-2.1, 5.05, 0);
  group.add(arm);

  // بدنه تیره با کنتراست بالا برای دیده شدن بهتر رنگ‌ها
  const housingMat = new THREE.MeshStandardMaterial({
    color: 0x0b0f17,
    roughness: 0.75,
    metalness: 0.2,
  });
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.76, 1.88, 0.48), housingMat);
  box.position.set(-3.4, 4.75, 0);
  box.castShadow = !isSoftwareGl;
  group.add(box);

  // لنزهای سه‌رنگ خالص (toneMapped: false برای حفظ رنگ قرمز/زرد/سبز خالص)
  const lensGeo = new THREE.CircleGeometry(0.22, 24);
  const redMat = new THREE.MeshBasicMaterial({ color: 0x2b0a0a, toneMapped: false });
  const yellowMat = new THREE.MeshBasicMaterial({ color: 0x2b1d04, toneMapped: false });
  const greenMat = new THREE.MeshBasicMaterial({ color: 0x072612, toneMapped: false });

  const redLens = new THREE.Mesh(lensGeo, redMat);
  redLens.position.set(-3.4, 5.32, 0.25);
  const yellowLens = new THREE.Mesh(lensGeo, yellowMat);
  yellowLens.position.set(-3.4, 4.75, 0.25);
  const greenLens = new THREE.Mesh(lensGeo, greenMat);
  greenLens.position.set(-3.4, 4.18, 0.25);
  group.add(redLens, yellowLens, greenLens);

  // سایبان بالای هر لنز
  const visorGeo = new THREE.CylinderGeometry(0.25, 0.25, 0.28, 16, 1, true, 0, Math.PI);
  visorGeo.rotateZ(Math.PI / 2);
  visorGeo.rotateY(Math.PI / 2);
  [5.35, 4.78, 4.21].forEach((vy) => {
    const visor = new THREE.Mesh(visorGeo, housingMat);
    visor.position.set(-3.4, vy, 0.3);
    group.add(visor);
  });

  group.userData = {
    state: initialState,
    updateLight(timeSec) {
      const blinkOn = Math.floor(timeSec * 2.2) % 2 === 0;
      const redActive = this.state === 'red' || (this.state === 'flashing_red' && blinkOn);
      const yellowActive = this.state === 'yellow' || (this.state === 'flashing_yellow' && blinkOn);
      const greenActive = this.state === 'green';

      redMat.color.setHex(redActive ? 0xff1e1e : 0x260909);
      yellowMat.color.setHex(yellowActive ? 0xffd000 : 0x261a05);
      greenMat.color.setHex(greenActive ? 0x10e848 : 0x072410);
    },
  };
  group.userData.updateLight(0);

  return group;
}

export function createPedestrianModel(shirtColor = 0x38bdf8) {
  const group = new THREE.Group();
  const pantsMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85 });
  const shirtMat = new THREE.MeshStandardMaterial({ color: shirtColor, roughness: 0.7 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xf1c27d, roughness: 0.7 });

  const legGeo = new THREE.CapsuleGeometry(0.075, 0.48, 4, 8);
  const leftHip = new THREE.Group();
  leftHip.position.set(-0.1, 0.68, 0);
  const leftLeg = new THREE.Mesh(legGeo, pantsMat);
  leftLeg.position.y = -0.32;
  leftHip.add(leftLeg);

  const rightHip = new THREE.Group();
  rightHip.position.set(0.1, 0.68, 0);
  const rightLeg = new THREE.Mesh(legGeo, pantsMat);
  rightLeg.position.y = -0.32;
  rightHip.add(rightLeg);

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 0.44, 4, 8), shirtMat);
  torso.position.set(0, 1.04, 0);

  const armGeo = new THREE.CapsuleGeometry(0.055, 0.36, 4, 6);
  const leftShoulder = new THREE.Group();
  leftShoulder.position.set(-0.24, 1.24, 0);
  const leftArm = new THREE.Mesh(armGeo, shirtMat);
  leftArm.position.y = -0.22;
  leftShoulder.add(leftArm);

  const rightShoulder = new THREE.Group();
  rightShoulder.position.set(0.24, 1.24, 0);
  const rightArm = new THREE.Mesh(armGeo, shirtMat);
  rightArm.position.y = -0.22;
  rightShoulder.add(rightArm);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), skinMat);
  head.position.set(0, 1.56, 0);

  group.add(leftHip, rightHip, leftShoulder, rightShoulder, torso, head);
  addContactShadow(group, 0.65, 0.65, 0.35);

  const phaseOffset = Math.random() * Math.PI * 2;
  group.userData = {
    updateWalk(elapsed, isWalking) {
      if (!isWalking) {
        leftHip.rotation.x = 0;
        rightHip.rotation.x = 0;
        leftShoulder.rotation.x = 0;
        rightShoulder.rotation.x = 0;
        torso.position.y = 1.04;
        return;
      }
      const swing = Math.sin(elapsed * 7.5 + phaseOffset) * 0.52;
      leftHip.rotation.x = swing;
      rightHip.rotation.x = -swing;
      leftShoulder.rotation.x = -swing * 0.7;
      rightShoulder.rotation.x = swing * 0.7;
      torso.position.y = 1.04 + Math.abs(Math.sin(elapsed * 7.5 + phaseOffset)) * 0.03;
    },
  };

  return group;
}

export function createTreeModel(scale = 1) {
  const group = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.22, 1.6, 8), sharedMaterials.trunk);
  trunk.position.y = 0.8;

  const crown1 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.05, 0), sharedMaterials.foliage1);
  crown1.position.y = 2.1;
  const crown2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.78, 0), sharedMaterials.foliage2);
  crown2.position.set(0.25, 2.85, -0.15);

  group.add(trunk, crown1, crown2);
  group.scale.setScalar(scale);
  return group;
}

export function createEmergencyTriangleModel() {
  const group = new THREE.Group();
  const triMat = new THREE.MeshStandardMaterial({
    color: 0xf97316,
    emissive: 0xea580c,
    emissiveIntensity: 0.9,
    roughness: 0.3,
  });
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.06, 0.22), sharedMaterials.darkTrim);
  base.position.y = 0.03;

  const shape = new THREE.Shape();
  shape.moveTo(0, 0.72);
  shape.lineTo(-0.42, 0);
  shape.lineTo(0.42, 0);
  shape.closePath();

  const hole = new THREE.Path();
  hole.moveTo(0, 0.46);
  hole.lineTo(-0.22, 0.1);
  hole.lineTo(0.22, 0.1);
  hole.closePath();
  shape.holes.push(hole);

  const triGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.04, bevelEnabled: false });
  const tri = new THREE.Mesh(triGeo, triMat);
  tri.position.set(0, 0.05, -0.02);

  group.add(base, tri);
  return group;
}

export function createBuildingModel(w, h, d, wallColor = 0x334155) {
  const group = new THREE.Group();
  const wallMat = new THREE.MeshStandardMaterial({ color: wallColor, roughness: 0.88, metalness: 0.05 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.9 });
  const winMat = new THREE.MeshStandardMaterial({
    color: 0xfde68a,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.25,
    roughness: 0.3,
  });

  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
  body.position.y = h / 2;
  const parapet = new THREE.Mesh(new THREE.BoxGeometry(w + 0.3, 0.35, d + 0.3), roofMat);
  parapet.position.y = h + 0.17;
  group.add(body, parapet);

  const floors = Math.max(1, Math.floor(h / 3.2));
  const winBandGeo = new THREE.BoxGeometry(w + 0.06, 0.9, d * 0.78);
  for (let f = 0; f < floors; f++) {
    const band = new THREE.Mesh(winBandGeo, winMat);
    band.position.y = 2.0 + f * 3.1;
    group.add(band);
  }
  return group;
}
