import { afterEach, describe, expect, it } from "vitest";
import { gamepadSettings, gameplaySettings } from "../src/config/ControlSettings";
import { touchSettings } from "../src/config/TouchSettings";
import {
  screenAccel,
  screenBoost,
  screenBrake,
  screenInputEnabled,
  screenReset,
  screenSteer,
} from "../src/input/ScreenInput";
import { VehicleInputManager } from "../src/input/VehicleInputManager";
import type { VehicleInputState } from "../src/input/VehicleInputManager";
import type { InputManager } from "../src/input/InputManager";
import {
  TOUCH_ACCEL_ZERO,
  TOUCH_STEER_HALF_ANGLE,
  TOUCH_STEER_SPAN,
  accelSignalFromSlider,
  steerSignalFromAngle,
} from "../src/ui/TouchControls";

/**
 * The on-screen (touch) input path and the gamepad path of the recovered
 * vehicle input manager (`fd`, `DevMidlineGenerator.7013ef99.js:3364-3880`),
 * plus the touch controls' signal curves (`af`, `nodes/3.da2ad8c8.js:8644-8840`).
 */

interface Rig {
  inputs: VehicleInputManager;
  dom: { key: Record<string, boolean> };
  vehicle: VehicleInputState & { speed: number; direction: number };
}

function makeRig(): Rig {
  const dom = {
    key: {} as Record<string, boolean>,
    mouseDown: [false, false, false],
    mouseClick: [],
    scrollDelta: 0,
    mouse: { x: 0, y: 0 },
    mouseScreen: { x: 0, y: 0 },
  };
  const vehicle = { speed: 0, direction: 1, topSpeed: 40, steerInterval: 0.3 };
  const inputs = new VehicleInputManager({
    dom: dom as unknown as InputManager,
    vehicle,
    appTime: () => 0,
    isCinecam: () => false,
  });
  inputs.initialise();
  return { inputs, dom, vehicle };
}

const ScreenInput = {
  enabled: screenInputEnabled,
  accel: screenAccel,
  brake: screenBrake,
  boost: screenBoost,
  steer: screenSteer,
  reset: screenReset,
};

/** Put the screen channels and the settings the tests touch back to default. */
function resetState(): void {
  screenInputEnabled.set(false);
  screenAccel.set(0);
  screenBrake.set(0);
  screenBoost.set(0);
  screenSteer.set(0);
  screenReset.set(0);
  touchSettings.set("sticky", false);
  touchSettings.set("linearity", 0.2);
  gamepadSettings.set("directSteer", false);
  gameplaySettings.set("touchscreen", false);
}

afterEach(() => {
  resetState();
});

describe("ScreenInput channels", () => {
  it("subscribes while screen input is enabled and keeps its values when it is disabled", () => {
    const { inputs } = makeRig();
    expect(inputs.hasScreenInput).toBe(false);

    ScreenInput.enabled.set(true);
    expect(inputs.hasScreenInput).toBe(true);
    expect(inputs.hasScreenSteer).toBe(false);
    expect(inputs.hasScreenAccel).toBe(false);

    ScreenInput.accel.set(0.75);
    ScreenInput.brake.set(1);
    ScreenInput.boost.set(1);
    ScreenInput.steer.set(-0.25);
    ScreenInput.reset.set(1);
    expect(inputs.screenInput).toEqual({ accel: 0.75, brake: 1, boost: 1, steer: -0.25, reset: 1 });

    // `onScreenInputEnabled(false)` only drops the subscriptions (3452-3477).
    ScreenInput.enabled.set(false);
    expect(inputs.hasScreenInput).toBe(false);
    expect(inputs.screenInput).toEqual({ accel: 0.75, brake: 1, boost: 1, steer: -0.25, reset: 1 });
    ScreenInput.accel.set(-1);
    expect(inputs.screenInput.accel).toBe(0.75);

    // Subscribing again reads the current values at once.
    ScreenInput.enabled.set(true);
    expect(inputs.screenInput).toEqual({ accel: -1, brake: 1, boost: 1, steer: -0.25, reset: 1 });
    inputs.dispose();
  });
});

describe("updateScreen", () => {
  it("maps the accelerator, steer, boost, brake and reset channels to the signals", () => {
    const rig = makeRig();
    const { inputs, vehicle } = rig;
    ScreenInput.enabled.set(true);

    ScreenInput.accel.set(0.8);
    inputs.update(1 / 60);
    expect(inputs.signal.Forward).toBe(0.8);
    expect(inputs.signal.Backward).toBe(0);

    ScreenInput.accel.set(-0.4);
    inputs.update(1 / 60);
    expect(inputs.signal.Forward).toBe(0);
    expect(inputs.signal.Backward).toBeCloseTo(0.4);

    ScreenInput.accel.set(0);
    ScreenInput.steer.set(0.5);
    inputs.update(1 / 60);
    expect(inputs.signal.Right).toBeCloseTo(0.5);
    expect(inputs.signal.Left).toBe(0);
    expect(inputs.filtered.steer).toBeCloseTo(-0.5);
    expect(inputs.hasScreenSteer).toBe(true);

    ScreenInput.steer.set(-0.5);
    inputs.update(1 / 60);
    expect(inputs.signal.Left).toBeCloseTo(0.5);
    expect(inputs.signal.Right).toBe(0);
    expect(inputs.filtered.steer).toBeCloseTo(0.5);

    ScreenInput.steer.set(0);
    ScreenInput.boost.set(1);
    inputs.update(1 / 60);
    expect(inputs.signal.Boost).toBe(1);
    // `if (s.Boost) s.Forward = Math.min(1, 0.5 + s.Forward)`.
    expect(inputs.signal.Forward).toBeCloseTo(0.5);

    ScreenInput.boost.set(0);
    vehicle.speed = 10;
    ScreenInput.brake.set(1);
    inputs.update(1 / 60);
    expect(inputs.signal.Backward).toBeCloseTo(0.5);
    expect(inputs.signal.Forward).toBe(0);
    expect(inputs.hasScreenAccel).toBe(false);

    // Moving backwards, brake accelerates instead.
    vehicle.direction = -1;
    inputs.update(1 / 60);
    expect(inputs.signal.Forward).toBeCloseTo(0.5);
    expect(inputs.signal.Backward).toBe(0);
    ScreenInput.brake.set(0);

    ScreenInput.reset.set(1);
    inputs.update(1 / 60);
    expect(inputs.signal.Reset).toBe(1);
    expect(inputs.screenInput.reset).toBe(0);
    inputs.update(1 / 60);
    expect(inputs.signal.Reset).toBe(0);

    // With screen input disabled the channels are ignored.
    ScreenInput.enabled.set(false);
    ScreenInput.accel.set(0.8);
    inputs.update(1 / 60);
    expect(inputs.signal.Forward).toBe(0);
    inputs.dispose();
  });
});

