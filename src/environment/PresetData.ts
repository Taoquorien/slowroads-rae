/**
 * Time-of-day and weather preset data for the four seasons.
 *
 * Evidence: the season style tables of
 * `DevMidlineGenerator.7013ef99.js` — `style: { spring: pg, summer: gg,
 * autumn: _g, winter: tu }` (line 15965). Each table's `morning` / `day` /
 * `evening` / `night` entry holds a `clear` and an `overcast` block with
 * `lights`, `fog`, `water`, `clouds` and, where they apply, `stars`
 * (night, clear) and `snow` (winter). This file is the numeric data of those
 * blocks with the original's nested keys flattened:
 *
 *  - `lights.sun.col` / `.intensity` -> `sunColor` / `sunIntensity`,
 *    `lights.ambient.*` -> `ambientColor` / `ambientIntensity`,
 *    `lights.headlights.*` -> `headlightsOn` / `headlightIntensity`;
 *  - `fog.colA/B/C` -> `fogColA/B/C`, `fog.near` / `.far` ->
 *    `fogNearFactor` / `fogFarFactor` (fractions of the view distance);
 *  - `water.base/body/highlight/underwater` -> `waterBase` and so on.
 *
 * The per-season `common` blocks (foliage alpha tests, ground colours,
 * effects) live in `Seasons.ts`; `friction` is `SEASON_FRICTION` there.
 *
 * Source lines: spring `pg` 14713-15078, summer `gg` 14318-14658,
 * autumn `_g` 15133-15517, winter `tu` 15559-15893.
 */
import type { SeasonId } from "./Seasons";

export type TimeId = "morning" | "day" | "evening" | "night";
export type WeatherId = "clear" | "overcast";

export interface CloudPreset {
  hasClouds: boolean;
  highlight: number;
  lowlight: number;
  shelfHeight0: number;
  shelfHeight1: number;
  skyScale0: number;
  skyScale1: number;
  mode: number;
}

/** Recovered `stars` block: how many star layers show and how they fade at the horizon. */
export interface StarsPreset {
  density: number;
  horizonOffset: number;
  horizonScale: number;
  horizonOpacity: number;
}

/** Recovered `snow` block: `density` 0 hides the fall, `<= 0.5` uses the sparse point set. */
export interface SnowPreset {
  density: number;
  col: number;
  speed: number;
}

export interface TimeWeatherPreset {
  sunColor: number;
  sunIntensity: number;
  ambientColor: number;
  ambientIntensity: number;
  fresnelFactor: number;
  radiance: number;
  fogColA: number;
  fogColB: number;
  fogColC: number;
  fogNearFactor: number;
  fogFarFactor: number;
  hazeHeight: number;
  hazeIntensity: number;
  waterBase: number;
  waterBody: number;
  waterHighlight: number;
  waterUnderwater: number;
  clouds: CloudPreset;
  headlightsOn: boolean;
  headlightIntensity: number;
  /** Present only on clear nights. */
  stars: StarsPreset | null;
  /** Present only in winter. */
  snow: SnowPreset | null;
}

export type SeasonPresetTable = Record<SeasonId, Record<TimeId, Record<WeatherId, TimeWeatherPreset>>>;

