import * as THREE from 'three';
import type { ArenaObstacle, TeamId, UnitClassId, WeaponKind } from '../../shared/types';
import type { ProceduralTextureSet } from './textures';

export interface CharacterRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  upperBodyPivot: THREE.Group;
  headPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  leftArmPivot: THREE.Group;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  shieldMesh: THREE.Group;
  weaponMeshes: Record<WeaponKind, THREE.Group>;
  slashArcMesh: THREE.Mesh;
  contactShadow: THREE.Mesh;
  armorMaterials: THREE.MeshStandardMaterial[];
  capeMesh: THREE.Mesh;
  spearPennant?: THREE.Mesh;
  currentWeapon: WeaponKind;
}

export interface HorseRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  upperLegs: THREE.Group[];
  lowerLegs: THREE.Group[];
  tailPivot: THREE.Group;
  maneLocks: THREE.Mesh[];
  headPivot: THREE.Group;
  contactShadow: THREE.Mesh;
}

function createWeaponMesh(
  kind: WeaponKind,
  team: TeamId,
  steelMat: THREE.MeshStandardMaterial,
  darkIronMat: THREE.MeshStandardMaterial,
  goldMat: THREE.MeshStandardMaterial,
  leatherMat: THREE.MeshStandardMaterial,
  woodMat: THREE.MeshStandardMaterial,
): { group: THREE.Group; pennant?: THREE.Mesh } {
  const g = new THREE.Group();
  let pennant: THREE.Mesh | undefined;

  if (kind === 'sword' || kind === 'dagger') {
    const scale = kind === 'dagger' ? 0.62 : 1.0;
    // Tapered double-edged blade with dark fuller groove
    const bladeShape = new THREE.Shape();
    bladeShape.moveTo(-0.032 * scale, 0);
    bladeShape.lineTo(0.032 * scale, 0);
    bladeShape.lineTo(0.022 * scale, 0.88 * scale);
    bladeShape.lineTo(0, 1.06 * scale);
    bladeShape.lineTo(-0.022 * scale, 0.88 * scale);
    bladeShape.closePath();
    const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
      depth: 0.014 * scale,
      bevelEnabled: true,
      bevelThickness: 0.004,
      bevelSize: 0.004,
      bevelSegments: 1,
    });
    const blade = new THREE.Mesh(bladeGeo, steelMat);
    blade.position.set(0, 0.1 * scale, -0.007 * scale);
    blade.castShadow = true;

    const fuller = new THREE.Mesh(new THREE.BoxGeometry(0.014 * scale, 0.66 * scale, 0.024 * scale), darkIronMat);
    fuller.position.y = 0.45 * scale;

    // Curved S-style crossguard
    const guardCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.15 * scale, 0.11 * scale, 0),
      new THREE.Vector3(-0.07 * scale, 0.09 * scale, 0),
      new THREE.Vector3(0.07 * scale, 0.09 * scale, 0),
      new THREE.Vector3(0.15 * scale, 0.11 * scale, 0),
    ]);
    const guard = new THREE.Mesh(new THREE.TubeGeometry(guardCurve, 12, 0.018 * scale, 6, false), goldMat);
    guard.castShadow = true;

    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.02 * scale, 0.022 * scale, 0.19 * scale, 8), leatherMat);
    grip.position.y = 0.0;
    const pommel = new THREE.Mesh(new THREE.OctahedronGeometry(0.036 * scale), goldMat);
    pommel.scale.set(1, 0.85, 0.65);
    pommel.position.y = -0.11 * scale;
    g.add(blade, fuller, guard, grip, pommel);
  } else if (kind === 'greatsword') {
    const bladeShape = new THREE.Shape();
    bladeShape.moveTo(-0.052, 0);
    bladeShape.lineTo(0.052, 0);
    bladeShape.lineTo(0.036, 1.38);
    bladeShape.lineTo(0, 1.66);
    bladeShape.lineTo(-0.036, 1.38);
    bladeShape.closePath();
    const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
      depth: 0.02,
      bevelEnabled: true,
      bevelThickness: 0.005,
      bevelSize: 0.005,
      bevelSegments: 1,
    });
    const blade = new THREE.Mesh(bladeGeo, steelMat);
    blade.position.set(0, 0.21, -0.01);
    blade.castShadow = true;

    const fuller = new THREE.Mesh(new THREE.BoxGeometry(0.02, 1.02, 0.032), darkIronMat);
    fuller.position.y = 0.78;
    // Zweihander parrying hooks
    const hookL = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.11, 5), darkIronMat);
    hookL.position.set(-0.06, 0.45, 0);
    hookL.rotation.z = 1.1;
    const hookR = hookL.clone();
    hookR.position.x = 0.06;
    hookR.rotation.z = -1.1;

    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.044, 0.055), darkIronMat);
    guard.position.y = 0.2;
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.029, 0.39, 8), leatherMat);
    grip.position.y = 0.0;
    const pommel = new THREE.Mesh(new THREE.DodecahedronGeometry(0.048), goldMat);
    pommel.position.y = -0.21;
    g.add(blade, fuller, hookL, hookR, guard, grip, pommel);
  } else if (kind === 'spear') {
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.025, 2.85, 8), woodMat);
    shaft.position.y = 0.96;
    shaft.castShadow = true;
    // Leather grip wrap
    const wrap = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.42, 8), leatherMat);
    wrap.position.y = 0.1;
    // Iron socket + side lugs
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.029, 0.18, 8), darkIronMat);
    collar.position.y = 2.34;
    const tipShape = new THREE.Shape();
    tipShape.moveTo(-0.055, 0);
    tipShape.lineTo(0.055, 0);
    tipShape.lineTo(0.042, 0.14);
    tipShape.lineTo(0, 0.48);
    tipShape.lineTo(-0.042, 0.14);
    tipShape.closePath();
    const tip = new THREE.Mesh(
      new THREE.ExtrudeGeometry(tipShape, { depth: 0.016, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004 }),
      steelMat,
    );
    tip.position.set(0, 2.41, -0.008);
    tip.castShadow = true;
    // Swallowtail heraldic pennant beneath spearhead
    const penShape = new THREE.Shape();
    penShape.moveTo(0, 0);
    penShape.lineTo(0.46, -0.06);
    penShape.lineTo(0.32, -0.14);
    penShape.lineTo(0.46, -0.22);
    penShape.lineTo(0, -0.22);
    penShape.closePath();
    const penMat = new THREE.MeshStandardMaterial({
      color: team === 'valoria' ? 0x224b94 : 0x8f2222,
      roughness: 0.85,
      side: THREE.DoubleSide,
    });
    pennant = new THREE.Mesh(new THREE.ShapeGeometry(penShape), penMat);
    pennant.position.set(0.025, 2.28, 0);
    const butt = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.16, 6), darkIronMat);
    butt.position.y = -0.49;
    butt.rotation.x = Math.PI;
    g.add(shaft, wrap, collar, tip, pennant, butt);
  } else if (kind === 'bow') {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, -0.62, -0.17),
      new THREE.Vector3(0, -0.44, 0.06),
      new THREE.Vector3(0, -0.18, 0.18),
      new THREE.Vector3(0, 0, 0.19),
      new THREE.Vector3(0, 0.18, 0.18),
      new THREE.Vector3(0, 0.44, 0.06),
      new THREE.Vector3(0, 0.62, -0.17),
    ]);
    const limb = new THREE.Mesh(new THREE.TubeGeometry(curve, 22, 0.023, 7, false), woodMat);
    limb.castShadow = true;
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.031, 0.031, 0.16, 8), leatherMat);
    grip.position.set(0, 0, 0.19);
    const tipTop = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.09, 6), goldMat);
    tipTop.position.set(0, 0.64, -0.2);
    tipTop.rotation.x = -0.7;
    const tipBot = tipTop.clone();
    tipBot.position.y = -0.64;
    tipBot.rotation.x = Math.PI + 0.7;
    const stringMat = new THREE.MeshBasicMaterial({ color: 0xe6dcc6 });
    const bowstring = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 1.24, 4), stringMat);
    bowstring.position.set(0, 0, -0.17);
    const nockArrow = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.76, 5), woodMat);
    nockArrow.rotation.x = Math.PI / 2;
    nockArrow.position.set(0, 0.02, 0.2);
    const fletch = new THREE.Mesh(
      new THREE.BoxGeometry(0.055, 0.006, 0.14),
      new THREE.MeshStandardMaterial({ color: 0xebe6db, roughness: 0.9 }),
    );
    fletch.position.set(0, 0.02, -0.12);
    g.add(limb, grip, tipTop, tipBot, bowstring, nockArrow, fletch);
  }

  return { group: g, pennant };
}

