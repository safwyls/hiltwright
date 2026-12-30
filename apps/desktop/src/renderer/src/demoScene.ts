// The demo room: a saber in a dark 3D space, wielded with the mouse.
//
// three.js draws the room, the hilt and the blade; the blade's colours come from the same LED simulator as the 2D
// previews (packages/core/src/sim.ts), so what is seen here is what the firmware would compute. The saber's motion
// is fed back into the simulator the way the saber's own sensors would report it: tilt from where the blade points
// (gravity), swing speed from how fast it turns (gyro), twist from the roll of the hilt.
//
// The mouse holds the hilt, not the tip. The hand goes where it is dragged; the blade is a rod with some mass, so it
// trails a quick move, whips through and settles, and where the hand is relative to the body decides where the
// blade comes to rest: up when the hand is high, out and down when it is low.

import * as THREE from 'three';
import { themeById } from '../../shared/themes';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { BladeSim, CLASH_G, OFF_SOUND_SECONDS, PROPS, showsWhileOff, type OffEffect, type EffectType, type LockupType, type PropBehaviour } from '@hiltwright/core';
import { Wield, handOnArc } from './wield';
import { Steer } from './steer';
import type { Move } from './flourish';
import { filmPass, lampColour, lightMaterial, lightOf, setLight, stripByte, tipGeometry } from './bladeLight';
import { disposeObject, fitHilt, type HiltFit } from './hiltModel';

/** The room's colours in the theme in force. WebGL cannot read CSS tokens, so the theme list carries them. */
const roomColours = () => themeById(document.documentElement.dataset.theme).scene;
const BLADE_LENGTH = 0.92; // metres: a 36 inch blade, the default
const BLADE_RADIUS = 0.0127; // a one inch tube, the default
export { BLADE_DIAMETERS, STRIP_DENSITIES, DEFAULT_SCENE, type BladeDiameter, type SceneSettings } from '../../shared/demoSettings';
import { DEFAULT_SCENE, BLADE_DIAMETERS, type SceneSettings } from '../../shared/demoSettings';
/** How many LEDs a blade of `metres` holds: the strip is cut to the blade, never crammed. */
export const ledsFor = (metres: number, perMetre: number): number => Math.max(1, Math.round(metres * perMetre));
const HILT_LENGTH = 0.27;
const HOME_AT = { x: 0.3, y: 1.3 }; // where the hand starts, across and up
const REACH = { x: 0.8, low: 0.7, high: 1.8, push: 0.32 }; // how far the hand can go, and how far forward it reaches mid-sweep
const HOME = handOnArc(HOME_AT.x, HOME_AT.y, REACH.x, REACH.push);
/** See wield.ts. The wielder stands on the viewer's side, so the chest is behind the hand and the blade points into the room; under-damped so a swing follows through. */
const WIELD = { length: BLADE_LENGTH, chest: [0, 1.08, 0.5] as [number, number, number], stiffness: 70, damping: 9.5, handSpeed: 22 };
/** Steer mode: where the hand stays, how the blade starts (pointing right and a little away, tilted up), and how it answers a drag. */
const STEER_HAND: [number, number, number] = [-0.42, 0.98, 0.1];
const STEER_START = { yaw: 62, pitch: 42 };
const STEER = { yawPerPixel: 0.35, pitchPerPixel: 0.3, follow: 16, minPitch: -85, maxPitch: 85 };
/** The view the room opens with: a little to one side and above, so the floor reads as a floor. */
const VIEW = { yaw: 0.42, pitch: 0.3, distance: 2.0, focus: [-0.36, 1.33, 0.05] as [number, number, number] };
/** Hold mode is wielded from the viewer's side, so its view is from behind the wielder: nearly straight on and well above, so a level sweep reads as an arc over the floor. */
const VIEW_HOLD = { yaw: 0.5, pitch: 0.46, distance: 1.8, focus: [0.28, 1.36, -0.62] as [number, number, number] };
const UP = new THREE.Vector3(0, 1, 0);

/**
 * How the mouse moves the saber.
 * 'steer': the hand stays put; dragging left and right swings the blade in an arc parallel to the floor, up and down tilts it.
 * 'hold': the drag moves the hand that holds the hilt and the blade follows with its own weight (wield.ts).
 */
export type ControlMode = 'steer' | 'hold';

export interface Motion { swing: number; tilt: number; turn: number; twist: number; on: boolean; /** Preon is playing: the blade lights when it ends. */ preon?: boolean }
/** What the saber did, for whoever makes its sounds. `motion` comes every frame with the blade's turn rate. */
/**
 * What the font decides about ignition and retraction, in seconds: preon runs before the blade lights, and
 * EFFECT_POSTOFF follows the retraction sound when the font has pstoff (hybrid_font.h SB_Preon, Loop, SB_Off).
 */
export interface IgnitionSound {
  /** Null from either: no font is loaded. */
  preon(): { preon: number; out: number } | null;
  cancelPreon(): void;
  retract(): { in: number; postoff: number } | null;
}

export type SaberEvent = { kind: 'on' } | { kind: 'off' } | { kind: 'clash' } | { kind: 'blast' } | { kind: 'stab' } | { kind: 'lockup'; type: LockupType | null } | { kind: 'motion'; degPerSec: number; dt: number } | { kind: 'sound'; n: number };

