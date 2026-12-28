import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from 'react';
import { useSceneryCover } from './scenery-cover';
import { SceneryCut } from './SceneryCut';
import { Canvas, useFrame } from '@react-three/fiber';
import { Environment, Lightformer, useGLTF } from '@react-three/drei';
import { AdditiveBlending, Bone, BufferAttribute, BufferGeometry, Group, Mesh, PointLight, ShaderMaterial, Vector3 } from 'three';
import { SkeletonUtils } from 'three-stdlib';
import fireDragonModel from '@/assets/models/fire-dragon.glb.asset.json';
import rig from '@/game/fire-dragon-rig.json';
import { createDragonKit, createDragonPose, DRAGON_BONES, type DragonBone } from '@/game/dragon-pose';
import { createFireJet, stepFireJet, FIRE_PUFFS } from '@/game/fire-jet';
import { createFireDragon, fireBreath, stepFireDragon, FIRE_DRAGON_HOME, FIRE_DRAGON_STRIDE_UNITS, FIRE_DRAGON_UNIT, FIRE_DRAGON_WALK, type FireDragonState } from '@/game/sim/fire-dragon';

// Canvas box in map px; FEET is where the feet touch the map inside it. The box leaves room for the long tail
// swinging round as it turns and for the flame ahead of the mouth. Same low third-person angle as the other models.
const SIZE = 360, FEET = 270, PPU = 25, ELEVATION = 35 * Math.PI / 180;
const SCALE = FIRE_DRAGON_UNIT / PPU;
// This sculpt's mouth is shut: the jaw drops wide to breathe fire, the head stays level so the flame goes forward.
const kit = createDragonKit(rig, { centre: { LH: 0, LF: 0, RH: 0, RF: 0 }, jaw: [0, .5], roarLift: -.12, wings: 'raised' });
// Where the flame leaves the mouth, from the head joint, in model units.
const MOUTH = new Vector3(0, -.045, .2);

export type FireDragonDebug = {
  readonly state: FireDragonState;
  /** True stops the dragon's own stepping so a test can place it and pick a pose. */
  paused: boolean;
  /** Walk blend to draw while paused, 0 standing to 1 walking. */
  blend: number;
  /** Steps the rules alone and returns the fire breaths finished. */
  sim: (seconds: number) => number;
};
declare global { interface Window { __fireDragon?: FireDragonDebug } }

const FLAME_VERTEX = `
  attribute float age; attribute float seed; uniform float pixels; varying float vAge; varying float vSeed;
  void main() {
    vAge = age; vSeed = seed;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = age >= 1.0 ? 0.0 : pixels * (0.16 + 0.95 * pow(age, 0.7)) * (0.75 + 0.5 * seed);
  }`;
// White-hot at the mouth, yellow, orange, deep red, then a little dark smoke as each puff burns out.
const FLAME_FRAGMENT = `
  varying float vAge; varying float vSeed;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float soft = smoothstep(1.0, 0.15, d);
    vec3 hot = mix(vec3(1.0, 0.97, 0.78), vec3(1.0, 0.72, 0.12), smoothstep(0.0, 0.22, vAge));
    hot = mix(hot, vec3(1.0, 0.32, 0.03), smoothstep(0.18, 0.55, vAge));
    hot = mix(hot, vec3(0.45, 0.07, 0.02), smoothstep(0.5, 0.95, vAge));
    float glow = soft * soft * (1.0 - smoothstep(0.55, 1.0, vAge)) * (0.5 + 0.5 * smoothstep(0.0, 0.08, vAge));
    gl_FragColor = vec4(hot * glow * 0.85, glow * (0.35 + 0.4 * vAge));
  }`;

