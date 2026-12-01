// Shared GLSL: noise, the void sky (also used as the reflection environment), fog.
// No horizon anywhere: once the floor is gone there is no up or down, only the structure.
export const NOISE = /* glsl */ `
float hash11(float p){ p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
float hash13(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vnoise(vec3 x){
  vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
  return mix(mix(mix(hash13(i), hash13(i + vec3(1,0,0)), f.x), mix(hash13(i + vec3(0,1,0)), hash13(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash13(i + vec3(0,0,1)), hash13(i + vec3(1,0,1)), f.x), mix(hash13(i + vec3(0,1,1)), hash13(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p){ float a = .5, s = 0.; for (int i = 0; i < 5; i++){ s += a * vnoise(p); p = p * 2.03 + 17.1; a *= .5; } return s; }
float fbm3(vec3 p){ float a = .5, s = 0.; for (int i = 0; i < 3; i++){ s += a * vnoise(p); p = p * 2.03 + 17.1; a *= .5; } return s; }
`;

export const SKY = /* glsl */ `
uniform vec3 uSunDir;
vec3 voidSky(vec3 d){
  float s = max(dot(d, uSunDir), 0.);
  vec3 col = vec3(.004, .004, .007);
  float n = fbm3(d * 1.7 + vec3(0., 0., 3.));
  float n2 = fbm3(d * 4.3 + n * 1.8);
  float neb = smoothstep(.42, .95, n * .65 + n2 * .5);
  col += neb * mix(vec3(.026, .014, .05), vec3(.006, .03, .034), smoothstep(.3, .7, n2)) * 1.25;
  col += vec3(1., .95, 1.) * pow(s, 2200.) * 9.;    // the far star
  col += vec3(.62, .52, .86) * pow(s, 120.) * .35;
  col += vec3(.24, .2, .34) * pow(s, 8.) * .2;
  col += vec3(.1, .085, .14) * pow(s, 2.) * .12;
  return col;
}
`;

export const FOG = /* glsl */ `
uniform vec3 uCamPos;
uniform float uFogDensity;
vec3 applyFog(vec3 col, vec3 wp){
  vec3 v = wp - uCamPos; float d = length(v); vec3 dir = v / max(d, 1e-3);
  float f = 1. - exp(-uFogDensity * d);
  float s = max(dot(dir, uSunDir), 0.);
  vec3 fc = vec3(.006, .006, .01) + vec3(.16, .13, .22) * pow(s, 5.) * .55 + vec3(.5, .42, .7) * pow(s, 60.) * .25;
  return mix(col, fc, clamp(f, 0., 1.));
}
`;
