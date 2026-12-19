// Generated from the recovered bundle by a one-off script, `gen-ow-shader-ts.py` (not kept in the repository).
// Source: SettingsManager.a31845d6.js (slowroads.io v2.4.0), read as text only.
// Do not edit by hand: this is generated output. Module "terrain".

/** Recovered `eh` — SettingsManager.a31845d6.js:16183. */
export const terrainVertexPars = `

attribute float roadProximity;
attribute float curvature;
attribute float overlap;
attribute vec2 wuv;
attribute vec2 roadUv;

varying float height;
varying float steepness;
varying float roadProx;
varying float vCurvature;
varying vec2 vUv;
varying vec2 vUUv;
varying vec2 vWv;
varying vec2 vWWv;
varying vec2 vRoadUv;
varying float hasRoadProx;
varying float vCamDepth;

varying vec3 vFresnelPos;
varying vec3 vFresnelNorm;

uniform sampler2D displacementMap;
uniform sampler2D fadeFiner;
uniform float sinkDist;
uniform float vehicleIndex;

float wuvSize = 150.0;

float remap(float value, float min1, float max1, float min2, float max2) {
  return min2 + (value - min1) * (max2 - min2) / (max1 - min1);
}

vec3 upvec = vec3(0.0,1.0,0.0);

`;

/** Recovered `ih` — SettingsManager.a31845d6.js:16220. */
export const terrainVertexMain = `

vec4 wPos = modelMatrix * vec4( position, 1.0 );
height = wPos.y;

vFresnelPos = wPos.xyz;
vFresnelNorm = normalize( vec3( vec4( normal, 0.0) * modelMatrix ) );

vUv.x = wPos.x / 10.0;
vUv.y = wPos.z / 10.0;

vUUv.x = vUv.x / 10.0;
vUUv.y = vUv.y / 10.0;

vRoadUv = roadUv;

// 0 is perfectly flat, 1 is 90 degrees
steepness = 1.0 - dot(normal, upvec);
steepness = clamp(steepness * 4.0, 0.0, 1.0);

// Anything up to 0.8 is 1
// 0.8 down to 0.6
// 0.6 and under is 0

// steepness = 1.0 - clamp((steepness - 0.6) / 0.2, 0.0, 1.0);
// steepness = 1.0 - map(steepness, 0.2, 0.7, 0.0, 1.0);

// steepness = 1.0 - steepness;//clamp((steepness * 2.0), 0.0, 1.0);
// steepness = map(steepness, 0.0, 1.0, 0.3, 0.7);

if(roadProximity < 0.0) {
  roadProx = -roadProximity * 2.0;
  steepness = 0.0;
} else {
  roadProx = 0.0;
}

hasRoadProx = step(0.00001, abs(roadProximity));
// roadProx = roadProximity;

// This is done in the nearcell processing, not here
// if(roadProx > -1.0) {
//   transformed.y += texture2D( fadeFiner, vUv ).r * 0.1;
// }

// MAGIC NUMBERS TO BE TWEAKED BASED ON HEIGHT PARAMETERS
if(curvature > 0.0) {
    vCurvature = min(1.0, curvature * 10.0);
} else {
    vCurvature = max(-1.0, curvature * 10.0);
}

// TODO PASS IN SCALE AS UNIFORM
vWv.x = wPos.x / wuvSize;
vWv.y = wPos.z / wuvSize;

vWWv.x = vWv.x / 10.0;
vWWv.y = vWv.y / 10.0;

// Experimenting with displacement map
if(hasRoadProx > 0.5) {
  float intensity = clamp((16.0 - abs(roadProximity)) / 6.0, 0.0, 1.0);
  transformed += normalize( objectNormal ) * ( (texture2D( displacementMap, vUUv / 4.0 ).x - 0.4) * steepness ) * intensity;
}

//// MV POSITION

vec4 mvPosition = modelViewMatrix * vec4( transformed, 1.0 );

//// OVERLAP SINK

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

vCamDepth = -mvPosition.z;

gl_Position = projectionMatrix * mvPosition;

`;

/** Recovered `sh` — SettingsManager.a31845d6.js:16335. */
export const terrainFragmentPars = `

varying float height;
varying float steepness;
varying float roadProx;
varying float vCurvature;
varying vec2 vUv;
varying vec2 vUUv;
varying vec2 vWv;
varying vec2 vWWv;
varying vec2 vRoadUv;
varying float hasRoadProx;
varying float vCamDepth;

varying vec3 vFresnelPos;
varying vec3 vFresnelNorm;

uniform sampler2D surfaceMap;
uniform sampler2D surfaceBump;
uniform sampler2D shaleMap;
uniform sampler2D shaleBump;
uniform sampler2D rockMap;
uniform sampler2D rockBump;
uniform sampler2D cliffMap;
uniform sampler2D cliffBump;
uniform sampler2D roadBaseMap;
uniform sampler2D fadeRockMap;
uniform sampler2D fadeFiner;
uniform float fresnelIntensity;

uniform sampler2D roadMask;

uniform vec4 colA;
uniform vec4 colB;
uniform vec4 colC;
uniform vec4 colRoad;
uniform vec4 colCliff;

vec4 terrainBlend(vec4 tx1, float w1, vec4 tx2, float w2, float depth) {
  // Perform the blending
  float ma = max(tx1.a + w1, tx2.a + w2) - depth;
  float b1 = max(tx1.a + w1 - ma, 0.0);
  float b2 = max(tx2.a + w2 - ma, 0.0);

  return ((tx1 * b1) + (tx2 * b2)) / (b1 + b2);
}

float remap(float value, float min1, float max1, float min2, float max2) {
    return min2 + (value - min1) * (max2 - min2) / (max1 - min1);
  }


`;

