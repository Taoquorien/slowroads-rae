import { TERRAIN_FRAGMENT_FRESNEL_PARS, TERRAIN_VERTEX_FRESNEL_PARS } from "../terrain/TerrainShader";

/**
 * Road surface shader chunks.
 *
 * Evidence: the road material `Y` and its shader object `$i` in
 * `DevMidlineGenerator.7013ef99.js` (lines 21437-21572 and 22411-22471). The
 * original is a Lambert material whose `onBeforeCompile` hook replaces four
 * chunks:
 *
 * - `<displacementmap_pars_vertex>` gets the paint attributes, the per-vertex
 *   shadow attribute (`fn`), the `textureStretch` uniform and the fresnel
 *   varyings (`wo`);
 * - `<displacementmap_vertex>` gets `vShadow`, the paint varyings, the overlay
 *   factor (`saturate(vShadow * 3)`) and the stretched road UV;
 * - `<map_pars_fragment>` gets `radiance`, the paint/overlay samplers, the
 *   `vShadow` varying (`An`) and the fresnel uniform/varyings (`xo`);
 * - `<map_fragment>` gets the asphalt/paint/overlay composition and the
 *   fresnel term (`ef`).
 *
 * The shared `wo` / `xo` chunks are the ones the terrain material already
 * carries (`TERRAIN_VERTEX_FRESNEL_PARS`, `TERRAIN_FRAGMENT_FRESNEL_PARS`).
 * The road's own fresnel term differs from the terrain's: it has no
 * `blendVal` factor. `cameraPosition` is redirected to `roadCameraPos`
 * because three r155 does not upload it to Lambert materials (the original
 * bundle set `needsCameraPosition`).
 */

/** Recovered `$i.pars_vert` + `fn` + `wo`. */
export const ROAD_VERTEX_PARS = `
        attribute float bridge;
        attribute float paintSolid;
        attribute float paintSolidLeft;
        attribute float paintSolidRight;
        attribute float paintMergeLeft;
        attribute float paintMergeRight;

        uniform float textureStretch;

        varying float vBridge;
        varying float vSolid;
        varying float vSolidLeft;
        varying float vSolidRight;
        varying float vMergeLeft;
        varying float vMergeRight;
        varying float vOverlayFactor;

        varying vec2 vRoadUv;

    attribute float shadow;
    varying float vShadow;
    uniform float shadowFactor;
${TERRAIN_VERTEX_FRESNEL_PARS}`;

/** Recovered `pn` + `$i.vert` + `$u`. */
export const ROAD_VERTEX_BODY = `
        vShadow = shadow * shadowFactor;

        vBridge = bridge;
        vSolid = paintSolid;
        vSolidLeft = paintSolidLeft;
        vSolidRight = paintSolidRight;
        vMergeLeft = paintMergeLeft;
        vMergeRight = paintMergeRight;

        // Use shadow to inform overlay
        vOverlayFactor = saturate(vShadow * 3.0);

        vRoadUv = vMapUv;
        vRoadUv.y /= textureStretch;

    vFresnelPos = vec4(modelMatrix * vec4(position, 1.0)).xyz;
    vFresnelNorm = normalize(vec3(vec4(normal, 0.0) * modelMatrix));

`;

/** Recovered `uniform float radiance;` + `$i.pars_frag` + `An` + `xo`. */
export const ROAD_FRAGMENT_PARS = `
uniform float radiance;
        uniform sampler2D overlayMap;
        uniform bool hasOverlay;

        uniform bool hasPaint;

        uniform sampler2D dashedMap;
        // uniform sampler2D dashedLongMap;
        uniform sampler2D solidMap;
        uniform sampler2D solidLeftMap;
        uniform sampler2D solidRightMap;
        uniform sampler2D mergeLeftMap;
        uniform sampler2D mergeRightMap;

        varying float vBridge;
        varying float vSolid;
        varying float vSolidLeft;
        varying float vSolidRight;
        varying float vMergeLeft;
        varying float vMergeRight;
        varying float vOverlayFactor;

        varying vec2 vRoadUv;
    varying float vShadow;
${TERRAIN_FRAGMENT_FRESNEL_PARS}`;

/** Recovered `$i.frag` + `ef`. */
export const ROAD_FRAGMENT_BODY = `
        #ifdef USE_MAP

            //// BASE

            vec4 texelColor = texture2D( map, vRoadUv );

            // Bridge has solid alpha
            texelColor.a = max(vBridge, texelColor.a);

            // TODO do we even want radiance here? seems strange for the road specifically
            // Especially if it's done on paint lines
            totalEmissiveRadiance = texelColor.rgb * radiance;

            //// PAINT

            if(hasPaint) {

                vec4 paintCol = texture( dashedMap, vMapUv, -0.3 );

                float wSolid = smoothstep(0.49, 0.51, vSolid);

                float wSolidLeft = smoothstep(0.49, 0.51, vSolidLeft);
                float wSolidRight = smoothstep(0.49, 0.51, vSolidRight);

                float wMergeLeft = smoothstep(0.49, 0.51, vMergeLeft)  * (1.0 - ceil(max(wSolidLeft, wSolidRight)));
                float wMergeRight = smoothstep(0.49, 0.51, vMergeRight)  * (1.0 - ceil(max(wSolidLeft, wSolidRight)));

                if(wMergeLeft + wMergeRight > 0.0) {
                    paintCol = mix(paintCol, texture( mergeLeftMap, vMapUv, -0.3 ), wMergeLeft);
                    paintCol = mix(paintCol, texture( mergeRightMap, vMapUv, -0.3 ), wMergeRight);
                }
                if(wSolidRight + wSolidLeft > 0.0) {
                    paintCol = mix(paintCol, texture( solidRightMap, vMapUv, -0.3 ), wSolidRight);
                    paintCol = mix(paintCol, texture( solidLeftMap, vMapUv, -0.3 ), wSolidLeft);
                    paintCol = mix(paintCol, texture( solidMap, vMapUv, -0.3 ), wSolid);
                }

                texelColor.rgb = mix(texelColor.rgb, paintCol.rgb, paintCol.a);

            }

            //// OVERLAY

            if(hasOverlay && vOverlayFactor > 0.0) {
                vec4 overlayCol = texture2D(overlayMap, vRoadUv);
                texelColor.rgb = mix(texelColor.rgb, overlayCol.rgb, vOverlayFactor * overlayCol.a);
            }

            diffuseColor *= texelColor;

        #endif

    float fresnel = 1.0 - max(0.0, dot(normalize(roadCameraPos - vFresnelPos), vFresnelNorm));

    float lightFresnel = max(0.0, (fresnel - 0.75)) * 4.0;
    lightFresnel *= lightFresnel;
    lightFresnel *= (1.0 - vShadow);
    lightFresnel *= fresnelIntensity;

    float darkFresnel = 1.0 - min(1.0, fresnel * 1.3333);
    darkFresnel *= fresnelIntensity;
    darkFresnel = 0.25 + min(0.25, max(0.0, darkFresnel - 0.25) * 0.5);

    diffuseColor.rgb *= 1.0 + lightFresnel - darkFresnel;

`;
