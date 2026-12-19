// Generated from the recovered bundle by a one-off script, `extract-driftmas-shaders.mjs` (not kept in the repository).
// Source: DriftmasMidlineGenerator.13fc1bad.js (slowroads.io v2.4.0), read as text only.
// Do not edit by hand: this is generated output. Module "bush".

/** `yr` — DriftmasMidlineGenerator.13fc1bad.js:3850-3880.
 */
export const yr = `
    attribute vec3 groundNormal;
    attribute float shadow;
    attribute float variant;
    // attribute float roadProx;

    uniform float sproutNear;
    uniform float sproutFar;
    uniform float sproutMargin;
    uniform sampler2D noiseMap;
    uniform float shadowFactor;
    // uniform float time;

    varying vec2 vUv;
    varying vec2 vWv;


    varying float vAlphaTest;
    varying float vShadow;
    varying float doDiscard;

    varying float vAO;

    varying vec2 vUvOffset;

    float wuvSize = 512.0;

    float screen(float a, float b) {
        return 1.0 - ((1.0 - a) * (1.0 - b));
    }
`;

/** `br` — DriftmasMidlineGenerator.13fc1bad.js:3881-4019.
 */
export const br = `

    vUv = uv;

    vec4 wPos = modelMatrix * instanceMatrix * vec4(1.0);

    vWv.x = wPos.x / wuvSize;
    vWv.y = wPos.z / wuvSize;

    // objectNormal = groundNormal;
    vNormal = normalMatrix * groundNormal; // mat3(inverse(transpose(modelMatrix * instanceMatrix)));

    vShadow = min(1.0, shadow * min(1.0, max(0.0, wPos.y / 4.0)));

    vAO = max(0.0, min(0.5, position.y)) * 2.0;

    // Get uvLookup  from variant

    //// VARIANT SELECTION

    float fade0 = texture2D(noiseMap, vWv).r;

    // The fade is normally distributed; look up the variant from type thingy whatsit
    float vVariant = variant;

    // If variant is unset in the buffer, set it procedurally
    if(vVariant == 0.0) {

        if(fade0 > 0.5) {
            vVariant = 1.0;
        }
            
        //         if(fade0 > 0.54) {
        //             vVariant = 1.0;
        //         } else {
        //             vVariant = 2.0;
        //         }
        //     }

        // if(vShadow > 0.1) {
        //     // Higher chance of fern
        //     if(fade0 > 0.41) {
        //         if(fade0 > 0.52) {
        //             vVariant = 2.0;
        //         } else {
        //             vVariant = 1.0;
        //         }
        //     }
        // } else {
        //     // Lower chance for ferns
        //     if(fade0 > 0.46) {
        //         if(fade0 > 0.54) {
        //             vVariant = 1.0;
        //         } else {
        //             vVariant = 2.0;
        //         }
        //     }

        //     // Also check for gorse
        //     // if(wPos.y > 150.0) {
        //     //     if(wPos.y > 200.0) {
        //     //         if(wPos.y > 230.0) {
        //     //             vVariant = 3.0;
        //     //         } else {
        //     //             // Really high up, bushes must be gorse or generic?
        //     //             if(vVariant < 2.0) {
        //     //                 vVariant = 0.0;
        //     //             } else {
        //     //                 vVariant = 3.0;
        //     //             }
        //     //         }
        //     //     } else if(vVariant == 2.0) {
        //     //         vVariant = 3.0;
        //     //     }
        //     // }
        // }
    }

    vShadow *= shadowFactor;

    // Thinking about rules...
    //  - Gorse higher up
    //  - Soft things alongside the road regardless of elevation
    //  - Ferns only close to trees

    // Should I add more variants?
    //  - nettles and brambles
    //  - cow parsley and generic
    //  - ferns
    //  - two types of gorse
    //  - dock
    //  - ..?

    // Could do variant-specific things here like flattening ferns?
    if(vVariant == 2.0) {
        transformed.y -= 0.1;
    }

    vUvOffset.x = vVariant * 0.25;
    vUvOffset.y = 0.0;

    // Need to replace projectVertex here so we can get mvPosition

    //// MODIFY MV POSITION

    doDiscard = 0.0;

    // TODO can this be done once somewhere?
    float dist = (wPos.x - cameraPosition.x)*(wPos.x - cameraPosition.x) + (wPos.z - cameraPosition.z)*(wPos.z - cameraPosition.z);
    if(dist > sproutNear) {

        transformed.y -= (dist - sproutNear) / sproutMargin;

        if(dist > sproutFar) {
            doDiscard = 1.0;
        }
    }


    #include <project_vertex>

    // Keeping this here as a maybe.
    if(-mvPosition.z < 10.0) {
        vAlphaTest = 0.5;
    } else {
        vAlphaTest = max(0.2, 0.5 - (-mvPosition.z-10.0) / 110.0);
    }

    // ANIMATION TESTING
    // float tt = time * 0.05;
    // vec2 blowUV = vec2(vGGv.x + tt, vGGv.y + tt);
    // if(uv.y > 0.5) {
    //     float blow = texture2D(noiseMap, blowUV).r;
    //     transformed.x += blow * 0.2;//sin(blow) * 0.2;
    //     transformed.z += blow * 0.2;//cos(blow) * 0.2;
    // }


`;

/** `Or` — DriftmasMidlineGenerator.13fc1bad.js:4020-4038.
 */
export const Or = `

    uniform sampler2D noiseMap;
    uniform float radiance;

    varying vec2 vUv;
    varying vec2 vUvOffset;
    varying float vAlphaTest;

    varying float vShadow;
    varying float vAO;
    varying float doDiscard;

    float screen(float a, float b) {
        return 1.0 - ((1.0 - a) * (1.0 - b));
    }


`;

/** `Ur` — DriftmasMidlineGenerator.13fc1bad.js:4039-4042.
 */
export const Ur = `
    float faceDirection = 1.0;
    vec3 normal = normalize(vNormal);
`;

/** `Pr` — DriftmasMidlineGenerator.13fc1bad.js:4043-4063.
 */
export const Pr = `

    // Don't draw beyond view dist?
    if(doDiscard > 0.0) {
        discard;
    }

    // Need to alter vLightGrass
    vec4 texelColor = texture2D( map, vUv + vUvOffset );// * (1.0 - vLightGrass * 0.25);

    if(texelColor.a < vAlphaTest) {
        discard;
    }

    diffuseColor *= texelColor;

    //// PREP EMISSIVE?

    totalEmissiveRadiance = texelColor.rgb * radiance * vAO;//texelColor.rgb * 2.0; // * (1.0 - vLightGrass * 0.8);

`;