function FireDragonModel({ wrapper }: { wrapper: RefObject<HTMLDivElement | null> }) {
  const root = useRef<Group>(null), glow = useRef<PointLight>(null);
  const { scene } = useGLTF(fireDragonModel.url);
  const model = useMemo(() => SkeletonUtils.clone(scene), [scene]);
  const state = useMemo(createFireDragon, []);
  const pose = useMemo(createDragonPose, []);
  const jet = useMemo(createFireJet, []);
  const bones = useMemo(() => {
    const found = new Map<DragonBone, Bone>();
    for (const name of DRAGON_BONES) { const bone = model.getObjectByName(name); if (bone instanceof Bone) found.set(name, bone); }
    return found;
  }, [model]);
  const hipsRest = useMemo(() => bones.get('Hips')?.position.clone() ?? new Vector3(), [bones]);
  const flame = useMemo(() => {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(jet.at, 3));
    geometry.setAttribute('age', new BufferAttribute(jet.age, 1));
    geometry.setAttribute('seed', new BufferAttribute(jet.seed, 1));
    // Premultiplied, added to what is behind: the flame brightens the map under it and never darkens it.
    const material = new ShaderMaterial({ vertexShader: FLAME_VERTEX, fragmentShader: FLAME_FRAGMENT, uniforms: { pixels: { value: 40 } }, transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending, premultipliedAlpha: true });
    return { geometry, material };
  }, [jet]);
  useEffect(() => () => { flame.geometry.dispose(); flame.material.dispose(); }, [flame]);
  const motion = useRef({ blend: 0, time: 0 });
  const debug = useRef({ paused: false, blend: 0 });
  const scratch = useMemo(() => ({ mouth: new Vector3(), ahead: new Vector3() }), []);

  useLayoutEffect(() => {
    // The wings and tail sweep outside the sculpted bounds, so the body is never culled by them.
    model.traverse(o => { if (o instanceof Mesh) { o.castShadow = true; o.frustumCulled = false; } });
  }, [model]);

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const d = debug.current;
    window.__fireDragon = {
      state,
      get paused() { return d.paused; }, set paused(v) { d.paused = v; },
      get blend() { return d.blend; }, set blend(v) { d.blend = v; },
      sim: seconds => { let breaths = 0; for (let t = 0; t < Math.min(seconds, 300); t += 1 / 60) if (stepFireDragon(state, 1 / 60)) breaths++; return breaths; },
    };
    return () => { delete window.__fireDragon; };
  }, [state]);

  const cover = useSceneryCover(wrapper, SIZE, FEET);
  useFrame(({ size, viewport }, delta) => {
    const group = root.current, element = wrapper.current, head = bones.get('Head');
    if (!group || !element || !head) return;
    const dt = Math.min(delta, .05);
    if (!debug.current.paused) stepFireDragon(state, delta);
    const m = motion.current;
    m.time += dt;
    m.blend += (Math.min(1, state.stepping / (FIRE_DRAGON_WALK * .5)) - m.blend) * (1 - Math.exp(-6 * dt));
    const breath = fireBreath(state);
    kit.pose({ gait: state.gait, walk: debug.current.paused ? debug.current.blend : m.blend, travel: state.travel, time: m.time, tail: state.tail, ...breath }, FIRE_DRAGON_STRIDE_UNITS, pose);
    for (const [name, bone] of bones) { const q = pose.local[name]; bone.quaternion.set(q[0], q[1], q[2], q[3]); }
    bones.get('Hips')?.position.set(hipsRest.x + pose.hips[0], hipsRest.y + pose.hips[1], hipsRest.z + pose.hips[2]);
    group.rotation.y = state.yaw;
    // The flame leaves the mouth along the way the head points, wherever the pose has put it.
    group.updateMatrixWorld(true);
    const { mouth, ahead } = scratch;
    head.localToWorld(mouth.copy(MOUTH)); head.localToWorld(ahead.set(MOUTH.x, MOUTH.y - .04, MOUTH.z + 1)).sub(mouth).normalize();
    const burning = stepFireJet(jet, dt, breath.fire, [mouth.x, mouth.y, mouth.z], [ahead.x, ahead.y, ahead.z], SCALE);
    for (const name of ['position', 'age', 'seed'] as const) { const a = flame.geometry.getAttribute(name); if (a) a.needsUpdate = true; }
    flame.material.uniforms['pixels']!.value = size.height / (SIZE / PPU) * viewport.dpr * SCALE * .62;
    // The fire lights its own face and chest.
    if (glow.current) { glow.current.position.copy(mouth).addScaledVector(ahead, .5 * SCALE); glow.current.intensity = breath.fire * (9 + 2.5 * Math.sin(m.time * 23) + 1.5 * Math.sin(m.time * 41)); }
    element.style.transform = `translate3d(${state.x - SIZE / 2}px, ${state.y - FEET}px, 0)`;
    element.style.zIndex = String(Math.round(state.y));
    cover(state.x, state.y, false);
    element.dataset['sceneReady'] = '1';
    element.dataset['mode'] = state.mode;
    element.dataset['breaths'] = String(state.breaths);
    element.dataset['fire'] = breath.fire.toFixed(2);
    element.dataset['burning'] = String(burning);
  });

  return (
    <>
      <group ref={root} scale={SCALE}><primitive object={model} /></group>
      <pointLight ref={glow} color="#ff8a2a" intensity={0} distance={5} decay={1.4} />
      <points geometry={flame.geometry} material={flame.material} frustumCulled={false} renderOrder={10} />
    </>
  );
}

