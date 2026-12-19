import { ScalarStore } from "../core/TinyStore";

/**
 * The stores behind the debug overlay (`chunks/conifers.26f84295.js:25762-25785`).
 *
 * The game writes them whether or not the panel is shown; `DebugPanel` reads
 * them while it exists. `vehicleNode`, `head` and `tail` hold the road node
 * objects in the original (`Xl`, `sn`, `tn`); here they hold the nodes' `i`,
 * which is all the panel shows. `scene` and `vehicle` are never written.
 */

/** `J_` (`th`): the share code last written to the address bar. */
export const debugHash = new ScalarStore("");
/** `Q_`: the Graphics `viewDistance`. */
export const debugViewDistance = new ScalarStore(0);
/** `e0`: the Graphics `detail`. */
export const debugDetail = new ScalarStore(0);
/** `dl`: the ticker's speed factor. */
export const debugSimSpeed = new ScalarStore(1);
/** `Kl`: frames drawn in the last second. */
export const debugFps = new ScalarStore(0);
/** `Jo`: `renderer.info.render.calls`. */
export const debugDrawCalls = new ScalarStore(0);
/** `$o`: `renderer.info.render.triangles`, rounded down. */
export const debugTriangles = new ScalarStore(0);
/** `en`: `renderer.info.memory.geometries`. */
export const debugGeometries = new ScalarStore(0);
/** `$_`: the load queue's background lane. */
export const debugJobs = new ScalarStore(0);
/** `Tl`: the load queue's priority lane. */
export const debugPriorityJobs = new ScalarStore(0);
/** `Xl`: `road.vehicleNode.i`. */
export const debugVehicleIndex = new ScalarStore(0);
/** `sn`: `road.head.i`. */
export const debugHead = new ScalarStore(0);
/** `tn`: `road.tail.i`. */
export const debugTail = new ScalarStore(0);
/** `i0`: the vehicle's position, one decimal per axis. */
export const debugPos = new ScalarStore("0 0 0");
/** `s0`: the tile under the vehicle. */
export const debugTile = new ScalarStore("0, 0");
/** `r0`: the cell inside that tile. */
export const debugCell = new ScalarStore("0, 0");
/** `a0`. */
export const debugScene = new ScalarStore<Record<string, unknown>>({});
/** `o0`. */
export const debugVehicle = new ScalarStore<Record<string, unknown>>({});
