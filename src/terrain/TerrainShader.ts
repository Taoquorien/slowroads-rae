// Generated from the recovered bundle by a one-off script, `extract-terrain-shader.mjs` (not kept in the repository).

// GLSL chunks recovered verbatim from DevMidlineGenerator.7013ef99.js (the
// game's terrain material `F`, lines 16850-17470 and the shared
// `lights_fragment_begin_shadow` chunk `Ju`). `cameraPosition` in the fresnel
// body is redirected to `terrainCameraPos` because three r155 does not upload
// the built-in camera uniform for Lambert materials.

export const TERRAIN_VERTEX_PARS = `

attribute float roadProximity;
attribute float treeMask;
attribute float overlap;
attribute float fieldCol;

varying float height;
varying float steepness;
varying float roadProx;
varying float hasRoadProx;
varying float vTreeMask;
varying vec2 vUv;
varying vec2 vUUv;
varying vec2 vWv;
varying vec2 vWWv;
varying float vLightGrass;
varying float vDarkGrass;
varying float vField;
varying float vHeather;
varying float vShadow;
varying float vCamDepth;

float wuvSize = 500.0;

uniform sampler2D displacementMap;
uniform sampler2D fadeFine;
uniform float sinkDist;
uniform float vehicleIndex;
uniform float shadowFactor;
uniform int seasonIndex;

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

export const TERRAIN_VERTEX_BODY = `

vec4 wPos = modelMatrix * vec4( position, 1.0 );

vFresnelPos = wPos.xyz;
vFresnelNorm = normalize( vec3( vec4( normal, 0.0) * modelMatrix ) );

height = wPos.y;

// Set UVs from world pos
vUv.x = wPos.x / 10.0;
vUv.y = wPos.z / 10.0;

vUUv.x = vUv.x / 10.0;
vUUv.y = vUv.y / 10.0;

// 0 is perfectly flat, 1 is 90 degrees
steepness = 0.98 - dot(normal, upvec);
steepness = clamp(steepness * 1.4, 0.0, 1.0); // was multiplied by 2 before..?

vWv.x = wPos.x / wuvSize;
vWv.y = wPos.z / wuvSize;

vWWv.x = vWv.x / 8.0;
vWWv.y = vWv.y / 8.0;

//// GET FADES

float fade0 = texture2D(fadeFine, vWv).r;
float fade1 = texture2D(fadeFine, vWWv).r;

// Reduce  vWWv for more utility in the fragment shader
vWWv *= 2.0;

//// HEATHER

vHeather = smoothstep(0.4, 1.0, ((height + fade1 * 350.0) - 60.0) / 500.0);

vHeather *= screen(fade1, fade0);

vHeather = smoothstep(0.3, 0.6, vHeather);


//// GRASSES

float heightVal = min(1.0, max(0.0, (height - (30.0 + fade1 * 40.0))/150.0));

vLightGrass = min(1.0, heightVal * (fade0 + heightVal * 0.5));

// Keep it green close to road?
if(roadProximity > 0.0 && roadProximity < 0.5 + fade0) {

  vHeather *= roadProximity / (0.5 + fade0);

  if(seasonIndex < 3) {
    vLightGrass *= roadProximity / (0.5 + fade0);
  }
}  

vDarkGrass = min(max(0.0,(fade1 - 0.25) * 2.0), 1.0);

vField = fieldCol;

//// ROAD PROX

roadProx = roadProximity;
// Not safe but sets a flag for the frag shader to exit road-relative shading
hasRoadProx = step(0.00001, abs(roadProximity));

// Prevent rocks forming below the road, e.g. at bridges.
float underRoadFactor = 1.0 - step(0.000001, -roadProx);
steepness *= underRoadFactor;
vHeather *= underRoadFactor;

// if(roadProx < 0.0) {
//   steepness = 0.0;
//   vHeather = 0.0;
// }


//// SHADOW

vShadow = min(1.0, treeMask * min(1.0, max(0.0, height / 4.0)));


//// TREE MASK

vTreeMask = vShadow;

if(vTreeMask > 0.1) {
  vTreeMask = max(0.2, vTreeMask);
} else {
  vTreeMask = 0.0;
}

