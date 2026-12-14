/* hero.js — 첫 화면의 움직이는 3D 입자 장면 (라이브러리 없이 WebGL만 사용)

   아이디어: 따뜻한 색 입자 = 사람(Human), 차가운 색 입자 = AI.
   처음에는 두 개의 구로 떨어져 있다가, 천천히 하나의 매듭 모양으로 합쳐지고
   다시 떨어지기를 반복한다. "사람과 AI가 함께 만든다"는 연구 주제를 그림으로 보여준다.

   왜 three.js가 아니라 WebGL을 직접 썼나:
   three.js 전체를 넣으면 2MB가 넘고, 이 장면은 "점 여러 개 그리기" 하나뿐이라
   WebGL로 직접 그리면 이 파일 하나(몇 KB)로 끝난다. 빌드 과정도 필요 없다.

   바꾸기 쉬운 값은 아래 SETTINGS에 모아 두었다. */

const SETTINGS = {
  particles: 9000,         // 데스크톱 입자 수
  particlesMobile: 4500,   // 휴대폰 입자 수 (느리면 더 줄인다)
  stars: 600,              // 배경의 작은 별 수
  human: [1.0, 0.62, 0.30], // 사람 입자 색 (R, G, B, 0~1)
  ai: [0.36, 0.78, 1.0],    // AI 입자 색
  cycleSeconds: 16,         // 떨어짐 → 합쳐짐 → 떨어짐 한 바퀴 시간
};

const canvas = document.getElementById('hero-canvas');
const hero = document.querySelector('.hero');
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const gl = canvas && canvas.getContext('webgl', { antialias: false, alpha: true, premultipliedAlpha: false });

if (gl) {
  hero.classList.add('has-gl');
  start();
}
setupReveal();