export function createCharacterRig(
  team: TeamId,
  classId: UnitClassId,
  textures: ProceduralTextureSet,
): CharacterRig {
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const primaryColor = team === 'valoria' ? 0x1e3f7a : 0x7c1f21;
  const trimColor = team === 'valoria' ? 0xdcb455 : 0xd0c4af;

  const clothMat = new THREE.MeshStandardMaterial({
    color: primaryColor,
    bumpMap: textures.clothWeave,
    bumpScale: 0.015,
    roughness: 0.88,
    metalness: 0.04,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: trimColor,
    roughness: 0.28,
    metalness: 0.84,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0xc8cfd6,
    map: textures.hammeredSteel,
    bumpMap: textures.steelBump,
    bumpScale: 0.018,
    roughness: 0.24,
    metalness: 0.92,
  });
  const darkIronMat = new THREE.MeshStandardMaterial({
    color: 0x454a52,
    bumpMap: textures.steelBump,
    bumpScale: 0.02,
    roughness: 0.44,
    metalness: 0.8,
  });
  const mailMat = new THREE.MeshStandardMaterial({
    color: 0x8f969e,
    map: textures.chainmail,
    bumpMap: textures.chainmailBump,
    bumpScale: 0.032,
    roughness: 0.42,
    metalness: 0.78,
  });
  const leatherMat = new THREE.MeshStandardMaterial({
    color: 0x523722,
    map: textures.leather,
    bumpMap: textures.leatherBump,
    bumpScale: 0.025,
    roughness: 0.82,
    metalness: 0.05,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    color: 0x6b4b2f,
    map: textures.woodPlank,
    bumpMap: textures.woodBump,
    bumpScale: 0.02,
    roughness: 0.84,
    metalness: 0.04,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: 0xc89a78,
    roughness: 0.74,
    metalness: 0.02,
  });

  // Grounded armored legs with knee poleyns & sculpted boots
  const makeLeg = (xOff: number): THREE.Group => {
    const leg = new THREE.Group();
    leg.position.set(xOff, 0.76, 0);
    const thigh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.115, 0.095, 0.42, 10),
      classId === 'archer' ? leatherMat : classId === 'knight' ? steelMat : mailMat,
    );
    thigh.position.y = -0.19;
    thigh.castShadow = true;

    const kneeCop = new THREE.Mesh(
      new THREE.SphereGeometry(0.095, 8, 8),
      classId === 'archer' ? leatherMat : steelMat,
    );
    kneeCop.position.set(0, -0.37, -0.04);
    kneeCop.scale.set(0.92, 0.85, 0.9);

    const shin = new THREE.Mesh(
      new THREE.CylinderGeometry(0.088, 0.072, 0.36, 10),
      classId === 'knight' || classId === 'vanguard' ? steelMat : leatherMat,
    );
    shin.position.y = -0.54;
    shin.castShadow = true;

    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.27), leatherMat);
    boot.position.set(0, -0.7, -0.055);
    boot.castShadow = true;
    const toe = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), classId === 'knight' ? steelMat : leatherMat);
    toe.position.set(0, -0.7, -0.16);
    toe.scale.set(0.95, 0.65, 1.15);

    leg.add(thigh, kneeCop, shin, boot, toe);
    return leg;
  };
  const leftLegPivot = makeLeg(-0.145);
  const rightLegPivot = makeLeg(0.145);
  bodyPivot.add(leftLegPivot, rightLegPivot);

  // Upper body pivot at waist (y = 0.85) so shoulders & chest twist realistically during swings & riding!
  const upperBodyPivot = new THREE.Group();
  upperBodyPivot.position.set(0, 0.85, 0);
  upperBodyPivot.rotation.order = 'YXZ';
  bodyPivot.add(upperBodyPivot);

  // Sculpted LatheGeometry Cuirass / Torso (athletic chest taper to waist!)
  const cuirassProfile = [
    new THREE.Vector2(0.0, -0.32),
    new THREE.Vector2(0.22, -0.28),
    new THREE.Vector2(0.20, -0.08),
    new THREE.Vector2(0.285, 0.16),
    new THREE.Vector2(0.265, 0.29),
    new THREE.Vector2(0.14, 0.35),
    new THREE.Vector2(0.0, 0.35),
  ];
  const cuirassGeo = new THREE.LatheGeometry(cuirassProfile, 12);
  cuirassGeo.scale(1.06, 1.0, 0.72);
  const torso = new THREE.Mesh(
    cuirassGeo,
    classId === 'archer' ? leatherMat : classId === 'knight' ? steelMat : mailMat,
  );
  torso.position.y = 0.24;
  torso.castShadow = true;
  upperBodyPivot.add(torso);

  // Breastplate ridge & heraldic tabard surcoat
  const tabard = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.54, 0.365), clothMat);
  tabard.position.y = 0.14;
  tabard.castShadow = true;
  const tabardTrim = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.045, 0.375), trimMat);
  tabardTrim.position.y = -0.12;
  // Chainmail hauberk skirt beneath tabard (stays on hips!)
  const hauberkSkirt = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.32, 0.3, 12),
    classId === 'archer' ? leatherMat : mailMat,
  );
  hauberkSkirt.position.y = 0.69;
  hauberkSkirt.castShadow = true;

  // Articulated hip tassets for heavy infantry & knights (stay on hips!)
  if (classId === 'knight' || classId === 'vanguard') {
    const tassetGeo = new THREE.BoxGeometry(0.22, 0.24, 0.04);
    const tL = new THREE.Mesh(tassetGeo, steelMat);
    tL.position.set(-0.18, 0.71, -0.17);
    tL.rotation.set(-0.22, 0.28, 0.08);
    const tR = new THREE.Mesh(tassetGeo, steelMat);
    tR.position.set(0.18, 0.71, -0.17);
    tR.rotation.set(-0.22, -0.28, -0.08);
    bodyPivot.add(tL, tR);
  }

  // Gorget (steel collar)
  const gorget = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.21, 0.1, 10),
    classId === 'archer' ? leatherMat : steelMat,
  );
  gorget.position.y = 0.57;

  // Layered leather belt, brass buckle, and hip scabbard
  const belt = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.08, 0.385), leatherMat);
  belt.position.y = 0.85;
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.095, 0.4), trimMat);
  buckle.position.y = 0.85;
  const scabbard = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.86, 0.04), leatherMat);
  scabbard.position.set(-0.28, 0.62, 0.1);
  scabbard.rotation.set(-0.48, 0, -0.16);
  const scabTip = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.09, 4), trimMat);
  scabTip.position.set(0, -0.45, 0);
  scabTip.rotation.x = Math.PI;
  scabbard.add(scabTip);

  bodyPivot.add(hauberkSkirt, belt, buckle, scabbard);
  upperBodyPivot.add(tabard, tabardTrim, gorget);

  // Layered pauldrons (2 overlapping plates)
  const pScale = classId === 'knight' || classId === 'vanguard' ? 1.1 : 0.78;
  const makePauldron = (side: -1 | 1) => {
    const pg = new THREE.Group();
    pg.position.set(side * 0.33, 0.47, 0);
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.155 * pScale, 10, 8),
      classId === 'archer' ? leatherMat : steelMat,
    );
    dome.scale.set(1.05, 0.8, 1.05);
    dome.castShadow = true;
    const lame = new THREE.Mesh(
      new THREE.CylinderGeometry(0.135 * pScale, 0.15 * pScale, 0.11, 10, 1, true),
      classId === 'archer' ? leatherMat : darkIronMat,
    );
    lame.position.set(side * 0.03, -0.09, 0);
    lame.rotation.z = side * 0.28;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.13 * pScale, 0.015, 6, 12), trimMat);
    rim.position.set(0, 0.04, 0);
    rim.rotation.y = Math.PI / 2;
    pg.add(dome, lame, rim);
    return pg;
  };
  upperBodyPivot.add(makePauldron(-1), makePauldron(1));

  // Cloak / Cape with shoulder clasps
  const capeMesh = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.84, 0.035), clothMat);
  capeMesh.position.set(0, 0.11, 0.21);
  capeMesh.rotation.x = 0.16;
  capeMesh.castShadow = true;
  const claspL = new THREE.Mesh(new THREE.SphereGeometry(0.038, 6, 6), trimMat);
  claspL.position.set(-0.2, 0.49, 0.16);
  const claspR = claspL.clone();
  claspR.position.x = 0.2;
  upperBodyPivot.add(capeMesh, claspL, claspR);

  // Archer quiver full of feathered arrows strapped diagonally across back
  if (classId === 'archer') {
    const quiver = new THREE.Group();
    quiver.position.set(0.12, 0.33, 0.22);
    quiver.rotation.z = 0.45;
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.065, 0.56, 8), leatherMat);
    tube.castShadow = true;
    quiver.add(tube);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const arr = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.28, 4), woodMat);
      arr.position.set(Math.cos(a) * 0.032, 0.34, Math.sin(a) * 0.032);
      const fl = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.08, 0.008), new THREE.MeshStandardMaterial({ color: 0xede6d6 }));
      fl.position.y = 0.1;
      arr.add(fl);
      quiver.add(arr);
    }
    upperBodyPivot.add(quiver);
  }

  // Head + Historical Class-Specific Helmets
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.61, 0);
  headPivot.rotation.order = 'YXZ';
  const neckMail = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.135, 0.16, 10), mailMat);
  neckMail.position.y = 0.04;
  const face = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 10), skinMat);
  face.position.y = 0.15;
  face.castShadow = true;
  headPivot.add(neckMail, face);

  if (classId === 'knight') {
    // Hounskull / Great-helm bascinet with brass cross & 3-tuft flowing plume
    const helm = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.19, 0.29, 12), steelMat);
    helm.position.y = 0.17;
    helm.castShadow = true;
    const crown = new THREE.Mesh(new THREE.SphereGeometry(0.175, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), steelMat);
    crown.position.y = 0.31;
    const snout = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.19, 6), steelMat);
    snout.rotation.x = -Math.PI / 2;
    snout.position.set(0, 0.14, -0.2);
    const slit = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.032, 0.06), darkIronMat);
    slit.position.set(0, 0.2, -0.17);
    const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.24, 0.025), trimMat);
    crossV.position.set(0, 0.19, -0.186);
    const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.028, 0.025), trimMat);
    crossH.position.set(0, 0.19, -0.186);
    for (let i = 0; i < 3; i++) {
      const p = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.34 - i * 0.05, 6), clothMat);
      p.position.set(0, 0.44 - i * 0.05, 0.07 + i * 0.11);
      p.rotation.x = 0.72 + i * 0.22;
      headPivot.add(p);
    }
    headPivot.add(helm, crown, snout, slit, crossV, crossH);
  } else if (classId === 'vanguard') {
    // Gothic Sallet with central comb & tail guard
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.175, 12, 10), darkIronMat);
    skull.position.y = 0.19;
    skull.scale.set(0.96, 1.08, 1.15);
    skull.castShadow = true;
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.14, 0.24), darkIronMat);
    tail.position.set(0, 0.08, 0.14);
    tail.rotation.x = 0.45;
    const comb = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.09, 0.36), trimMat);
    comb.position.set(0, 0.36, 0.02);
    const bevor = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.145, 0.13, 10), steelMat);
    bevor.position.set(0, 0.08, -0.04);
    headPivot.add(skull, tail, comb, bevor);
  } else if (classId === 'spearman') {
    // Molded LatheGeometry wide-brim Kettle Helm over mail coif
    const coif = new THREE.Mesh(new THREE.SphereGeometry(0.165, 10, 8), mailMat);
    coif.position.y = 0.15;
    const kettleProfile = [
      new THREE.Vector2(0.0, 0.36),
      new THREE.Vector2(0.12, 0.31),
      new THREE.Vector2(0.17, 0.21),
      new THREE.Vector2(0.32, 0.13),
      new THREE.Vector2(0.31, 0.115),
    ];
    const kettle = new THREE.Mesh(new THREE.LatheGeometry(kettleProfile, 16), steelMat);
    kettle.position.y = 0.06;
    kettle.castShadow = true;
    headPivot.add(coif, kettle);
  } else {
    // Draped medieval archer hood & short mantle
    const hood = new THREE.Mesh(new THREE.ConeGeometry(0.215, 0.36, 10), clothMat);
    hood.position.set(0, 0.25, 0.05);
    hood.rotation.x = 0.25;
    hood.castShadow = true;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.03, 6, 12), leatherMat);
    rim.position.set(0, 0.16, -0.04);
    rim.rotation.y = Math.PI / 2;
    headPivot.add(hood, rim);
  }
  upperBodyPivot.add(headPivot);

  // Right Arm (two-part: upper mail/leather + armored vambrace + gauntlet + weapons)
  const rightArmPivot = new THREE.Group();
  rightArmPivot.position.set(0.34, 0.44, 0);
  rightArmPivot.rotation.order = 'YXZ';
  const rUpper = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.068, 0.25, 8), classId === 'archer' ? leatherMat : mailMat);
  rUpper.position.y = -0.11;
  rUpper.castShadow = true;
  const rBracer = new THREE.Mesh(
    new THREE.CylinderGeometry(0.07, 0.062, 0.24, 8),
    classId === 'archer' ? leatherMat : steelMat,
  );
  rBracer.position.set(0, -0.31, -0.02);
  rBracer.castShadow = true;
  const rGauntlet = new THREE.Mesh(new THREE.SphereGeometry(0.068, 8, 6), classId === 'archer' ? leatherMat : darkIronMat);
  rGauntlet.position.set(0, -0.43, -0.04);
  const rHand = new THREE.Group();
  rHand.position.set(0, -0.43, -0.06);
  // Hold weapon angled naturally forward (-Z) relative to hanging arm (-Y)
  rHand.rotation.x = -Math.PI * 0.48;
  rightArmPivot.add(rUpper, rBracer, rGauntlet, rHand);

  let spearPennant: THREE.Mesh | undefined;
  const weaponMeshes: Record<WeaponKind, THREE.Group> = {
    sword: createWeaponMesh('sword', team, steelMat, darkIronMat, trimMat, leatherMat, woodMat).group,
    greatsword: createWeaponMesh('greatsword', team, steelMat, darkIronMat, trimMat, leatherMat, woodMat).group,
    dagger: createWeaponMesh('dagger', team, steelMat, darkIronMat, trimMat, leatherMat, woodMat).group,
    bow: createWeaponMesh('bow', team, steelMat, darkIronMat, trimMat, leatherMat, woodMat).group,
    spear: (() => {
      const built = createWeaponMesh('spear', team, steelMat, darkIronMat, trimMat, leatherMat, woodMat);
      spearPennant = built.pennant;
      return built.group;
    })(),
  };
  (Object.keys(weaponMeshes) as WeaponKind[]).forEach((k) => {
    weaponMeshes[k].visible = false;
    if (k === 'bow') {
      weaponMeshes[k].rotation.y = Math.PI;
    }
    rHand.add(weaponMeshes[k]);
  });

  // Subtle steel motion arc ribbon visible strictly during swing release
  const slashGeo = new THREE.RingGeometry(0.85, 1.35, 16, 1, -0.65, 1.3);
  const slashMat = new THREE.MeshBasicMaterial({
    color: 0xf4e8c8,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const slashArcMesh = new THREE.Mesh(slashGeo, slashMat);
  slashArcMesh.position.set(0, -0.35, -0.75);
  slashArcMesh.rotation.x = Math.PI / 2;
  slashArcMesh.visible = false;
  upperBodyPivot.add(slashArcMesh);

  upperBodyPivot.add(rightArmPivot);

  // Left Arm (shield pivot)
  const leftArmPivot = new THREE.Group();
  leftArmPivot.position.set(-0.34, 0.44, 0);
  leftArmPivot.rotation.order = 'YXZ';
  const lUpper = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.068, 0.25, 8), classId === 'archer' ? leatherMat : mailMat);
  lUpper.position.y = -0.11;
  lUpper.castShadow = true;
  const lBracer = new THREE.Mesh(
    new THREE.CylinderGeometry(0.07, 0.062, 0.23, 8),
    classId === 'archer' ? leatherMat : steelMat,
  );
  lBracer.position.set(0, -0.3, -0.02);
  leftArmPivot.add(lUpper, lBracer);

  const shieldMesh = new THREE.Group();
  const shieldTex = team === 'valoria' ? textures.shieldValoria : textures.shieldCarmesi;
  const shieldMat = new THREE.MeshStandardMaterial({
    map: shieldTex,
    bumpMap: textures.woodBump,
    bumpScale: 0.015,
    roughness: 0.52,
    metalness: 0.28,
  });
  if (classId === 'spearman') {
    const roundShield = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.44, 0.055, 20), shieldMat);
    roundShield.rotation.x = Math.PI / 2;
    roundShield.castShadow = true;
    const ironRim = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.024, 6, 20), steelMat);
    const boss = new THREE.Mesh(new THREE.SphereGeometry(0.095, 10, 8), steelMat);
    boss.position.z = -0.03;
    shieldMesh.add(roundShield, ironRim, boss);
  } else {
    const kiteShape = new THREE.Shape();
    kiteShape.moveTo(0, -0.54);
    kiteShape.quadraticCurveTo(0.34, -0.12, 0.36, 0.37);
    kiteShape.lineTo(-0.36, 0.37);
    kiteShape.quadraticCurveTo(-0.34, -0.12, 0, -0.54);
    const kiteGeo = new THREE.ExtrudeGeometry(kiteShape, {
      depth: 0.052,
      bevelEnabled: true,
      bevelThickness: 0.018,
      bevelSize: 0.016,
      bevelSegments: 2,
    });
    const kite = new THREE.Mesh(kiteGeo, shieldMat);
    kite.position.z = -0.025;
    kite.castShadow = true;
    const boss = new THREE.Mesh(new THREE.SphereGeometry(0.068, 8, 8), trimMat);
    boss.position.set(0, 0.05, -0.035);
    shieldMesh.add(kite, boss);
  }
  shieldMesh.position.set(-0.08, -0.26, -0.24);
  shieldMesh.rotation.y = 0.25;
  leftArmPivot.add(shieldMesh);
  upperBodyPivot.add(leftArmPivot);

  // Soft radial contact shadow
  const shadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadow,
    transparent: true,
    depthWrite: false,
    opacity: 0.65,
  });
  const contactShadow = new THREE.Mesh(new THREE.PlaneGeometry(1.55, 1.55), shadowMat);
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.03;
  root.add(contactShadow);

  return {
    root,
    bodyPivot,
    upperBodyPivot,
    headPivot,
    rightArmPivot,
    leftArmPivot,
    leftLegPivot,
    rightLegPivot,
    shieldMesh,
    weaponMeshes,
    slashArcMesh,
    contactShadow,
    armorMaterials: [clothMat, steelMat],
    capeMesh,
    spearPennant,
    currentWeapon: 'sword',
  };
}