/** Recovered `ah` — SettingsManager.a31845d6.js:16388. */
export const terrainFragmentMain = `

vec4 texelColor = texture2D( surfaceMap, vUv );

float noiseVal = texture2D(cliffBump, vWv).r;

// Prep textures ahead of blending
vec4 shaleTex = texture2D(shaleMap, vUv) * colC;
vec4 rockTex = texture2D(rockMap, vUv) * colC;
vec4 roadTex = texture2D(surfaceMap, vUv) * colRoad;
vec4 cliffTex = texture2D(cliffMap, vUv);


// Get our fades at different scales
float fade0 = texture2D( fadeRockMap, vUv ).r;
float fade1 = texture2D( fadeRockMap, vWv ).r;
float fade2 = texture2D( fadeRockMap, vWWv ).r;

// Set alphas from maps etc.
float rockFade = texture2D(rockBump, vWv).r;
rockTex.a = texture2D(rockBump, vUv).r;
cliffTex.a = texture2D(cliffBump, vUv).r;

shaleTex.a = texture2D(shaleBump, vUv).r;
roadTex.a = cliffTex.a;

float roadProx2 = 1.0 - max(0.0, min(1.0, roadProx*0.25));

float w;

//// SAND/SURFACE

texelColor *= mix(colA, colB, 0.5 * steepness + max(0.0, vCurvature * 0.5));//max(steepness, vCurvature));// * (1.0 - (vCurvature + 1.0) / 2.0));

//// SHALE

if(vCurvature >= fade2) {
  w = (vCurvature - fade2 * fade1) * roadProx2;

  if(fade1 > 0.5) {
    w *= 1.0 - (fade1 - 0.5) * 2.0;
  }

  w = min(0.6, w);
  texelColor.a = 0.5;
  texelColor = terrainBlend(texelColor, 1.0 - w, shaleTex, w, 0.1);
} else if(fade2 > 0.25) {
  w = (fade2 - 0.25) * roadProx2;
  texelColor = terrainBlend(texelColor, 1.0 - w, shaleTex, w, 0.1);
}

//// ROCK OUTCROPS

w = max(-0.8, ((vCurvature - fade2) * max(0.5, fade1))) * roadProx2;
rockTex.a -= rockFade;

if(w < 0.0) {
  texelColor.a = 0.25 + fade2; //max(0.75, fade1);
  texelColor = terrainBlend(texelColor, 1.0+w, rockTex, -w, 0.2);
} else if(fade1 > 0.5) {
  texelColor.a = 0.25 + fade2;
  w = (fade1 - 0.5) * 2.0;
  texelColor = terrainBlend(texelColor, 1.0-w, rockTex, w, 0.2);
}

//// CLIFFS

if(steepness > 0.1) {

  vec4 cliffA = texture2D(cliffMap, vUv);
  vec4 cliffB = texture2D(cliffMap, vUUv);
  cliffA *= 0.25 + cliffB.r * 1.5;
  cliffTex = mix(
    cliffA,
    cliffB,
    saturate((vCamDepth - 20.0) / 130.0) // Blend by proximity
  );
  
  // Gradual distance-based blend
  cliffTex.a = texture2D(cliffBump, vUv).r * texture2D(cliffBump, vUUv).r;
  
  // Blend according to steepness etc.
  texelColor.a = 0.4 + fade2 * 0.2;
  
  // Lower steep blend is more snow?
  float steepBlend = (1.0 - steepness) * 0.7;// * cliffTex.r; // Reduce steepBlend factor to increase rockiness

  // Apply colour
  cliffTex.rgb *= colCliff.rgb;

  // Reduce the depth value to increase sharp transition from snow to rock
  texelColor = terrainBlend(texelColor, steepBlend, cliffTex, (1.0 - steepBlend), 0.1);
  texelColor.a = 1.0;
}


//// ROAD PROXIMITY

// Subtract to make it narrower

if(roadProx > 0.0) {
  
if( roadProx - roadTex.a - fade0 - fade1 - fade2 > 0.0) {
  
float rp = roadProx - fade1 - fade2 - fade1 - roadTex.a * 2.0;

    rp = min(1.0, rp/2.0);

    texelColor = mix(texelColor, roadTex, rp);
  }
}

if(roadProx > 1.0) {
  vec4 roadMaskCol = texture2D(roadMask, vRoadUv);
  texelColor.rgb *= 1.0 - roadMaskCol.r * 0.5;
}


texelColor.a = 1.0;


//// NOISE

float depthVal = max(0.5, saturate((vCamDepth - 50.0) / 500.0));

texelColor.rgb *= 1.0 - depthVal * texture2D(cliffBump, vWWv).r * 0.6 * (1.0 - (vCurvature + 1.0) / 2.0);

diffuseColor *= texelColor;

//// FRESNEL?

// Need to dot the normal against the camera direction from this pixel
// This is a bit expensive, save it for higher detail settings?

  float fresnel = 1.0 - max( 0.0, dot( normalize(cameraPosition - vFresnelPos), vFresnelNorm ) );
  
  float lightFresnel = max(0.0, (fresnel - 0.75)) * 4.0;
  lightFresnel *= lightFresnel;
  lightFresnel *= fresnelIntensity;
  lightFresnel *= 0.25 + 0.75 * noiseVal;
  
  float darkFresnel = 1.0 - min(1.0, fresnel * 1.3333);
  darkFresnel *= fresnelIntensity;
  darkFresnel = 0.25 + min(0.25, max(0.0, darkFresnel - 0.25) * 0.5);

  diffuseColor.rgb *= 1.0 + lightFresnel - darkFresnel;

`;
