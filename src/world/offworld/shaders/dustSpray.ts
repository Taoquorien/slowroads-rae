// Generated from the recovered bundle by a one-off script, `gen-ow-shader-ts.py` (not kept in the repository).
// Source: SettingsManager.a31845d6.js (slowroads.io v2.4.0), read as text only.
// Do not edit by hand: this is generated output. Module "dustSpray".

/** Recovered `go` — SettingsManager.a31845d6.js:18467. */
export const dustVertexPars = `
    uniform float appTime;
    attribute float direction;
    attribute float intensity;
    attribute float time;
    attribute float rot;

    varying float vOpacity;
    varying float vFade;
    varying float vRot;
`;

/** Recovered `po` — SettingsManager.a31845d6.js:18478. */
export const dustProject = `

    vec4 wPos = modelMatrix * vec4( position, 1.0 );

    float vAge = (appTime - time);
    vRot = rot + appTime * (1.0 + intensity - rot);

    // float vSize = min(12.0, (0.1 + min(0.2, intensity)) + (vAge * 1.0 + intensity)) * (1.0 + rot * 0.2);

    float vSize = 0.8 + ((vAge) * 2.5) * (1.0 + intensity * 2.0);

    vFade = (1.0 - (min(1.0, (vAge / (3.0))))) * (0.5 + rot * 0.5) * intensity;


    transformed.x += cos(direction) * vAge * intensity;
    transformed.z += sin(direction) * vAge * intensity;
    // transformed.y += vSize/2.0;

    
    vAge = min(1.0, vAge);
    transformed.y += (sin(vAge * 3.14 / (1.0 + intensity))) * (0.5 + intensity * 0.5); // + vAge * intensity) * intensity ;
    // transformed.y = max(vSize/2.0, transformed.y);

    vec4 mvPosition = vec4( transformed, 1.0 );

    #ifdef USE_INSTANCING

        mvPosition = instanceMatrix * mvPosition;

    #endif

    mvPosition = modelViewMatrix * mvPosition;

    gl_Position = projectionMatrix * mvPosition;

`;

/** Recovered `xo` — SettingsManager.a31845d6.js:18514. */
export const dustPointSize = `

    gl_PointSize = vSize * scale / -mvPosition.z;
    vAge = min(1.0, vAge);

`;

/** Recovered `fo` — SettingsManager.a31845d6.js:18520. */
export const dustFragmentPars = `

    uniform float appTime;

    varying float vFade;
    varying float vRot;

    vec2 rotate2D(vec2 v, float a) {
        float s = sin(a);
        float c = cos(a);
        return mat2(c, -s, s, c) * v;
    }

`;

/** Recovered `co` — SettingsManager.a31845d6.js:18534. */
export const dustFragmentMain = `

    if(vFade == 0.0) {
        discard;
    }

    vec2 uv = gl_PointCoord - 0.5;
    float s = sin(-vRot);
    float c = cos(-vRot);
    uv = mat2(c, -s, s, c) * uv;
    uv += 0.5;

    if(uv.x < 0. || uv.y < 0. || uv.x > 1. || uv.y > 1.) {
        discard;
    }

    diffuseColor.a = 0.0;
    vec4 tex = texture2D(map, uv);
    diffuseColor *= tex;
    diffuseColor.a = tex.a * tex.a * vFade;


`;
