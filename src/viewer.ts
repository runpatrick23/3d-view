import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader, DRACO_GLTF_CONFIG } from 'three/addons/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { clamp, easeInOutCubic, fitDistance, shortestTurn } from './framing';

export type Finish = 'colour' | 'figurine';
export type Preset = 'full' | 'face';

export interface ModelStats {
  triangles: number;
  /** Width, height and depth of the scan as stored in the file. */
  size: [number, number, number];
}

export interface LoadOptions {
  /** Degrees to turn the model so that it faces the camera at 0°. */
  frontDeg?: number;
  /** Which axis points up in the file. glTF says Y; some scanners write Z. */
  upAxis?: 'y' | 'z';
}

interface Flight {
  start: number;
  duration: number;
  fromTarget: THREE.Vector3;
  toTarget: THREE.Vector3;
  fromTheta: number;
  turn: number;
  fromPhi: number;
  toPhi: number;
  fromRadius: number;
  toRadius: number;
  preset: Preset | null;
}

interface Look {
  disc: number;
  discEdge: number;
  ticks: number;
  tickOpacity: number;
  shadow: number;
  key: number;
  rim: number;
  env: number;
}

/** Height every scan is scaled to, so lights and shadows behave the same. */
const FIGURE_HEIGHT = 1.7;
const DISC_THICKNESS = 0.028;
const FOV = 30;
const DEG = Math.PI / 180;

const LOOKS: Record<Finish, Look> = {
  colour: {
    disc: 0xe9e4dc,
    discEdge: 0xd3cdc3,
    ticks: 0x1b1d1f,
    tickOpacity: 0.42,
    shadow: 0.24,
    key: 1.35,
    rim: 0.7,
    env: 0.95,
  },
  figurine: {
    disc: 0x2c2e31,
    discEdge: 0x1d1f21,
    ticks: 0xf1ede6,
    tickOpacity: 0.4,
    shadow: 0.55,
    key: 2.3,
    rim: 1.15,
    env: 0.42,
  },
};

const CLAY_COLOUR = 0xece8e0;

