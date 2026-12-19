// Generated from the recovered bundle by a one-off script, `extract-driftmas-shaders.mjs` (not kept in the repository).
// Source: DriftmasMidlineGenerator.13fc1bad.js (slowroads.io v2.4.0), read as text only.
// Do not edit by hand: this is generated output. Module "terrain".

/** `Wi` — DriftmasMidlineGenerator.13fc1bad.js:1322-1369.
 */
export const Wi = `

attribute float roadProximity;
attribute float treeMask;
attribute vec2 roadUv;
attribute float overlap;
attribute float snowDepth;

varying float height;
varying float steepness;
varying float roadProx;
varying float vTreeMask;
varying vec2 vUv;
varying vec2 vUUv;
varying vec2 vWv;
varying vec2 vWWv;
varying float vLightGrass;
varying float vDarkGrass;
varying float vHeather;
varying float vShadow;
varying float vCamDepth;
varying vec2 vRoadUv;
varying float vSnowDepth;

float wuvSize = 800.0;

uniform sampler2D displacementMap;
uniform sampler2D fadeFine;
uniform float sinkDist;
uniform float vehicleIndex;
uniform float shadowFactor;

float map(float value, float min1, float max1, float min2, float max2) {
  return min2 + (value - min1) * (max2 - min2) / (max1 - min1);
}

float screen(float a, float b) {
  return 1.0 - ((1.0 - a) * (1.0 - b));
}

float distSquared( vec3 A, vec3 B ) {
    vec3 C = A - B;
    return dot( C, C );
}

vec3 upvec = vec3(0.0,1.0,0.0);

`;

/** `ji` — DriftmasMidlineGenerator.13fc1bad.js:1370-1551.
 */
