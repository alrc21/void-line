// Shared GLSL: noise, the void sky (also used as the reflection environment), fog, the local shadow, the ship's lamp.
// The air is not empty: a cold dust that a single low star lights from behind. Things are read as silhouettes first.
export const NOISE = /* glsl */ `
float hash11(float p){ p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
float hash13(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vnoise(vec3 x){
  vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
  return mix(mix(mix(hash13(i), hash13(i + vec3(1,0,0)), f.x), mix(hash13(i + vec3(0,1,0)), hash13(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash13(i + vec3(0,0,1)), hash13(i + vec3(1,0,1)), f.x), mix(hash13(i + vec3(0,1,1)), hash13(i + vec3(1,1,1)), f.x), f.y), f.z);
}
// the same noise with its slope: xyz the gradient, w the value
vec4 vnoiseD(vec3 x){
  vec3 i = floor(x), t = fract(x), f = t * t * (3. - 2. * t), df = 6. * t * (1. - t);
  float a = hash13(i), b = hash13(i + vec3(1,0,0)), c = hash13(i + vec3(0,1,0)), d = hash13(i + vec3(1,1,0));
  float e = hash13(i + vec3(0,0,1)), g = hash13(i + vec3(1,0,1)), h = hash13(i + vec3(0,1,1)), k = hash13(i + vec3(1,1,1));
  vec4 zx = mix(vec4(a, b, c, d), vec4(e, g, h, k), f.z); vec2 yx = mix(zx.xy, zx.zw, f.y);
  vec4 dz = vec4(e, g, h, k) - vec4(a, b, c, d); vec2 dzy = mix(dz.xy, dz.zw, f.y), dy = zx.zw - zx.xy;
  return vec4(df * vec3(yx.y - yx.x, mix(dy.x, dy.y, f.x), mix(dzy.x, dzy.y, f.x)), mix(yx.x, yx.y, f.x));
}
float fbm(vec3 p){ float a = .5, s = 0.; for (int i = 0; i < 5; i++){ s += a * vnoise(p); p = p * 2.03 + 17.1; a *= .5; } return s; }
float fbm3(vec3 p){ float a = .5, s = 0.; for (int i = 0; i < 3; i++){ s += a * vnoise(p); p = p * 2.03 + 17.1; a *= .5; } return s; }
`;

export const SKY = /* glsl */ `
uniform vec3 uSunDir; uniform float uHaze;
// the dust without its detail: what far things sink into
vec3 hazeBase(vec3 d){
  float c = dot(d, uSunDir), s = max(c, 0.), w = c * .5 + .5;
  float belt = exp(-pow((d.y - .12) * 1.55, 2.));                 // it hangs level with the structure, thins overhead, drowns below
  vec3 col = vec3(.0052, .0058, .0072);
  col += vec3(.047, .053, .061) * belt * (.22 + .78 * w * w);
  col += vec3(.235, .205, .170) * pow(s, 3.5) * (.35 + .65 * belt);
  col += vec3(.50, .41, .315) * pow(s, 22.) * .62;
  return col * uHaze;
}
vec3 voidSky(vec3 d){
  float s = max(dot(d, uSunDir), 0.);
  float n = fbm3(vec3(d.x * 1.7, d.y * 6.5, d.z * 1.7) + 3.);     // long level strata
  float n2 = fbm3(d * vec3(4., 15., 4.) + n * 1.6);
  vec3 col = hazeBase(d) * (.42 + 1.1 * n * (.55 + .9 * n2));
  col += vec3(1., .84, .66) * pow(s, 260.) * .55 * uHaze;
  col += vec3(1., .95, .88) * smoothstep(.99985, .99993, s) * 16. * uHaze;   // the star: small, hard, white
  return col;
}
`;

