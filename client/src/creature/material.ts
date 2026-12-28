/**
 * The one material every Emergent is drawn with: how its points move (swimming, stepping, beating, blinking),
 * what it is told of how the being is, and how that glows. What its surface looks like is in skinShader.ts.
 */
import * as THREE from 'three';
import { sanitizeDisplay, type Genome } from '@sim';
import { PACK } from './pack';
import { skin } from './skin';
import { dressShader, SKIN } from './skinShader';

const VERTEX_HEAD = /* glsl */ `
  // (packed: see pack.ts)
  attribute vec4 aTissue;
  attribute vec4 aAnim;
  attribute vec4 aAxis;
  attribute vec4 aSwing;
  attribute vec4 aWave;
  attribute vec4 aWaveDir;
  ${SKIN.VERTEX_HEAD}
  uniform float uTime;
  uniform vec4 uBody; // how well fed 0..1, speed, a phase of its own, daylight 0..1
  uniform vec4 uOrgan; // how dark it is where it is 0..1 (a lantern shines), how hard it is thinking 0..1 (a lobe shines), speaking 0..1, singing 0..1
  uniform vec4 uFly; // in the air (see sim/flight.ts): how hard its wings beat 0..1, how much it holds them out to glide 0..1; where in its step it is, the clock of its tails (see gait.ts)
  varying vec3 vTissue;
  varying vec3 vSkin; // where on the body, before it moves: the pattern stays on the tissue
  varying float vSoft;
`;
const VERTEX_MOVE = /* glsl */ `
  vec4 tissue = aTissue * ${PACK.toFixed(1)}, anim = aAnim * ${PACK.toFixed(1)}, wave = aWave * ${PACK.toFixed(1)};
  vec3 swung = aSwing.xyz * ${PACK.toFixed(1)}, hinge = aAxis.xyz, waving = aWaveDir.xyz;
  vTissue = tissue.xyz;
  ${SKIN.VERTEX_READ}
  vSkin = position;
  vSoft = tissue.w;
  float go = min(1.0, uBody.y);
  if (anim.x > 3.5) {
    // an eyelid: it turns about the line between the eye's corners. Eyes close for a moment every few seconds, and droop when the body starves
    float since = mod(uTime + uBody.z * 3.1, 3.4 + sin(uBody.z * 7.0) * 1.2), blink = max(smoothstep(0.0, 0.07, since) * smoothstep(0.24, 0.1, since), 0.45 * (1.0 - smoothstep(0.05, 0.3, uBody.x)));
    float turn = -anim.w * blink;
    vec3 arm = transformed - swung;
    transformed = swung + arm * cos(turn) + cross(hinge, arm) * sin(turn) + hinge * dot(hinge, arm) * (1.0 - cos(turn));
  }
  if (wave.y > 0.0) {
    // a chain: a wave runs down it, wider toward the tip, harder when the body moves; what hangs off it is carried
    float u = wave.x;
    float w = sin(uFly.w * 2.6 + uBody.z + wave.z - u * wave.w);
    transformed += waving * w * wave.y * u * (0.3 + 0.7 * go);
  }
  if (anim.x > 0.5) {
    float t = anim.z;
    if (anim.x > 2.5) {
      // (a wing: below)
    } else if (anim.x < 1.5) {
      // a tail: a wave runs down it, wider toward the tip, harder when swimming
      float w = sin(uFly.w * 4.0 + uBody.z + anim.y - t * 3.4);
      transformed += swung * w * anim.w * t * t * (0.3 + 0.7 * go);
    } else {
      // a leg: swings from the hip, more below the knee, and lifts as it comes forward: as far as the body goes, and no further (see gait.ts)
      float a = uFly.z + anim.y, opening = min(1.0, uBody.y / 0.15) * (0.3 + 0.7 * go);
      float swing = sin(a) * opening;
      transformed += swung * swing * anim.w * t * (1.0 + max(0.0, t - 0.5) * 1.4);
      transformed -= hinge * max(0.0, cos(a)) * opening * anim.w * 0.5 * smoothstep(0.4, 1.0, t);
    }
  }
  if (anim.x > 2.5 && anim.x < 3.5) {
    // a wing: beats about the body's long axis while it flies on its wings, the tips furthest (uFly.x),
    // and is held out still and a little raised while it glides (uFly.y)
    float reach = abs(position.x);
    float beat = sin(uTime * 11.0 + uBody.z);
    transformed.y += reach * anim.w * (beat * uFly.x + 0.18 * uFly.y);
    transformed.x *= 1.0 - 0.08 * uFly.x * abs(beat);
  }
`;
const FRAGMENT_HEAD = /* glsl */ `
  uniform float uTime;
  uniform vec4 uBody;
  uniform vec4 uOrgan;
  uniform vec4 uHide; // its covering: which hide, how often it repeats, how strongly it stands out, how wet (creature/skin.ts)
  uniform vec4 uSkin; // which figure its marks make, a number of its own, how narrow its pupils are, hair
  uniform vec4 uKin; // the lineage's own colour, and how many lights it carries in its skin
  uniform vec4 uInk; // the colour of the marks, and how strongly they show (0 for a plain body)
  varying vec3 vTissue;
  varying vec3 vSkin;
  varying float vSoft;
  uniform float uLookSkin, uLookDay, uLookDry;
  uniform vec3 uLookSun, uLookGlow;
  vec3 skinColor;
  float inked;
  ${SKIN.FRAGMENT_HEAD}
  uniform float uThere; // how much of it is there yet, 0..1 (a body in full detail fades in)
`;

