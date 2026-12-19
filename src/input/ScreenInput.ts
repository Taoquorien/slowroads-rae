import { ScalarStore } from "../core/TinyStore";

/**
 * The on-screen controls' output channels.
 *
 * Evidence: `DevMidlineGenerator.7013ef99.js:3093-3099` defines the stores
 * `rd` (screen input enabled), `nd` (accel), `ld` (brake), `hd` (steer),
 * `dd` (reset) and `cd` (boost). The touch controls component (`of`,
 * `nodes/3.da2ad8c8.js:8465-8842`) writes them, and the input manager (`fd`,
 * `DevMidlineGenerator.7013ef99.js:3434, 3452-3477`) subscribes to them while
 * `rd` is set: it does so when the touch controls component mounts and stops
 * when it unmounts (`Qs.set(!0)` / `Qs.set(!1)` in the component).
 *
 * `reset` is a counter: every press of RESET bumps it and the input manager
 * turns a non-zero value into the `Reset` signal and clears its local copy
 * (`updateScreen`, 3702-3703).
 */
export const screenInputEnabled = new ScalarStore(false);
export const screenAccel = new ScalarStore(0);
export const screenBrake = new ScalarStore(0);
export const screenBoost = new ScalarStore(0);
export const screenSteer = new ScalarStore(0);
export const screenReset = new ScalarStore(0);