export const ji = `

vec4 wPos = modelMatrix * vec4( position, 1.0 );

vFresnelPos = wPos.xyz;
vFresnelNorm = normalize( vec3( vec4( normal, 0.0) * modelMatrix ) );

height = wPos.y;

// Set UVs from world pos
vUv.x = wPos.x / 10.0;
vUv.y = wPos.z / 10.0;

vUUv.x = vUv.x / 8.0;
vUUv.y = vUv.y / 8.0;

// 0 is perfectly flat, 1 is 90 degrees
steepness = 1.0 - dot(normal, upvec);
steepness = clamp(steepness * 1.8, 0.0, 1.0); // was multiplied by 2 before..?

vWv.x = wPos.x / wuvSize;
vWv.y = wPos.z / wuvSize;

vWWv.x = vWv.x / 8.0;
vWWv.y = vWv.y / 8.0;

vRoadUv = roadUv;

vSnowDepth = snowDepth;


//// GET FADES

float fade0 = texture2D(fadeFine, vWv).r;
float fade1 = texture2D(fadeFine, vWWv).r;



//// HEATHER

// vHeather = smoothstep(0.4, 1.0, ((height + fade1 * 350.0) - 60.0) / 500.0);

// vHeather *= screen(fade1, fade0);

// vHeather = smoothstep(0.3, 0.6, vHeather);




//// GRASSES

float heightVal = min(1.0, max(0.0, (height - (20.0 + fade1 * 40.0))/160.0));

vLightGrass = min(1.0, heightVal * (fade0 + heightVal * 0.5));

// Keep it green close to road?
// if(roadProximity > 0.0 && roadProximity < 0.5 + fade1) {
  // vLightGrass *= roadProximity / (0.5 + fade1);
  // vHeather *= roadProximity / (0.5 + fade1);
// }

vDarkGrass = min(max(0.0,(fade1 - 0.25) * 2.0), 1.0);

// Variable heather tex?
// if(vHeather > 0.2) {
//   vDarkGrass = min(1.0, (vHeather - 0.2) * 2.0) * fade1;
//   vLightGrass = 1.0 - vDarkGrass;
// }


//// ROAD PROX

roadProx = roadProximity;

// Prevent rocks forming below the road, e.g. at bridges.
// Not perfect...
if(roadProx < 0.0) {
  steepness = 0.0;
  // vHeather = 0.0;
}



//// SHADOW

vShadow = min(1.0, treeMask * min(1.0, max(0.0, height / 4.0)));


//// TREE MASK

vTreeMask = vShadow;

if(vTreeMask > 0.1) {
  vTreeMask = max(0.2, vTreeMask);
} else {
  vTreeMask = 0.0;
}

if(roadProx > 0.0 && roadProx < 2.0) {
  vTreeMask *= roadProx / 2.0;
} else if(roadProx < 0.0) {
  vTreeMask = 0.0;
}

// Experimenting with displacement map
if(roadProx > 1.0 && roadProx < 13.0) {

  float inn = abs(roadProx - 7.0) / 6.0;
  float intensity = 1.0 - inn * inn;

  transformed += normalize( objectNormal ) * ( (texture2D( displacementMap, vWv ).x - 0.6) * steepness * 3.0 ) * intensity;
}

//// MV POSITION

vec4 mvPosition = modelViewMatrix * vec4( transformed, 1.0 );

//// OVERLAP SINK

// TODO Use actual distance probably?

//// Curvature
// float ddist = -mvPosition.z;
// float ssink = ddist / 1000.0;
// ssink *= ssink;
// transformed.y -= ssink * 50.0;
// // Recalc mvPosition
//   mvPosition = modelViewMatrix * vec4( transformed, 1.0 );

if(overlap > 0.0) {

    float overlapDist = overlap - vehicleIndex;

    if(overlapDist > 0.0) {

      if(overlapDist < sinkDist) {

          float halfSinkDist = sinkDist * 0.75;

          if(overlapDist < halfSinkDist) {
            transformed.y -= 20.0;
          } else {
            transformed.y -= 20.0 * (sinkDist - overlapDist) / (sinkDist - halfSinkDist);
          }
      }

    } else {

      float fSinkDist = -sinkDist/2.0;

      if(overlapDist > fSinkDist) {

        float halfSinkDist = fSinkDist / 2.0;

        if(overlapDist > halfSinkDist) {
          transformed.y -= 20.0;
        } else {
          transformed.y -= 20.0 * (fSinkDist - overlapDist) / halfSinkDist;
        }

      }

    }

    // Recalc mvPosition
    mvPosition = modelViewMatrix * vec4( transformed, 1.0 );
}

gl_Position = projectionMatrix * mvPosition;

vCamDepth = -mvPosition.z;

// vLightGrass = 0.0;
// vDarkGrass = 0.0;

 vShadow *= shadowFactor;

//  // Fake sun angle in ground only
//  vNormal += vec3(1.0,0.0,0.0);
//  vNormal = normalize(vNormal);

`;

/** `Vi` — DriftmasMidlineGenerator.13fc1bad.js:1552-1618.
 */
export const Vi = `

varying float height;
varying float steepness;
varying float roadProx;
varying float vTreeMask;
varying vec2 vUv;
varying vec2 vUUv;
varying vec2 vWv;
varying vec2 vWWv;
varying float vLightGrass;
varying float vDarkGrass;
varying float vHeather;
varying float vShadow;
varying float vCamDepth;
varying vec2 vRoadUv;
varying float vSnowDepth;

uniform int seasonIndex;

uniform sampler2D grassMap;
uniform sampler2D sandMap;
uniform sampler2D rockMap;
uniform sampler2D rockMapBump;
uniform sampler2D gravelMap;
uniform sampler2D forestMap;
uniform sampler2D heatherMap;

uniform sampler2D fadeFine;

uniform vec3 roadCol;

uniform vec3 grassColA;
uniform vec3 grassColB;
uniform vec3 peakColA;
uniform vec3 peakColB;

uniform vec3 fieldDiscolouration;

uniform float radiance;

vec4 rockTex;

// Depth is like how hard the transition is
vec4 terrainBlend(vec4 tx1, float w1, vec4 tx2, float w2, float depth) {

  // Perform the blending

  float ma = max(tx1.a + w1, tx2.a + w2) - depth;
  float b1 = max(tx1.a + w1 - ma, 0.0);
  float b2 = max(tx2.a + w2 - ma, 0.0);

  return ((tx1 * b1) + (tx2 * b2)) / (b1 + b2);
}

// the ws are the height of that texture; biggest w wins
// The depth is the transition between them? maybe?

// The height goes in the alpha channel of the textures 1 and 2
// the w is the weight? the weight should be the transition?
// depth is.. I don't know, a weird offset? No idea tbh

float screen(float a, float b) {
  return 1.0 - ((1.0 - a) * (1.0 - b));
}

`;

