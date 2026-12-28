/**
 * How the surface of a body answers light. The points of a body say what each
 * place is made of (form.ts); this draws it: skin with its covering, wrinkles
 * and pores, its marks, its wet film and the light that gets into it; eyes
 * with an iris; horn with its rings; leaves with veins that glow against the
 * sun; clear jelly round a light.
 *
 * Relief is read from one set of repeating squares (hide.ts), laid on the body
 * from three sides where it rested before it moved, so it never slides.
 */
import * as THREE from 'three';
import { look, world } from '../look/look';
import { NOISE3_GLSL, noise3Texture } from '../look/noise';
import { HIDE_SLOPE, hideTexture } from './hide';
import { PACK } from './pack';

/** What a body's shader is told besides its points: `hide` is layer, scale, relief, wetness; `skin` is figure of its marks, a number of its own, how narrow its pupils are, hair. */
export interface SkinValues { hide: THREE.Vector4; skin: THREE.Vector4 }

const VERTEX_HEAD = /* glsl */ `
  attribute vec4 aRest;
  attribute vec4 aCover;
  varying vec3 vRest;
  varying vec3 vRestN;
  varying vec4 vCover;
  flat varying float vStuff;
#ifdef HAIR
  uniform vec2 uHair; // how long it is, in the body's own metres, and how many layers it is drawn in
  varying float vLayer;
#endif
`;
const VERTEX_READ = /* glsl */ `
  vRest = aRest.xyz * ${PACK.toFixed(1)};
  vRestN = normal;
  vCover = aCover;
  vStuff = floor(aRest.w * ${PACK.toFixed(1)} + 0.5);
#ifdef HAIR
  // each layer of the coat is the skin again, a little further out and combed back and down
  vLayer = (float(gl_InstanceID) + 1.0) / uHair.y;
  {
    vec3 comb = vec3(0.0, -0.45, -0.85); comb -= normal * dot(comb, normal);
    transformed += (normal * (vLayer - 0.25 * vLayer * vLayer) + comb * vLayer * vLayer * 0.8) * uHair.x * smoothstep(0.3, 0.97, aCover.x);
  }
#endif
`;

const FRAGMENT_HEAD = /* glsl */ `
  uniform mediump sampler2DArray uHides;
  uniform vec3 uLookHaze;
  varying vec3 vRest;
  varying vec3 vRestN;
  varying vec4 vCover;
  flat varying float vStuff;
#ifdef HAIR
  varying float vLayer;
#endif
  // what the pieces below work out for the lighting further on
  vec3 hideSlope; float hideWet, hideOpen, hideThin, hideRough; vec3 hidePigment;

  /** One kind of hide laid on from three sides: rgb is how it slopes in the body's own space, a its height; own is the scale's own number. */
  vec4 laid(float layer, vec3 p, vec3 w, vec3 dx, vec3 dy, out float own) {
    vec4 a = vec4(0.5), b = a, c = a;
    if (w.x > 0.0) a = textureGrad(uHides, vec3(-p.z, p.y, layer), vec2(-dx.z, dx.y), vec2(-dy.z, dy.y));
    if (w.y > 0.0) b = textureGrad(uHides, vec3(-p.z, p.x + 0.37, layer), vec2(-dx.z, dx.x), vec2(-dy.z, dy.x));
    if (w.z > 0.0) c = textureGrad(uHides, vec3(-p.y + 0.71, p.x, layer), vec2(-dx.y, dx.x), vec2(-dy.y, dy.x));
    vec2 sa = a.xy * 2.0 - 1.0, sb = b.xy * 2.0 - 1.0, sc = c.xy * 2.0 - 1.0;
    own = dot(w, vec3(a.w, b.w, c.w));
    return vec4(vec3(w.y * sb.y + w.z * sc.y, w.x * sa.y - w.z * sc.x, -w.x * sa.x - w.y * sb.x) * ${HIDE_SLOPE.toFixed(1)}, dot(w, vec3(a.z, b.z, c.z)));
  }
  /** How marked a place is, 0..1: blotches, spots, rings, stripes or a net, by the lineage's figure. */
  float figured(vec3 q, float figure) {
    float n = noise3(q * 2.1 + uSkin.y * 9.0).w, fine = noise3(q * 6.3 + 3.0).w, warp = noise3(q * 1.3 + 7.0).w;
    if (figure < 0.2) return smoothstep(0.52, 0.60, n * 0.75 + fine * 0.3);
    if (figure < 0.4) return smoothstep(0.60, 0.68, noise3(q * 4.6 + uSkin.y * 5.0).w + 0.10 * (fine - 0.5));
    if (figure < 0.6) { float k = noise3(q * 3.2 + uSkin.y * 5.0).w; float r = k + 0.16 * (fine - 0.5); return smoothstep(0.54, 0.60, r) * (1.0 - 0.72 * smoothstep(0.65, 0.72, r)); }
    if (figure < 0.8) return smoothstep(0.15, 0.5, sin(q.z * 8.5 + (warp - 0.5) * 9.0 + q.y * 1.7) + 0.7 * (fine - 0.5));
    return smoothstep(0.10, 0.02, abs(n - 0.5) + 0.10 * (fine - 0.5));
  }
  /** The light that comes from a way, off the sky, the land and the low bright band between them. */
  vec3 around(vec3 way, float rough) {
    float k = 0.12 + 0.88 * rough, up = smoothstep(-k, k, way.y);
    vec3 sky = mix(uLookHaze * 1.15, vec3(0.30, 0.46, 0.78), smoothstep(0.0, 0.9, way.y) * 0.75), land = uLookHaze * vec3(0.17, 0.145, 0.11);
    return mix(land, sky, up) * (0.10 + 0.90 * uLookDay);
  }
`;