export const SEASON_PRESETS: SeasonPresetTable = {
  spring: {
    morning: {
      clear: {
        sunColor: 16764126, sunIntensity: 1, ambientColor: 5779826, ambientIntensity: 0.8,
        fresnelFactor: 2, radiance: 2.1,
        fogColA: 14980781, fogColB: 9746416, fogColC: 7039851, fogNearFactor: -0.2, fogFarFactor: 1,
        hazeHeight: 80, hazeIntensity: 0.25,
        waterBase: 4074802, waterBody: 9461869, waterHighlight: 12219272, waterUnderwater: 5730446,
        clouds: { hasClouds: true, highlight: 13539268, lowlight: 10724259, shelfHeight0: 1700, shelfHeight1: 2100, skyScale0: 6, skyScale1: 24.5, mode: 0 },
        headlightsOn: false, headlightIntensity: 10,
        stars: null, snow: null,
      },
      overcast: {
        sunColor: 16449520, sunIntensity: 0.3, ambientColor: 5714056, ambientIntensity: 0.6,
        fresnelFactor: 1.32, radiance: 2.1,
        fogColA: 9143431, fogColB: 6248797, fogColC: 6249811, fogNearFactor: -0.2, fogFarFactor: 1,
        hazeHeight: -160, hazeIntensity: 0.11,
        waterBase: 3026222, waterBody: 6249053, waterHighlight: 7895160, waterUnderwater: 2959914,
        clouds: { hasClouds: true, highlight: 7039851, lowlight: 7039851, shelfHeight0: 1700, shelfHeight1: 2100, skyScale0: 6, skyScale1: 24.5, mode: 0 },
        headlightsOn: false, headlightIntensity: 40,
        stars: null, snow: null,
      },
    },
    day: {
      clear: {
        sunColor: 16710892, sunIntensity: 4, ambientColor: 7241810, ambientIntensity: 1.4,
        fresnelFactor: 1.8, radiance: 2,
        fogColA: 12835822, fogColB: 6202340, fogColC: 11588850, fogNearFactor: 0.9, fogFarFactor: 1,
        hazeHeight: 0, hazeIntensity: 0,
        waterBase: 2369837, waterBody: 6322826, waterHighlight: 9351122, waterUnderwater: 5730446,
        clouds: { hasClouds: true, highlight: 16777215, lowlight: 14411775, shelfHeight0: 1900, shelfHeight1: 2200, skyScale0: 7, skyScale1: 31.5, mode: 0 },
        headlightsOn: false, headlightIntensity: 10,
        stars: null, snow: null,
      },
      overcast: {
        sunColor: 14668735, sunIntensity: 1.8, ambientColor: 0, ambientIntensity: 1.6,
        fresnelFactor: 1, radiance: 1,
        fogColA: 16119285, fogColB: 11382189, fogColC: 11382189, fogNearFactor: 0, fogFarFactor: 1,
        hazeHeight: -140, hazeIntensity: 0.11,
        waterBase: 3946809, waterBody: 7698554, waterHighlight: 14146526, waterUnderwater: 3751751,
        clouds: { hasClouds: true, highlight: 15132390, lowlight: 14408667, shelfHeight0: 1900, shelfHeight1: 2200, skyScale0: 6, skyScale1: 22.5, mode: 0 },
        headlightsOn: false, headlightIntensity: 10,
        stars: null, snow: null,
      },
    },
    evening: {
      clear: {
        sunColor: 7702435, sunIntensity: 0.7, ambientColor: 4531986, ambientIntensity: 1.2,
        fresnelFactor: 0.75, radiance: 1,
        fogColA: 14980455, fogColB: 5331036, fogColC: 7634566, fogNearFactor: 0.6, fogFarFactor: 1,
        hazeHeight: 100, hazeIntensity: 0.3,
        waterBase: 3814705, waterBody: 9991517, waterHighlight: 13146244, waterUnderwater: 6834743,
        clouds: { hasClouds: true, highlight: 14589555, lowlight: 16677633, shelfHeight0: 3000, shelfHeight1: 4500, skyScale0: 11, skyScale1: 24.5, mode: 0 },
        headlightsOn: true, headlightIntensity: 100,
        stars: null, snow: null,
      },
      overcast: {
        sunColor: 16769750, sunIntensity: 0.25, ambientColor: 409414, ambientIntensity: 0.6,
        fresnelFactor: 0.6, radiance: 1,
        fogColA: 8878451, fogColB: 8878451, fogColC: 4733491, fogNearFactor: 0, fogFarFactor: 1,
        hazeHeight: -140, hazeIntensity: 0.4,
        waterBase: 2763048, waterBody: 5788240, waterHighlight: 7826278, waterUnderwater: 2368291,
        clouds: { hasClouds: true, highlight: 6710886, lowlight: 4342338, shelfHeight0: 3000, shelfHeight1: 4500, skyScale0: 11, skyScale1: 24.5, mode: 0 },
        headlightsOn: true, headlightIntensity: 50,
        stars: null, snow: null,
      },
    },
    night: {
      clear: {
        sunColor: 4088436, sunIntensity: 1, ambientColor: 5251591, ambientIntensity: 1.5,
        fresnelFactor: 0.5, radiance: 1,
        fogColA: 8604453, fogColB: 531510, fogColC: 5783085, fogNearFactor: 0.8, fogFarFactor: 1,
        hazeHeight: 0, hazeIntensity: 0,
        waterBase: 1052689, waterBody: 2106413, waterHighlight: 4338734, waterUnderwater: 394758,
        clouds: { hasClouds: false, highlight: 0, lowlight: 6381921, shelfHeight0: 900, shelfHeight1: 1100, skyScale0: 6, skyScale1: 15.5, mode: 0 },
        headlightsOn: true, headlightIntensity: 100,
        stars: { density: 1, horizonOffset: 1, horizonScale: 8, horizonOpacity: 0 }, snow: null,
      },
      overcast: {
        sunColor: 9737364, sunIntensity: 0.2, ambientColor: 9737364, ambientIntensity: 0.3,
        fresnelFactor: 0.25, radiance: 1,
        fogColA: 2368548, fogColB: 1184274, fogColC: 0, fogNearFactor: -0.2, fogFarFactor: 1,
        hazeHeight: 0, hazeIntensity: 0,
        waterBase: 855309, waterBody: 2500134, waterHighlight: 3026478, waterUnderwater: 394758,
        clouds: { hasClouds: true, highlight: 8882055, lowlight: 9737364, shelfHeight0: 1200, shelfHeight1: 1500, skyScale0: 37.5, skyScale1: 20.5, mode: 0 },
        headlightsOn: true, headlightIntensity: 100,
        stars: null, snow: null,
      },
    },
  },
  summer: {
    morning: {
      clear: {
        sunColor: 13554905, sunIntensity: 0.7, ambientColor: 5328425, ambientIntensity: 1.3,
        fresnelFactor: 1.8, radiance: 4,
        fogColA: 16770462, fogColB: 5940671, fogColC: 16767672, fogNearFactor: 0.2, fogFarFactor: 1,
        hazeHeight: 64, hazeIntensity: 0.15,
        waterBase: 3555135, waterBody: 4344914, waterHighlight: 12826258, waterUnderwater: 8675400,
        clouds: { hasClouds: true, highlight: 15971155, lowlight: 7294626, shelfHeight0: 1600, shelfHeight1: 2000, skyScale0: 4, skyScale1: 8, mode: 4 },
        headlightsOn: false, headlightIntensity: 100,
        stars: null, snow: null,
      },
      overcast: {
        sunColor: 13613497, sunIntensity: 0.5, ambientColor: 9079434, ambientIntensity: 0.9,
        fresnelFactor: 0.63, radiance: 1.6,
        fogColA: 11244423, fogColB: 7431003, fogColC: 5392706, fogNearFactor: -0.2, fogFarFactor: 1,
        hazeHeight: -140, hazeIntensity: 0.41,
        waterBase: 855309, waterBody: 7168858, waterHighlight: 9996673, waterUnderwater: 4600875,
        clouds: { hasClouds: true, highlight: 9607067, lowlight: 5002847, shelfHeight0: 500, shelfHeight1: 800, skyScale0: 14.5, skyScale1: 35.5, mode: 0 },
        headlightsOn: false, headlightIntensity: 40,
        stars: null, snow: null,
      },
    },
    day: {
      clear: {
        sunColor: 16776677, sunIntensity: 3.4, ambientColor: 6256262, ambientIntensity: 1.7,
        fresnelFactor: 1.5, radiance: 3,
        fogColA: 11393279, fogColB: 1735167, fogColC: 8829182, fogNearFactor: 0.9, fogFarFactor: 1,
        hazeHeight: 0, hazeIntensity: 0,
        waterBase: 2635587, waterBody: 5993365, waterHighlight: 10142974, waterUnderwater: 5730446,
        clouds: { hasClouds: true, highlight: 16777215, lowlight: 14404812, shelfHeight0: 1600, shelfHeight1: 2000, skyScale0: 5, skyScale1: 24.5, mode: 0 },
        headlightsOn: false, headlightIntensity: 10,
        stars: null, snow: null,
      },
      overcast: {
        sunColor: 15463423, sunIntensity: 1.3, ambientColor: 8224125, ambientIntensity: 1.3,
        fresnelFactor: 0.65, radiance: 2,
        fogColA: 13228270, fogColB: 13358321, fogColC: 8625098, fogNearFactor: 0.85, fogFarFactor: 1,
        hazeHeight: 0, hazeIntensity: 0,
        waterBase: 1315606, waterBody: 6644840, waterHighlight: 13486808, waterUnderwater: 4212042,
        clouds: { hasClouds: true, highlight: 9213857, lowlight: 7568770, shelfHeight0: 1600, shelfHeight1: 2000, skyScale0: 3, skyScale1: 18.5, mode: 0 },
        headlightsOn: false, headlightIntensity: 40,
        stars: null, snow: null,
      },
    },
    evening: {
      clear: {
        sunColor: 16705495, sunIntensity: 0.6, ambientColor: 4926225, ambientIntensity: 1.2,
        fresnelFactor: 1.26, radiance: 4,
        fogColA: 16751964, fogColB: 6071233, fogColC: 16749645, fogNearFactor: 0.2, fogFarFactor: 1,
        hazeHeight: 0, hazeIntensity: 0,
        waterBase: 2768198, waterBody: 6710886, waterHighlight: 13933940, waterUnderwater: 8605729,
        clouds: { hasClouds: true, highlight: 15581074, lowlight: 13873047, shelfHeight0: 1000, shelfHeight1: 1200, skyScale0: 30.5, skyScale1: 12, mode: 2 },
        headlightsOn: false, headlightIntensity: 40,
        stars: null, snow: null,
      },
      overcast: {
        sunColor: 15983832, sunIntensity: 0.4, ambientColor: 9667942, ambientIntensity: 0.8,
        fresnelFactor: 0.5, radiance: 3,
        fogColA: 11050905, fogColB: 8420207, fogColC: 6052956, fogNearFactor: -0.1, fogFarFactor: 1,
        hazeHeight: -120, hazeIntensity: 0.15,
        waterBase: 1776152, waterBody: 5591630, waterHighlight: 9867405, waterUnderwater: 3881011,
        clouds: { hasClouds: true, highlight: 7895160, lowlight: 855309, shelfHeight0: 500, shelfHeight1: 600, skyScale0: 7, skyScale1: 19.5, mode: 0 },
        headlightsOn: false, headlightIntensity: 20,
        stars: null, snow: null,
      },
    },
    night: {
      clear: {
        sunColor: 16187134, sunIntensity: 0.2, ambientColor: 2566725, ambientIntensity: 0.12,
        fresnelFactor: 0.25, radiance: 1,
        fogColA: 2105393, fogColB: 0, fogColC: 0, fogNearFactor: 0.8, fogFarFactor: 1,
        hazeHeight: 0, hazeIntensity: 0,
        waterBase: 1052689, waterBody: 657186, waterHighlight: 2368548, waterUnderwater: 394758,
        clouds: { hasClouds: false, highlight: 0, lowlight: 6381921, shelfHeight0: 900, shelfHeight1: 1100, skyScale0: 6, skyScale1: 15.5, mode: 0 },
        headlightsOn: true, headlightIntensity: 250,
        stars: { density: 2, horizonOffset: 0, horizonScale: 4, horizonOpacity: 0 }, snow: null,
      },
      overcast: {
        sunColor: 15133426, sunIntensity: 0.05, ambientColor: 15133426, ambientIntensity: 0.1,
        fresnelFactor: 0, radiance: 8,
        fogColA: 855309, fogColB: 1513239, fogColC: 0, fogNearFactor: 0.72, fogFarFactor: 1,
        hazeHeight: 0, hazeIntensity: 0,
        waterBase: 0, waterBody: 2697513, waterHighlight: 2368548, waterUnderwater: 0,
        clouds: { hasClouds: true, highlight: 0, lowlight: 6710886, shelfHeight0: 800, shelfHeight1: 1000, skyScale0: 6, skyScale1: 24.5, mode: 0 },
        headlightsOn: true, headlightIntensity: 300,
        stars: null, snow: null,
      },
    },
  },
  autumn: {
    morning: {
      clear: {
        sunColor: 15464447, sunIntensity: 1.2, ambientColor: 467510, ambientIntensity: 1,
        fresnelFactor: 1.5, radiance: 2,
        fogColA: 14868181, fogColB: 9163518, fogColC: 12773631, fogNearFactor: 0, fogFarFactor: 1,
        hazeHeight: 80, hazeIntensity: 0.5,
        waterBase: 3159350, waterBody: 5469055, waterHighlight: 12377308, waterUnderwater: 5730446,
        clouds: { hasClouds: false, highlight: 14132156, lowlight: 12546950, shelfHeight0: 1000, shelfHeight1: 1100, skyScale0: 10, skyScale1: 13, mode: 5 },
        headlightsOn: false, headlightIntensity: 20,
        stars: null, snow: null,
      },
      overcast: {
        sunColor: 11835314, sunIntensity: 1.3, ambientColor: 1312546, ambientIntensity: 1.9,
        fresnelFactor: 1, radiance: 1,
        fogColA: 10651308, fogColB: 6051673, fogColC: 8219296, fogNearFactor: 0, fogFarFactor: 1,
        hazeHeight: -60, hazeIntensity: 0.1,
        waterBase: 1907484, waterBody: 6051673, waterHighlight: 10060194, waterUnderwater: 6051673,
        clouds: { hasClouds: true, highlight: 9733259, lowlight: 8882055, shelfHeight0: 1000, shelfHeight1: 1100, skyScale0: 10, skyScale1: 13, mode: 0 },
        headlightsOn: true, headlightIntensity: 90,
        stars: null, snow: null,
      },
    },
    day: {
      clear: {
        sunColor: 16776944, sunIntensity: 3, ambientColor: 994637, ambientIntensity: 1,
        fresnelFactor: 1.6, radiance: 1.1,
        fogColA: 10274024, fogColB: 2651589, fogColC: 8366034, fogNearFactor: 0.9, fogFarFactor: 1,
        hazeHeight: 0, hazeIntensity: 0,
        waterBase: 1447960, waterBody: 5466495, waterHighlight: 10864353, waterUnderwater: 5730446,
        clouds: { hasClouds: true, highlight: 16777215, lowlight: 16777215, shelfHeight0: 1600, shelfHeight1: 1300, skyScale0: 2, skyScale1: 42, mode: 0 },
        headlightsOn: false, headlightIntensity: 40,
        stars: null, snow: null,
      },
      overcast: {
        sunColor: 16775152, sunIntensity: 1.6, ambientColor: 866664, ambientIntensity: 1,
        fresnelFactor: 0.5, radiance: 0.5,
        fogColA: 11579568, fogColB: 3552822, fogColC: 6184542, fogNearFactor: 0, fogFarFactor: 1,
        hazeHeight: -120, hazeIntensity: 0.4,
        waterBase: 2697513, waterBody: 6710886, waterHighlight: 11053224, waterUnderwater: 2368548,
        clouds: { hasClouds: true, highlight: 13619151, lowlight: 8224125, shelfHeight0: 1600, shelfHeight1: 1300, skyScale0: 3, skyScale1: 23.5, mode: 0 },
        headlightsOn: false, headlightIntensity: 40,
        stars: null, snow: null,
      },
    },
    evening: {
      clear: {
        sunColor: 11186363, sunIntensity: 1.4, ambientColor: 0, ambientIntensity: 2,
        fresnelFactor: 1.25, radiance: 1.5,
        fogColA: 15185783, fogColB: 9017254, fogColC: 7234651, fogNearFactor: 0.9, fogFarFactor: 1,
        hazeHeight: 0, hazeIntensity: 0,
        waterBase: 2106151, waterBody: 5986898, waterHighlight: 13348228, waterUnderwater: 4215400,
        clouds: { hasClouds: true, highlight: 7106933, lowlight: 6841956, shelfHeight0: 1100, shelfHeight1: 1300, skyScale0: 4, skyScale1: 16.5, mode: 0 },
        headlightsOn: false, headlightIntensity: 80,
        stars: null, snow: null,
      },
      overcast: {
        sunColor: 9272992, sunIntensity: 1, ambientColor: 3351113, ambientIntensity: 2,
        fresnelFactor: 1, radiance: 0.1,
        fogColA: 9008547, fogColB: 4797286, fogColC: 3877457, fogNearFactor: 0, fogFarFactor: 1,
        hazeHeight: -140, hazeIntensity: 0.25,
        waterBase: 1973282, waterBody: 5787237, waterHighlight: 8811168, waterUnderwater: 2431793,
        clouds: { hasClouds: true, highlight: 3813955, lowlight: 4788371, shelfHeight0: 1600, shelfHeight1: 1300, skyScale0: 6, skyScale1: 42, mode: 0 },
        headlightsOn: true, headlightIntensity: 80,
        stars: null, snow: null,
      },
    },
    night: {
      clear: {
        sunColor: 4541022, sunIntensity: 0.4, ambientColor: 5984360, ambientIntensity: 0.5,
        fresnelFactor: 0, radiance: 0,
        fogColA: 2564401, fogColB: 525833, fogColC: 2564401, fogNearFactor: 0.9, fogFarFactor: 1,
        hazeHeight: 0, hazeIntensity: 0,
        waterBase: 0, waterBody: 2697003, waterHighlight: 3289142, waterUnderwater: 2697003,
        clouds: { hasClouds: true, highlight: 0, lowlight: 0, shelfHeight0: 1000, shelfHeight1: 1100, skyScale0: 0, skyScale1: 11, mode: 0 },
        headlightsOn: true, headlightIntensity: 160,
        stars: { density: 2, horizonOffset: 0, horizonScale: 4, horizonOpacity: 0 }, snow: null,
      },
      overcast: {
        sunColor: 4541022, sunIntensity: 0.8, ambientColor: 4340299, ambientIntensity: 0.8,
        fresnelFactor: 0, radiance: 0,
        fogColA: 1381139, fogColB: 2630949, fogColC: 2564401, fogNearFactor: 0, fogFarFactor: 1,
        hazeHeight: -60, hazeIntensity: 0.2,
        waterBase: 0, waterBody: 2959914, waterHighlight: 2565413, waterUnderwater: 0,
        clouds: { hasClouds: true, highlight: 5855577, lowlight: 5261641, shelfHeight0: 1000, shelfHeight1: 1100, skyScale0: 3, skyScale1: 21.5, mode: 0 },
        headlightsOn: true, headlightIntensity: 190,
        stars: null, snow: null,
      },
    },
  },
  winter: {
    morning: {
      clear: {
        sunColor: 8295876, sunIntensity: 1.9, ambientColor: 4803147, ambientIntensity: 1.9,
        fresnelFactor: 1.25, radiance: 1.08,
        fogColA: 16634011, fogColB: 5666463, fogColC: 8882839, fogNearFactor: 0, fogFarFactor: 1,
        hazeHeight: 0, hazeIntensity: 0,
        waterBase: 4011839, waterBody: 12359828, waterHighlight: 12692106, waterUnderwater: 5730446,
        clouds: { hasClouds: true, highlight: 16742190, lowlight: 11024058, shelfHeight0: 1000, shelfHeight1: 1100, skyScale0: 10, skyScale1: 15, mode: 0 },
        headlightsOn: false, headlightIntensity: 20,
        stars: null, snow: null,
      },
      overcast: {
        sunColor: 2718601, sunIntensity: 0.5, ambientColor: 5073519, ambientIntensity: 0.8,
        fresnelFactor: 1, radiance: 1.93,
        fogColA: 879229, fogColB: 541519, fogColC: 879229, fogNearFactor: 0, fogFarFactor: 0.71,
        hazeHeight: 240, hazeIntensity: 0.66,
        waterBase: 1185303, waterBody: 1913141, waterHighlight: 4487811, waterUnderwater: 13750737,
        clouds: { hasClouds: true, highlight: 5086636, lowlight: 4563637, shelfHeight0: 1800, shelfHeight1: 2200, skyScale0: 8, skyScale1: 26.5, mode: 0 },
        headlightsOn: true, headlightIntensity: 40,
        stars: null, snow: { density: 0.5, col: 3692380, speed: 1.75 },
      },
    },
    day: {
      clear: {
        sunColor: 14479358, sunIntensity: 1.5, ambientColor: 10656918, ambientIntensity: 1.5,
        fresnelFactor: 3, radiance: 1,
        fogColA: 16186366, fogColB: 3514851, fogColC: 12763842, fogNearFactor: 0, fogFarFactor: 1,
        hazeHeight: 100, hazeIntensity: 0.3,
        waterBase: 2303012, waterBody: 8755613, waterHighlight: 10860741, waterUnderwater: 7039851,
        clouds: { hasClouds: true, highlight: 16777215, lowlight: 14535884, shelfHeight0: 1000, shelfHeight1: 1100, skyScale0: 10, skyScale1: 5, mode: 4 },
        headlightsOn: false, headlightIntensity: 10,
        stars: null, snow: { density: 0, col: 16777215, speed: 1.8 },
      },
      overcast: {
        sunColor: 12699622, sunIntensity: 1.2, ambientColor: 8095379, ambientIntensity: 1,
        fresnelFactor: 0.5, radiance: 2,
        fogColA: 12567775, fogColB: 8948901, fogColC: 12567775, fogNearFactor: -0.2, fogFarFactor: 0.8,
        hazeHeight: 120, hazeIntensity: 0.42,
        waterBase: 789517, waterBody: 1973791, waterHighlight: 8158595, waterUnderwater: 12567775,
        clouds: { hasClouds: true, highlight: 11053491, lowlight: 12764108, shelfHeight0: 1000, shelfHeight1: 1200, skyScale0: 12, skyScale1: 24.5, mode: 0 },
        headlightsOn: false, headlightIntensity: 50,
        stars: null, snow: { density: 1, col: 11646409, speed: 1.75 },
      },
    },
    evening: {
      clear: {
        sunColor: 8296900, sunIntensity: 0.7, ambientColor: 6118257, ambientIntensity: 0.5,
        fresnelFactor: 0.75, radiance: 0,
        fogColA: 11561352, fogColB: 13680046, fogColC: 9371698, fogNearFactor: -0.2, fogFarFactor: 1,
        hazeHeight: 80, hazeIntensity: 0,
        waterBase: 2039583, waterBody: 5919574, waterHighlight: 10840443, waterUnderwater: 5730446,
        clouds: { hasClouds: false, highlight: 11037586, lowlight: 7416466, shelfHeight0: 1500, shelfHeight1: 1400, skyScale0: 16, skyScale1: 36, mode: 5 },
        headlightsOn: true, headlightIntensity: 80,
        stars: null, snow: null,
      },
      overcast: {
        sunColor: 10724259, sunIntensity: 0.5, ambientColor: 7237230, ambientIntensity: 0.7,
        fresnelFactor: 1, radiance: 2.5,
        fogColA: 7634049, fogColB: 4079681, fogColC: 8224125, fogNearFactor: 0, fogFarFactor: 1,
        hazeHeight: -100, hazeIntensity: 0.73,
        waterBase: 2433571, waterBody: 7896189, waterHighlight: 8424078, waterUnderwater: 5730446,
        clouds: { hasClouds: true, highlight: 7039851, lowlight: 16777215, shelfHeight0: 1800, shelfHeight1: 2200, skyScale0: 4, skyScale1: 37.5, mode: 0 },
        headlightsOn: true, headlightIntensity: 50,
        stars: null, snow: { density: 0.5, col: 7895160, speed: 1.8 },
      },
    },
    night: {
      clear: {
        sunColor: 16777215, sunIntensity: 0.04, ambientColor: 16777215, ambientIntensity: 0.05,
        fresnelFactor: 0.26, radiance: 4,
        fogColA: 1779767, fogColB: 264208, fogColC: 1779767, fogNearFactor: 0.9, fogFarFactor: 1,
        hazeHeight: 0, hazeIntensity: 0,
        waterBase: 0, waterBody: 2239285, waterHighlight: 2699064, waterUnderwater: 1776669,
        clouds: { hasClouds: false, highlight: 1907739, lowlight: 1907739, shelfHeight0: 1000, shelfHeight1: 500, skyScale0: 88, skyScale1: 92, mode: 0 },
        headlightsOn: true, headlightIntensity: 70,
        stars: { density: 2, horizonOffset: 0, horizonScale: 2, horizonOpacity: 0 }, snow: null,
      },
      overcast: {
        sunColor: 14083839, sunIntensity: 0.06, ambientColor: 16777215, ambientIntensity: 0.05,
        fresnelFactor: 0.26, radiance: 4,
        fogColA: 1907739, fogColB: 6052956, fogColC: 1907739, fogNearFactor: -0.2, fogFarFactor: 1,
        hazeHeight: -60, hazeIntensity: 0.5,
        waterBase: 0, waterBody: 2368547, waterHighlight: 2565670, waterUnderwater: 1907739,
        clouds: { hasClouds: true, highlight: 1907739, lowlight: 1907739, shelfHeight0: 1000, shelfHeight1: 1200, skyScale0: 10, skyScale1: 36.5, mode: 0 },
        headlightsOn: true, headlightIntensity: 70,
        stars: null, snow: { density: 1, col: 4210752, speed: 2 },
      },
    },
  },
};