export function createHorseRig(team: TeamId, textures: ProceduralTextureSet): HorseRig {
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const coatTex = team === 'valoria' ? textures.horseCoatBay : textures.horseCoatBlack;
  const clothColor = team === 'valoria' ? 0x1d3f7c : 0x7a1e20;
  const trimColor = team === 'valoria' ? 0xdcb455 : 0xcfc4b0;

  const coatMat = new THREE.MeshStandardMaterial({
    map: coatTex,
    roughness: 0.68,
    metalness: 0.06,
  });
  const maneMat = new THREE.MeshStandardMaterial({
    color: team === 'valoria' ? 0x1d1612 : 0x141312,
    roughness: 0.92,
    metalness: 0.02,
  });
  const leatherMat = new THREE.MeshStandardMaterial({
    map: textures.leather,
    bumpMap: textures.leatherBump,
    bumpScale: 0.02,
    color: 0x4b301b,
    roughness: 0.76,
    metalness: 0.05,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    map: textures.hammeredSteel,
    bumpMap: textures.steelBump,
    bumpScale: 0.015,
    color: 0xc2c8d0,
    roughness: 0.25,
    metalness: 0.9,
  });
  const clothMat = new THREE.MeshStandardMaterial({
    color: clothColor,
    bumpMap: textures.clothWeave,
    bumpScale: 0.018,
    roughness: 0.88,
    metalness: 0.04,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: trimColor,
    roughness: 0.3,
    metalness: 0.82,
  });
  const hoofMat = new THREE.MeshStandardMaterial({ color: 0x1e1c1a, roughness: 0.62, metalness: 0.1 });
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x0e0c0a, roughness: 0.12, metalness: 0.15 });

  // Sculpted muscular equine torso (chest, barrel, withers, tucked flanks, rounded rump)
  const ribcage = new THREE.Mesh(new THREE.SphereGeometry(0.45, 14, 12), coatMat);
  ribcage.scale.set(0.86, 0.88, 1.48);
  ribcage.position.set(0, 1.21, 0.02);
  ribcage.castShadow = true;

  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.42, 14, 12), coatMat);
  chest.scale.set(0.92, 0.96, 1.05);
  chest.position.set(0, 1.22, -0.78);
  chest.castShadow = true;

  const withers = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), coatMat);
  withers.position.set(0, 1.5, -0.56);

  const rump = new THREE.Mesh(new THREE.SphereGeometry(0.42, 14, 12), coatMat);
  rump.scale.set(0.94, 0.98, 1.12);
  rump.position.set(0, 1.24, 0.8);
  rump.castShadow = true;

  // Armored heraldic caparison blanket draped over saddle & flanks
  const caparison = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.62, 1.16), clothMat);
  caparison.position.set(0, 1.24, 0.06);
  caparison.castShadow = true;
  const trimBottomL = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.05, 1.18), trimMat);
  trimBottomL.position.set(-0.415, 0.95, 0.06);
  const trimBottomR = trimBottomL.clone();
  trimBottomR.position.x = 0.415;

  // War Saddle with high pommel & cantle + cinch strap + hanging iron stirrups
  const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.13, 0.66), leatherMat);
  saddle.position.set(0, 1.58, 0.02);
  const pommel = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.22, 0.08), leatherMat);
  pommel.position.set(0, 1.69, -0.26);
  pommel.rotation.x = -0.24;
  const cantle = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.25, 0.09), leatherMat);
  cantle.position.set(0, 1.71, 0.31);
  cantle.rotation.x = 0.26;
  const stirrupL = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.015, 6, 10), steelMat);
  stirrupL.position.set(-0.44, 1.02, -0.02);
  const stirrupStrapL = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.56, 0.045), leatherMat);
  stirrupStrapL.position.set(-0.43, 1.32, -0.02);
  const stirrupR = stirrupL.clone();
  stirrupR.position.x = 0.44;
  const stirrupStrapR = stirrupStrapL.clone();
  stirrupStrapR.position.x = 0.43;

  // Neck + segmented flowing mane
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.31, 0.92, 12), coatMat);
  neck.position.set(0, 1.65, -0.98);
  neck.rotation.x = 0.55;
  neck.castShadow = true;

  const maneLocks: THREE.Mesh[] = [];
  for (let i = 0; i < 5; i++) {
    const t = i / 4;
    const lock = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.34, 6), maneMat);
    lock.position.set((i % 2 === 0 ? 1 : -1) * 0.03, 1.98 - t * 0.56, -1.04 + t * 0.42);
    lock.rotation.set(0.7, 0, (i % 2 === 0 ? 0.25 : -0.25));
    bodyPivot.add(lock);
    maneLocks.push(lock);
  }

  // Head pivot with tapered snout, steel chanfron armor, bridle & ears
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 1.96, -1.26);
  const skull = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.3, 0.36), coatMat);
  skull.position.set(0, 0.0, -0.06);
  skull.rotation.x = 0.32;
  skull.castShadow = true;
  const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.135, 0.38, 10), coatMat);
  muzzle.position.set(0, -0.14, -0.32);
  muzzle.rotation.x = -Math.PI * 0.42;
  muzzle.castShadow = true;

  // Armored Steel Chanfron (medieval warhorse browplate)
  const chanfron = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.045, 0.46), steelMat);
  chanfron.position.set(0, 0.1, -0.22);
  chanfron.rotation.x = 0.42;
  const chanfronCrest = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.06, 0.34), trimMat);
  chanfronCrest.position.set(0, 0.14, -0.2);
  chanfronCrest.rotation.x = 0.42;

  const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.028, 6, 6), eyeMat);
  eyeL.position.set(-0.135, 0.06, -0.14);
  const eyeR = eyeL.clone();
  eyeR.position.x = 0.135;

  const earL = new THREE.Mesh(new THREE.ConeGeometry(0.044, 0.18, 6), coatMat);
  earL.position.set(-0.095, 0.24, 0.02);
  earL.rotation.set(0.2, 0, 0.18);
  const earR = earL.clone();
  earR.position.x = 0.095;
  earR.rotation.z = -0.18;

  const noseBand = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.014, 6, 12), leatherMat);
  noseBand.position.set(0, -0.13, -0.36);
  noseBand.rotation.x = 0.35;

  headPivot.add(skull, muzzle, chanfron, chanfronCrest, eyeL, eyeR, earL, earR, noseBand);

  // Curved leather reins connecting bridle to saddle pommel
  for (const side of [-1, 1]) {
    const reinCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.12, 1.84, -1.6),
      new THREE.Vector3(side * 0.28, 1.62, -0.96),
      new THREE.Vector3(side * 0.18, 1.72, -0.32),
    ]);
    const rein = new THREE.Mesh(new THREE.TubeGeometry(reinCurve, 12, 0.012, 5, false), leatherMat);
    bodyPivot.add(rein);
  }

  // Flowing multi-strand curved tail
  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, 1.42, 1.12);
  const tailCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, -0.22, 0.18),
    new THREE.Vector3(0, -0.56, 0.24),
    new THREE.Vector3(0, -0.82, 0.14),
  ]);
  const tailMain = new THREE.Mesh(new THREE.TubeGeometry(tailCurve, 10, 0.085, 7, false), maneMat);
  tailMain.castShadow = true;
  tailPivot.add(tailMain);

  bodyPivot.add(
    ribcage,
    chest,
    withers,
    rump,
    caparison,
    trimBottomL,
    trimBottomR,
    saddle,
    pommel,
    cantle,
    stirrupL,
    stirrupStrapL,
    stirrupR,
    stirrupStrapR,
    neck,
    headPivot,
    tailPivot,
  );

  // 4 Two-Segment Articulated Legs (upper muscular leg + lower cannon bone + iron-shod hoof)
  const legOffsets: Array<[number, number, boolean]> = [
    [-0.25, -0.74, true],
    [0.25, -0.74, true],
    [-0.26, 0.78, false],
    [0.26, 0.78, false],
  ];
  const upperLegs: THREE.Group[] = [];
  const lowerLegs: THREE.Group[] = [];

  for (const [lx, lz, isFront] of legOffsets) {
    const upper = new THREE.Group();
    upper.position.set(lx, 0.96, lz);
    const thigh = new THREE.Mesh(
      new THREE.CylinderGeometry(isFront ? 0.105 : 0.145, 0.078, 0.48, 8),
      coatMat,
    );
    thigh.position.y = -0.22;
    thigh.castShadow = true;
    const knee = new THREE.Mesh(new THREE.SphereGeometry(0.074, 8, 6), coatMat);
    knee.position.y = -0.45;
    upper.add(thigh, knee);

    const lower = new THREE.Group();
    lower.position.y = -0.46;
    const cannon = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.052, 0.42, 8), coatMat);
    cannon.position.y = -0.2;
    cannon.castShadow = true;
    const fetlock = new THREE.Mesh(new THREE.SphereGeometry(0.058, 6, 6), maneMat);
    fetlock.position.y = -0.4;
    const hoof = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.082, 0.11, 8), hoofMat);
    hoof.position.y = -0.46;
    lower.add(cannon, fetlock, hoof);

    upper.add(lower);
    bodyPivot.add(upper);
    upperLegs.push(upper);
    lowerLegs.push(lower);
  }

  const shadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadow,
    transparent: true,
    depthWrite: false,
    opacity: 0.7,
  });
  const contactShadow = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 3.4), shadowMat);
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.03;
  root.add(contactShadow);

  return { root, bodyPivot, upperLegs, lowerLegs, tailPivot, maneLocks, headPivot, contactShadow };
}