/** Colour: what each stuff looks like, and its relief. */
const COLOUR = /* glsl */ `
  hideSlope = vec3(0.0); hideWet = 0.0; hideOpen = vCover.w; hideThin = 0.0; hideRough = 1.0;
  float seen = length(vViewPosition);
  vec3 rn = vRestN / max(1e-4, length(vRestN)), lw = pow(abs(rn), vec3(5.0)); lw /= lw.x + lw.y + lw.z;
  // (a side that would hardly show is left out: most places are then read from one side or two, not three)
  lw = max(lw - 0.12, 0.0); lw /= lw.x + lw.y + lw.z;
  vec3 rdx = dFdx(vRest), rdy = dFdy(vRest);
#ifdef HAIR
  if (vStuff > 0.5 || vCover.x < 0.34) discard;
  // which hair this is: the skin is ruled into small cells from whichever side it faces most, one hair in each
  vec2 lie = (abs(rn.x) > max(abs(rn.y), abs(rn.z)) ? vec2(vRest.z, vRest.y) : abs(rn.y) > abs(rn.z) ? vec2(vRest.z, vRest.x) : vec2(vRest.y, vRest.x)) * 74.0 / uSkin.w;
  vec2 cell = floor(lie), in1 = fract(lie) - 0.5; vec3 hq = fract(vec3(cell.xyx) * 0.1031); hq += dot(hq, hq.yzx + 33.33); float hair = fract((hq.x + hq.y) * hq.z), hair2 = fract(hair * 57.3);
  float tuft = noise3(vRest * 8.0).w, tall = (0.45 + 0.55 * hair) * (0.55 + 0.75 * tuft);
  // (a coat thins out hair by hair where it ends)
  if (fract(hair2 * 31.7) > smoothstep(0.32, 0.62, vCover.x) || vLayer > tall || length(in1 + 0.25 * (vec2(hair, hair2) - 0.5)) > 0.62 * (1.0 - 0.75 * vLayer / tall)) discard;
#endif
  if (vStuff < 0.5) {
    vec3 c = diffuseColor.rgb;
    vec4 cloud = noise3(vRest * 1.7 + uSkin.y * 11.0), speck = noise3(vRest * 7.0);
    // uneven pigment: patches a little warmer and paler, a dust of dark specks
    c *= mix(vec3(0.80, 0.82, 0.86), vec3(1.16, 1.10, 1.0), cloud.w) * (0.86 + 0.28 * speck.w);
    inked = clamp(vSoft * uInk.w * 1.6, 0.0, 0.92);
    if (inked > 0.02) inked *= figured(vRest, uSkin.x) * smoothstep(-0.75, 0.05, rn.y + 0.25 * (cloud.w - 0.5));
    c = mix(c, uInk.rgb * (0.7 + 0.6 * speck.w), inked);
    float close = uLookSkin * (1.0 - smoothstep(26.0, 60.0, seen));
    if (close > 0.0) {
      float f = uHide.y, own = 0.5, h = 0.6;
      float plated = step(0.5, vCover.z), layer = mix(uHide.x, 3.0, plated), much = mix(vCover.x * uHide.z, 0.9, plated), g = mix(f, 0.6, plated);
      vec4 a = laid(layer, vRest * g, lw, rdx * g, rdy * g, own);
      hideSlope += a.xyz * 0.021 * much; h = mix(0.6, a.w, much);
      // grime and pigment gather between scales; each scale is a shade of its own
      c *= mix(1.0, (0.42 + 0.72 * a.w) * (0.86 + 0.28 * own), much * 0.9);
      c = mix(c, c * vec3(1.12, 1.03, 0.9) + 0.012, much * smoothstep(0.75, 1.0, a.w) * 0.5);
      hideRough = mix(1.0, 1.25 - 0.4 * a.w, much);
      hideOpen *= mix(1.0, 0.55 + 0.5 * a.w, much);
      if (vCover.y > 0.03 && uHide.x != 1.0) {
        float o2; vec4 b = laid(1.0, vRest * 0.8 + 0.3, lw, rdx * 0.8, rdy * 0.8, o2);
        hideSlope += b.xyz * 0.02 * vCover.y * (1.0 - 0.6 * much); c *= mix(1.0, 0.62 + 0.55 * b.w, vCover.y * (1.0 - 0.5 * much)); hideOpen *= mix(1.0, 0.7 + 0.4 * b.w, vCover.y);
      }
      float near = 1.0 - smoothstep(5.0, 13.0, seen);
      if (near > 0.0) {
        float o3; vec4 e = laid(4.0, vRest * 2.7, lw, rdx * 2.7, rdy * 2.7, o3);
        hideSlope += e.xyz * 0.011 * near * (1.0 - 0.5 * plated); c *= 1.0 + near * 0.5 * (e.w - 0.5);
      }
      hideSlope *= close;
    }
    // under wet skin the colour deepens, and thin wrinkled places flush
    hideWet = uHide.w * (1.0 - 0.7 * vCover.z);
    c *= 1.0 - 0.18 * hideWet;
#ifdef HAIR
    c *= mix(1.0, 0.30 + 0.95 * vLayer, smoothstep(0.35, 0.8, vCover.x)) * (0.75 + 0.5 * hair2); c = mix(c, c * 1.25 + vec3(0.012, 0.009, 0.005), smoothstep(0.55, 1.0, vLayer) * hair);
    hideOpen *= 0.45 + 0.55 * vLayer; hideWet = 0.0; hideRough = 1.0; hideSlope *= 0.0;
#endif
    diffuseColor.rgb = c;
    hideThin = 0.35 * (1.0 - vCover.z) * (1.0 - 0.6 * vCover.x * uHide.z);
  } else if (vStuff < 1.5) {
    // an eye: vRest is which way this point lies from the middle of the ball, z being where it looks
    vec3 e = vRest / max(1e-4, length(vRest));
    float off = acos(clamp(e.z, -1.0, 1.0)), turn = atan(e.y, e.x), iris = 0.80;
    float dark = uOrgan.x, slit = uSkin.z, wide = mix(0.20, 0.42, dark);
    vec2 q = e.xy * vec2(1.0 + 2.6 * slit * (1.0 - dark), 1.0 - 0.45 * slit);
    float pupil = length(q);
    float strands = noise3(vec3(turn * 6.0, off * 3.0, 3.0)).w * 0.6 + noise3(vec3(turn * 17.0, off * 5.0, 9.0)).w * 0.5, crypt = noise3(vec3(e.xy * 9.0, 2.0)).w;
    vec3 c = diffuseColor.rgb * (0.45 + 0.95 * strands) * (0.75 + 0.5 * crypt);
    c = mix(c, diffuseColor.rgb * vec3(1.7, 1.45, 1.0) + 0.05, smoothstep(wide + 0.2, wide + 0.04, pupil) * 0.7); // a pale ring round the pupil
    c *= smoothstep(iris, iris - 0.22, off) * 0.88 + 0.12;
    vec3 white = mix(vec3(0.34, 0.26, 0.20), vec3(0.10, 0.06, 0.05), smoothstep(iris, iris + 0.7, off));
    white = mix(white, vec3(0.32, 0.05, 0.04), 0.5 * smoothstep(0.44, 0.5, noise3(vec3(turn * 4.0, off * 14.0, 5.0)).w) * smoothstep(0.62, 0.5, noise3(vec3(turn * 4.0, off * 14.0, 5.0)).w));
    c = mix(c, white, smoothstep(iris - 0.03, iris + 0.05, off));
    c = mix(vec3(0.003, 0.003, 0.004), c, smoothstep(wide - 0.015, wide + 0.02, pupil));
    diffuseColor.rgb = c; hideWet = 1.0; hideRough = 1.0;
  } else if (vStuff < 2.5) {
    // horn, claw, tooth: rings where it grew, and fine lines along it. vRest is round it, along it, how thick
    float ring = noise3(vec3(vRest.y * 26.0, 1.0, uSkin.y * 7.0)).w, line = noise3(vec3(cos(vRest.x) * 5.0, sin(vRest.x) * 5.0, vRest.y * 1.5)).w;
    diffuseColor.rgb *= 0.62 + 0.42 * ring + 0.34 * line;
    hideRough = 0.8 + 0.6 * ring; hideWet = 0.12; hideThin = 0.25 * vRest.y;
  } else if (vStuff < 3.5) {
    // a leaf or a fin: vRest is across it (-1..1), along it, and a number of its own
    float rayed = step(2.0, vRest.y), t = vRest.y - 4.0 * rayed, a = abs(vRest.x), w = fwidth(vRest.x) + 0.004;
    float vein = smoothstep(0.045 + w, 0.012, a) * (1.0 - 0.6 * t);
    float s = t * 9.0 - a * 3.6, side = abs(fract(s) - 0.5), ws = fwidth(s);
    vein = max(vein, 0.75 * smoothstep(0.07 + ws, 0.015, side) * smoothstep(1.02, 0.5, a));
    float net = smoothstep(0.06, 0.0, abs(noise3(vec3(vRest.x * 9.0, t * 17.0, vRest.z * 13.0)).w - 0.5)) * 0.35 * (1.0 - smoothstep(4.0, 12.0, seen));
    if (rayed > 0.5) { float r = vRest.x * 7.0, d = abs(fract(r) - 0.5); vein = 0.9 * smoothstep(0.16 + fwidth(r), 0.02, d); net *= 0.5; }
    float blot = noise3(vec3(vRest.x * 1.6, t * 3.0, vRest.z * 17.0)).w, fleck = noise3(vec3(vRest.x * 14.0, t * 26.0, vRest.z * 31.0)).w, spot = smoothstep(0.55, 0.95, noise3(vec3(vRest.x * 4.0, t * 9.0, vRest.z * 31.0)).w + 0.5 * (fleck - 0.5)); // blight, speckled at its edge
    vec3 c = diffuseColor.rgb * (0.72 + 0.55 * blot);
    c = mix(c, c * 1.4 + vec3(0.02, 0.02, 0.008) * (1.0 - rayed), max(vein * 0.55, net));
    c = mix(c, vec3(0.16, 0.085, 0.03), 0.6 * spot); c *= 0.8 + 0.4 * fleck;
    inked = clamp(vSoft * uInk.w * 1.3, 0.0, 0.85) * rayed * smoothstep(0.60, 0.74, noise3(vec3(vRest.x * 2.0, t * 7.0, vRest.z * 9.0)).w + 0.25 * (fleck - 0.5)); c = mix(c, uInk.rgb, inked);
    c *= mix(1.0, 0.72, smoothstep(0.86, 1.0, a));
    diffuseColor.rgb = c; hideThin = 1.0 - 0.6 * vein; hideRough = 1.0 + 0.3 * blot; hideWet = 0.25 + 0.5 * uHide.w;
  } else {
    // jelly: clear enough at the middle to see something dark inside, paler toward its edge, where the eye looks along its skin
    float rim = pow(1.0 - abs(dot(normalize(vViewPosition), normalize(vNormal))), 1.6), cloudy = noise3(vRest * 5.0).w;
    diffuseColor.rgb *= (0.22 + 0.78 * rim) * (0.7 + 0.6 * cloudy);
    hideWet = 1.0; hideThin = 0.9;
  }
  hidePigment = diffuseColor.rgb;
  skinColor = diffuseColor.rgb;
`;

