import { describe, expect, it } from "vitest";
import {
  HILLS_AUDIO_WIND_SPEED,
  HILLS_AUDIO_WIND_VOL,
  hillsAudio,
  url,
} from "../src/assets/Assets";
import { AudioManager } from "../src/audio/AudioManager";
import { AUDIO_CHIMES, BIKE_AUDIO, BIKE_SOUND_SET, CAR_AUDIO, CAR_SOUND_SET } from "../src/audio/SoundSets";
import type { TimeId, WeatherId } from "../src/environment/Presets";
import type { SeasonId } from "../src/environment/Seasons";

const SEASONS: readonly SeasonId[] = ["spring", "summer", "autumn", "winter"];
const TIMES: readonly TimeId[] = ["morning", "day", "evening", "night"];
const WEATHERS: readonly WeatherId[] = ["clear", "overcast"];

// `hillsAudio` returns asset-relative paths; `World` resolves them through `url()`.
const SPRING = "audio/ambiance_spring_01.7b64f1e2.mp3";
const SUMMER_LOW = "audio/ambiance_summer_low_01.6d623f8c.mp3";
const CLOUDY = "audio/ambiance_cloudy_01.9c19be76.mp3";
const WIND = "audio/wind_01.95bb0ace.mp3";

function expectedAmbiance(season: SeasonId, time: TimeId, weather: WeatherId): string {
  if (season === "spring") {
    return weather === "clear" && (time === "morning" || time === "day") ? SPRING : CLOUDY;
  }
  if (season === "summer") {
    return weather === "clear" && time !== "night" ? SUMMER_LOW : CLOUDY;
  }
  if (season === "autumn") {
    return weather === "clear" && time === "day" ? SUMMER_LOW : CLOUDY;
  }
  return CLOUDY;
}

describe("Hills style audio", () => {
  it("recovers the wind speed and volume constants", () => {
    expect(HILLS_AUDIO_WIND_SPEED).toBe(30);
    expect(HILLS_AUDIO_WIND_VOL).toBe(0.75);
  });

  it("maps all 32 season × time × weather presets", () => {
    let count = 0;
    for (const season of SEASONS) {
      for (const time of TIMES) {
        for (const weather of WEATHERS) {
          const audio = hillsAudio(season, time, weather);
          expect(audio.ambiance.src, `${season}/${time}/${weather}`).toBe(
            expectedAmbiance(season, time, weather),
          );
          expect(audio.wind.src).toBe(WIND);
          count++;
        }
      }
    }
    expect(count).toBe(32);
  });

  it("matches each season's recovered crossfade table", () => {
    // Spring: clear morning/day are spring; the other six are cloudy.
    const springClears = TIMES.map((time) => hillsAudio("spring", time, "clear").ambiance.src);
    expect(springClears).toEqual([SPRING, SPRING, CLOUDY, CLOUDY]);
    expect(hillsAudio("spring", "day", "overcast").ambiance.src).toBe(CLOUDY);

    // Summer: clear morning/day/evening are summer_low; night clear and all overcast are cloudy.
    const summerClears = TIMES.map((time) => hillsAudio("summer", time, "clear").ambiance.src);
    expect(summerClears).toEqual([SUMMER_LOW, SUMMER_LOW, SUMMER_LOW, CLOUDY]);
    expect(hillsAudio("summer", "day", "overcast").ambiance.src).toBe(CLOUDY);

    // Autumn: only day clear is summer_low; even morning clear is cloudy.
    const autumnClears = TIMES.map((time) => hillsAudio("autumn", time, "clear").ambiance.src);
    expect(autumnClears).toEqual([CLOUDY, SUMMER_LOW, CLOUDY, CLOUDY]);
    expect(hillsAudio("autumn", "day", "overcast").ambiance.src).toBe(CLOUDY);

    // Winter: every preset is cloudy.
    for (const time of TIMES) {
      for (const weather of WEATHERS) {
        expect(hillsAudio("winter", time, weather).ambiance.src).toBe(CLOUDY);
      }
    }
  });

  it("recovers the loop crossfade seconds", () => {
    const audio = hillsAudio("summer", "day", "clear");
    expect(audio.ambiance.loopStart).toBe(0.1);
    expect(audio.ambiance.loopEnd).toBe(0.1);
    expect(audio.wind.loopStart).toBe(0.07);
    expect(audio.wind.loopEnd).toBe(0.07);
  });
});

describe("vehicle sound tables", () => {
  it("recovers the car and bike mix constants", () => {
    expect(CAR_AUDIO).toEqual({
      rolloff: 2,
      engineGain: 0.65,
      brakeGain: 0.15,
      boostGain: 0.7,
      suspensionGain: 0.2,
      rollGain: 0.3,
      skidGain: 0.3,
    });
    expect(BIKE_AUDIO).toEqual({
      rolloff: 0.8,
      engineGain: 1.2,
      brakeGain: 0.15,
      boostGain: 0.7,
      suspensionGain: 0.5,
      rollGain: 0.8,
      skidGain: 0.3,
    });
  });

  it("keeps the recovered quirks of both sound tables", () => {
    expect(CAR_SOUND_SET.engine).toBe(url("audio/motor_02.796b0d49.mp3"));
    expect(CAR_SOUND_SET.boost).toBe(CAR_SOUND_SET.engine);
    expect(CAR_SOUND_SET.skid.gravel).toEqual(CAR_SOUND_SET.roll.gravel);
    expect(CAR_SOUND_SET.skid.ice).not.toEqual(CAR_SOUND_SET.roll.ice);
    expect(CAR_SOUND_SET.hit).toHaveLength(3);

    expect(BIKE_SOUND_SET.engine).toBe(url("audio/motor_01.5c7ff2f7.mp3"));
    expect(BIKE_SOUND_SET.boost).toBe(BIKE_SOUND_SET.engine);
    expect(BIKE_SOUND_SET.roll.ice).toEqual(BIKE_SOUND_SET.roll.gravel);
    expect(BIKE_SOUND_SET.skid).toEqual(CAR_SOUND_SET.skid);
  });

  it("uses the interior and exterior sample pairs", () => {
    const roll = CAR_SOUND_SET.roll.tarmac;
    expect(roll.ext).not.toBe(roll.int);
    expect(roll.int).toContain("_int.");
    const hit = CAR_SOUND_SET.hit[0];
    expect(hit?.ext).not.toBe(hit?.int);
  });

  it("recovers the autodrive chimes", () => {
    expect(AUDIO_CHIMES.autoOn).toEqual({ src: url("audio/auto_on.da4fbe10.mp3"), vol: 0.8 });
    expect(AUDIO_CHIMES.autoOff).toEqual({ src: url("audio/auto_off.dc550416.mp3"), vol: 0.8 });
  });
});

describe("AudioManager request queueing", () => {
  it("queues requests and init listeners before init", () => {
    const manager = new AudioManager();
    let called = false;
    manager.getAudio(url("audio/wind_01.95bb0ace.mp3"), () => {
      called = true;
    });
    manager.getPositionalAudio(url("audio/motor_02.796b0d49.mp3"), () => {
      called = true;
    });
    manager.addInitListener(() => {
      called = true;
    });
    expect(manager.hasInit).toBe(false);
    expect(manager.context).toBeNull();
    expect(manager.appTime).toBe(0);
    expect(called).toBe(false);
    // Disposing drops pending work without touching an uninitialised context.
    manager.dispose();
    expect(called).toBe(false);
  });
});