interface TreeMaterialCache {
  barkMat: THREE.MeshStandardMaterial;
  pineBranchMat: THREE.MeshStandardMaterial;
  oakLeafMat: THREE.MeshStandardMaterial;
  pineCardGeo: THREE.PlaneGeometry;
  oakCardGeo: THREE.PlaneGeometry;
}
const treeCache = new WeakMap<ProceduralTextureSet, TreeMaterialCache>();
function getTreeCache(textures: ProceduralTextureSet): TreeMaterialCache {
  let c = treeCache.get(textures);
  if (!c) {
    c = {
      barkMat: new THREE.MeshStandardMaterial({
        map: textures.bark,
        bumpMap: textures.barkBump,
        bumpScale: 0.04,
        roughness: 0.94,
        metalness: 0.02,
      }),
      pineBranchMat: new THREE.MeshStandardMaterial({
        map: textures.pineBranch,
        alphaTest: 0.36,
        side: THREE.DoubleSide,
        roughness: 0.86,
        metalness: 0.0,
      }),
      oakLeafMat: new THREE.MeshStandardMaterial({
        map: textures.oakLeaves,
        alphaTest: 0.38,
        side: THREE.DoubleSide,
        roughness: 0.84,
        metalness: 0.0,
      }),
      pineCardGeo: new THREE.PlaneGeometry(2.3, 2.7),
      oakCardGeo: new THREE.PlaneGeometry(3.2, 3.2),
    };
    treeCache.set(textures, c);
  }
  return c;
}

