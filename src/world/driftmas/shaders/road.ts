// Generated from the recovered bundle by a one-off script, `extract-driftmas-shaders.mjs` (not kept in the repository).
// Source: DriftmasMidlineGenerator.13fc1bad.js (slowroads.io v2.4.0), read as text only.
// Do not edit by hand: this is generated output. Module "road".

/** `Fr` — DriftmasMidlineGenerator.13fc1bad.js:4117-4120.
 */
export const Fr = `
    attribute float bridge;
    varying float vBridge;
`;

/** `kr` — DriftmasMidlineGenerator.13fc1bad.js:4121-4123.
 */
export const kr = `
    vBridge = bridge;
`;

/** `Hr` — DriftmasMidlineGenerator.13fc1bad.js:4068-4072.
 */
export const Hr = `
    vFresnelPos = vec4(modelMatrix * vec4( position, 1.0 )).xyz;
    vFresnelNorm = normalize( vec3( vec4( normal, 0.0) * modelMatrix ) );

`;

/** `zr` — DriftmasMidlineGenerator.13fc1bad.js:4124-4131.
 */
export const zr = `
    uniform sampler2D shadowMap;
    uniform bool useShadowBlend;
    uniform sampler2D bridgeMap;
    uniform bool useBridgeBlend;

    varying float vBridge;
`;

/** `Gr` — DriftmasMidlineGenerator.13fc1bad.js:4132-4151.
 */
export const Gr = `

#ifdef USE_MAP

	vec4 texelColor = texture2D( map, vMapUv );

    if(useBridgeBlend && vBridge > 0.0) {
        texelColor = mix(texelColor, texture2D( bridgeMap, vMapUv), vBridge);
    }

    if(useShadowBlend && vShadow > 0.0) {
        texelColor = mix(texelColor, texture2D(shadowMap, vMapUv), vShadow);
    }

    totalEmissiveRadiance = texelColor.rgb * radiance;

	diffuseColor *= texelColor;

#endif
`;