function start() {
  const isSmall = window.matchMedia('(max-width: 760px)').matches;
  const count = isSmall ? SETTINGS.particlesMobile : SETTINGS.particles;
  const total = count + SETTINGS.stars;

  /* ---------- 셰이더: 점의 위치와 색을 GPU에서 계산 ---------- */
  const vert = `
    attribute vec4 aSeed;   // 입자마다 다른 난수 4개
    attribute float aTeam;  // 0 = 사람, 1 = AI, 2 = 배경 별
    uniform float uTime, uMix, uAspect, uDpr;
    uniform vec2 uMouse, uTilt, uOffset;
    uniform float uScale;
    uniform vec3 uHuman, uAi;
    varying vec3 vColor;
    varying float vAlpha;

    const float PI = 3.14159265;

    mat3 rotY(float a){ float c=cos(a), s=sin(a); return mat3(c,0.,-s, 0.,1.,0., s,0.,c); }
    mat3 rotX(float a){ float c=cos(a), s=sin(a); return mat3(1.,0.,0., 0.,c,s, 0.,-s,c); }

    // 구 표면 위의 한 점
    vec3 onSphere(vec2 r){
      float z = r.x * 2.0 - 1.0;
      float a = r.y * 2.0 * PI;
      float s = sqrt(1.0 - z*z);
      return vec3(s*cos(a), s*sin(a), z);
    }

    // (2,3) 토러스 매듭 위의 한 점: 두 집단이 하나로 엮인 모양
    vec3 knot(float t){
      float p = 2.0, q = 3.0;
      float r = 1.0 + 0.45 * cos(q * t);
      return vec3(r * cos(p * t), r * sin(p * t), 0.45 * sin(q * t)) * 1.25;
    }

    void main(){
      vec3 pos;
      float size;

      if (aTeam > 1.5) {
        // 배경 별: 멀리 큰 껍질 위에 고정, 아주 천천히 회전
        pos = onSphere(aSeed.xy) * (9.0 + aSeed.z * 6.0);
        pos = rotY(uTime * 0.01) * pos;
        vColor = vec3(0.75, 0.8, 0.9);
        vAlpha = 0.25 + 0.35 * aSeed.w;
        size = 2.0 + 2.0 * aSeed.w;
      } else {
        float side = aTeam < 0.5 ? -1.0 : 1.0;

        // 상태 A: 두 개의 구 (사람은 왼쪽, AI는 오른쪽)
        float breathe = 1.0 + 0.04 * sin(uTime * 1.3 + side);
        vec3 a = onSphere(aSeed.xy) * (0.85 + 0.1 * aSeed.z) * breathe;
        a = rotY(uTime * 0.35 * side) * a;
        a.x += side * 1.3;

        // 상태 B: 하나의 매듭. 사람과 AI 입자가 같은 곡선을 번갈아 채운다
        float t = aSeed.x * 2.0 * PI + uTime * 0.12 * side;
        vec3 b = knot(t);
        vec3 jitter = (aSeed.yzw - 0.5) * 0.28;
        b += jitter;

        // 입자마다 합쳐지는 시점이 조금씩 달라서 물결처럼 섞인다
        float m = smoothstep(0.0, 1.0, clamp(uMix * 1.5 - aSeed.w * 0.5, 0.0, 1.0));
        pos = mix(a, b, m);

        // 흐르는 느낌을 주는 작은 흔들림
        pos += 0.05 * vec3(
          sin(uTime * 0.9 + pos.y * 3.0 + aSeed.x * 6.0),
          sin(uTime * 0.7 + pos.z * 3.0 + aSeed.y * 6.0),
          sin(uTime * 0.8 + pos.x * 3.0 + aSeed.z * 6.0));

        // 전체 회전 + 마우스 방향으로 살짝 기울이기
        pos = rotX(0.25 + uTilt.y * 0.35) * rotY(uTime * 0.08 + uTilt.x * 0.5) * pos;

        // 마우스 근처 입자는 밀려난다 (화면 평면 기준)
        vec2 d = pos.xy - (uMouse - uOffset) / uScale;
        float dist = length(d);
        pos.xy += normalize(d + 1e-5) * 0.45 * exp(-dist * dist * 6.0);

        vec3 base = aTeam < 0.5 ? uHuman : uAi;
        // 합쳐진 상태에서는 색이 더 밝게 빛난다
        vColor = base * (0.85 + 0.2 * m);
        vAlpha = (0.55 + 0.35 * aSeed.z) * (1.0 - 0.35 * m); // 합쳐지면 겹치는 곳이 하얗게 타지 않게
        size = 3.5 + 5.0 * aSeed.w;
        pos = pos * uScale + vec3(uOffset, 0.0);
      }

      // 카메라: z = 6 에서 원점을 바라본다
      vec3 cam = pos - vec3(0.0, 0.0, 6.0);
      float f = 1.0 / tan(radians(45.0) * 0.5);
      gl_Position = vec4(cam.x * f / uAspect, cam.y * f, 0.0, -cam.z);
      gl_PointSize = size * uDpr * (6.0 / -cam.z);
    }`;

  const frag = `
    precision mediump float;
    varying vec3 vColor;
    varying float vAlpha;
    void main(){
      // 네모난 점을 둥글고 부드럽게
      vec2 c = gl_PointCoord - 0.5;
      float r = length(c);
      if (r > 0.5) discard;
      float a = exp(-r * r * 22.0) + 0.15 * smoothstep(0.5, 0.2, r); // 밝은 중심 + 옅은 번짐
      gl_FragColor = vec4(vColor, a * vAlpha);
    }`;

  const prog = link(compile(gl.VERTEX_SHADER, vert), compile(gl.FRAGMENT_SHADER, frag));
  if (!prog) { hero.classList.remove('has-gl'); return; }
  gl.useProgram(prog);

  /* ---------- 입자 데이터 만들기 ---------- */
  const seeds = new Float32Array(total * 4);
  const teams = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    for (let k = 0; k < 4; k++) seeds[i * 4 + k] = Math.random();
    teams[i] = i >= count ? 2 : (i % 2);
  }
  attr('aSeed', seeds, 4);
  attr('aTeam', teams, 1);

  const u = {};
  ['uTime', 'uMix', 'uAspect', 'uDpr', 'uMouse', 'uTilt', 'uOffset', 'uScale', 'uHuman', 'uAi']
    .forEach(n => (u[n] = gl.getUniformLocation(prog, n)));
  gl.uniform3fv(u.uHuman, SETTINGS.human);
  gl.uniform3fv(u.uAi, SETTINGS.ai);

  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE); // 겹칠수록 밝아지는 '빛' 느낌

  /* ---------- 크기 맞추기 ---------- */
  let aspect = 1;
  const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
    aspect = w / h;
    gl.uniform1f(u.uAspect, aspect);
    // 넓은 화면: 장면을 오른쪽에(글자와 안 겹치게) / 좁은 화면: 작게 줄여 위쪽에
    const half = Math.tan((45 * Math.PI) / 360) * 6;
    if (aspect >= 1) {
      gl.uniform1f(u.uScale, 0.85);
      gl.uniform2f(u.uOffset, half * aspect * 0.36, 0);
    } else {
      const sc = Math.min(1, (half * aspect) / 2.9);
      gl.uniform1f(u.uScale, sc);
      gl.uniform2f(u.uOffset, 0, half * 0.42);
    }
    gl.uniform1f(u.uDpr, dpr * (isSmall ? 0.9 : 1));
    if (reduceMotion) draw(SETTINGS.cycleSeconds * 0.5);
  }
  window.addEventListener('resize', resize);

  /* ---------- 마우스·터치 ---------- */
  const mouse = { x: 99, y: 99 }, tilt = { x: 0, y: 0 }, tiltTarget = { x: 0, y: 0 };
  hero.addEventListener('pointermove', e => {
    const r = canvas.getBoundingClientRect();
    const nx = ((e.clientX - r.left) / r.width) * 2 - 1;
    const ny = -(((e.clientY - r.top) / r.height) * 2 - 1);
    const half = Math.tan((45 * Math.PI) / 360) * 6; // z=0 평면에서 화면 절반 높이
    mouse.x = nx * half * aspect;
    mouse.y = ny * half;
    tiltTarget.x = nx; tiltTarget.y = -ny;
  });
  hero.addEventListener('pointerleave', () => { mouse.x = mouse.y = 99; tiltTarget.x = tiltTarget.y = 0; });

  /* ---------- 그리기 ---------- */
  function mixAt(t) {
    // 0 → 1 → 0 으로 천천히 오가되, 양 끝에서 잠깐 머문다
    const p = (t % SETTINGS.cycleSeconds) / SETTINGS.cycleSeconds;
    const wave = 0.5 - 0.5 * Math.cos(p * Math.PI * 2);
    return Math.min(1, Math.max(0, (wave - 0.15) / 0.7));
  }

  function draw(t) {
    tilt.x += (tiltTarget.x - tilt.x) * 0.04;
    tilt.y += (tiltTarget.y - tilt.y) * 0.04;
    gl.uniform1f(u.uTime, t);
    gl.uniform1f(u.uMix, mixAt(t));
    gl.uniform2f(u.uMouse, mouse.x, mouse.y);
    gl.uniform2f(u.uTilt, tilt.x, tilt.y);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.POINTS, 0, total);
  }

  resize();
  if (reduceMotion) return; // 움직임 줄이기 설정이면 멈춘 한 장면만 보여준다

  // 첫 화면이 안 보이거나 탭이 숨겨지면 멈춰서 배터리를 아낀다
  let visible = true, raf = 0, last = performance.now(), clock = parseFloat(new URLSearchParams(location.search).get('t')) || 2; // ?t=8 처럼 주소에 붙이면 그 시점부터 시작
  new IntersectionObserver(([en]) => { visible = en.isIntersecting; loop(); }).observe(hero);
  document.addEventListener('visibilitychange', loop);

  function loop() {
    if (raf || !visible || document.hidden) return;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }
  function frame(now) {
    raf = 0;
    clock += Math.min(0.05, (now - last) / 1000);
    last = now;
    draw(clock);
    if (visible && !document.hidden) raf = requestAnimationFrame(frame);
  }
  loop();

  /* ---------- WebGL 도우미 ---------- */
  function compile(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.error(gl.getShaderInfoLog(s)); return null; }
    return s;
  }
  function link(v, f) {
    if (!v || !f) return null;
    const p = gl.createProgram();
    gl.attachShader(p, v); gl.attachShader(p, f); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { console.error(gl.getProgramInfoLog(p)); return null; }
    return p;
  }
  function attr(name, data, size) {
    const loc = gl.getAttribLocation(prog, name);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
  }
}

/* 아래 섹션들이 화면에 들어올 때 살짝 떠오르며 나타나게 한다 */
function setupReveal() {
  if (reduceMotion || !('IntersectionObserver' in window)) return;
  const items = document.querySelectorAll('main > section, main > h1, main > p, .pub, .item');
  document.documentElement.classList.add('reveal-on');
  const io = new IntersectionObserver(entries => {
    entries.forEach(en => {
      if (en.isIntersecting) { en.target.classList.add('shown'); io.unobserve(en.target); }
    });
  }, { rootMargin: '0px 0px -8% 0px' });
  items.forEach(el => io.observe(el));
}