/**
 * Multi-tier realistic Pine tree using bark trunk, flared roots, and crossed
 * alphaTest pine-needle bough cards (replaces primitive cones!).
 */
export function buildPineTree(textures: ProceduralTextureSet, scale = 1): THREE.Group {
  const g = new THREE.Group();
  const { barkMat, pineBranchMat: branchMat, pineCardGeo: cardGeo } = getTreeCache(textures);

  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.42, 7.2, 8), barkMat);
  trunk.position.y = 3.5;
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  g.add(trunk);

  // Flared roots
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.random() * 0.4;
    const root = new THREE.Mesh(new THREE.ConeGeometry(0.22, 1.3, 5), barkMat);
    root.position.set(Math.cos(a) * 0.32, 0.38, Math.sin(a) * 0.32);
    root.rotation.set(Math.sin(a) * 0.65, 0, -Math.cos(a) * 0.65);
    g.add(root);
  }

  // 5 layered whorls of crossed pine bough planes
  const tiers = [
    { y: 2.8, r: 3.1, count: 6, tilt: 0.55 },
    { y: 4.3, r: 2.65, count: 6, tilt: 0.5 },
    { y: 5.7, r: 2.15, count: 5, tilt: 0.45 },
    { y: 7.0, r: 1.65, count: 5, tilt: 0.38 },
    { y: 8.1, r: 1.15, count: 4, tilt: 0.28 },
  ];
  for (const t of tiers) {
    for (let i = 0; i < t.count; i++) {
      const a = (i / t.count) * Math.PI * 2 + t.y * 0.7;
      const card = new THREE.Mesh(cardGeo, branchMat);
      const s = t.r / 2.2;
      card.scale.set(s, s * 0.9, 1);
      card.position.set(Math.cos(a) * (t.r * 0.36), t.y, Math.sin(a) * (t.r * 0.36));
      card.rotation.order = 'YXZ';
      card.rotation.y = -a + Math.PI / 2;
      card.rotation.x = Math.PI / 2 - t.tilt;
      card.castShadow = true;
      g.add(card);
    }
  }
  g.scale.setScalar(scale);
  return g;
}