const time = { value: 0 };
/** Values each body hands its shader, as vec4s: how it is (uBody), its organs, its wings, its covering, its ink, its skin and its living light. */
export const BODY_SLOTS = 7;
/** Texels in a row of the batch's data texture. */
export const BODY_DATA_WIDTH = 1024;
/** Every body's clock, in seconds. */
export const bodyTime = () => time.value;
/** Advance every body's clock. */
export function setBodyTime(seconds: number) {
  time.value = seconds;
}

/**
 * What a lineage's skin tells the shader: its covering, its marks (which figure they make, see sim/mate.ts
 * for how bold), and the ink they are drawn in.
 */
export function displayUniforms(genome: Genome): { hide: THREE.Vector4; ink: THREE.Vector4; skin: THREE.Vector4; kin: THREE.Vector4 } {
  const d = genome.display ?? sanitizeDisplay(undefined, genome.hue), k = skin(genome), ink = k.pigments.mark;
  const strength = Math.min(1, (0.3 + 0.7 * d.ornament) * (0.7 + 0.8 * Math.abs(d.pattern[3] - 0.5)));
  return {
    hide: new THREE.Vector4(k.hide, k.scale, k.relief, k.wet), ink: new THREE.Vector4(ink.r, ink.g, ink.b, strength),
    kin: new THREE.Vector4(...k.pigments.accent.toArray(), k.lights),
    skin: new THREE.Vector4(k.genes.figure, k.genes.tone, d.pattern[0], k.hair),
  };
}

/** The most layers a coat of hair is drawn in, close to. */
export const HAIR_LAYERS = 16;
const hairEye = new THREE.Vector3(), hairAt = new THREE.Vector3();
/**
 * Hair on a skin in detail: the same skin drawn again in layers, each a little further out, of which only the hairs are kept.
 * Fewer layers from further off, and none at all from where a hair could not be seen.
 */
