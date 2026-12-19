import {
  BufferGeometry,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  Points,
  PointsMaterial,
  Vector3,
} from "three";
import type { RoadNode } from "./RoadNode";

/**
 * Recovered `W8`: the cats-eyes controller.
 *
 * Evidence: `SettingsManager.a31845d6.js:10294-10639` (shader chunks, module
 * constants, the shared points material and the whole controller class) and
 * `:15682-15691` / `:15843-15851` / `:15906` / `:15992` / `:16028` (wiring).
 *
 * The controller streams pairs of reflector points along the road centreline:
 * one pair every `eyeSpacing` metres (the world passes `aL * 2`, twice the road
 * half-width), 4 cm either side of the centreline and 4 cm above the node
 * height. Points are written into a ring of two `Points` instances; an instance
 * is filled from the road head forward, becomes visible when it is full and is
 * hidden again once the vehicle has passed `retireIndex`.
 *
 * The points carry no texture and no size attenuation override: three.js draws
 * each one as a 6 cm square whose alpha is the headlight response computed in
 * the vertex shader (distance, facing and cone factors), so they only show
 * while the headlights are on.
 */

/** Recovered `qn`: extra nodes generated beyond the instance range. */
const LOOKAHEAD_NODES = 16;
/** Recovered `X8`: nodes covered by one instance. */
const NODE_RANGE = 40;
/** Recovered `I7`: the generation target is `vehicleIndex + I7`. */
const TARGET_INDEX = NODE_RANGE + LOOKAHEAD_NODES;
/** Recovered `Ze`: lateral offset of each reflector from the centreline. */
const EYE_LATERAL = 0.04;
/** Recovered `Jn`: nodes after its last generated node at which an instance retires. */
const RETIRE_NODES = 3;
/** Recovered `M7`: reflector height above the node height. */
const EYE_HEIGHT = 0.04;
/** Midline node spacing in metres. */
const NODE_SPACING = 10;

/** Recovered `Yn`: vertex declarations. */
const VERTEX_PARS = `
    uniform vec3 headlightPos;
    uniform vec3 headlightDir;

    varying float vBrightness;
`;
/** Recovered `$n`: headlight response, appended after `project_vertex`. */
const VERTEX_MAIN = `

    vec4 wPos = modelMatrix * vec4(position, 1.0);

    vec3 carDir = headlightPos - wPos.xyz;

    // Distance to catseyes,
    float carDist = length(carDir);

    if(carDist < 150.0) {
        // View distance of 150m
        float distBrightnessFactor = 1.0 - (carDist - 75.0) / 75.0;

        // Check if car is aiming at the light close enough
        float angleBrightnessFactor = max(0.0, dot(normal, headlightDir));

        // Check
        float coneBrightnessFactor = dot(headlightDir, normalize(carDir));
        coneBrightnessFactor = (coneBrightnessFactor - 0.8) / 0.2;

        // NOTE: Could set the road colour here to save on transparency rendering
        vBrightness = distBrightnessFactor * angleBrightnessFactor * coneBrightnessFactor;
    } else {
        vBrightness = 0.0;
    }

`;
/** Recovered `Qn`: fragment declarations. */
const FRAGMENT_PARS = `

    varying float vBrightness;

`;
/** Recovered `Kn`: the alpha is the headlight response, appended after `alphatest_fragment`. */
const FRAGMENT_MAIN = `

    diffuseColor.a = vBrightness;

`;

/**
 * Recovered `m2`: one points material shared by every instance. `opacity: 0`
 * is replaced in the fragment shader by the headlight response.
 */
const material = new PointsMaterial({
  color: 0xffffff,
  fog: false,
  size: 0.06,
  transparent: true,
  opacity: 0,
});
material.userData.headlightPos = { value: new Vector3() };
material.userData.headlightDir = { value: new Vector3() };
material.onBeforeCompile = (shader) => {
  shader.uniforms.headlightPos = material.userData.headlightPos;
  shader.uniforms.headlightDir = material.userData.headlightDir;
  shader.vertexShader = shader.vertexShader
    .replace("#include <clipping_planes_pars_vertex>", `#include <clipping_planes_pars_vertex>\n${VERTEX_PARS}`)
    .replace("#include <project_vertex>", `#include <project_vertex>\n${VERTEX_MAIN}`);
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <clipping_planes_pars_fragment>", `#include <clipping_planes_pars_fragment>\n${FRAGMENT_PARS}`)
    .replace("#include <alphatest_fragment>", `#include <alphatest_fragment>\n${FRAGMENT_MAIN}`);
};