/** `Xi` — DriftmasMidlineGenerator.13fc1bad.js:1619-1932.
 */
export const Xi = `

// if(vFresnelPos.y < 0.0) {
//   discard;
// }

// TODO Pack multiple resolutions into one to prevent this nonsense
float fade0 = texture2D(fadeFine, vUv).r;
float fade1 = texture2D(fadeFine, vUUv).r;
float fade2 = texture2D(fadeFine, vWv).r;

//// PREP MAP

vec4 texelColor = texture2D( grassMap, vUv );

//// SCALED TEXTURE

float blendVal = fade2 * texture2D( heatherMap, vWv*2.0 ).r * (0.5 + vLightGrass);

float depthLerp = 0.0;
if(vCamDepth > 500.0) {
  depthLerp = 1.0;
} else {
  depthLerp = 0.5 + (vCamDepth / 2.0) / 500.0;
}

texelColor *= 1.0 - (blendVal * depthLerp);

//// GRASS BASE

// Blend them into two colours

float grassBlend = (screen(fade1, fade0) + vDarkGrass) / 2.0;

vec3 grassCol = mix(
  mix(grassColA, grassColB, grassBlend),
  mix(peakColA, peakColB, grassBlend),
  vLightGrass
);

//// APPLY GRASS COLOUR

texelColor.rgb *= grassCol;


//// LIMIT TO AVOID PIXELLY NONSENSE

texelColor.r = max(0.0, min(1.0, texelColor.r));
texelColor.g = max(0.0, min(1.0, texelColor.g));
texelColor.b = max(0.0, min(1.0, texelColor.b));

//// HEATHER


// if(vHeather > 0.0) {

//   vec4 heatherCol = texture2D(heatherMap, vUv);

//   if(vCamDepth > 0.0) {
//     float depthLerp = 0.0;
//     if(vCamDepth > 500.0) {
//       depthLerp = 1.0;
//     } else {
//       depthLerp = (vCamDepth - 0.0) / 500.0;
//     }
//     heatherCol = mix(heatherCol, texture2D( heatherMap, vWv ), depthLerp * 0.5);
//   }

//   heatherCol = mix(texelColor, heatherCol, min(1.0, vHeather));

//   heatherCol.a = heatherCol.r;
//   texelColor.a = texelColor.g;
//   texelColor = terrainBlend(
//       texelColor,
//       1.0 - vHeather,
//       heatherCol,
//       vHeather,
//       0.5
//   );

// }


//// TREE MASK

vec4 forestCol = texture2D(forestMap, vUv);
forestCol.a = forestCol.r * 2.0 * fade2;
forestCol.rgb *= grassCol;

float fTreeMask = min(1.0, vTreeMask);

if(fTreeMask > 0.0) {
  // texelColor.a = texelColor.g - 0.2;
  texelColor = terrainBlend(
    texelColor,
    1.0-fTreeMask,
    forestCol,
    fTreeMask,
    0.1 + (1.0 - fTreeMask) * fade0 * 0.9
  );
  // texelColor = mix(texelColor, forestCol, fTreeMask);

  texelColor.a = 1.0;
}


//// SAND BLEND

// float vHeight = height + min(1.0, height+0.5) * (fade2 * 2.0 + (fade0 + fade2) * 0.5);

// if(vHeight < 4.0) {

//   float dark = 1.0;

//   if(vHeight < 0.0) {
//     texelColor = texture2D(sandMap, vUv) * 0.75;
//   } else {

//     if(vHeight < 2.0) {

//       // Darken toward water
//       dark = min(dark, 1.0 - (2.0 - vHeight) / 8.0);

//     } else if(vHeight > 2.5) {

//       // Darken into the grass
//       dark = 1.0 - (vHeight-2.5) / 2.0;

//     }

//     // Lerp from grass to thingy
//     float lerp = max(0.0, (vHeight - 1.0) / 3.0);

//     vec4 sandCol = texture2D(sandMap, vUv);

//     texelColor.a = texelColor.r;

//     sandCol.a = sandCol.r;

//     // Apply shading based on water/grass proximity
//     sandCol.rgb *= dark;

//     texelColor = terrainBlend(
//       texelColor,
//       lerp,
//       sandCol,
//       1.0 - lerp,
//       0.05
//     );


//     // texelColor = mix(texture2D(sandMap, vUv) * dark, texelColor, height / 4.0);

//     // texelColor = terrainBlend(
//     //   texture2D(sandMap, vUv) * dark,
//     //   dark,
//     //   texelColor,
//     //   texelColor.g,
//     //   height / 4.0
//     // );
//   }
// }

//// ROADSIDE GRAVEL/SURFACE

//// ROAD SURFACE?

if(roadProx < -1.0) {

    // Note, abusing gravelMap for this purpose
    // Will have to be a one-off for Driftmas

    vec4 roadSurface = texture2D(gravelMap, vRoadUv);

    // Colourise it like grass
    roadSurface.rgb *= grassCol;

    texelColor = mix(
      texelColor,
      roadSurface,
      min(1.0, -(roadProx+1.))
    );
}

// Blend into slush texture with snow height?
if(roadProx < 0.0 && vSnowDepth < 0.1) {
  float slushFactor = 1.0 - vSnowDepth / 0.1;

  vec4 slushColour = texture2D(sandMap, vRoadUv);

  texelColor = mix(
    texelColor,
    slushColour,
    slushFactor
  );
  // texelColor.rgb = vec3(slushFactor);
}

// if(seasonIndex < 3) {

//   if(roadProx < -0.2 && (vCamDepth > 100.0 || seasonIndex != 2)) {

//     texelColor.rgb = roadCol;

//   } else if(roadProx != 0.0 && roadProx < 0.3 * fade0) {

//     float rp = roadProx / (0.3 * fade0);

//     // Mix into forest colour if we're under trees
//     if(seasonIndex == 2 && vShadow > 0.0) {

//       texelColor = mix(

//         mix(texture2D(gravelMap, vUv*2.0), forestCol, min(1.0, vShadow * 2.0)),

//         texelColor,
//         smoothstep(
//           rp + 0.35,
//           rp - 0.35,
//           1.0 - texelColor.g
//         )
//       );

//     } else {
//       texelColor = mix(
//         texture2D(gravelMap, vUv*2.0),
//         texelColor,
//         smoothstep(
//           rp + 0.35,
//           rp - 0.35,
//           1.0 - texelColor.g
//         )
//       );
//     }

//   }

// }


//// STEEPNESS CLIFF

vec4 nearRockTex = texture2D(rockMap, vUv);
vec4 midRockTex = texture2D(rockMap, vUUv);
vec4 farRockTex = texture2D(rockMap, vWv);

float nearRockA = texture2D(rockMapBump, vUv).r;
float nearRockB = texture2D(rockMapBump, vUUv).r;
float nearRockC = texture2D(rockMapBump, vWv).r;

float nearBlend = min(max((vCamDepth - 30.0) / 120.0, 0.0), 1.0);
float farBlend = min(max((vCamDepth - 150.0) / 400.0, 0.0), 1.0);

float nearRockAlpha = nearRockA * (1.0 - nearBlend) + nearBlend * nearRockB;
nearRockAlpha = nearRockAlpha * (1.0 - farBlend) + farBlend * nearRockC;

// Failed blend tests
// float nearRockAlpha = min(nearRockA, min(nearRockB, nearRockC));
// float nearRockAlpha = (1.0 - nearRockA) * (1.0 - nearRockB) * (1.0 - nearRockC);

rockTex = mix(
  mix(
    nearRockTex,
    midRockTex,
    nearBlend
  ),
  farRockTex,
  farBlend
);

// Gradual distance-based blend
rockTex.a = nearRockAlpha;

// Simpler blend
// if(roadProx == 0.0) {
// } else {
//   float rockTexMix = min(max(0.0, (roadProx - 8.0) / 8.0), 1.0);  
//   rockTex.a = texture2D(rockMapBump, vUv).r * (1.0 - rockTexMix) + texture2D(rockMapBump, vWv).r * rockTexMix;
// }

// Blend according to steepness etc.
texelColor.a = 0.2 + fade2 * 0.2;

// Lower steep blend is more snow?
float steepBlend = 1.0 - clamp(steepness * 0.35, 0.0, 0.35); // Reduce steepess factor to reduce rockiness
// Reduce the depth value to increase sharp transition from snow to rock
texelColor = terrainBlend(texelColor, steepBlend, rockTex, (1.0 - steepBlend), 0.08);
texelColor.a = 1.0;

//// PREP EMISSIVE?

// NOTE this must match the grass sprites. Ideally share a chunk?


totalEmissiveRadiance = texelColor.rgb * radiance;

//// FINAL COMPOSITION

diffuseColor *= texelColor;

// DEBUG COLOURS
// diffuseColor = vec4(vHeather, vCurvature, 0.0, 1.0);
// diffuseColor.rgb = vNormal.rgb;

// Clamp to reduce glittering pixels? Needs a better fix though... this is a last resort

// diffuseColor.r = min(max(0.0, diffuseColor.r), 1.0);
// diffuseColor.g = min(max(0.0, diffuseColor.g), 1.0);
// diffuseColor.b = min(max(0.0, diffuseColor.b), 1.0);

// diffuseColor.rgb = vec3(fTreeMask);


`;