export function hairOn(on: THREE.Mesh, material: THREE.MeshStandardMaterial, long: number, uniform: { value: THREE.Vector2 }): THREE.Mesh | undefined {
  // (grown out of a coarser build of the same skin when there is one: it is drawn many times over)
  const from = (on.geometry.userData.coat as THREE.BufferGeometry | undefined) ?? on.geometry, skinEnd = from.userData.hide as number | undefined;
  if (!long || !skinEnd) return undefined;
  const g = new THREE.InstancedBufferGeometry();
  for (const [name, a] of Object.entries(from.attributes)) g.setAttribute(name, a);
  g.setIndex(from.index);
  g.setDrawRange(0, skinEnd);
  g.boundingSphere = from.boundingSphere;
  const hair = new THREE.Mesh(g, material);
  hair.receiveShadow = true;
  hair.raycast = () => {};
  hair.onBeforeRender = (_r, _s, camera) => {
    const far = hairEye.setFromMatrixPosition(camera.matrixWorld).distanceTo(hairAt.setFromMatrixPosition(hair.matrixWorld)) - (g.boundingSphere?.radius ?? 0);
    g.instanceCount = uniform.value.y = Math.round(HAIR_LAYERS * Math.min(1, Math.max(0.25, 1.25 - far / 16)));
    uniform.value.x = long;
  };
  on.add(hair);
  return hair;
}

/** A body that has come in fully no longer has to ask at each point whether it is there (and can then hide what is behind it before that is drawn). */
export function arrived(m: THREE.MeshStandardMaterial & { defines?: Record<string, string> }) {
  if (!m.defines || !('FADING' in m.defines)) return;
  delete m.defines.FADING;
  m.needsUpdate = true;
}

/** One body's own material: its values are uniforms (the bench draws bodies this way). */
export function bodyMaterial(state: { value: THREE.Vector4 }, organ: { value: THREE.Vector4 }, fly: { value: THREE.Vector4 }, display: ReturnType<typeof displayUniforms>, there = { value: 1 }, hair?: { value: THREE.Vector2 }): THREE.MeshStandardMaterial {
  const m: THREE.MeshStandardMaterial & { defines?: Record<string, string> } = bodyShader((shader) => {
    if (hair) shader.uniforms.uHair = hair;
    shader.uniforms.uThere = there;
    shader.uniforms.uBody = state;
    shader.uniforms.uOrgan = organ;
    shader.uniforms.uFly = fly;
    shader.uniforms.uHide = { value: display.hide };
    shader.uniforms.uSkin = { value: display.skin };
    shader.uniforms.uKin = { value: display.kin };
    shader.uniforms.uInk = { value: display.ink };
  });
  if (hair) m.defines = { ...m.defines, HAIR: '' };
  if (there.value < 1) m.defines = { ...m.defines, FADING: '' };
  return m;
}

/**
 * The material all bodies share when they are drawn together (BodyBatch): each body's values are read
 * from a texture, seven texels a body, by the index of its instance.
 */
export function batchedBodyMaterial(data: { value: THREE.DataTexture }): THREE.MeshStandardMaterial {
  return bodyShader((shader) => { shader.uniforms.uBodyData = data; }, true);
}

/** How a body's values come from the texture (batched) instead of uniforms. */
const BATCH_READ = /* glsl */ `
  uniform highp sampler2D uBodyData;
  flat varying highp int vBodyAt;
  vec4 bodyData(int i, int k) {
    int t = i * ${BODY_SLOTS} + k;
    return texelFetch(uBodyData, ivec2(t % ${BODY_DATA_WIDTH}, t / ${BODY_DATA_WIDTH}), 0);
  }
`;
const BATCH_VERTEX_READ = /* glsl */ `
  vBodyAt = int(getIndirectIndex(gl_DrawID));
  uBody = bodyData(vBodyAt, 0); uOrgan = bodyData(vBodyAt, 1); uFly = bodyData(vBodyAt, 2);
`;
/**
 * The colour side reads the same texture by the same index. Carried down from the vertices instead, the values
 * would be 24 numbers more on every vertex, and a phone or Mac keeps all of a picture's vertices at once.
 */
const BATCH_FRAGMENT_HEAD = `${BATCH_READ}  vec4 uBody, uOrgan, uHide, uSkin, uInk, uKin;\n`;
const BATCH_FRAGMENT_READ = /* glsl */ `
  uBody = bodyData(vBodyAt, 0); uOrgan = bodyData(vBodyAt, 1); uHide = bodyData(vBodyAt, 3); uInk = bodyData(vBodyAt, 4); uSkin = bodyData(vBodyAt, 5); uKin = bodyData(vBodyAt, 6);
`;
const unUniform = (glsl: string) => glsl.replace(/uniform vec4 (uBody|uOrgan|uHide|uSkin|uFly|uInk|uKin);[^\n]*/g, '');