/**
 * Realistic branching medieval Oak tree with gnarled bark limbs & alphaTest leaf clusters.
 */
export function buildOakTree(textures: ProceduralTextureSet, scale = 1): THREE.Group {
  const g = new THREE.Group();
  const { barkMat, oakLeafMat: leafMat, oakCardGeo: leafGeo } = getTreeCache(textures);

  const trunkCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.18, 1.5, 0.08),
    new THREE.Vector3(-0.08, 3.2, -0.05),
    new THREE.Vector3(0.05, 4.4, 0.04),
  ]);
  const trunk = new THREE.Mesh(new THREE.TubeGeometry(trunkCurve, 10, 0.42, 8, false), barkMat);
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  g.add(trunk);

  const limbs = [
    { end: new THREE.Vector3(2.2, 6.2, 1.2) },
    { end: new THREE.Vector3(-2.1, 6.0, 1.3) },
    { end: new THREE.Vector3(0.6, 6.5, -2.3) },
    { end: new THREE.Vector3(-1.3, 6.8, -1.6) },
    { end: new THREE.Vector3(0.2, 7.6, 0.2) },
  ];

  for (const limb of limbs) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 3.6, 0),
      new THREE.Vector3(limb.end.x * 0.5, limb.end.y - 0.9, limb.end.z * 0.5),
      limb.end,
    ]);
    const branch = new THREE.Mesh(new THREE.TubeGeometry(curve, 6, 0.16, 6, false), barkMat);
    branch.castShadow = true;
    g.add(branch);

    // Crossed cluster of 3 leafy cards at each limb tip
    for (let k = 0; k < 3; k++) {
      const card = new THREE.Mesh(leafGeo, leafMat);
      card.position.copy(limb.end).add(
        new THREE.Vector3((k - 1) * 0.45, (k === 1 ? 0.35 : -0.15), ((k % 2) - 0.5) * 0.4),
      );
      card.rotation.set((Math.random() - 0.5) * 0.6, k * 1.05 + Math.random() * 0.4, (Math.random() - 0.5) * 0.4);
      card.scale.setScalar(0.92 + Math.random() * 0.32);
      card.castShadow = true;
      g.add(card);
    }
  }

  g.scale.setScalar(scale);
  return g;
}

