/**
 * Season palettes.
 *
 * Evidence: `bH.styleMeta.season` defines spring/summer/autumn/winter. The
 * recovered literal does not expose the actual colour values (they live in
 * materials/textures), so these palettes are reconstruction choices that keep
 * the four seasons visually distinct.
 */
export type SeasonId = "spring" | "summer" | "autumn" | "winter";

export interface SeasonPalette {
  grass: number;
  dryGrass: number;
  rock: number;
  gravel: number;
  snow: number;
  sand: number;
  snowStart: number;
  conifer: number;
  broadleaf: number;
  water: number;
  /**
   * Recovered terrain grass colours (`i.ground.grassColA/B`, `peakColA/B`):
   * base grass, dry grass, pale hilltop tips and warm tips. The ground shader
   * mixes these by the recovered noise/variation terms.
   */
  groundGrassA: number;
  groundGrassB: number;
  groundPeakA: number;
  groundPeakB: number;
  /** Recovered season `effects.shadowFactor` (grass and ground shading). */
  shadowFactor: number;
  /** Recovered season `effects.treeDiscolouration`. */
  treeDiscolouration: number;
  /** Recovered season `effects.hasSnow`. */
  hasSnow: boolean;
  /**
   * Recovered season `effects.frozenWater` (winter only,
   * `DevMidlineGenerator.7013ef99.js:15576`): the water stops animating
   * (`ANIMATE_WATER = !(effects.frozenWater)`, line 21904).
   */
  frozenWater: boolean;
  /** Recovered `foliage.imposterAlphaTest` (0.6; 0.5 in winter). */
  imposterAlphaTest: number;
  /** Recovered `foliage.grassAlphaTest` (0.5; 0.2 in winter). */
  grassAlphaTest: number;
  /** Recovered `foliage.bushAlphaTest` (0.2; 0.3 in winter). */
  bushAlphaTest: number;
  /**
   * Recovered `ground.fieldDiscolouration`: RGB tint added along mown field
   * lines (`texelColor.rgb += vField * fieldDiscolouration * fadeField`).
   */
  fieldDiscolouration: number;
  /** Recovered `colours.road`: terrain colour painted under the road at range. */
  roadColour: number;
  /** Recovered season index (`mr.indexOf(season)`; winter maps to 3). */
  seasonIndex: number;
}

export const SEASONS: Record<SeasonId, SeasonPalette> = {
  spring: {
    grass: 0x9cc46b,
    dryGrass: 0xb8c87a,
    rock: 0x6f695d,
    gravel: 0x8b8069,
    snow: 0xe8edf0,
    sand: 0xb7a97c,
    snowStart: 280,
    conifer: 0x3d7248,
    broadleaf: 0x6f9f4f,
    water: 0x3f7188,
    // Recovered spring ground palette (`i.ground`).
    groundGrassA: 0x4f9140,
    groundGrassB: 0x94ac53,
    groundPeakA: 0xb7c08c,
    groundPeakB: 0xc5875e,
    // Recovered `pg` (style.spring) common effects.
    shadowFactor: 0.8,
    treeDiscolouration: 1.5,
    hasSnow: false,
    frozenWater: false,
    imposterAlphaTest: 0.6,
    grassAlphaTest: 0.5,
    bushAlphaTest: 0.2,
    // Recovered spring `ground.fieldDiscolouration` / `colours.road`.
    fieldDiscolouration: 0x180c0c,
    roadColour: 0x636260,
    seasonIndex: 0,
  },
  summer: {
    grass: 0xa1964e,
    dryGrass: 0xb39a50,
    rock: 0x6c6559,
    gravel: 0x857a63,
    snow: 0xe6ebed,
    sand: 0xb3a478,
    snowStart: 300,
    conifer: 0x3f7448,
    broadleaf: 0x5f8c45,
    water: 0x3f6e83,
    // Recovered summer ground palette (`i.ground`).
    groundGrassA: 0x699159,
    groundGrassB: 0xafad64,
    groundPeakA: 0xd3c497,
    groundPeakB: 0xd6875c,
    // Recovered `gg` (style.summer) common effects.
    shadowFactor: 0.9,
    treeDiscolouration: 0.9,
    hasSnow: false,
    frozenWater: false,
    imposterAlphaTest: 0.6,
    grassAlphaTest: 0.5,
    bushAlphaTest: 0.2,
    // Recovered summer `ground.fieldDiscolouration` / `colours.road`.
    fieldDiscolouration: 0x2e0905,
    roadColour: 0x5f5c5a,
    seasonIndex: 1,
  },
  autumn: {
    grass: 0xbcae5f,
    dryGrass: 0xc7ae66,
    rock: 0x746751,
    gravel: 0x8b7a58,
    snow: 0xe9ecec,
    sand: 0xb49c6d,
    snowStart: 320,
    conifer: 0x47653a,
    broadleaf: 0xb06a2e,
    water: 0x466a78,
    // Recovered autumn ground palette (`i.ground`).
    groundGrassA: 0x4a7d4d,
    groundGrassB: 0xbeaf79,
    groundPeakA: 0xe3bea0,
    groundPeakB: 0xa28125,
    shadowFactor: 0.8,
    treeDiscolouration: 1.2,
    hasSnow: false,
    frozenWater: false,
    imposterAlphaTest: 0.6,
    grassAlphaTest: 0.5,
    bushAlphaTest: 0.2,
    // Recovered autumn `ground.fieldDiscolouration` / `colours.road`.
    fieldDiscolouration: 0x231d15,
    roadColour: 0x636260,
    seasonIndex: 2,
  },
  winter: {
    grass: 0xa8b09a,
    dryGrass: 0xb4b9a8,
    rock: 0x777a74,
    gravel: 0x928d7f,
    snow: 0xf2f5f7,
    sand: 0xb8b29a,
    snowStart: 120,
    conifer: 0x2f5140,
    broadleaf: 0x6b7460,
    water: 0x4a6b7a,
    // Recovered winter ground palette (`i.ground`).
    groundGrassA: 0xffffff,
    groundGrassB: 0xdbdde1,
    groundPeakA: 0xdbdde1,
    groundPeakB: 0xb9bdc6,
    shadowFactor: 0.75,
    treeDiscolouration: 0.2,
    hasSnow: true,
    frozenWater: true,
    imposterAlphaTest: 0.5,
    grassAlphaTest: 0.2,
    bushAlphaTest: 0.3,
    // Recovered winter `ground.fieldDiscolouration` / `colours.road`.
    fieldDiscolouration: 0x616161,
    roadColour: 0x959493,
    seasonIndex: 3,
  },
};

/**
 * Recovered season friction tables. `re` (`DevMidlineGenerator.7013ef99.js:14317`)
 * is shared by spring, summer and autumn; winter uses `kt` (15554). `Cp`
 * (21890-21900) copies them into the ground constants: `road` is the road
 * surface friction, `grass` the default off-road friction and `gravel` the
 * friction of the 0.4 m shoulder.
 */
export const SEASON_FRICTION: Record<SeasonId, { road: number; grass: number; gravel: number }> = {
  spring: { road: 1, grass: 0.8, gravel: 0.7 },
  summer: { road: 1, grass: 0.8, gravel: 0.7 },
  autumn: { road: 1, grass: 0.8, gravel: 0.7 },
  winter: { road: 0.85, grass: 0.5, gravel: 0.6 },
};

export function resolveSeason(value: string | null | undefined): SeasonId {
  if (value === "spring" || value === "summer" || value === "autumn" || value === "winter") return value;
  return "summer";
}