export class AvatarViewer {
  /** Called with the camera azimuth in radians whenever it changes. */
  onAzimuth: (radians: number) => void = () => {};
  /** Called when the view stops matching a preset, or starts matching one. */
  onPreset: (preset: Preset | null) => void = () => {};
  /** Called the first time the visitor touches the scene. */
  onFirstTouch: () => void = () => {};

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.02, 60);
  private readonly controls: OrbitControls;
  private readonly loader: GLTFLoader;
  private readonly draco: DRACOLoader;
  private readonly ktx2: KTX2Loader;

  private readonly lightRig = new THREE.Group();
  private readonly keyLight = new THREE.DirectionalLight(0xfff3e4, 1);
  private readonly rimLight = new THREE.DirectionalLight(0xdde7ff, 1);
  private readonly disc: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshStandardMaterial[]>;
  private readonly ticks: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>;
  private readonly shadowCatcher: THREE.Mesh<THREE.CircleGeometry, THREE.ShadowMaterial>;
  private readonly modelRoot = new THREE.Group();

  private readonly clay = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  private readonly raycaster = new THREE.Raycaster();

  private model: THREE.Object3D | null = null;
  private finish: Finish = 'colour';
  private preset: Preset | null = 'full';
  private flight: Flight | null = null;
  private spin = true;
  private spinTimer = 0;
  private touching = false;
  private touched = false;
  private dirty = true;
  private lastFrame = performance.now();
  private lastAzimuth = Number.NaN;
  private width = 1;
  private height = 1;
  private insetTop = 0;
  private insetBottom = 0;
  private footprint = 0.5;
  private fullDistance = 6;
  private reducedMotion = false;

  private tapTime = 0;
  private tapX = 0;
  private tapY = 0;
  private downX = 0;
  private downY = 0;
  private downTime = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // Soft, even studio light that needs no downloaded image.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // The lights sit in a rig that follows the camera around the figure.
    // To the eye that is the same as the figure turning on a turntable
    // under fixed studio lights: every angle is lit equally well.
    this.keyLight.position.set(-1.5, 3.1, 2.5);
    this.keyLight.target.position.set(0, FIGURE_HEIGHT * 0.5, 0);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.radius = 5;
    this.keyLight.shadow.bias = -0.0004;
    this.keyLight.shadow.normalBias = 0.02;
    const shadowCam = this.keyLight.shadow.camera;
    shadowCam.left = -1.6;
    shadowCam.right = 1.6;
    shadowCam.top = 1.7;
    shadowCam.bottom = -1.7;
    shadowCam.near = 0.5;
    shadowCam.far = 9;
    this.rimLight.position.set(1.9, 2.3, -2.7);
    this.rimLight.target.position.set(0, FIGURE_HEIGHT * 0.55, 0);
    this.lightRig.add(this.keyLight, this.keyLight.target, this.rimLight, this.rimLight.target);
    this.scene.add(this.lightRig);

    // Turntable: a low disc with degree marks, plus a soft shadow around it.
    const discGeometry = new THREE.CylinderGeometry(1, 1, DISC_THICKNESS, 96, 1);
    const discTop = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0 });
    const discSide = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0 });
    this.disc = new THREE.Mesh(discGeometry, [discSide, discTop, discSide]);
    this.disc.position.y = DISC_THICKNESS / 2;
    this.disc.receiveShadow = true;
    this.scene.add(this.disc);

    this.ticks = new THREE.Mesh(
      new THREE.CircleGeometry(1, 96),
      new THREE.MeshBasicMaterial({
        map: makeTickTexture(),
        transparent: true,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    this.ticks.rotation.x = -Math.PI / 2;
    this.ticks.position.y = DISC_THICKNESS + 0.0012;
    this.ticks.renderOrder = 1;
    this.scene.add(this.ticks);

    this.shadowCatcher = new THREE.Mesh(
      new THREE.CircleGeometry(4, 48),
      new THREE.ShadowMaterial({ opacity: 0.2 }),
    );
    this.shadowCatcher.rotation.x = -Math.PI / 2;
    this.shadowCatcher.receiveShadow = true;
    this.scene.add(this.shadowCatcher);

    this.modelRoot.position.y = DISC_THICKNESS;
    this.scene.add(this.modelRoot);

    // Loaders for plain and compressed glTF. The decoders ship with the app (no CDN)
    // and are fetched only when a scan needs them.
    this.draco = new DRACOLoader().setDecoderPath(DRACO_GLTF_CONFIG);
    this.ktx2 = new KTX2Loader().detectSupport(this.renderer);
    this.loader = new GLTFLoader()
      .setDRACOLoader(this.draco)
      .setKTX2Loader(this.ktx2)
      .setMeshoptDecoder(MeshoptDecoder);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.085;
    this.controls.rotateSpeed = 0.85;
    this.controls.zoomSpeed = 1.1;
    this.controls.panSpeed = 0.9;
    this.controls.zoomToCursor = true;
    this.controls.minPolarAngle = 22 * DEG;
    this.controls.maxPolarAngle = 90 * DEG;
    this.controls.autoRotateSpeed = -1.6;
    this.controls.addEventListener('start', this.handleStart);
    this.controls.addEventListener('end', this.handleEnd);

    canvas.addEventListener('pointerdown', this.handlePointerDown);
    canvas.addEventListener('pointerup', this.handlePointerUp);
    canvas.addEventListener('webglcontextlost', (event) => event.preventDefault());
    canvas.addEventListener('webglcontextrestored', () => this.invalidate());

    this.applyLook();
    this.sizeStage(0.5);
    this.renderer.setAnimationLoop(this.tick);
  }

  /** Whether this browser can draw the scene at all. */
  static supported(): boolean {
    try {
      const probe = document.createElement('canvas');
      return Boolean(probe.getContext('webgl2'));
    } catch {
      return false;
    }
  }

  /** Reads a .glb (or self-contained .gltf) and puts it on the turntable. */
  async show(data: ArrayBuffer, basePath: string, options: LoadOptions = {}): Promise<ModelStats> {
    const gltf = await this.loader.parseAsync(data, basePath);
    const model = gltf.scene;

    if (options.upAxis === 'z') model.rotation.x = -Math.PI / 2;
    model.updateMatrixWorld(true);

    const box = new THREE.Box3().setFromObject(model);
    if (box.isEmpty()) throw new Error('The file holds no visible geometry.');
    const size = box.getSize(new THREE.Vector3());
    const centre = box.getCenter(new THREE.Vector3());

    let triangles = 0;
    const maxAnisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    model.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = false;
      const geometry = mesh.geometry;
      triangles += (geometry.index ? geometry.index.count : geometry.attributes.position.count) / 3;
      if (!geometry.attributes.normal) geometry.computeVertexNormals();
      for (const material of asArray(mesh.material)) tuneScanMaterial(material, maxAnisotropy);
    });

    // Centre the scan over the turntable, feet on the disc, at a fixed height.
    const pivot = new THREE.Group();
    model.position.sub(new THREE.Vector3(centre.x, box.min.y, centre.z));
    pivot.add(model);
    const scale = FIGURE_HEIGHT / size.y;
    pivot.scale.setScalar(scale);
    pivot.rotation.y = (options.frontDeg ?? 0) * DEG;

    this.clearModel();
    this.model = pivot;
    this.modelRoot.add(pivot);
    if (this.finish === 'figurine') this.applyFinish();

    this.footprint = clamp(Math.hypot(size.x, size.z) * scale, 0.3, 2.4);
    this.sizeStage(this.footprint);
    this.preset = 'full';
    this.flight = null;
    this.applyPreset('full');
    this.onPreset('full');
    this.restartSpin(1200);
    this.invalidate();

    return { triangles: Math.round(triangles), size: [size.x, size.y, size.z] };
  }

  setFinish(finish: Finish): void {
    if (finish === this.finish) return;
    this.finish = finish;
    this.applyFinish();
    this.applyLook();
    this.invalidate();
  }

  setSpin(on: boolean): void {
    this.spin = on;
    if (on) this.restartSpin(0);
    else this.controls.autoRotate = false;
  }

  /** Glide to the whole figure or to the face. */
  goTo(preset: Preset): void {
    this.fly(this.presetGoal(preset), this.reducedMotion ? 1 : 950, preset);
  }

  /** Turn the camera around the figure by an angle, at once. */
  rotateBy(radians: number): void {
    this.flight = null;
    const offset = this.camera.position.clone().sub(this.controls.target);
    const spherical = new THREE.Spherical().setFromVector3(offset);
    spherical.theta += radians;
    this.camera.position.copy(this.controls.target).add(offset.setFromSpherical(spherical));
    this.camera.lookAt(this.controls.target);
    this.noteTouch();
    this.pauseSpin();
    this.invalidate();
  }

  /** Step the view from the keyboard. */
  nudge(turn: number, zoom: number): void {
    const now = this.currentOrbit();
    this.fly(
      {
        target: this.controls.target.clone(),
        theta: now.theta + turn,
        phi: now.phi,
        radius: clamp(now.radius * zoom, this.controls.minDistance, this.controls.maxDistance),
      },
      this.reducedMotion ? 1 : 220,
      null,
    );
    this.noteTouch();
    this.pauseSpin();
  }

  /** Space taken by the header and the control deck, in CSS pixels. */
  setInsets(top: number, bottom: number): void {
    if (top === this.insetTop && bottom === this.insetBottom) return;
    this.insetTop = top;
    this.insetBottom = bottom;
    this.resize(this.width, this.height);
  }

  resize(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    // Shift the picture so the figure sits in the space the controls leave free.
    const shift = (this.insetBottom - this.insetTop) / 2;
    this.camera.setViewOffset(this.width, this.height, 0, shift, this.width, this.height);
    this.camera.updateProjectionMatrix();
    this.updateLimits();
    if (this.preset && !this.flight) this.applyPreset(this.preset);
    this.invalidate();
  }

  invalidate(): void {
    this.dirty = true;
  }

  dispose(): void {
    this.renderer.setAnimationLoop(null);
    this.controls.dispose();
    this.clearModel();
    this.draco.dispose();
    this.ktx2.dispose();
    this.renderer.dispose();
  }

  // ---------------------------------------------------------------- frame

  private readonly tick = (): void => {
    const now = performance.now();
    const dt = Math.min((now - this.lastFrame) / 1000, 0.1);
    this.lastFrame = now;
    const flying = this.advanceFlight();
    const moved = this.controls.update(dt);
    this.keepTargetOnFigure();

    const azimuth = this.controls.getAzimuthalAngle();
    if (azimuth !== this.lastAzimuth) {
      this.lastAzimuth = azimuth;
      this.lightRig.rotation.y = azimuth;
      this.scene.environmentRotation.y = azimuth;
      this.onAzimuth(azimuth);
    }

    if (moved || flying || this.dirty) {
      this.dirty = false;
      this.renderer.render(this.scene, this.camera);
    }
  };

  private advanceFlight(): boolean {
    const flight = this.flight;
    if (!flight) return false;
    const t = clamp((performance.now() - flight.start) / flight.duration, 0, 1);
    const e = easeInOutCubic(t);
    const target = flight.fromTarget.clone().lerp(flight.toTarget, e);
    const spherical = new THREE.Spherical(
      Math.exp(Math.log(flight.fromRadius) + (Math.log(flight.toRadius) - Math.log(flight.fromRadius)) * e),
      flight.fromPhi + (flight.toPhi - flight.fromPhi) * e,
      flight.fromTheta + flight.turn * e,
    );
    this.controls.target.copy(target);
    this.camera.position.copy(target).add(new THREE.Vector3().setFromSpherical(spherical));
    this.camera.lookAt(target);
    if (t >= 1) {
      this.flight = null;
      this.setPreset(flight.preset);
      this.restartSpin(this.touched ? 2600 : 600);
    }
    return true;
  }

  /** Two-finger panning may not drag the figure out of sight. */
  private keepTargetOnFigure(): void {
    const target = this.controls.target;
    const half = this.footprint / 2;
    const x = clamp(target.x, -half, half);
    const y = clamp(target.y, DISC_THICKNESS, DISC_THICKNESS + FIGURE_HEIGHT);
    const z = clamp(target.z, -half, half);
    if (x === target.x && y === target.y && z === target.z) return;
    this.camera.position.x += x - target.x;
    this.camera.position.y += y - target.y;
    this.camera.position.z += z - target.z;
    target.set(x, y, z);
  }

  // ---------------------------------------------------------------- views

  private presetGoal(preset: Preset): { target: THREE.Vector3; theta: number; phi: number; radius: number } {
    const visible = Math.max(0.3, (this.height - this.insetTop - this.insetBottom) / this.height);
    if (preset === 'face') {
      const radius = fitDistance(FIGURE_HEIGHT * 0.2, FIGURE_HEIGHT * 0.25, FOV, this.camera.aspect, 0.8, 0.8 * visible);
      return {
        target: new THREE.Vector3(0, DISC_THICKNESS + FIGURE_HEIGHT * 0.925, 0),
        theta: 0,
        phi: 88 * DEG,
        radius: Math.max(radius, this.controls.minDistance),
      };
    }
    return {
      target: new THREE.Vector3(0, DISC_THICKNESS + FIGURE_HEIGHT * 0.5, 0),
      theta: 0,
      phi: 83 * DEG,
      radius: this.fullDistance,
    };
  }

  private applyPreset(preset: Preset): void {
    const goal = this.presetGoal(preset);
    const theta = preset === 'full' && this.touched ? this.currentOrbit().theta : goal.theta;
    this.controls.target.copy(goal.target);
    this.camera.position
      .copy(goal.target)
      .add(new THREE.Vector3().setFromSpherical(new THREE.Spherical(goal.radius, goal.phi, theta)));
    this.camera.lookAt(goal.target);
  }

  private fly(
    goal: { target: THREE.Vector3; theta: number; phi: number; radius: number },
    duration: number,
    preset: Preset | null,
  ): void {
    const now = this.currentOrbit();
    this.controls.autoRotate = false;
    window.clearTimeout(this.spinTimer);
    this.flight = {
      start: performance.now(),
      duration,
      fromTarget: this.controls.target.clone(),
      toTarget: goal.target,
      fromTheta: now.theta,
      turn: shortestTurn(now.theta, goal.theta),
      fromPhi: now.phi,
      toPhi: goal.phi,
      fromRadius: now.radius,
      toRadius: goal.radius,
      preset,
    };
    this.invalidate();
  }

  private currentOrbit(): THREE.Spherical {
    return new THREE.Spherical().setFromVector3(this.camera.position.clone().sub(this.controls.target));
  }

  private updateLimits(): void {
    const visible = Math.max(0.3, (this.height - this.insetTop - this.insetBottom) / this.height);
    this.fullDistance = fitDistance(
      this.footprint,
      FIGURE_HEIGHT + DISC_THICKNESS,
      FOV,
      this.camera.aspect,
      0.9,
      0.86 * visible,
    );
    this.controls.minDistance = FIGURE_HEIGHT * 0.15;
    this.controls.maxDistance = this.fullDistance * 1.45;
  }

  private setPreset(preset: Preset | null): void {
    if (preset === this.preset) return;
    this.preset = preset;
    this.onPreset(preset);
  }

  // ----------------------------------------------------------- interaction

  private readonly handleStart = (): void => {
    this.touching = true;
    this.flight = null;
    this.pauseSpin();
    this.noteTouch();
    this.setPreset(null);
  };

  private readonly handleEnd = (): void => {
    this.touching = false;
    this.restartSpin(3600);
  };

  private readonly handlePointerDown = (event: PointerEvent): void => {
    this.downX = event.clientX;
    this.downY = event.clientY;
    this.downTime = performance.now();
  };

  /** A double tap zooms to the spot that was tapped, or back out. */
  private readonly handlePointerUp = (event: PointerEvent): void => {
    const now = performance.now();
    const isTap = now - this.downTime < 260 && Math.hypot(event.clientX - this.downX, event.clientY - this.downY) < 10;
    if (!isTap) {
      this.tapTime = 0;
      return;
    }
    const isDouble = now - this.tapTime < 340 && Math.hypot(event.clientX - this.tapX, event.clientY - this.tapY) < 34;
    this.tapTime = isDouble ? 0 : now;
    this.tapX = event.clientX;
    this.tapY = event.clientY;
    if (isDouble) this.zoomAt(event.clientX, event.clientY);
  };

  private zoomAt(clientX: number, clientY: number): void {
    if (!this.model) return;
    const orbit = this.currentOrbit();
    if (orbit.radius < this.fullDistance * 0.62) {
      const goal = this.presetGoal('full');
      goal.theta = orbit.theta;
      this.fly(goal, this.reducedMotion ? 1 : 800, 'full');
      return;
    }
    const rect = this.canvas.getBoundingClientRect();
    const pointer = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(pointer, this.camera);
    const hit = this.raycaster.intersectObject(this.model, true)[0];
    if (!hit) return;
    this.fly(
      {
        target: hit.point.clone(),
        theta: orbit.theta,
        phi: clamp(orbit.phi, 60 * DEG, 90 * DEG),
        radius: Math.max(this.controls.minDistance, this.fullDistance * 0.3),
      },
      this.reducedMotion ? 1 : 800,
      null,
    );
  }

  private noteTouch(): void {
    if (this.touched) return;
    this.touched = true;
    this.onFirstTouch();
  }

  private pauseSpin(): void {
    window.clearTimeout(this.spinTimer);
    this.controls.autoRotate = false;
  }

  private restartSpin(delay: number): void {
    window.clearTimeout(this.spinTimer);
    if (!this.spin || this.reducedMotion) return;
    this.spinTimer = window.setTimeout(() => {
      if (this.spin && !this.touching && !this.flight) this.controls.autoRotate = true;
    }, delay);
  }

  // ------------------------------------------------------------ appearance

  private applyLook(): void {
    const look = LOOKS[this.finish];
    this.disc.material[1].color.setHex(look.disc);
    this.disc.material[0].color.setHex(look.discEdge);
    this.ticks.material.color.setHex(look.ticks);
    this.ticks.material.opacity = look.tickOpacity;
    this.shadowCatcher.material.opacity = look.shadow;
    this.keyLight.intensity = look.key;
    this.rimLight.intensity = look.rim;
    this.scene.environmentIntensity = look.env;
  }

  /** Swaps the scan's own colours for a matte, paintable figurine surface. */
  private applyFinish(): void {
    if (!this.model) return;
    const figurine = this.finish === 'figurine';
    this.model.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (!mesh.isMesh) return;
      if (!mesh.userData.scanMaterial) mesh.userData.scanMaterial = mesh.material;
      const original = mesh.userData.scanMaterial as THREE.Material | THREE.Material[];
      mesh.material = figurine
        ? Array.isArray(original)
          ? original.map((material) => this.clayFor(material))
          : this.clayFor(original)
        : original;
    });
  }

  private clayFor(material: THREE.Material): THREE.MeshStandardMaterial {
    let clay = this.clay.get(material);
    if (!clay) {
      const source = material as THREE.MeshStandardMaterial;
      clay = new THREE.MeshStandardMaterial({
        color: CLAY_COLOUR,
        roughness: 0.8,
        metalness: 0,
        side: material.side,
        // Keep fine relief the scan stores as a normal map: it would be printed too.
        normalMap: source.normalMap ?? null,
      });
      if (source.normalMap && source.normalScale) clay.normalScale.copy(source.normalScale);
      this.clay.set(material, clay);
    }
    return clay;
  }

  private sizeStage(footprint: number): void {
    const radius = clamp(footprint * 0.5 + 0.2, 0.46, 1.4);
    this.disc.scale.set(radius, 1, radius);
    this.ticks.scale.set(radius, radius, 1);
    this.updateLimits();
  }

  private clearModel(): void {
    if (!this.model) return;
    this.modelRoot.remove(this.model);
    this.model.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry.dispose();
      const original = (mesh.userData.scanMaterial ?? mesh.material) as THREE.Material | THREE.Material[];
      for (const material of asArray(original)) disposeMaterial(material);
    });
    for (const clay of this.clay.values()) clay.dispose();
    this.clay.clear();
    this.model = null;
  }
}

