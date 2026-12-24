'use strict';
/* NEON COAST CITY - GLSL ES 3.00 sources for the WebGL2 renderer. Global SH.
   Plain strings only: nothing here touches WebGL until render.js compiles them. */
var SH = (function () {
  var S = {};

  var HEAD = '#version 300 es\nprecision highp float;\nprecision highp int;\n';

  // Shared sky model (used by the sky pass, fog colour and every reflection).
  var SKY = [
    'uniform vec3 uZen, uHor, uSkySun, uSunDisc;',
    'vec3 skyCol(vec3 d) {',
    '  float h = clamp(d.y, -1.0, 1.0);',
    '  vec3 c = mix(uHor, uZen, pow(max(h, 0.0), 0.5));',
    '  if (h < 0.0) c = mix(uHor, uHor * 0.55 + uZen * 0.08, min(1.0, -h * 2.5));',
    '  float s = max(dot(d, uSunDisc), 0.0);',
    '  c += uSkySun * (pow(s, 6.0) * 0.05 + pow(s, 48.0) * 0.12) * (1.0 - max(h, 0.0) * 0.5);',
    '  return c;',
    '}',
    'vec3 fogCol(vec3 d) { return skyCol(normalize(vec3(d.x, max(d.y, 0.0) * 0.35 + 0.015, d.z))); }'
  ].join('\n');

  var HASH = [
    'float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }',
    'float hash13(vec3 p3) { p3 = fract(p3 * 0.1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }',
    'float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);',
    '  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x), f.y); }',
    'float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += vnoise(p) * a; p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; } return v; }'
  ].join('\n');

  /* ---------------- main lit pass ---------------- */

  S.litVS = HEAD + [
    'layout(location=0) in vec3 aPos;',
    'layout(location=1) in vec3 aNrm;',
    'layout(location=2) in vec2 aUV;',
    'layout(location=3) in vec3 aCol;',
    'layout(location=4) in float aMat;',
    'uniform mat4 uVP, uModel, uShadowVP;',
    'uniform vec3 uSunDir;',
    'out vec3 vPos; out vec3 vNrm; out vec2 vUV; out vec3 vCol; flat out float vMat; out vec4 vSh;',
    'invariant gl_Position;',
    'void main() {',
    '  vec4 wp = uModel * vec4(aPos, 1.0);',
    '  vPos = wp.xyz;',
    '  vNrm = normalize(mat3(uModel) * aNrm);',
    '  vUV = aUV; vCol = aCol; vMat = aMat;',
    '  float sd = dot(vNrm, uSunDir);',
    '  vec3 off = vNrm * sign(sd + 1e-4) * (0.6 + 1.5 * (1.0 - abs(sd)));',
    '  vSh = uShadowVP * vec4(wp.xyz + off, 1.0);',
    '  gl_Position = uVP * wp;',
    '}'
  ].join('\n');

  // Building kit: the same passes with one instance per wall module / ornament.
  var KIT = [
    'layout(location=0) in vec3 aPos;',
    'layout(location=5) in vec4 aI0;',        // x y z scale
    'layout(location=6) in vec4 aI1;',        // cos sin (heading), pitch, length factor
    'layout(location=7) in vec4 aI2;',        // colour, seed
    'vec3 kitRot(vec3 p) {',
    '  float cp = cos(aI1.z), sp = sin(aI1.z);',
    '  p = vec3(p.x * cp - p.y * sp, p.x * sp + p.y * cp, p.z);',
    '  return vec3(p.x * aI1.x - p.z * aI1.y, p.y, p.x * aI1.y + p.z * aI1.x);',
    '}',
    'vec3 kitPos() { return kitRot(aPos / 300.0 * vec3(aI1.w, 1.0, 1.0) * aI0.w) + aI0.xyz; }'
  ].join('\n') + '\n';
  S.kitVS = HEAD + KIT + [
    'layout(location=1) in vec3 aNrm;',
    'layout(location=2) in vec2 aUV;',
    'layout(location=3) in vec3 aCol;',
    'layout(location=4) in float aMat;',
    'uniform mat4 uVP, uShadowVP; uniform vec3 uSunDir;',
    'out vec3 vPos; out vec3 vNrm; out vec2 vUV; out vec3 vCol; flat out float vMat; out vec4 vSh;',
    'invariant gl_Position;',
    'void main() {',
    '  vPos = kitPos(); vNrm = normalize(kitRot(aNrm)); vUV = aUV;',
    '  float t = step(127.5, aMat);',
    '  vCol = aCol * mix(vec3(1.0), aI2.rgb, t); vMat = aMat - 128.0 * t + aI2.w * 0.98;',
    '  float sd = dot(vNrm, uSunDir);',
    '  vSh = uShadowVP * vec4(vPos + vNrm * sign(sd + 1e-4) * (0.6 + 1.5 * (1.0 - abs(sd))), 1.0);',
    '  gl_Position = uVP * vec4(vPos, 1.0);',
    '}'
  ].join('\n');
  S.kitShadowVS = HEAD + KIT + 'uniform mat4 uVP; out vec2 vUV; flat out float vMat;\nvoid main() { vUV = vec2(0.0); vMat = 0.0; gl_Position = uVP * vec4(kitPos(), 1.0); }';

  S.litFS = HEAD + 'precision highp sampler2DShadow;\n' + SKY + '\n' + HASH + '\n' + [
    'in vec3 vPos; in vec3 vNrm; in vec2 vUV; in vec3 vCol; flat in float vMat; in vec4 vSh;',
    'uniform sampler2D uTex, uTexE, uLightMap;',
    'uniform sampler2DShadow uShadow;',
    'uniform int uMode;',            // 0 vertex colour x texture, 1 facade, 2 ground (world uv), 3 terrain
    'uniform vec3 uTint;',
    'uniform vec4 uParam;',          // facade: grid.xy / car: head, brake, reverse, siren
    'uniform vec4 uChunk;',          // ground: origin.xy, 1/size
    'uniform vec3 uCamPos, uAmb, uSunDir, uSunCol;',
    'uniform float uNight, uTime, uFogD, uLitFrac, uShadowOn, uWet;',
    'uniform vec2 uWorld, uSig;',
    'uniform vec4 uPL[12]; uniform vec4 uPC[12]; uniform vec4 uPD[12]; uniform int uNPL;',
    'uniform float uNearFade;',      // props closer than this to the camera dissolve (never block the view)
    'out vec4 outCol;',
    'const float BAYER[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);',
    'vec3 lin(vec3 c) { return pow(max(c, vec3(0.0)), vec3(2.2)); }',   // MSAA can extrapolate a colour below zero at an edge
    'float shadowAt(float ndl) {',
    '  if (uShadowOn < 0.5) return 1.0;',
    '  vec3 p = vSh.xyz / vSh.w * 0.5 + 0.5;',
    '  if (p.x <= 0.0 || p.x >= 1.0 || p.y <= 0.0 || p.y >= 1.0 || p.z >= 1.0) return 1.0;',
    '  float bias = 0.00025 + 0.0009 * (1.0 - ndl);',
    '  vec2 ts = vec2(1.0 / 2048.0);',
    '  float s = 0.0;',
    '  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++)',
    '    s += texture(uShadow, vec3(p.xy + vec2(float(x), float(y)) * ts * 1.2, p.z - bias));',
    '  s /= 9.0;',
    '  vec2 e = abs(p.xy - 0.5) * 2.0;',
    '  return mix(s, 1.0, smoothstep(0.8, 1.0, max(e.x, e.y)));',
    '}',
    'void main() {',
    '  int id = int(vMat + 0.01);',
    '  float seed = fract(vMat + 0.0001);',
    '  vec3 N = vNrm / max(length(vNrm), 1e-4);',        // opposite normals can interpolate to zero
    '  if (!gl_FrontFacing && id != 10) N = -N;',     // foliage keeps its canopy-shaped normals on both sides
    '  vec3 Vd = uCamPos - vPos; float dist = length(Vd); vec3 V = Vd / dist;',
    '  if (dist < uNearFade) {',
    '    ivec2 q = ivec2(mod(gl_FragCoord.xy, 4.0));',
    '    float t = clamp((dist - uNearFade * 0.3) / (uNearFade * 0.7), 0.0, 1.0);',
    '    if ((BAYER[q.y * 4 + q.x] + 0.5) / 16.0 > t) discard;',
    '  }',
    '  vec3 alb = lin(vCol); float refl = 0.0; float rough = 0.6; float specK = 0.12;',
    '  vec3 emis = vec3(0.0); float ao = 1.0; float alpha = 1.0;',
    '  if (uMode == 1) {',
    '    vec4 t = texture(uTex, vUV);',
    '    refl = t.a;',
    '    alb = lin(t.rgb) * mix(lin(vCol), vec3(1.0), smoothstep(0.25, 0.6, refl));',
    '    vec2 cell = floor(vUV * uParam.xy);',
    '    float h = hash12(cell + vec2(seed * 517.0, seed * 91.0));',
    '    float lit = step(h, uLitFrac) * (0.65 + 0.35 * hash12(cell.yx + seed * 13.0));',
    '    emis = lin(texture(uTexE, vUV).rgb) * lit * uNight * 2.4;',
    '    rough = mix(0.7, 0.05, refl); specK = mix(0.06, 1.0, refl);',
    '    ao = 0.62 + 0.38 * smoothstep(0.0, 34.0, vPos.y);',
    '  } else if (uMode == 2) {',
    '    vec2 uv = (vPos.xz - uChunk.xy) * uChunk.zw;',
    '    alb = lin(texture(uTex, uv).rgb);',
    '    float dark = 1.0 - smoothstep(0.02, 0.12, dot(alb, vec3(0.33)));',
    '    refl = (0.05 + uWet * 0.35) * dark * smoothstep(0.5, -0.5, vPos.y - 0.3);',
    '    rough = mix(0.5, 0.12, uWet); specK = 0.25 + uWet;',
    '  } else if (uMode == 3) {',
    '    float n = texture(uTex, vUV).r * 0.55 + texture(uTex, vUV * 0.13).r * 0.45;',
    '    alb = lin(vCol) * (0.45 + n * 1.0);',
    '  } else {',
    '    vec4 t = texture(uTex, vUV);',
    '    if (id == 10) {',
    '      float edgeOn = abs(dot(cross(dFdx(vPos), dFdy(vPos)), V)) / max(length(cross(dFdx(vPos), dFdy(vPos))), 1e-9);',   // cards seen side-on dissolve
    '      if (t.a < mix(0.94, 0.45, smoothstep(0.06, 0.4, edgeOn))) discard;',
    '      alb = lin(t.rgb) * lin(vCol) * 1.35;',
    '    }',
    '    else if (id == 14) { alpha = t.a; if (alpha < 0.08) discard; alb = mix(lin(vCol), vec3(1.0), 0.45); }',
    '    else if (id == 16) { alb = mix(vec3(0.035, 0.09, 0.03), lin(t.rgb) * 1.3, t.a); }',
    '    else alb *= lin(t.rgb);',
    '  }',
    '  if (id == 1) { alb = lin(uTint) * lin(vCol); refl = 0.22; rough = 0.08; specK = 1.0; }',
    '  else if (id == 2) { refl = 0.55; rough = 0.02; specK = 1.4; alb *= 0.6; }',
    '  else if (id == 3) { emis = vec3(1.0, 0.94, 0.82) * (0.25 + uParam.x * 7.0); refl = 0.4; }',
    '  else if (id == 4) { alb = vec3(0.25, 0.01, 0.01); emis = vec3(1.0, 0.03, 0.02) * (0.15 + uParam.x * 1.6 + uParam.y * 5.0) + vec3(1.0) * uParam.z * 4.0; refl = 0.3; }',
    '  else if (id == 5 || id == 6) {',
    '    float ph = step(0.5, fract(uTime * 3.2));',
    '    float on = uParam.w * (id == 5 ? ph : 1.0 - ph);',
    '    vec3 sc = id == 5 ? vec3(1.0, 0.04, 0.03) : vec3(0.05, 0.2, 1.0);',
    '    alb = sc * 0.25; emis = sc * (on * 14.0);',
    '  }',
    '  else if (id == 8) { emis = alb * (0.35 + uNight * 3.2); }',
    '  else if (id == 9) { emis = lin(uTint) * 3.0; alb *= 0.2; }',
    '  else if (id >= 11 && id <= 13) {',
    '    float st = vCol.r > 0.5 ? uSig.y : uSig.x;',
    '    float on = abs(st - float(id - 11)) < 0.5 ? 1.0 : 0.0;',
    '    vec3 sc = id == 11 ? vec3(1.0, 0.05, 0.03) : (id == 12 ? vec3(1.0, 0.55, 0.02) : vec3(0.05, 1.0, 0.35));',
    '    alb = sc * 0.08; emis = sc * on * (2.0 + uNight * 4.0);',
    '  }',
    '  else if (id == 14) { emis = lin(vCol) * alpha * (0.4 + uNight * 4.5); }',
    '  else if (id == 15) { float on = step(0.82, fract(uTime * 0.7 + vPos.x * 0.013 + vPos.z * 0.007)); emis = vec3(1.0, 0.05, 0.03) * on * (2.0 + uNight * 10.0); }',
    '  else if (id == 18) {',
    '    float w = sin(vPos.x * 0.35 + uTime * 1.7) * sin(vPos.z * 0.31 - uTime * 1.3);',
    '    N = normalize(N + vec3(w * 0.08, 0.0, w * 0.06));',
    '    refl = 0.35; rough = 0.02; specK = 1.5; emis = vec3(0.05, 0.4, 0.5) * uNight * 0.6;',
    '  }',
    // materials of the Blender models
    '  else if (id == 17) {',                       // window pane: rooms light up at night, one per module
    '    float room = hash12(vec2(seed * 517.0, seed * 91.0));',
    '    vec3 warm = mix(vec3(1.0, 0.60, 0.26), vec3(0.62, 0.80, 1.0), step(0.78, fract(seed * 37.0)));',
    '    float curtain = smoothstep(0.0, 0.06, abs(vUV.x - 0.5) - 0.18 * fract(seed * 13.0));',
    '    alb = mix(alb * 0.55, vec3(0.42, 0.42, 0.40), curtain * 0.10);',
    '    emis = warm * step(room, uLitFrac + 0.12) * uNight * (0.3 + 0.7 * vUV.y) * mix(0.62, 0.5, curtain) * (0.7 + 0.5 * fract(seed * 71.0));',
    '    refl = 0.6; rough = 0.03; specK = 1.2;',
    '  }',
    '  else if (id == 19 || id == 20 || id == 25) {',
    '    vec2 q = abs(N.y) > 0.7 ? vPos.xz : vec2(abs(N.x) > abs(N.z) ? vPos.z : vPos.x, vPos.y);',
    '    float near = 1.0 - smoothstep(120.0, 420.0, dist);',
    '    if (id == 20) {',                          // fired brick
    '      vec2 b = q / vec2(3.4, 1.25); b.x += 0.5 * mod(floor(b.y), 2.0);',
    '      vec2 f = fract(b); float mortar = max(step(f.x, 0.05), step(f.y, 0.13));',
    '      alb *= mix(1.0, mix(0.8 + 0.45 * hash12(floor(b)), 0.55, mortar), near);',
    '    } else if (id == 25) alb *= mix(1.0, 0.78 + 0.44 * vnoise(vec2(q.x * 1.8, q.y * 0.35)), near);',
    '    else alb *= 0.86 + 0.16 * vnoise(q * 0.045) + 0.12 * near * vnoise(q * 0.9);',      // weathered plaster and stone
    '    rough = 0.85; specK = 0.03;',
    '  }',
    '  else if (id == 21) { rough = 0.55; specK = 0.10; }',                     // skin
    '  else if (id == 22) { rough = 0.95; specK = 0.0; alb *= 0.95 + 0.25 * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.0); }',   // cloth
    '  else if (id == 23) { rough = 0.04; specK = 1.4; refl = 0.12; }',         // eyes, sunglasses
    '  else if (id == 24) { rough = 0.5; specK = 0.35; }',                      // hair
    '  else if (id == 26) { emis = alb * vec3(1.0, 0.82, 0.55) * uNight * 1.1; }',   // lit shop interior
    // lighting
    '  float ndl = max(dot(N, uSunDir), 0.0);',
    '  if (id == 10) ndl = max(dot(N, uSunDir), 0.0) * 0.6 + 0.25;',
    '  float sh = ndl > 0.0 ? shadowAt(ndl) : 0.0;',
    '  vec3 sss = id == 21 ? uSunCol * vec3(0.16, 0.05, 0.025) * smoothstep(-0.45, 0.35, dot(N, uSunDir)) * (1.0 - ndl) : vec3(0.0);',
    '  vec3 hemi = mix(uAmb * vec3(0.55, 0.5, 0.45), uAmb, N.y * 0.5 + 0.5);',
    '  vec3 light = uSunCol * ndl * sh + sss + hemi * ao;',
    // night light map: street lamps + storefront spill on and near the ground
    '  if (uNight > 0.01) {',
    '    vec3 lm = lin(texture(uLightMap, vPos.xz / uWorld).rgb);',
    '    float hf = 1.0 - smoothstep(1.0, 70.0, vPos.y);',
    '    light += lm * uNight * hf * 2.6 * (0.45 + 0.55 * max(N.y, 0.0));',
    '  }',
    '  vec3 spec = vec3(0.0);',
    '  for (int i = 0; i < 12; i++) {',
    '    if (i >= uNPL) break;',
    '    vec3 L = uPL[i].xyz - vPos; float d = length(L); L /= max(d, 0.001);',
    '    float att = max(0.0, 1.0 - d / uPL[i].w); att *= att;',
    '    if (uPC[i].w > -1.5) att *= smoothstep(uPC[i].w, uPC[i].w + 0.12, dot(-L, uPD[i].xyz));',
    '    float nl = max(dot(N, L), 0.0);',
    '    light += uPC[i].rgb * att * nl;',
    '    spec += uPC[i].rgb * att * pow(max(dot(N, normalize(L + V)), 0.0), 40.0) * specK * 0.5;',
    '  }',
    '  vec3 col = alb * light;',
    '  vec3 H = normalize(uSunDir + V);',
    '  float shin = mix(600.0, 12.0, rough);',
    '  col += uSunCol * pow(max(dot(N, H), 0.0), shin) * specK * sh * ndl * (shin * 0.012 + 0.2) * 0.25;',
    '  col += spec;',
    '  if (refl > 0.0) {',
    '    vec3 R = reflect(-V, N);',
    '    float fr = refl * (0.18 + 0.82 * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 4.0));',
    '    vec3 rc = skyCol(normalize(vec3(R.x, abs(R.y), R.z)));',
    '    col = mix(col, rc * (0.35 + 0.65 * max(sh, 0.4)), fr);',
    '  }',
    '  col += emis;',
    '  float fog = 1.0 - exp(-dist * uFogD);',
    '  fog *= 1.0 - 0.45 * smoothstep(80.0, 1400.0, vPos.y);',
    '  col = mix(col, fogCol(-V), clamp(fog, 0.0, 1.0));',
    '  outCol = vec4(clamp(col, 0.0, 200.0), 1.0);',
    '}'
  ].join('\n');

  /* ---------------- shadow pass ---------------- */

  S.shadowVS = HEAD + [
    'layout(location=0) in vec3 aPos;',
    'layout(location=2) in vec2 aUV;',
    'layout(location=4) in float aMat;',
    'uniform mat4 uVP, uModel;',
    'out vec2 vUV; flat out float vMat;',
    'void main() { vUV = aUV; vMat = aMat; gl_Position = uVP * (uModel * vec4(aPos, 1.0)); }'
  ].join('\n');
  S.shadowFS = HEAD + [
    'in vec2 vUV; flat in float vMat;',
    'uniform sampler2D uTex; uniform int uAlpha;',
    'out vec4 o;',
    'void main() { if (uAlpha == 1 && int(vMat + 0.01) == 10 && texture(uTex, vUV).a < 0.45) discard; o = vec4(1.0); }'
  ].join('\n');

  /* ---------------- sky ---------------- */

  S.skyVS = HEAD + [
    'uniform mat4 uInvVP; uniform vec3 uCamPos;',
    'out vec3 vRay;',
    'void main() {',
    '  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)) * 2.0 - 1.0;',
    '  vec4 w = uInvVP * vec4(p, 1.0, 1.0);',
    '  vRay = w.xyz / w.w - uCamPos;',
    '  gl_Position = vec4(p, 0.9999, 1.0);',
    '}'
  ].join('\n');
  S.skyFS = HEAD + SKY + '\n' + HASH + '\n' + [
    'in vec3 vRay;',
    'uniform float uNight, uTime, uCloud;',
    'uniform vec3 uAmb, uMoonDir;',
    'out vec4 o;',
    'void main() {',
    '  vec3 d = normalize(vRay);',
    '  vec3 c = skyCol(d);',
    '  float s = dot(d, uSunDisc);',
    '  c += uSkySun * smoothstep(0.99935, 0.99965, s) * 30.0 * smoothstep(-0.02, 0.02, d.y);',
    '  float m = dot(d, uMoonDir);',
    '  c += vec3(0.8, 0.85, 1.0) * smoothstep(0.99955, 0.9998, m) * 2.5 * uNight;',
    '  c += vec3(0.25, 0.3, 0.45) * pow(max(m, 0.0), 300.0) * 0.3 * uNight;',
    '  if (uNight > 0.01 && d.y > 0.0) {',
    '    vec3 p = d * 420.0; vec3 cell = floor(p);',
    '    float h = hash13(cell);',
    '    if (h > 0.9965) {',
    '      float tw = 0.6 + 0.4 * sin(uTime * (2.0 + h * 9.0) + h * 70.0);',
    '      float dd = length(fract(p) - 0.5);',
    '      c += vec3(0.9, 0.92, 1.0) * smoothstep(0.32, 0.0, dd) * uNight * tw * (h - 0.9965) * 900.0 * smoothstep(0.0, 0.25, d.y);',
    '    }',
    '  }',
    '  if (d.y > 0.0) {',
    '    vec2 uv = d.xz / (d.y + 0.08) * 0.9 + vec2(uTime * 0.004, uTime * 0.0015);',
    '    float n = fbm(uv * 1.3);',
    '    float cov = smoothstep(0.62 - uCloud * 0.2, 0.92 - uCloud * 0.1, n);',
    '    float sunSide = pow(max(dot(d, uSunDisc), 0.0), 4.0);',
    '    vec3 cc = uAmb * 1.5 + uSkySun * (0.16 + 0.5 * sunSide) * (0.6 + 0.6 * fbm(uv * 2.7 + 3.1));',
    '    cc = mix(cc, uHor * 0.9, 0.25);',
    '    c = mix(c, cc, cov * smoothstep(0.0, 0.12, d.y) * 0.9);',
    '  }',
    '  o = vec4(c, 1.0);',
    '}'
  ].join('\n');

  /* ---------------- water ---------------- */

  S.waterVS = HEAD + [
    'layout(location=0) in vec3 aPos;',
    'uniform mat4 uVP, uShadowVP;',
    'out vec3 vPos; out vec4 vSh;',
    'void main() { vPos = aPos; vSh = uShadowVP * vec4(aPos, 1.0); gl_Position = uVP * vec4(aPos, 1.0); }'
  ].join('\n');
  S.waterFS = HEAD + 'precision highp sampler2DShadow;\n' + SKY + '\n' + HASH + '\n' + [
    'in vec3 vPos; in vec4 vSh;',
    'uniform vec3 uCamPos, uAmb, uSunDir, uSunCol;',
    'uniform float uTime, uNight, uFogD, uLevel;',
    'uniform sampler2D uShore;',        // signed distance to the shore, one texel per tile corner
    'uniform sampler2D uLightMap; uniform vec2 uWorld;',
    'uniform sampler2DShadow uShadow; uniform float uShadowOn;',
    'out vec4 o;',
    'float shoreD(vec2 p) { vec2 n = vec2(textureSize(uShore, 0)); return texture(uShore, (p / uWorld * (n - 1.0) + 0.5) / n).r; }',
    'float seabed(float d) {',
    '  if (d > 96.0) return 1.6;',
    '  if (d > 0.0) { float t = 1.0 - d / 96.0; return 1.6 - 4.6 * t * t; }',
    '  return max(-26.0, -3.0 + d * 0.12) - max(0.0, -d - 64.0) * 0.2;',
    '}',
    'vec2 wave(vec2 p, float t) {',
    '  vec2 g = vec2(0.0);',
    '  vec2 dirs[4] = vec2[4](vec2(0.2, 1.0), vec2(-0.6, 0.8), vec2(0.9, 0.45), vec2(-0.25, 0.97));',
    '  float fr[4] = float[4](0.045, 0.071, 0.113, 0.19);',
    '  float am[4] = float[4](0.5, 0.32, 0.2, 0.12);',
    '  for (int i = 0; i < 4; i++) {',
    '    vec2 dd = normalize(dirs[i]);',
    '    float ph = dot(dd, p) * fr[i] - t * (1.2 + float(i) * 0.45);',
    '    g += dd * cos(ph) * am[i] * fr[i] * 3.0;',
    '  }',
    '  g += (vec2(vnoise(p * 0.08 + t * 0.3), vnoise(p * 0.08 - t * 0.27 + 7.0)) - 0.5) * 0.25;',
    '  return g;',
    '}',
    'void main() {',
    '  vec3 Vd = uCamPos - vPos; float dist = length(Vd); vec3 V = Vd / dist;',
    '  float sd = shoreD(vPos.xz);',
    '  float depth = uLevel - seabed(sd);',
    '  float calm = smoothstep(0.0, 14.0, depth) * 0.85 + 0.15;',
    '  vec2 g = wave(vPos.xz, uTime) * calm * mix(1.0, 0.35, smoothstep(300.0, 3000.0, dist));',
    '  vec3 N = normalize(vec3(-g.x, 1.0, -g.y));',
    '  float fres = 0.02 + 0.98 * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 5.0);',
    '  vec3 R = reflect(-V, N); R.y = abs(R.y);',
    '  vec3 rc = skyCol(normalize(R));',
    '  vec3 shallow = vec3(0.03, 0.30, 0.30), deep = vec3(0.004, 0.035, 0.07);',
    '  vec3 wc = mix(shallow, deep, smoothstep(0.0, 22.0, depth));',
    '  float sunUp = max(uSunDir.y, 0.0);',
    '  float sh = 1.0;',
    '  if (uShadowOn > 0.5) { vec3 p = vSh.xyz / vSh.w * 0.5 + 0.5; if (p.x > 0.0 && p.x < 1.0 && p.y > 0.0 && p.y < 1.0) sh = texture(uShadow, vec3(p.xy, p.z - 0.0005)); }',
    '  vec3 body = wc * (uAmb * 1.4 + uSunCol * 0.35 * sunUp * (0.5 + 0.5 * sh));',
    '  vec3 col = mix(body, rc, fres * 0.92);',
    '  vec3 H = normalize(uSunDir + V);',
    '  float sp = pow(max(dot(N, H), 0.0), 700.0) * 40.0 + pow(max(dot(N, H), 0.0), 90.0) * 0.6;',
    '  col += uSunCol * sp * sh * smoothstep(-0.02, 0.05, uSunDir.y + uNight * 0.1);',
    '  if (uNight > 0.01) {',
    '    vec3 lm = pow(texture(uLightMap, (vPos.xz + R.xz * 40.0) / uWorld).rgb, vec3(2.2));',
    '    col += lm * uNight * 1.6 * fres;',
    '  }',
    '  float shore = 1.0 - smoothstep(0.0, 2.2, depth);',
    '  float fn = fbm(vPos.xz * 0.06 + vec2(0.0, -uTime * 0.25));',
    '  float band = smoothstep(0.55, 1.0, sin(uTime * 1.4 - sd * 0.12 + fn * 5.0) * 0.5 + 0.5);',
    '  float foam = clamp(shore * (0.55 + band * 0.6) * smoothstep(0.3, 0.6, fn + shore * 0.3), 0.0, 1.0);',
    '  vec3 foamCol = (uAmb * 1.6 + uSunCol * 0.6 * sunUp) * 0.9;',
    '  col = mix(col, foamCol, foam * 0.85);',
    '  float a = clamp(smoothstep(-0.2, 3.5, depth) * 0.85 + foam * 0.3 + fres * 0.4, 0.0, 1.0);',
    '  a = mix(a, 1.0, smoothstep(10.0, 20.0, depth));',
    '  float fog = 1.0 - exp(-dist * uFogD);',
    '  col = mix(col, fogCol(-V), fog);',
    '  a = mix(a, 1.0, fog);',
    '  o = vec4(col, a);',
    '}'
  ].join('\n');

  /* ---------------- sprites (glows, particles) ---------------- */

  S.spriteVS = HEAD + [
    'layout(location=0) in vec3 aPos;',
    'layout(location=1) in vec3 aCorner;',   // corner.xy, size
    'layout(location=2) in vec2 aUV;',
    'layout(location=3) in vec3 aCol;',
    'layout(location=4) in float aA;',
    'uniform mat4 uVP; uniform vec3 uCamR, uCamU, uCamPos; uniform float uMinPx;',
    'out vec2 vUV; out vec3 vCol; out float vA; out float vDist; out float vK;',
    'void main() {',
    '  vec3 toC = uCamPos - aPos; float d = length(toC);',
    '  float sz = max(aCorner.z, d * uMinPx);',
    '  vK = min(sz / max(aCorner.z, 0.001), 6.0);',
    '  vec3 p = aPos + toC / max(d, 0.001) * min(sz * 0.6, d * 0.5);',
    '  p += uCamR * aCorner.x * sz + uCamU * aCorner.y * sz;',
    '  vUV = aUV; vCol = aCol; vA = aA; vDist = d;',
    '  gl_Position = uVP * vec4(p, 1.0);',
    '}'
  ].join('\n');
  S.spriteFS = HEAD + [
    'in vec2 vUV; in vec3 vCol; in float vA; in float vDist; in float vK;',
    'uniform sampler2D uTex; uniform float uFogD; uniform int uAdd;',
    'out vec4 o;',
    'void main() {',
    '  vec4 t = texture(uTex, vUV);',
    '  if (vK > 1.0) t.a = pow(t.a, 1.0 / (1.0 + 0.35 * (vK - 1.0)));',   // distant lights stay visible dots
    '  float f = exp(-vDist * uFogD * 0.6);',
    '  if (uAdd == 1) o = vec4(vCol * t.a * vA * f, 0.0);',
    '  else o = vec4(vCol, t.a * vA * (0.4 + 0.6 * f));',
    '}'
  ].join('\n');

  /* ---------------- ground decals (skids, scorch, contact shadows) ---------------- */

  S.decalVS = HEAD + [
    'layout(location=0) in vec3 aPos;',
    'layout(location=2) in vec2 aUV;',
    'layout(location=3) in vec3 aCol;',
    'layout(location=4) in float aA;',
    'uniform mat4 uVP;',
    'out vec2 vUV; out vec3 vCol; out float vA; out vec3 vPos;',
    'void main() { vUV = aUV; vCol = aCol; vA = aA; vPos = aPos; gl_Position = uVP * vec4(aPos, 1.0); }'
  ].join('\n');
  S.decalFS = HEAD + [
    'in vec2 vUV; in vec3 vCol; in float vA; in vec3 vPos;',
    'uniform vec3 uCamPos; uniform float uFogD;',
    'out vec4 o;',
    'void main() {',
    '  float a = vA;',
    '  if (vA < 0.0) { float r = length(vUV - 0.5) * 2.0; a = -vA * (1.0 - smoothstep(0.2, 1.0, r)); }',
    '  else { float e = abs(vUV.y - 0.5) * 2.0; a *= 1.0 - smoothstep(0.6, 1.0, e); }',
    '  a *= exp(-length(uCamPos - vPos) * uFogD);',
    '  o = vec4(vCol, a);',
    '}'
  ].join('\n');

  /* ---------------- mission marker beams ---------------- */

  S.markVS = HEAD + [
    'layout(location=0) in vec3 aPos;',
    'layout(location=2) in vec2 aUV;',
    'uniform mat4 uVP; uniform vec4 uMk; uniform float uH;',
    'out vec2 vUV;',
    'void main() { vUV = aUV; gl_Position = uVP * vec4(uMk.x + aPos.x * uMk.w, uMk.y + aPos.y * uH, uMk.z + aPos.z * uMk.w, 1.0); }'
  ].join('\n');
  S.markFS = HEAD + [
    'in vec2 vUV;',
    'uniform vec3 uColor; uniform float uTime;',
    'out vec4 o;',
    'void main() {',
    '  float v = clamp(vUV.y, 0.0, 1.0);',       // MSAA extrapolates past the edge; pow() of a negative is NaN
    '  float a = pow(1.0 - v, 2.2) * 0.75 + smoothstep(0.97, 1.0, 1.0 - v) * 0.6;',
    '  a *= 0.75 + 0.25 * sin(v * 40.0 - uTime * 6.0);',
    '  o = vec4(uColor * a * 1.6, 0.0);',
    '}'
  ].join('\n');

  /* ---------------- post: bloom + composite ---------------- */

  S.fsVS = HEAD + [
    'out vec2 vUV;',
    'void main() {',
    '  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));',
    '  vUV = p; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);',
    '}'
  ].join('\n');
  S.brightFS = HEAD + [
    'in vec2 vUV; uniform sampler2D uTex; uniform vec2 uTexel; uniform float uThresh;',
    'out vec4 o;',
    'void main() {',
    '  vec3 c = texture(uTex, vUV + uTexel * vec2(-0.5, -0.5)).rgb + texture(uTex, vUV + uTexel * vec2(0.5, -0.5)).rgb',
    '         + texture(uTex, vUV + uTexel * vec2(-0.5, 0.5)).rgb + texture(uTex, vUV + uTexel * vec2(0.5, 0.5)).rgb;',
    '  c *= 0.25;',
    '  float l = max(c.r, max(c.g, c.b));',
    '  o = vec4(c * max(0.0, l - uThresh) / max(l, 0.0001), 1.0);',
    '}'
  ].join('\n');
  S.blurFS = HEAD + [
    'in vec2 vUV; uniform sampler2D uTex; uniform vec2 uDir;',
    'out vec4 o;',
    'void main() {',
    '  vec3 c = texture(uTex, vUV).rgb * 0.227;',
    '  c += (texture(uTex, vUV + uDir * 1.385).rgb + texture(uTex, vUV - uDir * 1.385).rgb) * 0.316;',
    '  c += (texture(uTex, vUV + uDir * 3.231).rgb + texture(uTex, vUV - uDir * 3.231).rgb) * 0.070;',
    '  o = vec4(c, 1.0);',
    '}'
  ].join('\n');
  S.downFS = HEAD + [
    'in vec2 vUV; uniform sampler2D uTex; uniform vec2 uTexel;',
    'out vec4 o;',
    'void main() {',
    '  o = vec4((texture(uTex, vUV + uTexel * vec2(-1, -1)).rgb + texture(uTex, vUV + uTexel * vec2(1, -1)).rgb',
    '          + texture(uTex, vUV + uTexel * vec2(-1, 1)).rgb + texture(uTex, vUV + uTexel * vec2(1, 1)).rgb) * 0.25, 1.0);',
    '}'
  ].join('\n');
  S.compFS = HEAD + HASH + '\n' + [
    'in vec2 vUV;',
    'uniform sampler2D uScene, uB1, uB2, uB3;',
    'uniform float uExpo, uBloom, uHurt, uTime, uDesat, uScale;',
    'uniform vec4 uRect;',                                         // this view's part of the frame (split screen)
    'out vec4 o;',
    'vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }',
    'void main() {',
    '  vec2 uv = uRect.xy + vUV * uRect.zw;',
    '  vec3 c = texture(uScene, uv).rgb * uScale;',
    '  vec3 b = texture(uB1, uv).rgb * 0.5 + texture(uB2, uv).rgb * 0.8 + texture(uB3, uv).rgb * 1.2;',
    '  c += b * uBloom * uScale;',
    '  c *= uExpo;',
    '  vec3 m = aces(c);',
    '  float l = dot(m, vec3(0.2126, 0.7152, 0.0722));',
    '  m = mix(vec3(l), m, 1.12 - uDesat);',                        // a touch more saturation
    '  m = mix(m, m * vec3(0.94, 1.0, 1.06), (1.0 - smoothstep(0.0, 0.4, l)) * 0.6);',   // cool shadows
    '  m = mix(m, m * vec3(1.05, 1.0, 0.93), smoothstep(0.45, 1.0, l) * 0.5);',         // warm highlights
    '  vec2 q = vUV - 0.5;',
    '  float vig = 1.0 - dot(q, q) * 0.55;',
    '  m *= vig;',
    '  if (uHurt > 0.0) { float e = smoothstep(0.2, 0.75, length(q) * 1.3); m = mix(m, vec3(0.55, 0.0, 0.02), e * uHurt); }',
    '  m = pow(m, vec3(1.0 / 2.2));',
    '  m += (hash12(gl_FragCoord.xy + fract(uTime) * 91.0) - 0.5) * 0.018;',
    '  o = vec4(m, 1.0);',
    '}'
  ].join('\n');

  return S;
})();