function bodyShader(bind: (shader: THREE.WebGLProgramParametersWithUniforms) => void, batched = false): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, side: THREE.DoubleSide });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    dressShader(shader);
    bind(shader);
    const vHead = batched ? VERTEX_HEAD.replace(/uniform vec4 (uBody|uOrgan|uFly);/g, 'vec4 $1;') + BATCH_READ : VERTEX_HEAD;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${vHead}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${batched ? BATCH_VERTEX_READ : ''}${VERTEX_MOVE}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${batched ? BATCH_FRAGMENT_HEAD + unUniform(FRAGMENT_HEAD) : FRAGMENT_HEAD}`)
      // what each place is made of, its marks, and a hungry body dull
      .replace('#include <color_fragment>', `#include <color_fragment>\ninked = 0.0;\n${SKIN.COLOUR}\ndiffuseColor.rgb *= 0.62 + 0.38 * uBody.x;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(vTissue.y * hideRough, 0.03, 1.0);')
      // a skin being put on comes in as a scatter of points
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>${batched ? BATCH_FRAGMENT_READ : '\n#ifdef FADING\nif (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) > uThere) discard;\n#endif'}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${SKIN.NORMAL}`)
      .replace('#include <aomap_fragment>', SKIN.LIGHT)
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
        {
          // the core and the stores beat with how well fed the body is; light organs glow while the sun feeds them
          float beat = 0.82 + 0.18 * sin(uTime * 2.4 + uBody.z);
          float fed = (0.12 + 0.88 * uBody.x) * beat;
          float lit = vTissue.z < 0.5 ? 1.0 : (vTissue.z < 1.5 ? fed : uBody.w * (0.4 + 0.6 * uBody.x));
          // a lantern shines where it is dark, in a slow pulse; a lobe pulses slowly, and shines while the being thinks
          if (vTissue.z > 2.5 && vTissue.z < 3.5) lit = (0.08 + 0.92 * uOrgan.x) * (0.72 + 0.28 * sin(uTime * 1.3 + uBody.z));
          if (vTissue.z > 3.5) lit = (0.18 + 0.12 * sin(uTime * 1.1 + uBody.z)) + uOrgan.y * (1.8 + 0.6 * sin(uTime * 5.0 + uBody.z));
          // (dark marks do not glow: a glowing core shows them as clearly as a dull tail)
          float dim = dot(uInk.rgb, vec3(0.3, 0.59, 0.11)) < 0.3 ? 1.0 - 0.8 * inked : 1.0;
          totalEmissiveRadiance += skinColor * vTissue.x * lit * dim;
          ${SKIN.GLOW}
          // a bold display shines a little where it is marked
          totalEmissiveRadiance += uInk.rgb * inked * max(0.0, uInk.w - 0.55) * 0.9;
          // speaking: patterns of light run along the body, over and over, while it speaks (see sim/voices.ts)
          if (uOrgan.z > 0.001) {
            float run = pow(max(0.0, sin(vSkin.z * 4.0 - uTime * 7.0 + sin(vSkin.x * 3.0 + uTime) * 0.8)), 6.0);
            float ripple = pow(max(0.0, sin(vSkin.y * 6.0 + uTime * 5.0)), 10.0);
            totalEmissiveRadiance += mix(skinColor, vec3(1.0), 0.45) * uOrgan.z * (run * 1.8 + ripple * 0.6);
          }
          // singing in the dusk chorus: the body flashes on the beat
          totalEmissiveRadiance += mix(skinColor, vec3(1.0), 0.25) * uOrgan.w * (0.5 + 0.9 * vSoft + 1.5 * vTissue.x);
        }`);
  };
  m.customProgramCacheKey = () => (batched ? 'emergent-body-12-batched' : 'emergent-body-12');
  return m;
}
