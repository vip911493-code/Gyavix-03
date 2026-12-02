import * as THREE from 'three';

const _yAxis = new THREE.Vector3(0, 1, 0);
const _dirVec = new THREE.Vector3();

function markSharedGeo<T extends THREE.BufferGeometry>(geo: T): T {
  geo.userData.sharedGeometry = true;
  return geo;
}

function markSharedMat<T extends THREE.Material>(mat: T): T {
  mat.userData.sharedMaterial = true;
  return mat;
}

export interface PooledProjectileSlot {
  mesh: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
  inUse: boolean;
}

export interface PooledMineSlot {
  group: THREE.Group;
  ringMat: THREE.MeshStandardMaterial;
  inUse: boolean;
}

export interface PooledBeamSlot {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  inUse: boolean;
}

export interface PooledShockwaveSlot {
  group: THREE.Group;
  crest: THREE.Mesh;
  inner: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  inUse: boolean;
}

export interface PooledResonanceSlot {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  inUse: boolean;
}

/**
 * Reusable GPU geometry/material pools for high-frequency boss attacks,
 * beams, telegraphs, mines, shockwaves, and resonance lances.
 * Prevents per-frame GPU buffer creation, shader stalls, and GC pressure on mobile.
 */
export class BossVfxPool {
  private projGeo: THREE.OctahedronGeometry;
  private mineCoreGeo: THREE.OctahedronGeometry;
  private mineRingGeo: THREE.TorusGeometry;
  private mineBodyMat: THREE.MeshStandardMaterial;
  private beamGeo: THREE.BoxGeometry;
  private waveCrestGeo: THREE.BoxGeometry;
  private waveInnerGeo: THREE.BoxGeometry;
  private lanceGeo: THREE.CylinderGeometry;

  private projectiles: PooledProjectileSlot[] = [];
  private mines: PooledMineSlot[] = [];
  private beams: PooledBeamSlot[] = [];
  private shockwaves: PooledShockwaveSlot[] = [];
  private lances: PooledResonanceSlot[] = [];

