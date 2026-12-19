import { LinearSRGBColorSpace, RepeatWrapping, SRGBColorSpace, Texture, TextureLoader, Vector3 } from "three";
import type { Camera, ColorSpace, IUniform, Material, Scene, WebGLRenderer, Wrapping } from "three";
import { url } from "../../../assets/Assets";
import { wallShadowFactor } from "../../../terrain/fields/FieldWallMaterial";
import { Br, Wr, z } from "../assets";

/**
 * Pieces shared by the Driftmas materials: the cached texture loader, the
 * colour helpers, the module-level textures and the Lambert outgoing-light
 * lines the recovered shaders replace.
 *
 * Evidence: `DriftmasMidlineGenerator.13fc1bad.js:4626-4628` (module-level
 * textures), `:4636-4720` (`Zr`, which drives the texture loads) and the
 * `onBeforeCompile` hooks at `:4761-5330`. The loader and the colour helpers
 * live in the shared chunk: `conifers.26f84295.js:26527-26556` (`c0`, `h0`,
 * `u0`), which the Driftmas chunk imports as `v`, `ja` and `ee`.
 */

/** A colour as three plain components; three uploads a plain array to a `vec3` uniform as is. */
export type RGBTriple = [number, number, number];

const loader = new TextureLoader();
const cache = new Map<string, Texture>();

/**
 * Recovered `c0` (`v`): loads a texture once per URL and keeps it. Paths are
 * resolved with the reconstruction's asset helper; data URLs are used as is.
 */
export function driftmasTexture(
  path: string,
  anisotropy = 4,
  wrap: Wrapping = RepeatWrapping,
  colorSpace: ColorSpace = SRGBColorSpace,
): Texture {
  const key = path.startsWith("data:") ? path : url(path);
  const cached = cache.get(key);
  if (cached) return cached;
  const texture = loader.load(key);
  texture.wrapS = wrap;
  texture.wrapT = wrap;
  texture.anisotropy = anisotropy;
  texture.colorSpace = colorSpace;
  cache.set(key, texture);
  return texture;
}

/** Recovered `h0` (`ja`): a hex colour as sRGB components in 0..1. */
export function hexToSrgbTriple(hex: number): RGBTriple {
  const r = (hex >> 16) & 255;
  const g = (hex >> 8) & 255;
  const b = hex & 255;
  return [r / 255, g / 255, b / 255];
}

/**
 * Recovered `u0` (`ee`): a hex colour raised to the power 2.2. The original
 * helper has a second argument that appends an alpha component; nothing in
 * the material section uses it.
 */
export function hexToGamma22Triple(hex: number): RGBTriple {
  const [r, g, b] = hexToSrgbTriple(hex);
  return [Math.pow(r, 2.2), Math.pow(g, 2.2), Math.pow(b, 2.2)];
}

/** Recovered `b` (`v(z)`): the 1x1 placeholder every map starts with. */
export const driftmasPlaceholder: Texture = driftmasTexture(z);

/** Recovered `le` (`v(Br, 4, void 0, G)`): the fine noise map, linear. */
export const driftmasNoiseFine: Texture = driftmasTexture(Br, 4, undefined, LinearSRGBColorSpace);

/** Recovered `Yr` (`v(Wr, 4, void 0, G)`): the finer noise map, linear. */
export const driftmasNoiseFiner: Texture = driftmasTexture(Wr, 4, undefined, LinearSRGBColorSpace);

/** Recovered `Z` (`Mt`): the shadow factor shared with the wall materials. */
export const driftmasShadowFactor: IUniform<number> = wallShadowFactor;

/**
 * The `cameraPosition` uniform.
 *
 * The recovered materials set `needsCameraPosition = true`, which made three
 * upload the camera position to them. Stock three r155 uploads it only to
 * Shader, Phong, Toon and Standard materials and to materials with an
 * environment map (`WebGLRenderer.js:1821-1836`), so Lambert and Basic
 * materials that read `cameraPosition` in their shader get this uniform
 * instead, and `trackCameraPosition` refreshes it before each draw.
 */
export const driftmasCameraPosition: IUniform<Vector3> = { value: new Vector3() };

/**
 * Refreshes `driftmasCameraPosition` from the camera before the material is
 * drawn. three calls `material.onBeforeRender` in `renderObject`
 * (`WebGLRenderer.js:1462`), before the uniforms are uploaded; the
 * `@types/three` 0.155 declarations do not include the method, hence the cast.
 */
export function trackCameraPosition(material: Material): void {
  const withHook = material as Material & {
    onBeforeRender?: (renderer: WebGLRenderer, scene: Scene, camera: Camera) => void;
  };
  withHook.onBeforeRender = (_renderer, _scene, camera) => {
    driftmasCameraPosition.value.setFromMatrixPosition(camera.matrixWorld);
  };
}

/**
 * Recovered `l.uniformsNeedUpdate = !0` and `L.uniformsNeedUpdate = !0`. Stock
 * three reads the flag for ShaderMaterial only, and `@types/three` declares
 * it there only, so on a Lambert material it is inert.
 */
export function requestUniformsUpdate(material: Material): void {
  (material as Material & { uniformsNeedUpdate?: boolean }).uniformsNeedUpdate = true;
}

/** The stock Lambert outgoing-light line (the search text of every replacement below). */export const OUTGOING_LAMBERT =
  "vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;";

/** Replaced by terrain, road, trees, grass and bushes: the emissive term scales the direct diffuse light. */
export const OUTGOING_LAMBERT_RADIANCE =
  "vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + reflectedLight.directDiffuse * totalEmissiveRadiance;";

/** Replaced by the imposters: the emissive term scales the direct specular light. */
export const OUTGOING_LAMBERT_SPECULAR =
  "vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + reflectedLight.directSpecular * totalEmissiveRadiance;";
