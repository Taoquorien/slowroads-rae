import { BufferGeometry, Float32BufferAttribute, Group, Points, PointsMaterial, Vector3 } from "three";
import { CycleFloat } from "../core/Random";
import type { StarsPreset } from "./PresetData";
import { fogUniforms } from "./Atmosphere";

/**
 * Star field — the recovered `T9` and its material `P1`
 * (`SettingsManager.a31845d6.js:10530-10700`).
 *
 * `count` stars are split over `densities` point meshes (the scene manager
 * builds `new T9(4000, 2, …)`). Every star sits on a sphere of radius 10 around
 * the camera, mirrored into the upper hemisphere, and carries a `glow`
 * attribute: `v * v` for a value `v` from the `"stars"` random stream, halved
 * when `v > 0.75` and a second draw is above 0.2.
 *
 * The material is a fog-enabled `PointsMaterial` of size 0.01 with depth
 * testing off. Its colour is the sky's zenith fog colour (`fogColorB`) plus
 * the glow, and the stock fog chunk is replaced by a horizon fade: a star's
 * local height above the horizon (`vStarHeight`) blends it back into the
 * horizon fog colour (`fogColorA`) through `horizonOpacity` / `horizonOffset` /
 * `horizonScale`.
 *
 * `setConfig` shows the first `density` meshes and sets the horizon uniforms;
 * `update` moves the container to the camera's world position.
 */

const STAR_VERTEX_PARS = /* glsl */ `
    attribute float glow;

    varying float vGlow;
    varying float vStarHeight;
`;

const STAR_VERTEX = /* glsl */ `
    vGlow = glow;
    vStarHeight = position.y;
`;

const STAR_FRAGMENT_PARS = /* glsl */ `
    varying float vGlow;
    varying float vStarHeight;

    // fogColorA / fogColorB come from the scene's fog pars.
    uniform float horizonOpacity;
    uniform float horizonOffset;
    uniform float horizonScale;
`;

const STAR_FRAGMENT_COLOR = /* glsl */ `
diffuseColor.rgb = vec3(
    min(1.0, fogColorB.r + vGlow),
    min(1.0, fogColorB.g + vGlow),
    min(1.0, fogColorB.b + vGlow)
);
`;

const STAR_FRAGMENT_FOG = /* glsl */ `
#ifdef USE_FOG

    // fogBlend is 1 when looking up, 0 at the horizon. The original also
    // derives an unused fogFactor from vFogDepth here.
    float fogBlend = max(horizonOpacity, min((vStarHeight - horizonOffset)/horizonScale, 1.0));

    gl_FragColor.rgb = mix(fogColorA, gl_FragColor.rgb, fogBlend);

#endif
`;

/** Recovered `S7 = new f0("stars", 101)`. */
const STAR_STREAM = new CycleFloat("stars", 101);

export class Stars {
  readonly container = new Group();
  private readonly meshes: Points<BufferGeometry, PointsMaterial>[] = [];
  private readonly material: PointsMaterial;
  private readonly horizonOpacity = { value: 1 };
  private readonly horizonOffset = { value: 0 };
  private readonly horizonScale = { value: 4 };
  private readonly direction = new Vector3();

  constructor(count = 5000, densities = 1, config: StarsPreset | null = null) {
    const material = new PointsMaterial({
      color: 0xffffff,
      size: 0.01,
      forceSinglePass: true,
      depthTest: false,
      fog: true,
    });
    material.customProgramCacheKey = () => "stars";
    material.onBeforeCompile = (shader) => {
      shader.uniforms.fogColorA = fogUniforms.fogColorA;
      shader.uniforms.fogColorB = fogUniforms.fogColorB;
      shader.uniforms.horizonOpacity = this.horizonOpacity;
      shader.uniforms.horizonOffset = this.horizonOffset;
      shader.uniforms.horizonScale = this.horizonScale;
      shader.vertexShader = shader.vertexShader
        .replace("#include <fog_pars_vertex>", `#include <fog_pars_vertex>\n${STAR_VERTEX_PARS}`)
        .replace("#include <project_vertex>", `#include <project_vertex>\n${STAR_VERTEX}`);
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <clipping_planes_pars_fragment>",
          `#include <clipping_planes_pars_fragment>\n${STAR_FRAGMENT_PARS}`,
        )
        .replace("#include <color_fragment>", STAR_FRAGMENT_COLOR)
        .replace("#include <fog_fragment>", STAR_FRAGMENT_FOG);
    };
    this.material = material;

    const radius = 10;
    const perLayer = count / densities;
    for (let layer = 0; layer < densities; layer++) {
      const positions: number[] = [];
      const glow: number[] = [];
      for (let i = 0; i <= perLayer; i++) {
        const p = this.direction.randomDirection().multiplyScalar(radius);
        if (p.y < 0) p.y *= -1;
        positions.push(p.x, p.y, p.z);
        let v = STAR_STREAM.next();
        if (v > 0.75 && STAR_STREAM.next() > 0.2) v /= 2;
        glow.push(v * v);
      }
      const geometry = new BufferGeometry();
      geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
      geometry.setAttribute("glow", new Float32BufferAttribute(glow, 1));
      const points = new Points(geometry, material);
      points.renderOrder = -5;
      points.visible = false;
      this.meshes.push(points);
      this.container.add(points);
    }
    this.setConfig(config);
  }

  /** Recovered `setConfig`: a missing config leaves the layers as they are. */
  setConfig(config: StarsPreset | null): void {
    if (!config) return;
    for (let layer = 0; layer < this.meshes.length; layer++) {
      this.meshes[layer]!.visible = layer < config.density;
    }
    this.horizonOpacity.value = config.horizonOpacity;
    this.horizonOffset.value = config.horizonOffset;
    this.horizonScale.value = config.horizonScale;
  }

  /** Recovered `update`: the dome follows the camera's world position. */
  update(cameraWorldPosition: Vector3): void {
    this.container.position.copy(cameraWorldPosition);
  }

  dispose(): void {
    for (const points of this.meshes) points.geometry.dispose();
    this.meshes.length = 0;
    this.container.clear();
    this.material.dispose();
  }
}