  constructor(prewarm = true) {
    this.projGeo = markSharedGeo(new THREE.OctahedronGeometry(0.32, 1));
    this.mineCoreGeo = markSharedGeo(new THREE.OctahedronGeometry(0.36, 0));
    this.mineRingGeo = markSharedGeo(new THREE.TorusGeometry(0.46, 0.05, 8, 20));
    this.mineBodyMat = markSharedMat(
      new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        roughness: 0.3,
        metalness: 0.8,
      }),
    );
    this.beamGeo = markSharedGeo(new THREE.BoxGeometry(1, 1, 1.4));
    this.waveCrestGeo = markSharedGeo(new THREE.BoxGeometry(1, 1, 1.8));
    this.waveInnerGeo = markSharedGeo(new THREE.BoxGeometry(1, 1, 2.0));
    this.lanceGeo = markSharedGeo(new THREE.CylinderGeometry(0.18, 0.28, 1, 10));

    if (prewarm) {
      for (let i = 0; i < 12; i++) this.projectiles.push(this.createProjectileSlot());
      for (let i = 0; i < 6; i++) this.mines.push(this.createMineSlot());
      for (let i = 0; i < 8; i++) this.beams.push(this.createBeamSlot());
      for (let i = 0; i < 4; i++) this.shockwaves.push(this.createShockwaveSlot());
      for (let i = 0; i < 4; i++) this.lances.push(this.createLanceSlot());
    }
  }

  private createProjectileSlot(): PooledProjectileSlot {
    const mat = markSharedMat(
      new THREE.MeshStandardMaterial({
        color: 0xf43f5e,
        emissive: 0xf43f5e,
        emissiveIntensity: 2.2,
        roughness: 0.15,
        metalness: 0.2,
      }),
    );
    const mesh = new THREE.Mesh(this.projGeo, mat);
    mesh.visible = false;
    return { mesh, mat, inUse: false };
  }

  private createMineSlot(): PooledMineSlot {
    const group = new THREE.Group();
    const ringMat = markSharedMat(
      new THREE.MeshStandardMaterial({
        color: 0xa78bfa,
        emissive: 0xa78bfa,
        emissiveIntensity: 2.0,
        roughness: 0.2,
        metalness: 0.4,
      }),
    );
    const core = new THREE.Mesh(this.mineCoreGeo, this.mineBodyMat);
    const ring = new THREE.Mesh(this.mineRingGeo, ringMat);
    group.add(core, ring);
    group.visible = false;
    return { group, ringMat, inUse: false };
  }

  private createBeamSlot(): PooledBeamSlot {
    const mat = markSharedMat(
      new THREE.MeshBasicMaterial({
        color: 0xf43f5e,
        transparent: true,
        opacity: 0.8,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    const mesh = new THREE.Mesh(this.beamGeo, mat);
    mesh.visible = false;
    return { mesh, mat, inUse: false };
  }

  private createShockwaveSlot(): PooledShockwaveSlot {
    const group = new THREE.Group();
    const mat = markSharedMat(
      new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.86,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const crest = new THREE.Mesh(this.waveCrestGeo, mat);
    const inner = new THREE.Mesh(this.waveInnerGeo, mat);
    group.add(crest, inner);
    group.visible = false;
    return { group, crest, inner, mat, inUse: false };
  }

  private createLanceSlot(): PooledResonanceSlot {
    const mat = markSharedMat(
      new THREE.MeshBasicMaterial({
        color: 0x10b981,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const mesh = new THREE.Mesh(this.lanceGeo, mat);
    mesh.visible = false;
    return { mesh, mat, inUse: false };
  }

  public acquireProjectile(
    parent: THREE.Group,
    x: number,
    y: number,
    colorHex: number,
  ): PooledProjectileSlot {
    let slot = this.projectiles.find((s) => !s.inUse);
    if (!slot) {
      slot = this.createProjectileSlot();
      this.projectiles.push(slot);
    }
    slot.inUse = true;
    slot.mat.color.setHex(colorHex);
    slot.mat.emissive.setHex(colorHex);
    slot.mat.emissiveIntensity = 2.2;
    slot.mesh.position.set(x, y, 0);
    slot.mesh.rotation.set(0, 0, 0);
    slot.mesh.visible = true;
    if (slot.mesh.parent !== parent) parent.add(slot.mesh);
    return slot;
  }

  public releaseProjectile(parent: THREE.Group, slot: PooledProjectileSlot) {
    slot.inUse = false;
    slot.mesh.visible = false;
    if (slot.mesh.parent === parent) parent.remove(slot.mesh);
  }

  public acquireMine(
    parent: THREE.Group,
    x: number,
    y: number,
    colorHex: number,
  ): PooledMineSlot {
    let slot = this.mines.find((s) => !s.inUse);
    if (!slot) {
      slot = this.createMineSlot();
      this.mines.push(slot);
    }
    slot.inUse = true;
    slot.ringMat.color.setHex(colorHex);
    slot.ringMat.emissive.setHex(colorHex);
    slot.ringMat.emissiveIntensity = 0.7;
    slot.group.position.set(x, y, 0);
    slot.group.rotation.set(0, 0, 0);
    slot.group.visible = true;
    if (slot.group.parent !== parent) parent.add(slot.group);
    return slot;
  }

  public releaseMine(parent: THREE.Group, slot: PooledMineSlot) {
    slot.inUse = false;
    slot.group.visible = false;
    if (slot.group.parent === parent) parent.remove(slot.group);
  }

  public acquireBeam(
    parent: THREE.Group,
    cx: number,
    cy: number,
    len: number,
    thickness: number,
    angle: number,
    colorHex: number,
    opacity: number,
  ): PooledBeamSlot {
    let slot = this.beams.find((s) => !s.inUse);
    if (!slot) {
      slot = this.createBeamSlot();
      this.beams.push(slot);
    }
    slot.inUse = true;
    slot.mat.color.setHex(colorHex);
    slot.mat.opacity = opacity;
    slot.mesh.position.set(cx, cy, 0);
    slot.mesh.scale.set(len, thickness, 1);
    slot.mesh.rotation.set(0, 0, angle);
    slot.mesh.visible = true;
    if (slot.mesh.parent !== parent) parent.add(slot.mesh);
    return slot;
  }

  public releaseBeam(parent: THREE.Group, slot: PooledBeamSlot) {
    slot.inUse = false;
    slot.mesh.visible = false;
    if (slot.mesh.parent === parent) parent.remove(slot.mesh);
  }

  public acquireShockwave(
    parent: THREE.Group,
    x: number,
    y: number,
    halfWidth: number,
    halfHeight: number,
    colorHex: number,
  ): PooledShockwaveSlot {
    let slot = this.shockwaves.find((s) => !s.inUse);
    if (!slot) {
      slot = this.createShockwaveSlot();
      this.shockwaves.push(slot);
    }
    slot.inUse = true;
    slot.mat.color.setHex(colorHex);
    slot.mat.opacity = 0.86;
    slot.crest.scale.set(halfWidth * 2, halfHeight * 2, 1);
    slot.inner.scale.set(halfWidth * 1.15, halfHeight * 2.25, 1);
    slot.group.position.set(x, y, 0);
    slot.group.visible = true;
    if (slot.group.parent !== parent) parent.add(slot.group);
    return slot;
  }

  public releaseShockwave(parent: THREE.Group, slot: PooledShockwaveSlot) {
    slot.inUse = false;
    slot.group.visible = false;
    if (slot.group.parent === parent) parent.remove(slot.group);
  }

  public acquireLance(
    parent: THREE.Group,
    fromX: number,
    fromY: number,
    fromZ: number,
    toX: number,
    toY: number,
    toZ: number,
  ): PooledResonanceSlot {
    let slot = this.lances.find((s) => !s.inUse);
    if (!slot) {
      slot = this.createLanceSlot();
      this.lances.push(slot);
    }
    const dx = toX - fromX;
    const dy = toY - fromY;
    const dz = toZ - fromZ;
    const len = Math.max(0.2, Math.hypot(dx, dy, dz));
    _dirVec.set(dx / len, dy / len, dz / len);

    slot.inUse = true;
    slot.mat.opacity = 0.92;
    slot.mesh.position.set(
      (fromX + toX) * 0.5,
      (fromY + toY) * 0.5,
      (fromZ + toZ) * 0.5,
    );
    slot.mesh.scale.set(1, len, 1);
    slot.mesh.quaternion.setFromUnitVectors(_yAxis, _dirVec);
    slot.mesh.visible = true;
    if (slot.mesh.parent !== parent) parent.add(slot.mesh);
    return slot;
  }

  public releaseLance(parent: THREE.Group, slot: PooledResonanceSlot) {
    slot.inUse = false;
    slot.mesh.visible = false;
    if (slot.mesh.parent === parent) parent.remove(slot.mesh);
  }

  public releaseAll(parent: THREE.Group) {
    for (const s of this.projectiles) {
      if (s.inUse || s.mesh.parent === parent) this.releaseProjectile(parent, s);
    }
    for (const s of this.mines) {
      if (s.inUse || s.group.parent === parent) this.releaseMine(parent, s);
    }
    for (const s of this.beams) {
      if (s.inUse || s.mesh.parent === parent) this.releaseBeam(parent, s);
    }
    for (const s of this.shockwaves) {
      if (s.inUse || s.group.parent === parent) this.releaseShockwave(parent, s);
    }
    for (const s of this.lances) {
      if (s.inUse || s.mesh.parent === parent) this.releaseLance(parent, s);
    }
  }

  public dispose() {
    this.projGeo.dispose();
    this.mineCoreGeo.dispose();
    this.mineRingGeo.dispose();
    this.mineBodyMat.dispose();
    this.beamGeo.dispose();
    this.waveCrestGeo.dispose();
    this.waveInnerGeo.dispose();
    this.lanceGeo.dispose();

    for (const s of this.projectiles) s.mat.dispose();
    for (const s of this.mines) s.ringMat.dispose();
    for (const s of this.beams) s.mat.dispose();
    for (const s of this.shockwaves) s.mat.dispose();
    for (const s of this.lances) s.mat.dispose();

    this.projectiles = [];
    this.mines = [];
    this.beams = [];
    this.shockwaves = [];
    this.lances = [];
  }
}
