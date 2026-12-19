import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Sphere, Vector3 } from "three";

/**
 * Tile / chunk cell grid geometry — the recovered `H0` (`n2`,
 * `SettingsManager.a31845d6.js:5061-5316`).
 *
 * One geometry is a `(res1 + 1)^2` vertex grid with two static index sets:
 * `index0` triangulates only the even (LOD 0) vertices, stitching the
 * odd boundary vertices back in with fans, and `index1` triangulates every
 * vertex. The draw range selects between them, so a tile switches LOD without
 * rebuilding buffers. Vertices, indexes and the concatenated index buffer are
 * shared by every tile of a terrain (`H0.verts` / `index0` / `index1` /
 * `index`) and reset when a new terrain is created.
 */
export class TileGeometry extends BufferGeometry {
  static verts: number[] | null = null;
  static index0: number[] | null = null;
  static index1: number[] | null = null;
  static index: number[] | null = null;

  readonly res0: number;
  readonly res1: number;
  readonly size: number;
  readonly count: number;

  constructor(res0: number, size: number) {
    super();
    this.res0 = res0;
    this.res1 = res0 * 2;
    this.size = size;
    this.count = (this.res1 + 1) * (this.res1 + 1);
    if (TileGeometry.verts == null) {
      const verts: number[] = [];
      for (let h = 0; h <= this.res1; h++) {
        for (let d = 0; d <= this.res1; d++) {
          verts.push((h / this.res1) * size, 0, (d / this.res1) * size);
        }
      }
      const indexes = TileGeometry.getIndexesForRes(this.res1);
      TileGeometry.verts = verts;
      TileGeometry.index0 = indexes.index0;
      TileGeometry.index1 = indexes.index1;
      TileGeometry.index = [...indexes.index0, ...indexes.index1];
    }
    this.setIndex(TileGeometry.index!);
    this.setDrawRange(0, TileGeometry.index0!.length);
    const position = new BufferAttribute(new Float32Array(TileGeometry.verts), 3);
    position.setUsage(DynamicDrawUsage);
    this.setAttribute("position", position);
    const normal = new BufferAttribute(new Float32Array(TileGeometry.verts.length), 3);
    normal.setUsage(DynamicDrawUsage);
    this.setAttribute("normal", normal);
    // The original reads `new F(new Int8Array(verts.length / 3), 1)`, but `F`
    // is three's `Float32BufferAttribute`, which copies its argument into a
    // `Float32Array`. The stored overlap is therefore the exact midline index
    // as a float; an integer attribute would wrap it every 256 nodes and
    // switch the ground sink off at far start positions.
    const overlap = new BufferAttribute(new Float32Array(TileGeometry.verts.length / 3), 1);
    overlap.setUsage(DynamicDrawUsage);
    this.setAttribute("overlap", overlap);
    const curvature = new BufferAttribute(new Float32Array(TileGeometry.verts.length / 3), 1);
    curvature.setUsage(DynamicDrawUsage);
    this.setAttribute("curvature", curvature);
  }

  static reset(): void {
    TileGeometry.verts = null;
    TileGeometry.index0 = null;
    TileGeometry.index1 = null;
    TileGeometry.index = null;
  }

  /**
   * The original reads `this.res`, which the geometry never defines, so the
   * second candidate diagonal is always NaN and the sphere is the one spanned
   * by the first and last vertices.
   */
  private get res(): number {
    return undefined as unknown as number;
  }

  override computeBoundingSphere(): void {
    if (this.boundingSphere == null) this.boundingSphere = new Sphere(new Vector3(), 0);
    const t = this.attributes.position!.array as Float32Array;
    const e = t.length;
    let n = t[e - 3]! - t[0]!;
    let r = t[e - 2]! - t[1]!;
    let h = t[e - 1]! - t[2]!;
    const d = n * n + r * r + h * h;
    const m = this.res * (this.res + 1);
    const v = this.res;
    const N = m * 3;
    const D = v * 3;
    n = t[D]! - t[N]!;
    r = t[D + 1]! - t[N + 1]!;
    h = t[D + 2]! - t[N + 2]!;
    const U = n * n + r * r + h * h;
    if (U > d) {
      this.boundingSphere.radius = Math.sqrt(U) / 2;
      this.boundingSphere.center.set(
        (t[N]! + t[D]!) / 2,
        (t[N + 1]! + t[D + 1]!) / 2,
        (t[N + 2]! + t[D + 2]!) / 2,
      );
    } else {
      this.boundingSphere.radius = Math.sqrt(d) / 2;
      this.boundingSphere.center.set(
        (t[0]! + t[e - 3]!) / 2,
        (t[1]! + t[e - 2]!) / 2,
        (t[2]! + t[e - 1]!) / 2,
      );
    }
    if (Number.isNaN(this.boundingSphere.radius)) {
      console.error(
        'THREE.BufferGeometry.computeBoundingSphere(): Computed radius is NaN. The "position" attribute is likely to have NaN values.',
        this,
      );
    }
  }