export const FOG = /* glsl */ `
uniform vec3 uCamPos;
uniform float uFogDensity;
uniform float uFogTime;
vec3 applyFog(vec3 col, vec3 wp){
  vec3 v = wp - uCamPos; float d = length(v); vec3 dir = v / max(d, 1e-3);
  // banks of it, slow, thicker the lower you look
  vec3 m = mix(uCamPos, wp, .62) * vec3(.0021, .0046, .0021) + vec3(uFogTime * .006, 0., uFogTime * .004);
  float bank = d > 60. ? .55 + .95 * vnoise(m) * (.6 + .8 * vnoise(m * 2.7 + 5.)) : 1.;
  float low = 1. + 1.5 * smoothstep(420., -260., wp.y);
  float f = 1. - exp(-uFogDensity * d * bank * low);
  return mix(col, hazeBase(dir) * .82, clamp(f, 0., 1.));
}
`;

// One shadow map follows the player (exterior.js): the stone and the floor read it by hand. Outside its square: lit.
export const SHADOW = /* glsl */ `
uniform highp sampler2DShadow uShadow; uniform mat4 uShadowM; uniform float uShadowOn;
float sunShadow(vec3 wp, vec3 n){
  if (uShadowOn < .5) return 1.;
  vec4 sc = uShadowM * vec4(wp + n * .05, 1.); vec3 p = sc.xyz / sc.w;
  if (p.x < .01 || p.x > .99 || p.y < .01 || p.y > .99 || p.z > 1.) return 1.;
  p.z -= .0006;
  float r = 1.4 / 2048., a = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) * 6.283, s = 0.;
  mat2 R = mat2(cos(a), sin(a), -sin(a), cos(a));
  s += texture(uShadow, vec3(p.xy + R * vec2(.9, .3) * r, p.z)); s += texture(uShadow, vec3(p.xy + R * vec2(-.5, .85) * r * 1.5, p.z));
  s += texture(uShadow, vec3(p.xy + R * vec2(-.7, -.6) * r * 2., p.z)); s += texture(uShadow, vec3(p.xy + R * vec2(.45, -.9) * r * 2.6, p.z));
  float e = smoothstep(.5, .4, max(abs(p.x - .5), abs(p.y - .5)));
  return mix(1., s * .25, e);
}
`;
// the mass itself, between a point and the star: a few steps up the ray through its square section (structure space)
export const MASS = /* glsl */ `
float sR(float a){
  float r = 0.;
  if (a < 14.) r = mix(494., 508., a / 14.); else if (a < 88.) r = mix(508., 410., (a - 14.) / 74.);
  else if (a < 120.) r = mix(346., 318., (a - 88.) / 32.); else if (a < 178.) r = mix(280., 236., (a - 120.) / 58.);
  else if (a < 236.) r = mix(196., 156., (a - 178.) / 58.); else if (a < 262.) r = mix(130., 104., (a - 236.) / 26.);
  else if (a < 392.) r = 92.;
  if (a > 344. && a < 500.) r = max(r, 76. * (1. - abs(a - 422.) / 78.));
  return r;
}
float massShadow(vec3 p, vec3 n){
  float s = 1., t = 6.; p += n * 2.;
  for (int i = 0; i < 9; i++){
    vec3 q = p + uSunDir * t; float gap = abs(q.x) + abs(q.z) - sR(abs(q.y));
    s = min(s, smoothstep(-.06, .06, gap / t)); t *= 1.62;
  }
  return s;
}
`;
// the ship's floodlight, for the shaders that do not know three's lights
export const LAMP = /* glsl */ `
uniform vec3 uLampPos, uLampDir; uniform float uLampK;
vec3 lampLight(vec3 wp, vec3 n, vec3 v, float gloss, float shin){
  if (uLampK <= 0.) return vec3(0.);
  vec3 L = uLampPos - wp; float d = length(L); L /= max(d, 1e-3);
  float c = dot(-L, uLampDir);
  float cone = smoothstep(.90, .985, c) * .85 + smoothstep(.72, .97, c) * .15;
  float a = uLampK * cone / (1. + d * d * .0016);
  return vec3(1., .93, .82) * a * (vec3(max(dot(n, L), 0.)) + gloss * pow(max(dot(n, normalize(L + v)), 0.), shin));
}
`;