const NORMAL = /* glsl */ `
  if (dot(hideSlope, hideSlope) > 0.0) {
    // tilt the surface by the slope of its relief: from the body's own space to the eye's, by how both change across the picture
    vec3 across = dFdx(-vViewPosition), down = dFdy(-vViewPosition), r1 = cross(down, normal), r2 = cross(normal, across);
    float det = dot(across, r1);
    vec3 bent = abs(det) * normal - sign(det) * (dot(hideSlope, rdx) * r1 + dot(hideSlope, rdy) * r2);
    // (seen edge on, there is no telling which way it changes: leave it be)
    float size = length(bent);
    if (size > 1e-12 && size < 1e12) normal = normalize(mix(normal, bent / size, 0.95));
  }
`;

/** After the lamps: shade in the creases, the sky's reflection, and light that has been inside. */
const LIGHT = /* glsl */ `
  {
    float o = clamp(hideOpen, 0.0, 1.0);
    // light that gets into a crease bounces off its walls and comes back their colour
    vec3 bounced = o / (1.0 - (1.0 - o) * clamp(hidePigment * 1.6, 0.0, 0.8));
    reflectedLight.indirectDiffuse *= bounced;
    // and the shaded side is lit by what lies round it: the ground, the water, its own kind
    reflectedLight.indirectDiffuse += hidePigment * around(inverseTransformDirection(normal, viewMatrix), 1.0) * 0.32 * o;
    reflectedLight.directDiffuse *= mix(vec3(1.0), bounced, 0.55);
    reflectedLight.directSpecular *= 0.25 + 0.75 * o;
    vec3 toEye = normalize(vViewPosition), upWorld = inverseTransformDirection(normal, viewMatrix), bounce = inverseTransformDirection(reflect(-toEye, normal), viewMatrix);
    float face = clamp(dot(normal, toEye), 0.0, 1.0), rough = material.roughness, film = hideWet;
    // the skin's own dull shine, then the wet film over it
    float f0 = 0.04, dull = f0 + (max(1.0 - rough, f0) - f0) * pow(1.0 - face, 5.0);
    vec3 shine = around(bounce, rough) * dull * (1.0 - 0.5 * rough);
    float wet = (0.03 + 0.55 * pow(1.0 - face, 5.0)) * film;
    shine += around(bounce, vStuff > 0.5 && vStuff < 1.5 ? 0.02 : 0.16) * wet * (vStuff > 2.5 && vStuff < 3.5 ? 0.45 : 1.3);
    // sky light that reaches the shaded side a second time, off the ground
    reflectedLight.indirectSpecular += shine * o;
    // light in the flesh: it creeps round into the shade a little red, and comes right through what is thin
    vec3 toSun = normalize((viewMatrix * vec4(uLookSun, 0.0)).xyz);
    float facing = dot(normal, toSun), creep = clamp((facing + 0.42) / 1.42, 0.0, 1.0) - max(facing, 0.0);
    vec3 flesh = vStuff > 2.5 ? hidePigment * vec3(1.25, 1.3, 0.6) : sqrt(max(hidePigment, vec3(0.0))) * vec3(0.62, 0.20, 0.11);
    float behind = pow(clamp(dot(-toEye, normalize(toSun + normal * 0.35)), 0.0, 1.0), 3.0);
    float through = vStuff > 2.5 ? clamp(-facing * 0.75 + 0.12, 0.0, 1.0) * 0.9 : 0.0;
    reflectedLight.directDiffuse += uLookGlow * uLookDay * flesh * (creep * 0.42 * (0.4 + hideThin) + (behind * 0.8 + through) * hideThin) * mix(o, 1.0, 0.3) * uLookSkin;
  }
`;