  /** Accumulates face normals onto the vertex normals, then renormalises. */
  computeTriangleNormals(): void {
    const index = this.index!;
    const position = this.attributes.position!;
    const normal = this.attributes.normal!;
    const r = new Vector3();
    const h = new Vector3();
    const d = new Vector3();
    const m = new Vector3();
    const v = new Vector3();
    const N = new Vector3();
    const D = new Vector3();
    const U = new Vector3();
    let e0: number;
    let d0: number;
    let n0: number;
    for (let c0 = 0, h1 = index.count; c0 < h1; c0 += 3) {
      e0 = index.getX(c0 + 0);
      d0 = index.getX(c0 + 1);
      n0 = index.getX(c0 + 2);
      r.fromBufferAttribute(position, e0);
      h.fromBufferAttribute(position, d0);
      d.fromBufferAttribute(position, n0);
      D.subVectors(d, h);
      U.subVectors(r, h);
      D.cross(U);
      m.fromBufferAttribute(normal, e0);
      v.fromBufferAttribute(normal, d0);
      N.fromBufferAttribute(normal, n0);
      m.add(D);
      v.add(D);
      N.add(D);
      normal.setXYZ(e0, m.x, m.y, m.z);
      normal.setXYZ(d0, v.x, v.y, v.z);
      normal.setXYZ(n0, N.x, N.y, N.z);
    }
    this.normalizeNormals();
    this.attributes.normal!.needsUpdate = true;
  }

  /**
   * Recovered `getIndexesForRes(res)`: `{ index0, index1 }` for a
   * `(res + 1)^2` vertex grid. `index1` is the full-resolution triangulation;
   * `index0` uses only even vertices, with the boundary/corner quads fanned
   * back to the odd vertices on the outer edge.
   */
  static getIndexesForRes(t: number): { index0: number[]; index1: number[] } {
    let e: boolean;
    let n: boolean;
    const r = t + 1;
    const h = t;
    const d = t / 2;
    const m: number[] = [];
    const v: number[] = [];
    let N: number;
    let D: number;
    let U: number;
    let e0: number;
    let d0: number;
    let n0: number;
    for (let c0 = 0; c0 <= t; c0++) {
      for (let h1 = 0; h1 <= t; h1++) {
        N = c0 * r + h1;
        D = N + 1;
        U = (c0 + 1) * r + h1;
        e0 = U + 1;
        if (c0 < d && h1 < d) {
          e = c0 == 0 || c0 == d - 1;
          n = h1 == 0 || h1 == d - 1;
          if (e || n) {
            if (n) {
              if (!e) {
                if (h1 == 0) {
                  m.push(N * 2, D * 2, N * 2 + r, D * 2, e0 * 2, N * 2 + r, e0 * 2, U * 2, N * 2 + r);
                } else {
                  m.push(D * 2, D * 2 + r, N * 2, N * 2, D * 2 + r, U * 2, U * 2, D * 2 + r, e0 * 2);
                }
              }
            } else if (c0 == 0) {
              m.push(N * 2, N * 2 + 1, U * 2, U * 2, N * 2 + 1, e0 * 2, e0 * 2, N * 2 + 1, D * 2);
            } else {
              m.push(N * 2, U * 2 + 1, U * 2, D * 2, U * 2 + 1, N * 2, e0 * 2, U * 2 + 1, D * 2);
            }
          } else {
            m.push(N * 2, D * 2, U * 2, D * 2, e0 * 2, U * 2);
          }
        }
        if (c0 < h && h1 < h) v.push(N, D, U, D, e0, U);
      }
    }
    m.push(0, 1, r, 1, 2, 2 * r + 2, r, 1, 2 * r + 2, r, 2 * r + 2, 2 * r);
    N = h - 2;
    D = N + 1;
    U = D + 1;
    e0 = r + h;
    d0 = 2 * r + (h - 2);
    n0 = d0 + 2;
    m.push(N, D, d0, D, U, e0, d0, e0, n0, d0, D, e0);
    N = r * (h - 2);
    D = N + 2;
    U = r * (h - 1);
    e0 = r * h;
    d0 = e0 + 1;
    n0 = d0 + 1;
    m.push(N, D, U, U, d0, e0, d0, D, n0, U, D, d0);
    N = (r + 1) * (h - 2);
    D = N + 2;
    // Original: `U = D + r` (the vertex one row in from the last column).
    U = D + r;
    e0 = N + 2 * r;
    d0 = e0 + 1;
    n0 = d0 + 1;
    m.push(N, D, U, N, d0, e0, d0, U, n0, N, U, d0);
    return { index0: m, index1: v };
  }
}