describe("gamepad input", () => {
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");

  afterEach(() => {
    if (originalNavigator) Object.defineProperty(globalThis, "navigator", originalNavigator);
    else Reflect.deleteProperty(globalThis, "navigator");
  });

  it("detects a connected pad and reads its buttons and axes", () => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
    const axes = [0, 0, 0, 0];
    const pad = { buttons, axes, connected: true, index: 0 } as unknown as Gamepad;
    Object.defineProperty(globalThis, "navigator", {
      value: { getGamepads: () => [pad] },
      configurable: true,
    });

    const { inputs } = makeRig();
    // The pad is looked for once per second while stationary (3509-3520).
    inputs.update(1.1);
    expect(inputs.hasGamepadInput).toBe(true);

    // `directSteer`: the axis goes straight to the steer smoother.
    gamepadSettings.set("directSteer", true);
    buttons[7] = { pressed: true, value: 1 } as GamepadButton;
    axes[0] = 1;
    inputs.update(1 / 60);
    expect(inputs.gamepadSignal.Forward).toBe(1);
    expect(inputs.gamepadSignal.Right).toBeCloseTo(1);
    expect(inputs.signal.Forward).toBe(1);
    // Steer is Left - Right; `directSteer` passes it through unscaled.
    expect(inputs.smooth.gamepadSteer).toBeCloseTo(-1);
    expect(inputs.filtered.steer).toBeCloseTo(-1);

    // Button 1 is Boost; button 12 is the camera-mode press action.
    buttons[7] = { pressed: false, value: 0 } as GamepadButton;
    axes[0] = 0;
    buttons[1] = { pressed: true, value: 1 } as GamepadButton;
    buttons[12] = { pressed: true, value: 1 } as GamepadButton;
    const pressed: string[] = [];
    inputs.addListener("CameraMode", () => pressed.push("CameraMode"));
    inputs.update(1 / 60);
    expect(inputs.gamepadSignal.Boost).toBe(1);
    expect(inputs.signal.Boost).toBe(1);
    expect(inputs.signal.CameraMode).toBe(1);
    expect(pressed).toEqual(["CameraMode"]);

    // The press action fires once per press.
    inputs.update(1 / 60);
    expect(pressed).toEqual(["CameraMode"]);
    inputs.dispose();
  });

  it("leaves touchscreen mode when a pad is found", () => {
    const pad = {
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
      axes: [0, 0, 0, 0],
      connected: true,
    } as unknown as Gamepad;
    Object.defineProperty(globalThis, "navigator", {
      value: { getGamepads: () => [pad] },
      configurable: true,
    });
    gameplaySettings.set("touchscreen", true);
    const { inputs } = makeRig();
    inputs.update(1.1);
    expect(gameplaySettings.get("touchscreen")).toBe(false);
    inputs.dispose();
  });
});

describe("touch control curves", () => {
  it("squares the accelerator below the zero point and keeps the brake tenth linear", () => {
    expect(TOUCH_ACCEL_ZERO).toBe(0.9);
    expect(accelSignalFromSlider(0.9)).toBe(0);
    expect(accelSignalFromSlider(0)).toBe(1);
    expect(accelSignalFromSlider(0.45)).toBeCloseTo(0.25);
    expect(accelSignalFromSlider(0.9 - 0.09)).toBeCloseTo(0.01);
    expect(accelSignalFromSlider(1)).toBeCloseTo(-1);
    expect(accelSignalFromSlider(0.95)).toBeCloseTo(-0.5);
    expect(accelSignalFromSlider(0.99)).toBeCloseTo(-0.9);
  });

  it("applies the linearity curve to the steer value", () => {
    expect(TOUCH_STEER_HALF_ANGLE).toBeCloseTo(Math.PI / 4);
    expect(TOUCH_STEER_SPAN).toBeCloseTo(Math.PI / 2);
    expect(steerSignalFromAngle(0, 0.2)).toBe(0);
    expect(steerSignalFromAngle(1, 0.2)).toBeCloseTo(1);
    expect(steerSignalFromAngle(-1, 0.2)).toBeCloseTo(-1);
    expect(steerSignalFromAngle(0.5, 0.2)).toBeCloseTo(0.3);
    expect(steerSignalFromAngle(-0.5, 0.2)).toBeCloseTo(-0.3);
    expect(steerSignalFromAngle(0.5, 0)).toBeCloseTo(0.25);
    expect(steerSignalFromAngle(0.5, 1)).toBeCloseTo(0.5);
  });
});