/** `qe` — DriftmasMidlineGenerator.13fc1bad.js:4064-4067.
 */
export const qe = `
    varying vec3 vFresnelPos;
    varying vec3 vFresnelNorm;
`;

/** `Je` — DriftmasMidlineGenerator.13fc1bad.js:4073-4080.
 */
export const Je = `

    uniform float fresnelIntensity;

    varying vec3 vFresnelPos;
    varying vec3 vFresnelNorm;

`;

/** `$e` — DriftmasMidlineGenerator.13fc1bad.js:4081-4116.
 */
export const $e = `
    float fresnel = 1.0 - max( 0.0, dot( normalize(cameraPosition - vFresnelPos), vFresnelNorm ) );

    if(fresnel > 0.75) {

        // Highlights

        fresnel = (fresnel - 0.75) * 4.0;
        fresnel *= fresnel * fresnel;

        diffuseColor.rgb *= 1.0 + fresnel * fresnelIntensity * (1.0 - vShadow);

    } else {

        // Lowlights

        // fresnel = 1.0 - max(0.0, (fresnel - 0.25) * 2.0);

        fresnel = 1.0 - fresnel * 1.3333;

        // fresnel *= fresnel;

        fresnel *= min(1.0, fresnelIntensity); // TODODM Limit the dark fresnel effect assuming snow
        

        if(fresnel > 0.25) {
            fresnel = 0.25 + (fresnel - 0.25) * 0.5;
            if(fresnel > 0.5) {
                fresnel = 0.5;
            }
        }

        diffuseColor.rgb *= 1.0 - fresnel;

    }
`;