/**
 * Heraldic medieval knight's pavilion tent for spawn camps.
 */
export function buildMedievalTent(team: TeamId, textures: ProceduralTextureSet): THREE.Group {
  const g = new THREE.Group();
  const primary = team === 'valoria' ? 0x1f4382 : 0x7c1f21;
  const clothMat = new THREE.MeshStandardMaterial({
    color: primary,
    bumpMap: textures.clothWeave,
    bumpScale: 0.02,
    roughness: 0.9,
  });
  const creamMat = new THREE.MeshStandardMaterial({
    color: 0xdccfb4,
    bumpMap: textures.clothWeave,
    bumpScale: 0.02,
    roughness: 0.92,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    map: textures.woodPlank,
    color: 0x5c4028,
    roughness: 0.88,
  });
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xd9b355, roughness: 0.3, metalness: 0.84 });

  // Alternating colored octagonal base wall
  const base = new THREE.Mesh(new THREE.CylinderGeometry(2.65, 2.75, 2.1, 8), creamMat);
  base.position.y = 1.05;
  base.castShadow = true;
  base.receiveShadow = true;
  // Conical canopy roof
  const roof = new THREE.Mesh(new THREE.ConeGeometry(3.05, 2.65, 8), clothMat);
  roof.position.y = 3.38;
  roof.castShadow = true;
  // Scalloped trim band
  const trim = new THREE.Mesh(new THREE.TorusGeometry(2.74, 0.09, 6, 16), goldMat);
  trim.rotation.x = Math.PI / 2;
  trim.position.y = 2.12;
  // Center finial & pennant
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 1.35, 6), woodMat);
  pole.position.y = 5.1;
  const finial = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), goldMat);
  finial.position.y = 5.75;
  const flag = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.38, 0.03), clothMat);
  flag.position.set(0.58, 5.42, 0);
  // Dark doorway opening
  const door = new THREE.Mesh(
    new THREE.PlaneGeometry(1.2, 1.75),
    new THREE.MeshBasicMaterial({ color: 0x1a1510 }),
  );
  door.position.set(0, 0.88, 2.71);

  g.add(base, roof, trim, pole, finial, flag, door);
  return g;
}

/**
 * Weathered oak supply cart with spoked wooden wheels & cargo bales.
 */
export function buildSupplyCart(textures: ProceduralTextureSet): THREE.Group {
  const g = new THREE.Group();
  const woodMat = new THREE.MeshStandardMaterial({
    map: textures.woodPlank,
    bumpMap: textures.woodBump,
    bumpScale: 0.03,
    roughness: 0.88,
  });
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x3b3e42, roughness: 0.52, metalness: 0.78 });
  const hayMat = new THREE.MeshStandardMaterial({ map: textures.hayStraw, roughness: 0.96 });

  const bed = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.2, 3.2), woodMat);
  bed.position.y = 0.82;
  bed.castShadow = true;
  bed.receiveShadow = true;
  const sideL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.65, 3.2), woodMat);
  sideL.position.set(-0.92, 1.2, 0);
  sideL.castShadow = true;
  const sideR = sideL.clone();
  sideR.position.x = 0.92;
  const front = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.65, 0.12), woodMat);
  front.position.set(0, 1.2, -1.58);
  const back = front.clone();
  back.position.z = 1.58;

  // Cargo hay + barrel
  const bale = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 1.35, 12), hayMat);
  bale.rotation.z = Math.PI / 2;
  bale.position.set(0, 1.36, 0.4);
  bale.castShadow = true;
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.42, 0.86, 10), woodMat);
  barrel.position.set(-0.32, 1.32, -0.82);
  barrel.castShadow = true;

  // Spoked wheels
  const makeWheel = (xOff: number) => {
    const w = new THREE.Group();
    w.position.set(xOff, 0.68, 0);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.64, 0.06, 6, 16), woodMat);
    rim.rotation.y = Math.PI / 2;
    rim.castShadow = true;
    const ironBand = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.025, 5, 16), ironMat);
    ironBand.rotation.y = Math.PI / 2;
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.24, 8), ironMat);
    hub.rotation.z = Math.PI / 2;
    w.add(rim, ironBand, hub);
    for (let i = 0; i < 6; i++) {
      const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 1.24, 5), woodMat);
      spoke.rotation.x = (i / 6) * Math.PI;
      w.add(spoke);
    }
    return w;
  };
  const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 2.35, 6), ironMat);
  axle.rotation.z = Math.PI / 2;
  axle.position.y = 0.68;

  // Hitch shafts
  const shaftL = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 1.85, 6), woodMat);
  shaftL.rotation.x = Math.PI / 2;
  shaftL.position.set(-0.52, 0.78, -2.42);
  const shaftR = shaftL.clone();
  shaftR.position.x = 0.52;

  g.add(bed, sideL, sideR, front, back, bale, barrel, axle, makeWheel(-1.08), makeWheel(1.08), shaftL, shaftR);
  return g;
}

