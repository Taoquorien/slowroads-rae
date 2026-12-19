/**
 * Heightmap spiral layers.
 *
 * A heightmap tile's noise is seeded `seed#layer#tileX#tileZ`, where `layer`
 * is `curLayer[tileX < 0 ? 0 : 1]`. The midline generator keeps two layer
 * states: the tail's (applied to its own private heightmap, so the terrain it
 * steers through keeps changing as the route spirals) and the head's (applied
 * to the scene heightmap, so the terrain around the vehicle matches the road
 * that was generated there).
 */

/** `[layer for tileX < 0, layer for tileX >= 0]`. */
export type HeightmapLayers = [number, number];

export type HeightmapLayerListener = (layers: HeightmapLayers) => void;

/**
 * Shared head-side layer state (recovered `Fn = new Rt([0, 0])` in
 * `DriftmasMidlineGenerator`).
 *
 * The scene creates one instance, sets it to `[0, 0]` on world initialisation,
 * and hands it to the midline generator. The scene heightmap and the tree
 * density map subscribe; each generator head-layer switch (`tt.set(...)`)
 * notifies them. Evidence: `SettingsManager` `tt.set([0, 0])`,
 * `tt.addListener(this.onHeightmapLayersChangedBound)` →
 * `this.heightmap.setLayers(layers)`, and the tree map's
 * `this.map.setLayers(tt.value)` plus its own listener.
 */
export class HeightmapLayerState {
  private layers: HeightmapLayers;
  private readonly listeners = new Set<HeightmapLayerListener>();

  constructor(layers: HeightmapLayers = [0, 0]) {
    this.layers = [layers[0], layers[1]];
  }

  get value(): HeightmapLayers {
    return this.layers;
  }

  set(layers: HeightmapLayers): void {
    this.layers = [layers[0], layers[1]];
    for (const listener of [...this.listeners]) listener(this.layers);
  }

  addListener(listener: HeightmapLayerListener): void {
    this.listeners.add(listener);
  }

  removeListener(listener: HeightmapLayerListener): void {
    this.listeners.delete(listener);
  }
}