/** The road fields the controller reads (recovered `M_1`). */
export interface CatsEyesRoad {
  /** Recovered `M_1.head`: the oldest midline node still kept. */
  readonly head: RoadNode;
  /** Recovered `M_1.vehicleIndex`. */
  readonly vehicleIndex: number;
}

/** The vehicle fields the controller reads (recovered `V_2`). */
export interface CatsEyesVehicle {
  /** Recovered `V_2.headlights`. */
  readonly headlights: boolean;
  /** Recovered `V_2.forwardDir`: the unit forward axis of the body. */
  readonly forwardDir: Vector3;
  /** Recovered `V_2.forwardPosition`: the front axle position. */
  readonly forwardPosition: Vector3;
}

export class CatsEyesController {
  readonly container = new Group();

  private readonly instances: Points[] = [];
  private eyeOffset = 0;
  private eyeSpacing = 0;
  private genNode: RoadNode | null = null;
  private seenIndex = 0;
  private pointsCount = 0;
  private enabled = false;

  /** The instance being filled (`instances[0]`). */
  private curInstance!: Points;
  private curPosArr!: Float32Array;
  private curNormArr!: Float32Array;
  private curInstanceOffset: Vector3 = new Vector3();
  private curIndex = 0;
  private maxIndex = 0;

  constructor(
    private readonly road: CatsEyesRoad,
    private readonly vehicle: CatsEyesVehicle,
  ) {
    this.container.frustumCulled = false;
    this.container.matrixAutoUpdate = false;
  }

  private initInstances(): void {
    for (let i = 0; i < 2; i++) this.instances.push(this.getInstance());
  }

  private getInstance(): Points {
    const geometry = new BufferGeometry();
    const position = new Float32BufferAttribute(new Float32Array(this.pointsCount * 3), 3);
    position.setUsage(DynamicDrawUsage);
    geometry.setAttribute("position", position);
    const normal = new Float32BufferAttribute(new Float32Array(this.pointsCount * 3), 3);
    normal.setUsage(DynamicDrawUsage);
    geometry.setAttribute("normal", normal);
    const points = new Points(geometry, material);
    points.visible = true;
    points.frustumCulled = false;
    points.matrixAutoUpdate = false;
    points.renderOrder = -10;
    this.container.add(points);
    return points;
  }

  /** Recovered `initialise(eyeSpacing)`; returns `true` like the original's job. */
  initialise(eyeSpacing: number): boolean {
    this.eyeSpacing = eyeSpacing;
    this.eyeOffset = 0;
    this.pointsCount = Math.ceil((NODE_RANGE * NODE_SPACING) / this.eyeSpacing) * 2;
    this.genNode = this.road.head;
    this.seenIndex = this.road.head.i;
    this.initInstances();
    this.prepNextInstance();
    while (this.seenIndex < this.road.vehicleIndex + TARGET_INDEX) this.update();
    return true;
  }

  /** Recovered `update()`: generate one more node's worth of eyes when behind the target. */
  update(): void {
    const genNode = this.genNode;
    if (genNode && genNode.next && genNode.next.nextFine && this.seenIndex < this.road.vehicleIndex + TARGET_INDEX) {
      this.drawNextNode();
      this.genNode = genNode.next;
      this.seenIndex = genNode.next.i;
      if (this.curInstance.userData.retireIndex <= this.road.vehicleIndex) this.curInstance.visible = false;
    }
  }

  /** Recovered `updateAlways()`: feed the headlight position and direction to the shader. */
  updateAlways(): void {
    material.userData.headlightDir.value.copy(this.vehicle.forwardDir).negate();
    material.userData.headlightPos.value.copy(this.vehicle.forwardPosition);
    // The original also sets `m2.uniformsNeedUpdate = true`, which three.js only
    // honours for `ShaderMaterial`; the uniforms are re-uploaded on the first
    // draw of every frame anyway.
  }

