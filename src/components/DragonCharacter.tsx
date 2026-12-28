import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from 'react';
import { useSceneryCover } from './scenery-cover';
import { SceneryCut } from './SceneryCut';
import { Canvas, useFrame } from '@react-three/fiber';
import { Environment, Lightformer, useGLTF } from '@react-three/drei';
import { Bone, Group, Mesh, ShadowMaterial, Vector3 } from 'three';
import { SkeletonUtils } from 'three-stdlib';
import dragonModel from '@/assets/models/red-dragon.glb.asset.json';
import { createDragonPose, dragonPose, DRAGON_BONES, type DragonBone } from '@/game/dragon-pose';
import { createDragon, dragonDisplay, stepDragon, DRAGON_HOME, DRAGON_RISE, DRAGON_STRIDE_UNITS, DRAGON_UNIT, DRAGON_WALK, type DragonState } from '@/game/sim/dragon';

// Canvas box in map px; FEET is where the feet touch the map inside it. The box leaves room for the
// dragon in the air with its wings up, and the tail swinging round as it turns.
// Seen from the original low third-person angle (owner request).
const SIZE = 300, FEET = 240, PPU = 25, ELEVATION = 35 * Math.PI / 180;
const DRAGON_SCALE = DRAGON_UNIT / PPU;
// The box only has room for a low hover: higher than this (model units) the whole box is carried up the map instead,
// and the shadow it casts inside the box gives way to one drawn on the map under it.
const BOX_LIFT = 1.9, SHADOW = .3;
const smooth = (t: number) => { const c = Math.min(1, Math.max(0, t)); return c * c * (3 - 2 * c); };

export type DragonDebug = {
  readonly state: DragonState;
  /** True stops the dragon's own stepping so a test can place it and pick a pose. */
  paused: boolean;
  /** Walk blend to draw while paused, 0 standing to 1 walking. */
  blend: number;
  /** Steps the rules alone and returns the flights finished. */
  sim: (seconds: number) => number;
};
declare global { interface Window { __dragon?: DragonDebug } }

function DragonModel({ wrapper, shadow }: { wrapper: RefObject<HTMLDivElement | null>; shadow: RefObject<HTMLDivElement | null> }) {
  const ground = useRef<ShadowMaterial>(null);
  const root = useRef<Group>(null);
  const { scene } = useGLTF(dragonModel.url);
  const model = useMemo(() => SkeletonUtils.clone(scene), [scene]);
  const state = useMemo(createDragon, []);
  const pose = useMemo(createDragonPose, []);
  const bones = useMemo(() => {
    const found = new Map<DragonBone, Bone>();
    for (const name of DRAGON_BONES) { const bone = model.getObjectByName(name); if (bone instanceof Bone) found.set(name, bone); }
    return found;
  }, [model]);
  const hipsRest = useMemo(() => bones.get('Hips')?.position.clone() ?? new Vector3(), [bones]);
  const motion = useRef({ blend: 0, time: 0 });
  const debug = useRef({ paused: false, blend: 0 });

  useLayoutEffect(() => {
    // The wings sweep far outside the sculpted bounds, so the body is never culled by them.
    model.traverse(o => { if (o instanceof Mesh) { o.castShadow = true; o.frustumCulled = false; } });
  }, [model]);

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const d = debug.current;
    window.__dragon = {
      state,
      get paused() { return d.paused; }, set paused(v) { d.paused = v; },
      get blend() { return d.blend; }, set blend(v) { d.blend = v; },
      sim: seconds => { let shows = 0; for (let t = 0; t < Math.min(seconds, 300); t += 1 / 60) if (stepDragon(state, 1 / 60)) shows++; return shows; },
    };
    return () => { delete window.__dragon; };
  }, [state]);

  const cover = useSceneryCover(wrapper, SIZE, FEET);
  useFrame((_, delta) => {
    const group = root.current, element = wrapper.current;
    if (!group || !element) return;
    const dt = Math.min(delta, .05);
    if (!debug.current.paused) stepDragon(state, delta);
    const m = motion.current;
    m.time += dt;
    m.blend += (Math.min(1, state.stepping / (DRAGON_WALK * .5)) - m.blend) * (1 - Math.exp(-6 * dt));
    const show = dragonDisplay(state);
    dragonPose({ gait: state.gait, walk: debug.current.paused ? debug.current.blend : m.blend, travel: state.travel, time: m.time, tail: state.tail, ...show }, DRAGON_STRIDE_UNITS, pose);
    for (const [name, bone] of bones) { const q = pose.local[name]; bone.quaternion.set(q[0], q[1], q[2], q[3]); }
    bones.get('Hips')?.position.set(hipsRest.x + pose.hips[0], hipsRest.y + pose.hips[1], hipsRest.z + pose.hips[2]);
    group.rotation.y = state.yaw;
    // In the air it rises above its ground spot: first inside its box, then the box itself is carried up.
    const inBox = Math.min(state.height, BOX_LIFT), carried = (state.height - inBox) * DRAGON_RISE, high = smooth(state.height / 1.4);
    group.position.y = inBox * DRAGON_SCALE;
    element.style.transform = `translate3d(${state.x - SIZE / 2}px, ${state.y - FEET - carried}px, 0)`;
    // Flying it passes over everything on the map; standing it sorts with the others by where its feet are.
    element.style.zIndex = String(state.height > .3 ? 5000 : Math.round(state.y));
    if (ground.current) ground.current.opacity = SHADOW * (1 - high);
    const blob = shadow.current;
    if (blob) {
      // Its shadow stays on the ground under it, wider and fainter the higher it flies.
      blob.style.transform = `translate3d(${state.x}px, ${state.y}px, 0) translate(-50%, -50%) scale(${1 + .12 * Math.min(state.height, 6)})`;
      blob.style.opacity = String(high * (.5 - .03 * Math.min(state.height, 6)));
    }
    cover(state.x, state.y, state.height > .02);
    element.dataset['sceneReady'] = '1';
    element.dataset['mode'] = state.mode;
    element.dataset['flights'] = String(state.flights);
    element.dataset['height'] = state.height.toFixed(2);
  });

  return (
    <>
      <mesh rotation-x={-Math.PI / 2} position={[0, -.01, 0]} receiveShadow><planeGeometry args={[10, 10]} /><shadowMaterial ref={ground} transparent opacity={SHADOW} /></mesh>
      <group ref={root} scale={DRAGON_SCALE}><primitive object={model} /></group>
    </>
  );
}