const GLOW = /* glsl */ `
  float gloom = uOrgan.x;
  if (gloom > 0.02 && vStuff < 3.5 && (vStuff < 0.5 || vStuff > 2.5)) {
    // living light, for the dark and the deep: the core shows through the flesh over it, small lights lie in rows and swarms in the skin,
    // brighter as a slow wave passes down the body, and leaves are lit along their veins. A starving body cannot spare it
    vec3 lamp = uKin.rgb / max(0.12, max(uKin.r, max(uKin.g, uKin.b)));
    float fedNow = 0.15 + 0.85 * uBody.x, breath = 0.55 + 0.45 * sin(vRest.z * 1.7 + uTime * 0.9 + uBody.z);
    if (vStuff < 0.5) {
      float heart = exp(-dot(vRest, vRest) * 2.2) * vSoft;
      vec3 q = vRest * 9.0; float swarm = noise3(vRest * 1.9 + uSkin.y * 13.0).w;
      vec3 cell3 = floor(q); vec3 h3 = fract(cell3 * vec3(0.1031, 0.1030, 0.0973)); h3 += dot(h3, h3.yxz + 33.33); h3 = fract((h3.xxy + h3.yxx) * h3.zyx);
      float d3 = length(fract(q) - 0.5 - (h3 - 0.5) * 0.5), some = step(1.0 - 0.55 * uKin.w, h3.x) * smoothstep(0.40, 0.60, swarm + 0.12 * abs(rn.x));
      float spark = smoothstep(0.20, 0.06, d3) * some * (0.4 + 0.6 * h3.y), halo = smoothstep(0.55, 0.05, d3) * some;
      totalEmissiveRadiance += gloom * fedNow * (lamp * heart * 0.22 * (0.7 + 0.3 * breath) + (mix(lamp, vec3(1.0), 0.35) * spark * 1.5 + lamp * halo * 0.10) * breath * (1.0 - vCover.z) + lamp * inked * 0.10 * breath);
    } else {
      totalEmissiveRadiance += gloom * fedNow * lamp * (0.05 + 0.30 * clamp(1.0 - hideThin, 0.0, 1.0)) * (0.5 + 0.5 * breath);
    }
  }
  if (vStuff > 4.5) {
    float rimmed = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 1.5);
    totalEmissiveRadiance += hidePigment * (0.03 + 0.10 * rimmed) * (0.3 + 0.7 * uLookDay);
  }
`;

/** Add the skin to a body's shader (bodies.ts), after its own pieces: `uHide` and `uSkin` are declared by whoever binds the body's values. */
export function dressShader(shader: THREE.WebGLProgramParametersWithUniforms) {
  Object.assign(shader.uniforms, { uHides: { value: hideTexture() }, uNoise3: { value: noise3Texture() }, uLookSkin: look.skin, uLookSun: world.sun, uLookGlow: world.glow, uLookDay: world.day, uLookDry: world.dry, uLookHaze: world.haze });
}
export const SKIN = { VERTEX_HEAD, VERTEX_READ, FRAGMENT_HEAD: NOISE3_GLSL + FRAGMENT_HEAD, COLOUR, NORMAL, LIGHT, GLOW };
