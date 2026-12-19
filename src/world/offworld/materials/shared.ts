import { LinearSRGBColorSpace, RepeatWrapping, SRGBColorSpace, TextureLoader } from "three";
import type { ColorSpace, Texture, Wrapping } from "three";
import { url } from "../../../assets/Assets";
import { moonEarthrise, noiseFine, noiseFiner, placeholder } from "../assets";

/**
 * Pieces shared by the Off-World materials: the cached texture loader, the
 * colour helpers and the module-level textures.
 *
 * Evidence: `SettingsManager.a31845d6.js:16702-16736` (the textures `gt`,
 * `ch`, `mh`, `zh`), `:16737-16779` (`wh` and `Ah`), the materials at
 * `:16781-16905`. The loader and the colour helpers live in the shared
 * chunk: `conifers.26f84295.js:26525-26556` (`c0`, `h0`, `u0`, `_l`), which
 * the Off-World module imports as `Y0`, `ft` and `q4` (`LinearSRGBColorSpace`,
 * `:146`). The loader's defaults are anisotropy 4, `RepeatWrapping` and
 * `SRGBColorSpace` (`:67`, `:145`, `:26525`).
 */

/** A colour as three plain components; three uploads a plain array to a `vec3` uniform as is. */
export type RGBTriple = [number, number, number];
/** The four-component form `u0(hex, true)` returns for the terrain shader's `vec4` colours. */
export type RGBAQuad = [number, number, number, number];

const loader = new TextureLoader();
const cache = new Map<string, Texture>();

/**
 * Recovered `c0` (`Y0`): loads a texture once per URL and keeps it. Paths
 * are resolved with the reconstruction's asset helper; data URLs are used as is.
 */
export function offworldTexture(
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

/** Recovered `h0`: a hex colour as sRGB components in 0..1. */
export function hexToSrgbTriple(hex: number): RGBTriple {
  const r = (hex >> 16) & 255;
  const g = (hex >> 8) & 255;
  const b = hex & 255;
  return [r / 255, g / 255, b / 255];
}

/** Recovered `_l`: each component raised to the power 2.2. */
function gamma22(components: RGBTriple): RGBTriple {
  return [Math.pow(components[0], 2.2), Math.pow(components[1], 2.2), Math.pow(components[2], 2.2)];
}

/** Recovered `u0(hex)` (without alpha). */
export function hexToGamma22Triple(hex: number): RGBTriple {
  return gamma22(hexToSrgbTriple(hex));
}

/** Recovered `ft(hex, true)` = `u0(hex, true)`: the gamma-2.2 triple plus alpha 1. */
export function hexToGamma22Quad(hex: number): RGBAQuad {
  const [r, g, b] = gamma22(hexToSrgbTriple(hex));
  return [r, g, b, 1];
}

/** Recovered `gt` (`Y0(xh)`): the 1x1 placeholder every map starts with. */
export const offworldPlaceholder: Texture = offworldTexture(placeholder);

/** Recovered `ch` (`Y0(gh, 4, void 0, q4)`): the fine noise map, linear. */
export const offworldNoiseFine: Texture = offworldTexture(noiseFine, 4, undefined, LinearSRGBColorSpace);

/** Recovered `mh` (`Y0(ph, 4, void 0, q4)`): the finer noise map, linear. */
export const offworldNoiseFiner: Texture = offworldTexture(noiseFiner, 4, undefined, LinearSRGBColorSpace);

/** Recovered `zh` (`Y0(fh, 0)`): the earthrise map, anisotropy 0. */
export const offworldEarthrise: Texture = offworldTexture(moonEarthrise, 0);