export class DemoScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly composer: EffectComposer;
  private readonly glowComposer: EffectComposer;
  private readonly glowing = new Set<THREE.Object3D>();
  private readonly black = new THREE.MeshBasicMaterial({ color: 0x000000 });
  private readonly bloom: UnrealBloomPass;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(42, 1, 0.05, 60);
  private readonly saber = new THREE.Group();
  private readonly roll = new THREE.Group();
  private ledData: Uint8Array<ArrayBuffer>;
  private ledTexture: THREE.DataTexture;
  private lookId: string;
  private args = new Map<number, string>();
  private readonly tipMaterial = lightMaterial(null);
  /** The blade's tube as a thing in the room: grey polycarbonate, lit by the room's lamps. The blade's light is then laid over it. */
  private readonly tubeMaterial = new THREE.MeshStandardMaterial({ color: 0x4a4e54, roughness: 0.38, metalness: 0 });
  /** Whether the screen this window is on shows more than the web's colours. It can change: a window can be dragged to another. */
  private readonly wideScreen = window.matchMedia('(color-gamut: p3)');
  private readonly film: ReturnType<typeof filmPass>;
  private readonly lights: THREE.PointLight[] = [];
  private readonly raycaster = new THREE.Raycaster();
  private sim: BladeSim;
  private leds: number;
  /** The number of LEDs in a blade is a property of the blade; the page reads it back to show. */
  get ledCount(): number { return this.leds; }
  private raf = 0;
  private lastFrame = 0;
  private disposed = false;

  /** The hand follows the cursor and the blade follows the hand: see wield.ts. */
  private readonly wield = new Wield(HOME, WIELD);
  private readonly steer = new Steer(STEER_START.yaw, STEER_START.pitch, STEER);
  private mode: ControlMode = 'hold';
  private readonly hand = new THREE.Vector3(...HOME);
  private readonly dir = new THREE.Vector3(...this.wield.dir);
  private lastDrag: { x: number; y: number } | null = null;
  /** Where the drag has put the hand, across and up; its depth comes from the arc of the arm. */
  private readonly handAt = { ...HOME_AT };
  private grabOffset: { x: number; y: number } | null = null;
  private swing = 0;
  private twistTarget = 0;
  private twist = 0;
  private orbit = { yaw: VIEW_HOLD.yaw, pitch: VIEW_HOLD.pitch };
  /** Where the camera looks, moved by panning. */
  private readonly focus = new THREE.Vector3(...VIEW_HOLD.focus);
  /** How far the camera stands from what it looks at; it eases toward the distance asked for. */
  private distance = VIEW_HOLD.distance;
  private distanceTarget = VIEW_HOLD.distance;
  private settings: SceneSettings = { ...DEFAULT_SCENE };
  private light = lightOf(DEFAULT_SCENE);
  private bladeMaterial!: THREE.ShaderMaterial;
  private tube!: THREE.Mesh;
  /** The staff's second blade: the same tube and tip geometry hung from the pommel, pointing the other way, with its own LEDs and look. */
  private staff: THREE.Group | null = null;
  private staffLights: THREE.PointLight[] = [];
  private staffSim: BladeSim | null = null;
  private staffLookId: string;
  private staffArgs = new Map<number, string>();
  private staffData: Uint8Array<ArrayBuffer> | null = null;
  private staffTexture: THREE.DataTexture | null = null;
  private staffMaterial: THREE.ShaderMaterial | null = null;
  private readonly staffTipMaterial = lightMaterial(null);
  private staffSeat = 0;
  private lastTilt = 0;
  private hiltLength = HILT_LENGTH;
  private tipMesh!: THREE.Mesh;
  private bladeLength = BLADE_LENGTH;
  private bladeRadius = BLADE_RADIUS;
  private grid!: THREE.GridHelper;
  private builtInHilt!: THREE.Group;
  private customHilt: { model: THREE.Object3D; group: THREE.Group } | null = null;
  private roomLamps: { light: THREE.Light; base: number }[] = [];
  onMotion: ((m: Motion) => void) | null = null;
  onEvent: ((e: SaberEvent) => void) | null = null;
  /** The loaded font's side of ignition and retraction. Without one, only a style with a light for them has a preon and a postoff. */
  sound: IgnitionSound | null = null;
  private preonTimer: ReturnType<typeof setTimeout> | null = null;
  private postoffTimer: ReturnType<typeof setTimeout> | null = null;
  private lastReport = 0;

  constructor(private readonly host: HTMLElement, lookId: string, leds = ledsFor(BLADE_LENGTH, 144)) {
    this.leds = leds; this.lookId = lookId; this.staffLookId = lookId;
    this.sim = new BladeSim(lookId, leds, 1 + Math.floor(Math.random() * 1e6));
    this.listen(this.sim);
    this.sim.prop = this.prop;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.setClearColor(roomColours().clear);
    this.renderer.domElement.style.display = 'block';
    // A lost context (the GPU reset, or its process restarted) leaves the room black: say so in the run log. three.js
    // itself asks for the context back and rebuilds when it returns.
    this.renderer.domElement.addEventListener('webglcontextlost', () => console.warn('[demo] the room\'s WebGL context was lost (the GPU reset or its process restarted)'));
    this.renderer.domElement.addEventListener('webglcontextrestored', () => { console.log('[demo] the room\'s WebGL context is back'); this.matchScreen(); });
    host.appendChild(this.renderer.domElement);

    this.scene.background = new THREE.Color(roomColours().clear);
    // Something for metal to reflect: a neutral studio room, dim, so chrome reads as chrome rather than black.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.35;
    pmrem.dispose();
    this.scene.fog = new THREE.FogExp2(roomColours().clear, 0.09);
    this.buildRoom();

    // The blade: a tube whose colour along its length is the LED strip, one texel per LED.
    this.ledData = new Uint8Array(new ArrayBuffer(leds * 4));
    this.ledTexture = DemoScene.stripTexture(this.ledData, leds);
    const bladeMaterial = lightMaterial(this.ledTexture);
    this.bladeMaterial = bladeMaterial;
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(BLADE_RADIUS, BLADE_RADIUS, BLADE_LENGTH, 20, 1, true), bladeMaterial);
    tube.position.y = HILT_LENGTH / 2 + BLADE_LENGTH / 2;
    const tip = new THREE.Mesh(tipGeometry(BLADE_RADIUS), this.tipMaterial);
    tip.position.y = HILT_LENGTH / 2 + BLADE_LENGTH;
    this.tube = tube; this.tipMesh = tip;
    this.glowing.add(tube); this.glowing.add(tip);
    this.builtInHilt = this.buildHilt();
    this.roll.add(tube, tip, this.builtInHilt);
    this.saber.add(this.roll);
    this.saber.position.copy(this.hand);
    this.scene.add(this.saber);

    // The blade lights the room: three lamps along it, coloured by that stretch of LEDs.
    for (let i = 0; i < 3; i++) {
      const lamp = new THREE.PointLight(0xffffff, 0, 7, 2);
      lamp.position.y = HILT_LENGTH / 2 + this.bladeLength * (0.18 + i * 0.32);
      this.roll.add(lamp);
      this.lights.push(lamp);
    }

    // Only the blade glows. The room is drawn twice: once with everything but the blade blacked out, which is the
    // blade's light and is blurred into the glow, and once with the blade as an unlit tube; bladeLight.ts puts the
    // two together. (Blooming the whole picture made the lit hilt and floor glow too, and a brightness threshold
    // would have cut blue blades out, since blue carries little luma.)
    this.glowComposer = new EffectComposer(this.renderer, DemoScene.frameBuffer());
    this.glowComposer.renderToScreen = false;
    this.glowComposer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), this.light.halo, this.light.spread, 0);
    this.glowComposer.addPass(this.bloom);
    this.film = filmPass(this.glowComposer.renderTarget2.texture);
    this.composer = new EffectComposer(this.renderer, DemoScene.frameBuffer());
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(this.film);
    this.wideScreen.addEventListener('change', this.matchScreen);
    this.matchScreen();

    this.resize();
    this.raf = requestAnimationFrame(this.frame);
  }

  /** What a composer draws into: numbers past 1, since a blade is brighter than white, and smooth edges. It is sized by resize(). */
  private static frameBuffer(): THREE.WebGLRenderTarget { return new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }); }

  /** Draw in the colours of the screen the window is on. */
  private readonly matchScreen = (): void => {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    gl.drawingBufferColorSpace = this.wideScreen.matches ? 'display-p3' : 'srgb';
    this.film.uniforms.wide.value = gl.drawingBufferColorSpace === 'display-p3';
  };

  private static stripTexture(data: Uint8Array<ArrayBuffer>, leds: number): THREE.DataTexture {
    const t = new THREE.DataTexture(data, 1, leds, THREE.RGBAFormat);
    t.colorSpace = THREE.SRGBColorSpace;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    return t;
  }

  /** A blade with a different number of LEDs: a new strip texture and a fresh simulator, same look and state. */
  private setLedCount(leds: number): void {
    if (leds === this.leds) return;
    this.leds = leds;
    this.ledTexture.dispose();
    this.ledData = new Uint8Array(new ArrayBuffer(leds * 4));
    this.ledTexture = DemoScene.stripTexture(this.ledData, leds);
    this.bladeMaterial.uniforms.map.value = this.ledTexture;
    const on = this.sim.isOn;
    this.sim = new BladeSim(this.lookId, leds, 1 + Math.floor(Math.random() * 1e6));
    this.sim.setArgs(this.args);
    this.listen(this.sim);
    this.sim.prop = this.prop;
    this.sim.setOn(on);
    if (this.staff) this.buildStaffStrip();
  }

  /** The staff blade's own strip texture, material and simulator, sized to the current LED count. */
  private buildStaffStrip(): void {
    this.staffTexture?.dispose();
    this.staffData = new Uint8Array(new ArrayBuffer(this.leds * 4));
    this.staffTexture = DemoScene.stripTexture(this.staffData, this.leds);
    this.staffMaterial ??= lightMaterial(this.staffTexture);
    this.staffMaterial.uniforms.map.value = this.staffTexture;
    setLight(this.staffMaterial, this.light);
    const on = this.staffSim?.isOn ?? this.sim.isOn;
    this.staffSim = new BladeSim(this.staffLookId, this.leds, 1 + Math.floor(Math.random() * 1e6));
    this.staffSim.setArgs(this.staffArgs);
    this.staffSim.prop = this.prop;
    this.staffSim.setOn(on);
    this.staffSim.setAngle(-this.lastTilt); this.staffSim.setTwist(this.twist);
  }

  private buildRoom(): void {
    // The floor barely picks up the reflection environment: it is there for the metal of the hilt, not to grey the room.
    const floor = new THREE.Mesh(new THREE.CircleGeometry(14, 64), new THREE.MeshStandardMaterial({ color: roomColours().floor, roughness: 0.42, metalness: 0.35, envMapIntensity: 0.08 }));
    floor.rotation.x = -Math.PI / 2;
    this.scene.add(floor);
    const grid = new THREE.GridHelper(28, 56, roomColours().gridMajor, roomColours().gridMinor);
    this.grid = grid;
    grid.position.y = 0.002;
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.55;
    this.scene.add(grid);
    const ambient = new THREE.AmbientLight(roomColours().ambient, 0.5);
    this.scene.add(ambient);
    // A soft lamp by the viewer, so the hilt reads as metal even with the blade off.
    const fill = new THREE.PointLight(roomColours().fill, 6, 8, 2);
    fill.position.set(0.6, 1.7, 2.0);
    this.scene.add(fill);
    const key = new THREE.DirectionalLight(roomColours().key, 0.9);
    key.position.set(-2, 4, 3);
    this.scene.add(key);
    this.roomLamps = [{ light: ambient, base: 0.5 }, { light: fill, base: 6 }, { light: key, base: 0.9 }];
  }

  /** A plain hilt, deliberately not round all the way: the control box is what makes a twist visible. */
  private buildHilt(): THREE.Group {
    const g = new THREE.Group();
    const steel = new THREE.MeshStandardMaterial({ color: 0x9aa7b4, roughness: 0.32, metalness: 0.9 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x1a1f25, roughness: 0.6, metalness: 0.5 });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.0175, 0.0175, HILT_LENGTH, 28), steel);
    g.add(body);
    const emitter = new THREE.Mesh(new THREE.CylinderGeometry(0.0225, 0.019, 0.04, 28), steel);
    emitter.position.y = HILT_LENGTH / 2 - 0.02;
    g.add(emitter);
    const pommel = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.0215, 0.035, 28), dark);
    pommel.position.y = -HILT_LENGTH / 2 + 0.0175;
    g.add(pommel);
    for (let i = 0; i < 6; i++) {
      const rib = new THREE.Mesh(new THREE.CylinderGeometry(0.0195, 0.0195, 0.012, 28), dark);
      rib.position.y = -0.085 + i * 0.022;
      g.add(rib);
    }
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.06, 0.02), dark);
    box.position.set(0, 0.07, 0.022);
    g.add(box);
    const button = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.006, 16), new THREE.MeshStandardMaterial({ color: 0xb3261e, emissive: 0x550a06, roughness: 0.4 }));
    button.rotation.x = Math.PI / 2;
    button.position.set(0, 0.08, 0.034);
    g.add(button);
    return g;
  }

  resize(): void {
    const w = Math.max(1, this.host.clientWidth); const h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.glowComposer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ---- how the room looks ----

  applySettings(next: SceneSettings): void {
    this.settings = { ...next };
    this.light = lightOf(next);
    this.bloom.strength = this.light.halo;
    this.bloom.radius = this.light.spread;
    for (const m of [this.bladeMaterial, this.tipMaterial, this.staffMaterial, this.staffTipMaterial]) if (m) setLight(m, this.light);
    (this.film.uniforms.pale.value as THREE.Vector3).set(...this.light.pale);
    for (const { light, base } of this.roomLamps) light.intensity = base * this.light.room;
    this.scene.environmentIntensity = 0.35 * this.light.room;
    (this.scene.fog as THREE.FogExp2).density = next.haze;
    this.grid.visible = next.grid;
    this.setBlade(next.bladeInches * 0.0254, BLADE_DIAMETERS[next.bladeDiameter] / 2);
    this.setLedCount(ledsFor(next.bladeInches * 0.0254, next.ledsPerMetre));
    this.setStaff(next.staff);
  }

  private setStaff(on: boolean): void {
    if (on && !this.staff) {
      const g = new THREE.Group();
      this.buildStaffStrip();
      const tube = new THREE.Mesh(this.tube.geometry, this.staffMaterial!);
      const tip = new THREE.Mesh(this.tipMesh.geometry, this.staffTipMaterial);
      g.add(tube, tip);
      for (let i = 0; i < 3; i++) { const lamp = new THREE.PointLight(0xffffff, 0, 7, 2); g.add(lamp); this.staffLights.push(lamp); }
      this.glowing.add(tube); this.glowing.add(tip);
      this.roll.add(g);
      this.staff = g;
    } else if (!on && this.staff) {
      for (const o of this.staff.children) this.glowing.delete(o);
      this.roll.remove(this.staff);
      this.staff = null; this.staffLights = []; this.staffSim = null;
    }
    this.placeStaff();
  }

  /** The second blade hangs from the pommel, which is the hilt's length below the emitter, and points down the axis. */
  private placeStaff(): void {
    const g = this.staff;
    if (!g) return;
    const [tube, tip] = g.children as THREE.Mesh[];
    tube.geometry = this.tube.geometry; tip.geometry = this.tipMesh.geometry;
    // The pommel end, plus how deep the second blade is seated in it.
    g.position.y = HILT_LENGTH / 2 - this.hiltLength + this.staffSeat;
    g.rotation.x = Math.PI;
    tube.position.y = this.bladeLength / 2;
    tip.position.y = this.bladeLength;
    this.staffLights.forEach((lamp, i) => { lamp.position.y = this.bladeLength * (0.18 + i * 0.32); });
  }

  /** A different blade in the emitter: the tube, its tip, the lamps along it and the weight in the hand all follow. */
  private setBlade(length: number, radius: number): void {
    if (length === this.bladeLength && radius === this.bladeRadius) return;
    this.bladeLength = length; this.bladeRadius = radius;
    this.tube.geometry.dispose();
    this.tube.geometry = new THREE.CylinderGeometry(radius, radius, length, 20, 1, true);
    this.tube.position.y = HILT_LENGTH / 2 + length / 2;
    this.tipMesh.geometry.dispose();
    this.tipMesh.geometry = tipGeometry(radius);
    this.tipMesh.position.y = HILT_LENGTH / 2 + length;
    this.lights.forEach((lamp, i) => { lamp.position.y = HILT_LENGTH / 2 + length * (0.18 + i * 0.32); });
    this.wield.setLength(length);
    this.placeStaff();
  }

  /**
   * Swap the hilt. `model` is a loaded object (hiltModel.ts) or null for the built-in one; calling again with the same
   * model and a new fit re-seats it. Returns the length it was given, in metres.
   */
  setHilt(model: THREE.Object3D | null, fit: HiltFit): number {
    const old = this.customHilt;
    if (old) { this.roll.remove(old.group); if (old.model !== model) disposeObject(old.model); this.customHilt = null; }
    this.builtInHilt.visible = model === null;
    this.staffSeat = (fit.staffSeatMm ?? 0) / 1000;
    if (!model) { this.hiltLength = HILT_LENGTH; this.placeStaff(); return HILT_LENGTH; }
    const { group, length } = fitHilt(model, fit, HILT_LENGTH / 2);
    this.roll.add(group);
    this.customHilt = { model, group };
    this.hiltLength = length; this.placeStaff();
    return length;
  }

  /**
   * While the room's hilts are still being read: no hilt at all, rather than the stand-in, which is shown only when
   * the chosen hilt turns out to be missing. A hilt loaded meanwhile shows as usual.
   */
  setHiltPending(pending: boolean): void {
    this.builtInHilt.visible = !pending && !this.customHilt;
  }

  // ---- what the page asks of the saber ----

  setLook(lookId: string, args: Map<number, string>, blade: 'main' | 'staff' = 'main'): void {
    if (blade === 'staff') { this.staffLookId = lookId; this.staffArgs = args; if (this.staff) this.buildStaffStrip(); return; }
    const wasOn = this.sim.isOn;
    this.lookId = lookId; this.args = args;
    this.sim = new BladeSim(lookId, this.leds, 1 + Math.floor(Math.random() * 1e6));
    this.sim.setArgs(args);
    this.listen(this.sim);
    this.sim.prop = this.prop;
    this.sim.setOn(wasOn);
  }
  setArgs(args: Map<number, string>, blade: 'main' | 'staff' = 'main'): void {
    if (blade === 'staff') { this.staffArgs = args; this.staffSim?.setArgs(args); return; }
    this.args = args; this.sim.setArgs(args);
  }
  /** Every simulator the saber is running: the main blade, and the staff blade when there is one. */
  private sims(): BladeSim[] { return this.staffSim ? [this.sim, this.staffSim] : [this.sim]; }
  /** How long a light for a dark blade gets with no font to time it: a second when the style has one, or none. */
  private standIn(effect: OffEffect): number { return this.sims().some((s) => showsWhileOff(s.lookId, effect)) ? OFF_SOUND_SECONDS : 0; }
  /** On, or waiting out preon (prop_base's IsOn counts on_pending_ too, so pressing again cancels). */
  get isOn(): boolean { return this.sim.isOn || this.preonTimer !== null; }
  /** The blade itself is lit: preon is over. A blade still in preon reports its ignition later, on its own. */
  get isLit(): boolean { return this.sim.isOn; }
  /**
   * The main blade's simulator is the saber: whatever turns it on or off, raises an effect or asks for a sound, whether
   * the panel or the style itself (TrDoEffect), shows up on its bus and is passed on from here.
   */
  private listen(sim: BladeSim): void {
    sim.onEffect = (e) => {
      if (e.type === 'EFFECT_IGNITION') { this.staffSim?.setOn(true, e.soundLength); this.onEvent?.({ kind: 'on' }); }
      else if (e.type === 'EFFECT_RETRACTION') { this.staffSim?.setOn(false, e.soundLength); for (const s of this.sims()) s.setLockup(null); this.onEvent?.({ kind: 'lockup', type: null }); this.onEvent?.({ kind: 'off' }); }
      else if (e.type === 'clash' || e.type === 'blast' || e.type === 'stab') this.onEvent?.({ kind: e.type });
      else if (e.type === 'EFFECT_TRANSITION_SOUND') this.onEvent?.({ kind: 'sound', n: e.wavnum });
    };
  }
  /**
   * The owner turns the saber on or off, as the prop's On() and Off() do. On: EFFECT_PREON and the preon sound,
   * the blade lighting only when preon ends; pressing again during preon cancels it. A font with no preon still gets the
   * effect, with a sound of no length: a light timed by the sound shows nothing, and one with a set time shows over the
   * blade as it lights. Off: the retraction, then
   * EFFECT_POSTOFF once the retraction sound has played, when the font has pstoff. With no font loaded there is nothing
   * to time them by, so a style that shows a light then gets a second for each.
   */
  setOn(on: boolean): void {
    if (on) {
      if (this.sim.isOn || this.preonTimer) return;
      const s = this.sound?.preon() ?? null; const wait = s ? s.preon : this.standIn('EFFECT_PREON');
      const light = () => { this.preonTimer = null; this.sim.setOn(true, s ? s.out : undefined); };
      if (wait > 0) {
        for (const sim of this.sims()) sim.doEffect('EFFECT_PREON', 0, -1, wait);
        this.preonTimer = setTimeout(light, wait * 1000);
      } else {
        if (s) for (const sim of this.sims()) sim.doEffect('EFFECT_PREON', 0, -1, 0);
        light();
      }
      return;
    }
    if (this.preonTimer) { clearTimeout(this.preonTimer); this.preonTimer = null; this.sound?.cancelPreon(); return; }
    if (!this.sim.isOn) return;
    const r = this.sound?.retract() ?? null; const postoff = r ? r.postoff : this.standIn('EFFECT_POSTOFF');
    this.sim.setOn(false, r ? r.in : undefined);
    if (postoff > 0) {
      if (this.postoffTimer) clearTimeout(this.postoffTimer);
      this.postoffTimer = setTimeout(() => { this.postoffTimer = null; for (const sim of this.sims()) sim.doEffect('EFFECT_POSTOFF', 0, -1, postoff); }, (r ? r.in : OFF_SOUND_SECONDS) * 1000);
    }
  }
  /** A clash's strength follows the swing behind it, as the accelerometer would report. */
  trigger(type: EffectType, pos = 0.35 + Math.random() * 0.45, hard = false): void { if (!this.sim.isOn) return; const g = hard ? CLASH_G.hard : Math.min(CLASH_G.hard, CLASH_G.soft + (this.swing / 600) * (CLASH_G.hard - CLASH_G.soft)); for (const sim of this.sims()) sim.trigger(type, pos, g); }
  /** A prop-level effect by its ProffieOS name: the special abilities (EFFECT_USER1..4), force, and so on. */
  raise(effectName: string): void { for (const sim of this.sims()) sim.raise(effectName); }
  /** The prop file around the blade: what it does with the effects a style raises. */
  setProp(prop: PropBehaviour): void { this.prop = prop; for (const sim of this.sims()) sim.prop = prop; }
  private prop: PropBehaviour = PROPS.fett263;
  setLockup(type: LockupType | null): void { if (this.sim.isOn || type === null) { for (const sim of this.sims()) sim.setLockup(type); this.onEvent?.({ kind: 'lockup', type }); } }
  addTwist(degrees: number): void { this.moves = null; this.twistTarget = Math.max(-180, Math.min(180, this.twistTarget + degrees)); }
  /** Where the blade points, in degrees: turn about the vertical (0 straight into the room), tilt up or down, twist about its own axis. */
  get pose(): { turn: number; tilt: number; twist: number } {
    const d = this.dir;
    return { turn: (Math.atan2(d.x, -d.z) * 180) / Math.PI, tilt: (Math.asin(Math.max(-1, Math.min(1, d.y))) * 180) / Math.PI, twist: this.twist };
  }
  /**
   * Point the blade somewhere by numbers rather than by the mouse. Steering aims the blade directly; holding the hilt
   * moves the hand to where the blade would point that way, and the blade follows with its usual weight.
   */
  private poseAim: { turn: number; tilt: number } | null = null;
  setPose(p: { turn?: number; tilt?: number; twist?: number }): void { this.moves = null; this.poseTo(p); }
  private poseTo(p: { turn?: number; tilt?: number; twist?: number }): void {
    if (p.twist != null) this.twistTarget = Math.max(-180, Math.min(180, p.twist));
    if (p.turn == null && p.tilt == null) return;
    // Two sliders moved in quick succession must not read each other's lag: the aim is kept until a drag takes over.
    const cur = this.poseAim ?? this.pose;
    const turn = p.turn ?? cur.turn; const tilt = Math.max(-89, Math.min(89, p.tilt ?? cur.tilt));
    this.poseAim = { turn, tilt };
    if (this.mode === 'steer') { this.steer.aimAt(turn, tilt); return; }
    const d = Steer.direction(turn, tilt);
    const chest = WIELD.chest; const t = this.wield.handTarget;
    const reach = Math.hypot(t[0] - chest[0], t[1] - chest[1], t[2] - chest[2]);
    this.wield.handTarget = [chest[0] + d[0] * reach, chest[1] + d[1] * reach, chest[2] + d[2] * reach];
    this.handAt.x = this.wield.handTarget[0]; this.handAt.y = this.wield.handTarget[1];
  }
  resetPose(): void {
    this.poseAim = null; this.moves = null;
    this.handAt.x = HOME_AT.x; this.handAt.y = HOME_AT.y;
    this.wield.handTarget = [...HOME];
    this.steer.aimAt(STEER_START.yaw + Math.round((this.steer.yaw - STEER_START.yaw) / 360) * 360, STEER_START.pitch); // the short way round
    this.twistTarget = 0;
    const view = this.mode === 'hold' ? VIEW_HOLD : VIEW;
    this.orbit = { yaw: view.yaw, pitch: view.pitch }; this.focus.set(...view.focus); this.distanceTarget = view.distance;
  }
  /** Moves being made by themselves (flourish.ts), and how the saber was held before them. The owner's own hand ends them. */
  private moves: { list: readonly Move[]; from: number; next: number; was: { at: { x: number; y: number }; hand: [number, number, number]; aim: { turn: number; tilt: number }; twist: number } } | null = null;
  /** Move the saber by itself, to show what a style does. Not while the owner has hold of it. */
  play(list: readonly Move[]): void {
    if (this.lastDrag || !list.length) return;
    this.poseAim = null;
    this.moves = { list, from: performance.now(), next: 0, was: this.moves?.was ?? { at: { ...this.handAt }, hand: [...this.wield.handTarget], aim: { turn: this.steer.yaw, tilt: this.steer.pitch }, twist: this.twistTarget } };
  }
  private makeMoves(now: number): void {
    const m = this.moves;
    if (!m) return;
    while (m.next < m.list.length && m.list[m.next].at <= now - m.from) {
      const to = m.list[m.next++];
      if ('tilt' in to || 'twist' in to) this.poseTo(to);
      else if ('back' in to) {
        this.poseAim = null; this.twistTarget = m.was.twist;
        this.handAt.x = m.was.at.x; this.handAt.y = m.was.at.y; this.wield.handTarget = m.was.hand;
        this.steer.aimAt(m.was.aim.turn, m.was.aim.tilt);
      } else {
        this.poseAim = null;
        this.handAt.x = to.hand[0]; this.handAt.y = to.hand[1]; this.wield.handTarget = handOnArc(to.hand[0], to.hand[1], REACH.x, REACH.push);
        this.steer.aimAt(...to.aim);
      }
    }
    if (m.next >= m.list.length) this.moves = null;
  }
  get controlMode(): ControlMode { return this.mode; }
  /** Each way of wielding has its own pose and view, so changing mode starts that mode afresh. */
  setControlMode(mode: ControlMode): void { if (mode === this.mode) return; this.mode = mode; this.lastDrag = null; this.grabOffset = null; this.resetPose(); }
  /** Step closer (negative) or further away (positive). Each notch changes the distance by a fixed proportion, so it feels even near and far. */
  zoomBy(notches: number): void { this.distanceTarget = Math.max(1.1, Math.min(9, this.distanceTarget * Math.pow(1.12, notches))); }

  /** Slide the view sideways and up or down, by a drag of that many pixels: the room moves with the cursor. */
  panBy(dx: number, dy: number): void {
    const perPixel = (2 * this.distance * Math.tan((this.camera.fov * Math.PI) / 360)) / Math.max(1, this.host.clientHeight);
    const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1);
    this.focus.addScaledVector(right, -dx * perPixel).addScaledVector(up, dy * perPixel);
    this.focus.x = Math.max(-4, Math.min(4, this.focus.x)); this.focus.z = Math.max(-4, Math.min(4, this.focus.z));
    this.focus.y = Math.max(0.3, Math.min(3.5, this.focus.y));
  }
  orbitBy(dx: number, dy: number): void { this.orbit.yaw -= dx * 0.005; this.orbit.pitch = Math.max(-0.05, Math.min(0.9, this.orbit.pitch + dy * 0.004)); }

  /** The cursor as a place for the hand: how far across and how high, read off an upright plane facing the viewer. */
  private handPlaceAt(clientX: number, clientY: number): { x: number; y: number } | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const toViewer = new THREE.Vector3(this.camera.position.x - this.focus.x, 0, this.camera.position.z - this.focus.z).normalize();
    const origin = new THREE.Vector3(0, 1, 0);
    const at = this.raycaster.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(toViewer, origin), new THREE.Vector3());
    if (!at) return null;
    const across = new THREE.Vector3(toViewer.z, 0, -toViewer.x);
    return { x: at.sub(origin).dot(across), y: at.y + origin.y };
  }

  /** Take hold of the hilt. The hand does not jump to the cursor: it keeps its place and moves as the cursor moves. */
  grab(clientX: number, clientY: number): void {
    this.poseAim = null; this.moves = null;
    this.lastDrag = { x: clientX, y: clientY };
    if (this.mode === 'steer') return;
    const at = this.handPlaceAt(clientX, clientY);
    this.grabOffset = at ? { x: this.handAt.x - at.x, y: this.handAt.y - at.y } : null;
  }
  /** Move the hand with the cursor while the hilt is held. */
  moveHand(clientX: number, clientY: number): void {
    if (this.mode === 'steer') {
      if (this.lastDrag) this.steer.dragBy(clientX - this.lastDrag.x, clientY - this.lastDrag.y);
      this.lastDrag = { x: clientX, y: clientY };
      return;
    }
    const at = this.handPlaceAt(clientX, clientY);
    if (!at || !this.grabOffset) return;
    this.handAt.x = Math.max(-REACH.x, Math.min(REACH.x, at.x + this.grabOffset.x));
    this.handAt.y = Math.max(REACH.low, Math.min(REACH.high, at.y + this.grabOffset.y));
    this.wield.handTarget = handOnArc(this.handAt.x, this.handAt.y, REACH.x, REACH.push);
  }
  release(): void { this.grabOffset = null; this.lastDrag = null; }

  /** Where along the blade the cursor is (0 hilt, 1 tip), or null when it is not over the blade. */
  bladeAt(clientX: number, clientY: number): number | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    const toScreen = (v: THREE.Vector3) => { const p = v.clone().project(this.camera); return new THREE.Vector2(((p.x + 1) / 2) * r.width, ((1 - p.y) / 2) * r.height); };
    const a = toScreen(this.hand.clone().addScaledVector(this.dir, HILT_LENGTH / 2));
    const b = toScreen(this.hand.clone().addScaledVector(this.dir, HILT_LENGTH / 2 + this.bladeLength));
    const p = new THREE.Vector2(clientX - r.left, clientY - r.top);
    const ab = b.clone().sub(a);
    const t = Math.max(0, Math.min(1, p.clone().sub(a).dot(ab) / Math.max(1, ab.lengthSq())));
    return a.clone().addScaledVector(ab, t).distanceTo(p) < 26 ? t : null;
  }

  // ---- one frame ----

  private readonly frame = (now: number): void => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(0.05, this.lastFrame ? (now - this.lastFrame) / 1000 : 0.016);
    this.lastFrame = now;
    this.makeMoves(now);

    // Either the blade is steered about a hand that stays put (steer.ts), or the hand is dragged and the blade
    // follows with its own weight (wield.ts). Both report how fast the blade really turned, which is what the
    // saber's gyro would read, and its elevation, which is what it reads from gravity.
    let speed: number; let tilt: number;
    if (this.mode === 'steer') {
      this.steer.step(dt);
      this.hand.lerp(new THREE.Vector3(...STEER_HAND), 1 - Math.exp(-dt * 10));
      this.dir.set(...this.steer.dir);
      speed = this.steer.turnRate; tilt = this.steer.tilt;
    } else {
      this.wield.step(dt);
      // Coming from steer mode the hand may be elsewhere: glide to where the wrist model has it.
      this.hand.lerp(new THREE.Vector3(...this.wield.hand), 1 - Math.exp(-dt * 30));
      this.dir.set(...this.wield.dir);
      speed = this.wield.turnRate; tilt = this.wield.tilt;
    }
    this.saber.position.copy(this.hand);
    this.swing += (speed - this.swing) * Math.min(1, dt * 12);
    this.twist += (this.twistTarget - this.twist) * Math.min(1, dt * 10);

    this.saber.quaternion.setFromUnitVectors(UP, this.dir);
    this.roll.rotation.y = (this.twist * Math.PI) / 180;
    this.lastTilt = tilt;
    this.sim.setSwing(Math.min(900, this.swing));
    if (this.staffSim) { this.staffSim.setSwing(Math.min(900, this.swing)); this.staffSim.setAngle(-tilt); this.staffSim.setTwist(this.twist); }
    this.onEvent?.({ kind: 'motion', degPerSec: speed, dt });
    this.sim.setAngle(tilt);
    this.sim.setTwist(this.twist);

    const extent = this.paintBlade(this.sim.frame(now), this.ledData, this.ledTexture, this.tipMaterial, this.lights);
    this.shapeBlade(this.tube, this.tipMesh, this.bladeMaterial, HILT_LENGTH / 2, extent);
    if (this.staffSim && this.staffData && this.staffTexture && this.staffMaterial && this.staff) {
      const staffExtent = this.paintBlade(this.staffSim.frame(now), this.staffData, this.staffTexture, this.staffTipMaterial, this.staffLights);
      const [t, p] = this.staff.children as THREE.Mesh[];
      this.shapeBlade(t, p, this.staffMaterial, 0, staffExtent);
    }

    this.distance += (this.distanceTarget - this.distance) * Math.min(1, dt * 12);
    const cy = Math.cos(this.orbit.pitch); const dist = this.distance;
    this.camera.position.set(this.focus.x + Math.sin(this.orbit.yaw) * cy * dist, this.focus.y + Math.sin(this.orbit.pitch) * dist, this.focus.z + Math.cos(this.orbit.yaw) * cy * dist);
    this.camera.lookAt(this.focus);
    this.renderGlow();
    this.renderRoom();

    if (this.onMotion && now - this.lastReport > 120) { this.lastReport = now; this.onMotion({ swing: Math.round(this.swing / 10) * 10, tilt: Math.round(tilt), turn: Math.round(this.pose.turn), twist: Math.round(this.twist), on: this.sim.isOn, preon: this.preonTimer !== null }); }
  };

  /** The blade alone, on black, blurred: everything else in the room is blacked out for this pass and then put back. */
  private renderGlow(): void {
    const kept = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
    const hidden: THREE.Object3D[] = [];
    this.scene.traverse((o) => {
      if (this.glowing.has(o)) return;
      const m = o as THREE.Mesh;
      if (m.isMesh) { kept.set(m, m.material); m.material = this.black; } else if ((o as THREE.LineSegments).isLineSegments && o.visible) { o.visible = false; hidden.push(o); }
    });
    const background = this.scene.background; const fog = this.scene.fog;
    this.scene.background = null; this.scene.fog = null;
    this.renderer.setClearColor(0x000000);
    this.glowComposer.render();
    this.renderer.setClearColor(roomColours().clear);
    this.scene.background = background; this.scene.fog = fog;
    for (const [m, mat] of kept) m.material = mat;
    for (const o of hidden) o.visible = true;
  }

  /** The room and all in it, with the blade as a plain tube: its light comes from renderGlow. */
  private renderRoom(): void {
    const lit = [...this.glowing].map((o) => o as THREE.Mesh).map((m) => [m, m.material] as const);
    for (const [m] of lit) m.material = this.tubeMaterial;
    this.composer.render();
    for (const [m, light] of lit) m.material = light;
  }

  /**
   * With the tube shown only while lit, it is a blade of light: it reaches exactly as far as the light does, so an
   * ignition wipe grows it out of the emitter and a retraction draws it back in. Otherwise the polycarbonate tube
   * stays at full length whatever the LEDs do.
   */
  private shapeBlade(tube: THREE.Mesh, tip: THREE.Mesh, light: THREE.ShaderMaterial, base: number, extent: number): void {
    const physical = this.settings.bladeWhenOff;
    const e = physical ? 1 : extent;
    tube.visible = tip.visible = e > 0;
    tube.scale.y = Math.max(1e-4, e);
    tube.position.y = base + (this.bladeLength * e) / 2;
    tip.position.y = base + this.bladeLength * e;
    // The strip texture covers the tube; a shortened tube shows only the lit part of it.
    light.uniforms.reach.value = e;
  }

  /**
   * The LEDs' light onto the strip's texture, each smeared over its neighbours as the diffuser does. Returns how far along
   * the blade the light reaches (0 dark to 1 the tip), so the tube can extend and shrink with it.
   */
  private paintBlade(leds: Float32Array, out: Uint8Array<ArrayBuffer>, texture: THREE.DataTexture, tipMaterial: THREE.ShaderMaterial, lights: THREE.PointLight[]): number {
    const n = this.leds;
    let lastLit = -1;
    // The tip takes the colour of the strip's end. When the tube is only as long as the light, that is the last lit LED,
    // which during a wipe is somewhere along the strip.
    const tipFrom = this.settings.bladeWhenOff ? n - 1 : 0;
    const tip = tipMaterial.uniforms.led.value as THREE.Color;
    tip.setRGB(0, 0, 0);
    const W = [0.07, 0.24, 0.38, 0.24, 0.07];
    const sums = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (let i = 0; i < n; i++) {
      let r = 0; let g = 0; let b = 0; let w = 0;
      for (let t = -2; t <= 2; t++) { const j = i + t; if (j < 0 || j >= n) continue; r += leds[j * 3] * W[t + 2]; g += leds[j * 3 + 1] * W[t + 2]; b += leds[j * 3 + 2] * W[t + 2]; w += W[t + 2]; }
      r /= w; g /= w; b /= w;
      const third = sums[Math.min(2, Math.floor((i * 3) / n))];
      third[0] += r; third[1] += g; third[2] += b;
      if (Math.max(r, g, b) > 0.003) { lastLit = i; if (i >= tipFrom) tip.setRGB(r, g, b); }
      out[i * 4] = stripByte(r); out[i * 4 + 1] = stripByte(g); out[i * 4 + 2] = stripByte(b); out[i * 4 + 3] = 255;
    }
    texture.needsUpdate = true;
    const extent = (lastLit + 1) / n;
    const per = n / 3;
    lights.forEach((lamp, i) => {
      const [r, g, b] = sums[i].map((v) => v / per);
      const level = Math.max(r, g, b);
      lamp.intensity = level * this.light.lamps;
      if (level > 0.001) lamp.color.setRGB(...lampColour(r / level, g / level, b / level, this.film.uniforms.wide.value as boolean));
    });
    return extent;
  }

  dispose(): void {
    if (this.preonTimer) clearTimeout(this.preonTimer);
    if (this.postoffTimer) clearTimeout(this.postoffTimer);
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose()); else mat?.dispose();
    });
    this.ledTexture.dispose();
    this.staffTexture?.dispose();
    this.composer.dispose();
    this.glowComposer.dispose();
    this.black.dispose();
    this.tubeMaterial.dispose();
    this.film.dispose();
    this.wideScreen.removeEventListener('change', this.matchScreen);
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