export function buildObstacleMesh(obs: ArenaObstacle, textures: ProceduralTextureSet): THREE.Group {
  const g = new THREE.Group();
  const stoneMat = new THREE.MeshStandardMaterial({
    map: textures.castleStone,
    bumpMap: textures.castleStoneBump,
    bumpScale: 0.05,
    color: 0xc2b9a7,
    roughness: 0.9,
    metalness: 0.04,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    map: textures.woodPlank,
    bumpMap: textures.woodBump,
    bumpScale: 0.035,
    color: 0x7c5a3a,
    roughness: 0.88,
    metalness: 0.02,
  });
  const barkMat = new THREE.MeshStandardMaterial({
    map: textures.bark,
    bumpMap: textures.barkBump,
    bumpScale: 0.04,
    roughness: 0.94,
  });
  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x3b3d40,
    bumpMap: textures.steelBump,
    bumpScale: 0.02,
    roughness: 0.52,
    metalness: 0.78,
  });
  const ropeMat = new THREE.MeshStandardMaterial({ color: 0xa68e62, roughness: 0.94 });

  if (obs.kind === 'pillar') {
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(obs.radius * 2.05, 0.45, obs.radius * 2.05), stoneMat);
    plinth.position.y = 0.22;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    const baseRing = new THREE.Mesh(new THREE.CylinderGeometry(obs.radius * 0.92, obs.radius * 1.0, 0.35, 12), stoneMat);
    baseRing.position.y = 0.58;
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(obs.radius * 0.72, obs.radius * 0.84, obs.height - 0.5, 12),
      stoneMat,
    );
    shaft.position.y = obs.height * 0.5;
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    const cap = new THREE.Mesh(new THREE.BoxGeometry(obs.radius * 1.78, 0.42, obs.radius * 1.78), stoneMat);
    cap.position.y = obs.height;
    cap.castShadow = true;
    // Fallen stone rubble chunks around base
    for (let i = 0; i < 3; i++) {
      const a = i * 2.1 + 0.5;
      const chunk = new THREE.Mesh(new THREE.DodecahedronGeometry(0.28 + i * 0.06, 0), stoneMat);
      chunk.position.set(Math.cos(a) * (obs.radius * 1.15), 0.16, Math.sin(a) * (obs.radius * 1.15));
      chunk.scale.set(1.2, 0.7, 0.9);
      chunk.castShadow = true;
      g.add(chunk);
    }
    g.add(plinth, baseRing, shaft, cap);
  } else if (obs.kind === 'ruin_wall') {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(4.9, obs.height, 0.95), stoneMat);
    wall.position.y = obs.height * 0.5;
    wall.castShadow = true;
    wall.receiveShadow = true;
    const ledge = new THREE.Mesh(new THREE.BoxGeometry(5.15, 0.28, 1.12), stoneMat);
    ledge.position.y = 0.14;
    const merlon1 = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.78, 0.98), stoneMat);
    merlon1.position.set(-1.5, obs.height + 0.36, 0);
    merlon1.castShadow = true;
    const merlon2 = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.52, 0.98), stoneMat);
    merlon2.position.set(1.2, obs.height + 0.22, 0);
    merlon2.castShadow = true;
    g.add(wall, ledge, merlon1, merlon2);
  } else if (obs.kind === 'boulder') {
    const rockMat = new THREE.MeshStandardMaterial({
      color: 0x77756a,
      bumpMap: textures.castleStoneBump,
      bumpScale: 0.06,
      roughness: 0.94,
      metalness: 0.03,
    });
    const main = new THREE.Mesh(new THREE.DodecahedronGeometry(obs.radius * 0.94, 1), rockMat);
    main.position.y = obs.radius * 0.44;
    main.scale.set(1.1, 0.72, 0.96);
    main.castShadow = true;
    main.receiveShadow = true;
    const sub = new THREE.Mesh(new THREE.DodecahedronGeometry(obs.radius * 0.54, 1), rockMat);
    sub.position.set(obs.radius * 0.56, obs.radius * 0.24, obs.radius * 0.32);
    sub.castShadow = true;
    const mossCap = new THREE.Mesh(
      new THREE.SphereGeometry(obs.radius * 0.62, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x4b6335, roughness: 0.95 }),
    );
    mossCap.position.y = obs.radius * 0.64;
    mossCap.scale.set(1.15, 0.4, 0.9);
    g.add(main, sub, mossCap);
  } else if (obs.kind === 'hay') {
    const hayMat = new THREE.MeshStandardMaterial({
      map: textures.hayStraw,
      bumpMap: textures.terrainBump,
      bumpScale: 0.04,
      roughness: 0.96,
      metalness: 0,
    });
    const bale = new THREE.Mesh(new THREE.CylinderGeometry(obs.radius * 0.72, obs.radius * 0.72, 1.4, 16), hayMat);
    bale.rotation.z = Math.PI / 2;
    bale.position.y = obs.radius * 0.68;
    bale.castShadow = true;
    bale.receiveShadow = true;
    const band = new THREE.Mesh(new THREE.TorusGeometry(obs.radius * 0.725, 0.042, 6, 18), ropeMat);
    band.rotation.y = Math.PI / 2;
    band.position.set(-0.32, obs.radius * 0.68, 0);
    const band2 = band.clone();
    band2.position.x = 0.32;
    g.add(bale, band, band2);
  } else if (obs.kind === 'barricade') {
    for (let i = -2; i <= 2; i++) {
      const stake = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.145, 2.5, 7), barkMat);
      stake.position.set(i * 0.64, 0.88, 0);
      stake.rotation.x = -0.58;
      stake.castShadow = true;
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.32, 6), woodMat);
      tip.position.y = 1.38;
      stake.add(tip);
      // Rope lashing ring
      const lashing = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.024, 5, 10), ropeMat);
      lashing.position.set(0, -0.18, 0);
      stake.add(lashing);
      g.add(stake);
    }
    const cross = new THREE.Mesh(new THREE.BoxGeometry(3.35, 0.24, 0.24), woodMat);
    cross.position.set(0, 0.7, 0.16);
    cross.castShadow = true;
    const rearLegL = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 1.5, 6), barkMat);
    rearLegL.position.set(-1.15, 0.56, 0.55);
    rearLegL.rotation.x = 0.68;
    const rearLegR = rearLegL.clone();
    rearLegR.position.x = 1.15;
    g.add(cross, rearLegL, rearLegR);
  } else if (obs.kind === 'brazier') {
    // Tripod wrought-iron stand + coal bed + dual-layer flame
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, 1.65, 6), ironMat);
      leg.position.set(Math.cos(a) * 0.34, 0.76, Math.sin(a) * 0.34);
      leg.rotation.set(Math.sin(a) * 0.28, 0, -Math.cos(a) * 0.28);
      leg.castShadow = true;
      g.add(leg);
    }
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.045, 6, 12), ironMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.85;
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.32, 0.38, 10), ironMat);
    bowl.position.y = 1.48;
    bowl.castShadow = true;
    const coals = new THREE.Mesh(
      new THREE.SphereGeometry(0.48, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xb83812 }),
    );
    coals.scale.set(1, 0.35, 1);
    coals.position.y = 1.62;
    const outerFlame = new THREE.Mesh(
      new THREE.ConeGeometry(0.36, 0.76, 7),
      new THREE.MeshBasicMaterial({ color: 0xff7b1f, transparent: true, opacity: 0.88 }),
    );
    outerFlame.position.y = 1.98;
    outerFlame.name = 'brazier_flame';
    const innerFlame = new THREE.Mesh(
      new THREE.ConeGeometry(0.18, 0.48, 6),
      new THREE.MeshBasicMaterial({ color: 0xffe484 }),
    );
    innerFlame.position.y = -0.1;
    outerFlame.add(innerFlame);
    g.add(ring, bowl, coals, outerFlame);
  }

  g.rotation.y = obs.rotY;
  return g;
}
