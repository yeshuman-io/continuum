/**
 * What the Emergents build with, up close: dressed stone. Big pieces are laid in courses with mortar
 * between, every edge is worn, rain streaks the faces, moss takes what looks up and the sea grows over
 * what stands in it. The builders' colour leans the stone their way; it does not paint it.
 *
 * Worked out in the shader from where a point lies on its piece, in metres, so a piece keeps its marks when it
 * moves (the Made are built of the same stone). `shape` is for the parts of a block that others have not got.
 */
import * as THREE from 'three';
import { SEA_LEVEL, type PieceShape } from '@sim';
import { NOISE3_GLSL, noise3Texture } from './noise';

export function stoneMaterial(shape: PieceShape): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 });
  const block = shape === 'block';
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uNoise3 = { value: noise3Texture() };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', /* glsl */ `#include <common>
        varying vec3 vOn, vHalf, vFace, vUpward; varying float vOwn, vHigh;`)
      .replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
        { mat4 im = instanceMatrix; vec3 big = vec3(length(im[0].xyz), length(im[1].xyz), length(im[2].xyz));
          vOn = position * big; vHalf = big * 0.5; vFace = normal;
          vOwn = fract(sin(dot(big, vec3(12.989, 78.233, 37.719))) * 43758.545);
          vec4 w = modelMatrix * im * vec4(position, 1.0); vHigh = w.y; vUpward = mat3(modelMatrix * im) * (normal / max(big * big, vec3(1e-4))); }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
        varying vec3 vOn, vHalf, vFace, vUpward; varying float vOwn, vHigh;
        ${NOISE3_GLSL}
        float stoneHigh, stoneJoint, stoneWorn, stoneSeen; vec4 stoneBroad;
        // how far a value is from the nearest whole number, softened to nothing as the lines crowd under one pixel
        float line(float x, float wide) { float d = abs(fract(x + 0.5) - 0.5), f = fwidth(x); return (1.0 - smoothstep(wide, wide * 2.2 + f, d)) * (1.0 - smoothstep(0.12, 0.5, f)); }`)
      .replace('#include <color_fragment>', /* glsl */ `
        vec3 on = vOn + vOwn * 37.0; vec3 face = normalize(vFace), up = normalize(vUpward);
        stoneSeen = 1.0 - smoothstep(0.01, 0.09, length(fwidth(vOn)));
        stoneBroad = noise3(on * 0.9); float mid = noise3(on * 3.1).w, fine = noise3(on * 11.0).w, grit = noise3(on * 31.0).w;
        // courses, each laid half a stone along from the one below
        float side = 1.0 - smoothstep(0.55, 0.8, abs(face.y)), row = (vOn.y + vHalf.y) / 0.62, along = (abs(face.x) > abs(face.z) ? vOn.z : vOn.x) / 1.15 + 0.5 * mod(floor(row), 2.0) + 0.013 * (mid - 0.5);
        ${shape === 'column' ? 'along = 0.3;' : shape === 'dome' ? 'along = atan(vOn.z, vOn.x) * 1.9 + 0.5 * mod(floor(row), 2.0);' : ''}
        float laid = step(0.95, vHalf.y * 2.0);
        stoneJoint = laid * side * max(line(row + 0.02 * (mid - 0.5), 0.018), step(0.7, max(vHalf.x, vHalf.z)) * line(along, 0.011));
        float stoneOwn = laid > 0.5 ? fract(sin(dot(vec3(floor(row), floor(along), vOwn * 91.0), vec3(12.99, 78.23, 37.7))) * 43758.5) : vOwn;
        ${block ? `vec3 off = vHalf - abs(vOn); vec3 lo = vec3(min(off.x, min(off.y, off.z)), 0.0, max(off.x, max(off.y, off.z))); lo.y = off.x + off.y + off.z - lo.x - lo.z;
        stoneWorn = 1.0 - smoothstep(0.0, 0.05 + 0.09 * mid, lo.y);` : shape === 'column' ? 'stoneWorn = 1.0 - smoothstep(0.0, 0.05 + 0.08 * mid, vHalf.y - abs(vOn.y));' : 'stoneWorn = 0.0;'}
        ${shape === 'column' ? 'float flute = side * (0.5 + 0.5 * cos(atan(vOn.z, vOn.x) * 16.0)) * smoothstep(0.1, 0.22, vHalf.y - abs(vOn.y));' : 'float flute = 0.0;'}
        float pits = smoothstep(0.62, 0.8, fine) * smoothstep(0.4, 0.7, mid);
        stoneHigh = 0.030 * stoneBroad.w + 0.022 * mid + 0.012 * fine + 0.004 * grit - 0.030 * stoneJoint - 0.022 * pits - 0.030 * stoneWorn * (0.4 + 1.2 * fine) - 0.05 * flute;
        // the stone itself: pale where it is broken, dark where water runs, no two stones quite alike
        float bright = dot(vColor.rgb, vec3(0.3, 0.59, 0.11)); vec3 kin = vColor.rgb / max(bright, 0.05);
        vec3 stone = mix(vec3(0.40, 0.365, 0.30), vec3(0.56, 0.53, 0.46), smoothstep(0.25, 0.75, stoneBroad.w * 0.6 + mid * 0.4));
        stone *= (0.8 + 0.36 * stoneOwn) * (0.84 + 0.32 * fine) * (0.93 + 0.14 * grit);
        stone = mix(stone, stone * kin, 0.34) * (0.62 + 0.85 * bright);
        float streak = noise3(vec3(on.x * 2.6, on.y * 0.22, on.z * 2.6)).w;
        stone *= 1.0 - 0.42 * side * smoothstep(0.5, 0.78, streak) * smoothstep(-0.2, 1.0, (vOn.y + vHalf.y) / max(vHalf.y * 2.0, 0.1));
        stone = mix(stone, stone * 1.28 + 0.03, 0.6 * stoneWorn); stone *= 1.0 - 0.62 * stoneJoint - 0.35 * pits;
        // moss where rain lies, weed and crust where the sea stands over it, a dark band at the waterline
        float wet = 1.0 - smoothstep(-0.4, 0.5, vHigh - ${SEA_LEVEL.toFixed(1)}), patchy = stoneBroad.w * 0.65 + mid * 0.35;
        float moss = (1.0 - wet) * smoothstep(0.5, 0.66, patchy + 0.22 * max(0.0, up.y) - 0.16 * side + 0.14 * stoneJoint);
        float weed = wet * smoothstep(0.42, 0.62, patchy + 0.12 * up.y), crust = wet * smoothstep(0.66, 0.74, fine) * smoothstep(0.5, 0.62, mid);
        stone = mix(stone, mix(vec3(0.10, 0.13, 0.035), vec3(0.20, 0.23, 0.07), fine), 0.86 * moss);
        stone = mix(stone, mix(vec3(0.05, 0.085, 0.05), vec3(0.15, 0.17, 0.08), fine), 0.72 * weed); stone = mix(stone, vec3(0.55, 0.5, 0.43), 0.7 * crust);
        stoneHigh += 0.035 * (moss + 0.7 * weed) * (0.5 + fine) + 0.03 * crust;
        diffuseColor.rgb = stone;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = clamp(0.93 - 0.3 * (1.0 - smoothstep(-0.2, 0.5, abs(vHigh - 14.0))) - 0.1 * grit, 0.3, 1.0);')
      .replace('#include <normal_fragment_maps>', /* glsl */ `#include <normal_fragment_maps>
        if (stoneSeen > 0.0) { // the relief leans the light
          vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition), r1 = cross(py, normal), r2 = cross(normal, px); float det = dot(px, r1);
          vec3 lean = sign(det) * (dFdx(stoneHigh) * r1 + dFdy(stoneHigh) * r2);
          normal = normalize(abs(det) * normal - stoneSeen * 1.5 * lean);
        }`);
  };
  mat.customProgramCacheKey = () => `stone-${shape}-1`;
  return mat;
}