  /**
   * Recovered `drawNextNode()`: place every eye whose distance along the span
   * lies in `[0, 10)`, then carry the remainder into the next node.
   */
  private drawNextNode(): void {
    if (this.eyeOffset >= 0 && this.eyeOffset < NODE_SPACING) {
      const genNode = this.genNode!;
      const placementDist = this.eyeOffset;
      const fineIndex = Math.max(0, Math.floor((placementDist / NODE_SPACING) * genNode.fs));
      const fineDist = NODE_SPACING / genNode.fs;
      // `update()` only advances while the next node has a fine span, so the
      // walk below never leaves the chain.
      let na: RoadNode = genNode;
      for (let fi = 0; fi < fineIndex; fi++) na = na.nextFine!;
      const nb = na.nextFine!;
      const pLerp = (placementDist - fineIndex * fineDist) / fineDist;
      const pa = na.p;
      const pb = nb.p;
      const px = pa.x * (1 - pLerp) + pb.x * pLerp;
      const py = pa.y * (1 - pLerp) + pb.y * pLerp;
      const pz = pa.z * (1 - pLerp) + pb.z * pLerp;
      const n = na.n;
      const offset = this.curInstanceOffset;
      // Left reflector.
      this.curNormArr[this.curIndex] = -n.z;
      this.curPosArr[this.curIndex++] = px + n.x * EYE_LATERAL - offset.x;
      this.curNormArr[this.curIndex] = 0;
      this.curPosArr[this.curIndex++] = py + EYE_HEIGHT - offset.y;
      this.curNormArr[this.curIndex] = n.x;
      this.curPosArr[this.curIndex++] = pz + n.z * EYE_LATERAL - offset.z;
      // Right reflector.
      this.curNormArr[this.curIndex] = -n.z;
      this.curPosArr[this.curIndex++] = px - n.x * EYE_LATERAL - offset.x;
      this.curNormArr[this.curIndex] = 0;
      this.curPosArr[this.curIndex++] = py + EYE_HEIGHT - offset.y;
      this.curNormArr[this.curIndex] = n.x;
      this.curPosArr[this.curIndex++] = pz - n.z * EYE_LATERAL - offset.z;
      if (this.curIndex > this.maxIndex - 6) this.cycleInstances();
      this.eyeOffset = placementDist;
    }
    this.eyeOffset = this.eyeOffset + this.eyeSpacing;
    if (this.eyeOffset < NODE_SPACING) this.drawNextNode();
    else this.eyeOffset -= NODE_SPACING;
  }

  /** Recovered `cycleInstances()`: publish the full instance and start on the other one. */
  private cycleInstances(): void {
    const cur = this.curInstance;
    cur.geometry.attributes.position!.needsUpdate = true;
    cur.geometry.attributes.normal!.needsUpdate = true;
    cur.updateMatrix();
    cur.visible = true;
    cur.userData.retireIndex = this.genNode!.i + RETIRE_NODES;
    this.instances.push(this.instances.shift()!);
    this.prepNextInstance();
  }

  /** Recovered `prepNextInstance()`: point the writer at `instances[0]`. */
  private prepNextInstance(): void {
    const cur = this.instances[0]!;
    this.curInstance = cur;
    this.curPosArr = cur.geometry.attributes.position!.array as Float32Array;
    this.curNormArr = cur.geometry.attributes.normal!.array as Float32Array;
    // The instance origin is the node being generated, so positions stay small.
    this.curInstanceOffset = this.genNode ? this.genNode.p : new Vector3();
    cur.position.copy(this.curInstanceOffset);
    this.curIndex = 0;
    this.maxIndex = this.pointsCount * 3;
  }

  /** Recovered `setEnabled(SHOW_CATS_EYES)`. */
  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.updateVisibility();
  }

  /** Recovered `updateVisibility()`; the original runs it on the `Headlights` event. */
  updateVisibility(): void {
    this.container.visible = this.vehicle.headlights && this.enabled;
  }

  /** Recovered `reset()`. */
  reset(): void {
    for (const instance of this.instances) {
      instance.geometry.dispose();
      // The original disposes the material of every instance although they all
      // share the module-level `m2`; three.js only frees the compiled program,
      // which is rebuilt on the next use.
      const instanceMaterial = instance.material;
      if (!Array.isArray(instanceMaterial)) instanceMaterial.dispose();
      this.container.remove(instance);
    }
    this.instances.length = 0;
  }

  /** Recovered `destroy()` (the headlight listener has no reconstruction analogue). */
  destroy(): void {
    this.reset();
  }
}