useGLTF.preload(fireDragonModel.url);

/** The fire dragon: it prowls the palace lawn beside the red dragon and, at each stop, rears up and breathes fire. */
export function FireDragonCharacter() {
  const wrapper = useRef<HTMLDivElement>(null);
  const half = SIZE / 2 / PPU;
  return (
    <div ref={wrapper} className="player-character" aria-label="Fire dragon prowling the palace lawn and breathing fire" data-testid="fire-dragon"
      style={{ width: SIZE, height: SIZE, transform: `translate3d(${FIRE_DRAGON_HOME.x - SIZE / 2}px, ${FIRE_DRAGON_HOME.y - FEET}px, 0)` }}>
      <Canvas style={{ pointerEvents: 'none' }} resize={{ offsetSize: true }} orthographic dpr={[1, import.meta.env.DEV ? 6 : 2]} shadows
        camera={{ position: [0, Math.sin(ELEVATION) * 10, Math.cos(ELEVATION) * 10], left: -half, right: half, top: FEET / PPU, bottom: (FEET - SIZE) / PPU, near: .1, far: 50 }}
        gl={{ alpha: true, antialias: true }} onCreated={s => { s.gl.setClearColor(0, 0); s.camera.lookAt(0, 0, 0); }}>
        <SceneryCut wrapper={wrapper} size={SIZE} />
        <ambientLight intensity={.6} />
        <hemisphereLight args={['#fff7df', '#536b45', 1.6]} />
        <directionalLight position={[-3, 7, 5]} intensity={2.4} color="#fff1cf" castShadow shadow-mapSize={[512, 512]}
          shadow-camera-left={-6} shadow-camera-right={6} shadow-camera-top={9} shadow-camera-bottom={-6} shadow-normalBias={.03} />
        <mesh rotation-x={-Math.PI / 2} position={[0, -.01, 0]} receiveShadow><planeGeometry args={[14, 14]} /><shadowMaterial transparent opacity={.3} /></mesh>
        <Environment resolution={64}>
          <Lightformer intensity={1.5} position={[0, 5, 0]} scale={[8, 8, 1]} />
          <Lightformer intensity={.7} color="#a9d7ee" position={[-4, 2, 2]} rotation-y={Math.PI / 2} scale={[5, 3, 1]} />
        </Environment>
        <Suspense fallback={null}><FireDragonModel wrapper={wrapper} /></Suspense>
      </Canvas>
    </div>
  );
}