useGLTF.preload(dragonModel.url);

/** The owner's red dragon: from its spot on the palace lawn it takes off, flies a round of the palace grounds inside the wall, higher over anything tall, and lands back on its spot. */
export function DragonCharacter() {
  const wrapper = useRef<HTMLDivElement>(null), shadow = useRef<HTMLDivElement>(null);
  const half = SIZE / 2 / PPU;
  return (
    <>
    <div ref={shadow} aria-hidden data-testid="red-dragon-shadow" className="pointer-events-none absolute left-0 top-0"
      style={{ width: 96, height: 44, opacity: 0, zIndex: 29, borderRadius: '50%', background: 'radial-gradient(closest-side, rgb(20 30 10 / .9), rgb(20 30 10 / 0))', willChange: 'transform, opacity' }} />
    <div ref={wrapper} className="player-character" aria-label="Red dragon flying round the palace grounds" data-testid="red-dragon"
      style={{ width: SIZE, height: SIZE, transform: `translate3d(${DRAGON_HOME.x - SIZE / 2}px, ${DRAGON_HOME.y - FEET}px, 0)` }}>
      <Canvas style={{ pointerEvents: 'none' }} resize={{ offsetSize: true }} orthographic dpr={[1, import.meta.env.DEV ? 6 : 2]} shadows
        camera={{ position: [0, Math.sin(ELEVATION) * 10, Math.cos(ELEVATION) * 10], left: -half, right: half, top: FEET / PPU, bottom: (FEET - SIZE) / PPU, near: .1, far: 50 }}
        gl={{ alpha: true, antialias: true }} onCreated={s => { s.gl.setClearColor(0, 0); s.camera.lookAt(0, 0, 0); }}>
        <SceneryCut wrapper={wrapper} size={SIZE} />
        <ambientLight intensity={.6} />
        <hemisphereLight args={['#fff7df', '#536b45', 1.6]} />
        <directionalLight position={[-3, 7, 5]} intensity={2.4} color="#fff1cf" castShadow shadow-mapSize={[512, 512]}
          shadow-camera-left={-5} shadow-camera-right={5} shadow-camera-top={9} shadow-camera-bottom={-5} shadow-normalBias={.03} />
        <Environment resolution={64}>
          <Lightformer intensity={1.5} position={[0, 5, 0]} scale={[8, 8, 1]} />
          <Lightformer intensity={.7} color="#a9d7ee" position={[-4, 2, 2]} rotation-y={Math.PI / 2} scale={[5, 3, 1]} />
        </Environment>
        <Suspense fallback={null}><DragonModel wrapper={wrapper} shadow={shadow} /></Suspense>
      </Canvas>
    </div>
    </>
  );
}