// Road-dependent factors
if(hasRoadProx > 0.5) {

  vTreeMask *= clamp(roadProx / 2.0, 0.0, 1.0);

  float intensity = clamp((16.0 - roadProx) / 6.0, 0.0, 1.0);

  intensity *= 0.8; // Scale it a bit

  transformed += normalize( objectNormal ) * ( (texture2D( displacementMap, vUUv ).x - 0.4) * min(1.0, steepness * 3.0) ) * intensity;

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

`;

export const TERRAIN_FRAGMENT_PARS = `

varying float height;
varying float steepness;
varying float roadProx;
varying float hasRoadProx;
varying float vTreeMask;
varying vec2 vUv;
varying vec2 vUUv;
varying vec2 vWv;
varying vec2 vWWv;
varying float vLightGrass;
varying float vDarkGrass;
varying float vField;
varying float vHeather;
varying float vShadow;
varying float vCamDepth;

uniform int seasonIndex;

uniform sampler2D grassMap;
uniform sampler2D sandMap;
uniform sampler2D rockMap;
uniform sampler2D rockMapBump;
uniform sampler2D gravelMap;
uniform sampler2D forestMap;
uniform sampler2D heatherMap;

uniform sampler2D detailNearMap;
uniform sampler2D detailFarMap;
uniform sampler2D grassVariationMap;

uniform sampler2D fadeFine;

uniform vec3 roadCol;

uniform vec3 grassColA;
uniform vec3 grassColB;
uniform vec3 peakColA;
uniform vec3 peakColB;

uniform vec3 fieldDiscolouration;

uniform float radiance;

vec4 rockTex;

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

export const TERRAIN_FRAGMENT_BODY = `

float fade0 = texture2D(fadeFine, vUv).r;
float fade1 = texture2D(fadeFine, vUUv).r;
float fade2 = texture2D(fadeFine, vWv).r;

//// PREP MAP

vec4 texelColor = texture2D( grassMap, vUv );
//// DETAIL TEXTURING

float blendVal  = (1.0 - texture2D( detailFarMap, vWWv ).r);
float blendValB = (1.0 - texture2D( detailFarMap, vWv ).r);
float blendValC = (1.0 - texture2D( detailFarMap, vUUv).r);


blendValB = screen(blendValC, blendValB);
blendValB *= min(1.0, blendVal * 10.0);

// Reduce on winter?
if(seasonIndex == 3) {
  blendValB *= 0.7;
}

// Elevation alteration to large-scale blend
blendVal *= (0.6 + 0.4 * vLightGrass);

// Enhance the distant intensity relative to medium/close range
blendVal *= 2.0;

// Blend from large-scale to medium-scale
float depthLerpFar = saturate(vCamDepth / 800.0);
blendVal = blendVal * depthLerpFar + (1.0 - depthLerpFar) * blendValB;

// Large-scale texture toned down for fields
float fieldFactor = ceil(abs(vField));
// blendVal *= 1.0 - fieldFactor * 0.25;

// Depth for far
blendVal *= saturate(0.4 + 0.6 * (vCamDepth / 300.0));

// Dotty noisy...
blendVal += (1.0 - texture2D( detailNearMap, vUUv ).r ) * (0.7 + vLightGrass * 0.3);

//// GRASS COLOUR MIX

// Blend them into two colours

float variationVal = texture2D(grassVariationMap, vWWv).r - 0.5;
float closeVariation = ((1.0 - texture2D(grassVariationMap, vWv).r) - 0.5);

float grassBlend = (screen(fade1, fade0) + vDarkGrass) / 2.0;

// Square for more effect?
grassBlend = grassBlend * grassBlend;

grassBlend = saturate(grassBlend + variationVal + closeVariation);

float lightGrassFactor = saturate(vLightGrass + variationVal - closeVariation);

// Colour the grass tips versus base
lightGrassFactor = saturate(lightGrassFactor * 2.0 * texelColor.r);

vec3 grassCol = mix(
  mix(grassColA, grassColB, grassBlend),
  mix(peakColA, peakColB, grassBlend),
  lightGrassFactor
);

//// APPLY GRASS COLOUR

texelColor.rgb *= grassCol;

//// FIELDS

if(vField != 0.0) {

  // Rough lines using noise
  // Note that we step on vField for simplicity - should consider a separate varying for field mow dir though
  float fadeField = texture2D(
    fadeFine,
    vec2(
      vWv.x * 2.0 * step(0.001, vField),
      vWv.y * 2.0 * (1.0 - step(0.001, vField))
    )
  ).r;

  texelColor.rgb += vField * fieldDiscolouration * fadeField;

}

//// HEATHER


if(vHeather > 0.0) {

  vec4 heatherCol = texture2D(heatherMap, vUv);

  float depthLerp = 0.25 + 0.75 * min(1.0, vCamDepth / 400.0);
  heatherCol = mix(heatherCol, texture2D( heatherMap, vWv ), depthLerp);
  
  heatherCol = mix(texelColor, heatherCol, min(1.0, vHeather));
  heatherCol.a = heatherCol.r;
  texelColor.a = texelColor.g;
  texelColor = terrainBlend(
      texelColor,
      1.0 - vHeather,
      heatherCol,
      vHeather,
      0.1
  );
  
}
  
// Apply detail texture
texelColor *= 1.0 - blendVal;


//// TREE MASK

vec4 forestCol = texture2D(forestMap, vUv);
forestCol.a = forestCol.r * 2.0 * fade2;

float fTreeMask = min(1.0, vTreeMask);

if(fTreeMask > 0.0) {

  texelColor = terrainBlend(
    texelColor,
    1.0-fTreeMask,
    forestCol,
    fTreeMask,
    0.1 + (1.0 - fTreeMask) * fade0 * 0.9
  );

  texelColor.a = 1.0;
}


//// SAND BLEND

float vHeight = height + min(1.0, height+0.5) * (fade2 * 2.0 + (fade0 + fade2) * 0.5);

if(vHeight < 4.0 && seasonIndex < 3) {

  float dark = 1.0;

  if(vHeight < 0.0) {
    texelColor = texture2D(sandMap, vUv) * 0.75;
  } else {

    if(vHeight < 2.0) {

      // Darken toward water
      dark = min(dark, 1.0 - (2.0 - vHeight) / 4.0);

    } else if(vHeight > 2.5) {

      // Darken into the grass
      dark = 1.0 - (vHeight-2.5) / 2.0;

    }

    // Lerp from grass to thingy
    float lerp = max(0.0, (vHeight - 1.0) / 3.0);

    vec4 sandCol = texture2D(sandMap, vUv);

    texelColor.a = texelColor.r;

    sandCol.a = sandCol.r;

    // Apply shading based on water/grass proximity
    sandCol.rgb *= dark;

    texelColor = terrainBlend(
      texelColor,
      lerp,
      sandCol,
      1.0 - lerp,
      0.05
    );

    // texelColor = mix(texture2D(sandMap, vUv) * dark, texelColor, height / 4.0);

    // texelColor = terrainBlend(
    //   texture2D(sandMap, vUv) * dark,
    //   dark,
    //   texelColor,
    //   texelColor.g,
    //   height / 4.0
    // );
  }
}

//// ROADSIDE GRAVEL

if(seasonIndex < 3 && hasRoadProx > 0.5) {

  if(roadProx < -0.2 && (vCamDepth > 100.0 || seasonIndex == 1)) {

    texelColor.rgb = roadCol;

  } else if(roadProx + fade2 * 0.1 < 0.5 * fade0) {

    float rp = saturate(1.0 - (roadProx + fade2 * 0.1) / (0.5 * fade0));

    // Mix into forest colour if we're under trees
    if(seasonIndex != 1 && vShadow > 0.0) {

      float gravelBrightness = 1.3;
      if(seasonIndex == 2) {
        gravelBrightness = 1.8;
      }

      texelColor = mix(

        mix(
          texture2D(
            gravelMap,
            vUv*2.0
          ),
          forestCol * gravelBrightness,
          min(1.0, vShadow * 2.0)
        ),

        texelColor,

        smoothstep(
          0.0, 
          rp,
          texelColor.g / rp
        )
      );

    } else {

      texelColor = mix(
        texture2D(gravelMap, vUv*2.0) * (0.75 + rp * rp * 0.75),
        texelColor,
        smoothstep(
          0.0, 
          rp,
          texelColor.g / rp
        )
      );      
    }

  }

}

//// STEEPNESS CLIFF

// Note we do a branch here since cliffs take up such a small portion of the space; worthwhile
if(steepness > 0.1) {

  float steepBlend = 1.0 - steepness;
  rockTex = mix(
    texture2D(rockMap, vUv),
    texture2D(rockMap, vUUv),
    saturate((vCamDepth - 20.0) / 130.0) // Blend by proximity
  );
  
  // Gradual distance-based blend
  rockTex.a = texture2D(rockMapBump, vUv).r * texture2D(rockMapBump, vUUv).r;
  
  // Blend according to steepness etc.
  texelColor.a = 0.2 + fade2 * 0.2;
  
  // Lower steep blend is more snow?
  // float steepBlend = 1.0 - steepness; // Reduce steepess factor to reduce rockiness
  // Reduce the depth value to increase sharp transition from snow to rock
  texelColor = terrainBlend(texelColor, steepBlend, rockTex, (1.0 - steepBlend), 0.08);
  texelColor.a = 1.0;
}

//// PREVENT GLITTERING PIXELS

texelColor.r = saturate(texelColor.r);
texelColor.g = saturate(texelColor.g);
texelColor.b = saturate(texelColor.b);

//// PREP EMISSIVE?

// NOTE this must match the grass sprites. Ideally share a chunk?

totalEmissiveRadiance = texelColor.rgb * radiance;

//// FINAL COMPOSITION

diffuseColor *= texelColor;

// DEBUG COLOURS
// diffuseColor = vec4(vHeather, vCurvature, 0.0, 1.0);
// diffuseColor.rgb = vNormal.rgb;
// diffuseColor = vec4(vec3(vLightGrass), 1.0);

// Clamp to reduce glittering pixels? Needs a better fix though... this is a last resort


`;

export const TERRAIN_VERTEX_FRESNEL_PARS = `
    varying vec3 vFresnelPos;
    varying vec3 vFresnelNorm;
`;

export const TERRAIN_FRAGMENT_FRESNEL_PARS = `

    uniform float fresnelIntensity;

    varying vec3 vFresnelPos;
    varying vec3 vFresnelNorm;

`;

export const TERRAIN_FRAGMENT_FRESNEL = `

    float fresnel = 1.0 - max( 0.0, dot( normalize(terrainCameraPos - vFresnelPos), vFresnelNorm ) );

    float lightFresnel = max(0.0, (fresnel - 0.75)) * 4.0 * (1.0 - blendVal * 0.5);
    lightFresnel *= lightFresnel;
    lightFresnel *= (1.0 - vShadow);
    lightFresnel *= fresnelIntensity;
    
    float darkFresnel = 1.0 - min(1.0, fresnel * 1.3333);
    darkFresnel *= fresnelIntensity;
    darkFresnel = 0.25 + min(0.25, max(0.0, darkFresnel - 0.25) * 0.5);

    diffuseColor.rgb *= 1.0 + lightFresnel - darkFresnel;

`;

export const TERRAIN_LIGHTS = `

GeometricContext geometry;

geometry.position = - vViewPosition;
geometry.normal = normal;
geometry.viewDir = ( isOrthographic ) ? vec3( 0, 0, 1 ) : normalize( vViewPosition );

#ifdef USE_CLEARCOAT

	geometry.clearcoatNormal = clearcoatNormal;

#endif

#ifdef USE_IRIDESCENCE

	float dotNVi = saturate( dot( normal, geometry.viewDir ) );

	if ( material.iridescenceThickness == 0.0 ) {

		material.iridescence = 0.0;

	} else {

		material.iridescence = saturate( material.iridescence );

	}

	if ( material.iridescence > 0.0 ) {

		material.iridescenceFresnel = evalIridescence( 1.0, material.iridescenceIOR, dotNVi, material.iridescenceThickness, material.specularColor );

		// Iridescence F0 approximation
		material.iridescenceF0 = Schlick_to_F0( material.iridescenceFresnel, 1.0, dotNVi );

	}

#endif

IncidentLight directLight;

#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )

	PointLight pointLight;
	#if defined( USE_SHADOWMAP ) && NUM_POINT_LIGHT_SHADOWS > 0
	PointLightShadow pointLightShadow;
	#endif

	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_POINT_LIGHTS; i ++ ) {

		pointLight = pointLights[ i ];

		getPointLightInfo( pointLight, geometry, directLight );

		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_POINT_LIGHT_SHADOWS )
		pointLightShadow = pointLightShadows[ i ];
		directLight.color *= ( directLight.visible && receiveShadow ) ? getPointShadow( pointShadowMap[ i ], pointLightShadow.shadowMapSize, pointLightShadow.shadowBias, pointLightShadow.shadowRadius, vPointShadowCoord[ i ], pointLightShadow.shadowCameraNear, pointLightShadow.shadowCameraFar ) : 1.0;
		#endif

		RE_Direct( directLight, geometry, material, reflectedLight );

	}
	#pragma unroll_loop_end

#endif

#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )

	SpotLight spotLight;
	vec4 spotColor;
	vec3 spotLightCoord;
	bool inSpotLightMap;

	#if defined( USE_SHADOWMAP ) && NUM_SPOT_LIGHT_SHADOWS > 0
	SpotLightShadow spotLightShadow;
	#endif

	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_SPOT_LIGHTS; i ++ ) {

		spotLight = spotLights[ i ];

        // TODO Could have some fun here to improve the night lighting?
		getSpotLightInfo( spotLight, geometry, directLight );

		// spot lights are ordered [shadows with maps, shadows without maps, maps without shadows, none]
		#if ( UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS )
		#define SPOT_LIGHT_MAP_INDEX UNROLLED_LOOP_INDEX
		#elif ( UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS )
		#define SPOT_LIGHT_MAP_INDEX NUM_SPOT_LIGHT_MAPS
		#else
		#define SPOT_LIGHT_MAP_INDEX ( UNROLLED_LOOP_INDEX - NUM_SPOT_LIGHT_SHADOWS + NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS )
		#endif

		#if ( SPOT_LIGHT_MAP_INDEX < NUM_SPOT_LIGHT_MAPS )
			spotLightCoord = vSpotLightCoord[ i ].xyz / vSpotLightCoord[ i ].w;
			inSpotLightMap = all( lessThan( abs( spotLightCoord * 2. - 1. ), vec3( 1.0 ) ) );
			spotColor = texture2D( spotLightMap[ SPOT_LIGHT_MAP_INDEX ], spotLightCoord.xy );
			directLight.color = inSpotLightMap ? directLight.color * spotColor.rgb : directLight.color;
		#endif

		#undef SPOT_LIGHT_MAP_INDEX

		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS )
		spotLightShadow = spotLightShadows[ i ];
		directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( spotShadowMap[ i ], spotLightShadow.shadowMapSize, spotLightShadow.shadowBias, spotLightShadow.shadowRadius, vSpotLightCoord[ i ] ) : 1.0;
		#endif

		RE_Direct( directLight, geometry, material, reflectedLight );

	}
	#pragma unroll_loop_end

#endif

#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )

	DirectionalLight directionalLight;
	#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
	DirectionalLightShadow directionalLightShadow;
	#endif

	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) {

		directionalLight = directionalLights[ i ];

		getDirectionalLightInfo( directionalLight, geometry, directLight );

		//// MAGIC LINE TO OVERRIDE DIRECTIONAL LIGHT SHADOW ////

        // TODO - might be best to change the underlying fragment for the scene?

        directLight.color *= 1.0 - min(1.0, vShadow);

        /////////////////////////////////////////////////////////

		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )
		directionalLightShadow = directionalLightShadows[ i ];
		directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;
		#endif

		RE_Direct( directLight, geometry, material, reflectedLight );

	}
	#pragma unroll_loop_end

#endif

#if ( NUM_RECT_AREA_LIGHTS > 0 ) && defined( RE_Direct_RectArea )

	RectAreaLight rectAreaLight;

	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_RECT_AREA_LIGHTS; i ++ ) {

		rectAreaLight = rectAreaLights[ i ];
		RE_Direct_RectArea( rectAreaLight, geometry, material, reflectedLight );

	}
	#pragma unroll_loop_end

#endif

#if defined( RE_IndirectDiffuse )

	vec3 iblIrradiance = vec3( 0.0 );

	vec3 irradiance = getAmbientLightIrradiance( ambientLightColor );

	irradiance += getLightProbeIrradiance( lightProbe, geometry.normal );

	#if ( NUM_HEMI_LIGHTS > 0 )

		#pragma unroll_loop_start
		for ( int i = 0; i < NUM_HEMI_LIGHTS; i ++ ) {

			irradiance += getHemisphereLightIrradiance( hemisphereLights[ i ], geometry.normal );

		}
		#pragma unroll_loop_end

	#endif

	//// SHADOW EFFECT ON AMBIENT
	
	irradiance *= 1.75 - min(1.0, max(0.75, vShadow));

	////

#endif

#if defined( RE_IndirectSpecular )

	vec3 radiance = vec3( 0.0 );
	vec3 clearcoatRadiance = vec3( 0.0 );

#endif
`;