function asArray<T>(value: T | T[]): T[] {
  return Array.isArray(value) ? value : [value];
}

/**
 * Scans rarely describe their surface fully. Two fixes make them read well:
 * sharper textures when zoomed in at an angle, and no accidental "metal".
 */
function tuneScanMaterial(material: THREE.Material, anisotropy: number): void {
  const standard = material as THREE.MeshStandardMaterial;
  for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap'] as const) {
    const texture = standard[key];
    if (texture) texture.anisotropy = anisotropy;
  }
  // glTF treats a missing metallic value as fully metallic, which turns a
  // person dark and mirror-like. No scan of a visitor is solid metal.
  if (standard.isMeshStandardMaterial && !standard.metalnessMap && standard.metalness === 1) {
    standard.metalness = 0;
  }
}

function disposeMaterial(material: THREE.Material): void {
  for (const value of Object.values(material)) {
    if (value instanceof THREE.Texture) value.dispose();
  }
  material.dispose();
}

/** Degree marks for the turntable, drawn once: a tick every 5°, longer every 15° and 45°. */
function makeTickTexture(): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  if (context) {
    context.translate(size / 2, size / 2);
    context.strokeStyle = '#ffffff';
    context.lineCap = 'butt';
    const outer = size * 0.468;
    for (let degree = 0; degree < 360; degree += 5) {
      const major = degree % 45 === 0;
      const medium = degree % 15 === 0;
      const length = major ? size * 0.05 : medium ? size * 0.032 : size * 0.018;
      context.lineWidth = major ? 3 : 2;
      context.globalAlpha = major ? 1 : medium ? 0.8 : 0.55;
      const angle = degree * DEG;
      context.beginPath();
      context.moveTo(Math.sin(angle) * outer, Math.cos(angle) * outer);
      context.lineTo(Math.sin(angle) * (outer - length), Math.cos(angle) * (outer - length));
      context.stroke();
    }
    // A thin ring inside the marks and a notch that shows the front.
    context.globalAlpha = 0.35;
    context.lineWidth = 1.5;
    context.beginPath();
    context.arc(0, 0, size * 0.405, 0, Math.PI * 2);
    context.stroke();
    context.globalAlpha = 1;
    context.fillStyle = '#ffffff';
    context.beginPath();
    context.moveTo(0, outer + size * 0.022);
    context.lineTo(-size * 0.011, outer + size * 0.004);
    context.lineTo(size * 0.011, outer + size * 0.004);
    context.closePath();
    context.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
