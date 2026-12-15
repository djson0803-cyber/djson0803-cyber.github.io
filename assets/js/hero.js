(() => {
  'use strict';

  // 이곳의 값만 바꾸면 두 언어 페이지와 색상 범례에 함께 적용됩니다.
  const SETTINGS = {
    particles: 44000,       // 두 무리 합계. 휴대폰에서는 절반으로 줄입니다.
    human: '#ff9340',       // 사람 · 주황 (6자리 16진수)
    ai: '#5cc7ff',          // AI · 하늘색
    period: 16,             // 두 구 → 매듭 → 두 구, 한 바퀴의 시간(초)
    cursorRadius: 94,       // 마우스가 영향을 주는 반경(CSS 픽셀)
    maxPixelRatio: 2,       // 고해상도 화면에서 그리기 비용 제한
  };

  const hero = document.querySelector('.hero');
  const canvas = hero?.querySelector('.hero__canvas');
  if (!canvas) return;

  const motion = hero.querySelector('.hero__motion');
  const legend = hero.querySelector('.hero__legend');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const mobile = matchMedia('(max-width: 760px), (max-width: 960px) and (orientation: portrait), (pointer: coarse) and (max-height: 500px)');
  hero.style.setProperty('--human', SETTINGS.human);
  hero.style.setProperty('--ai', SETTINGS.ai);

  // 지원하지 않는 브라우저에서는 CSS 배경과 링크만 남깁니다.
  const gl = canvas.getContext('webgl', {
    antialias: false, alpha: false, depth: false, stencil: false,
  });
  if (!gl) return;

  // 정점 셰이더: 입자의 위치와 크기를 그래픽 칩에서 한꺼번에 계산합니다.
  const vertexSource = `
    precision highp float;
    attribute vec4 aHome;    // 구 위의 좌표 xyz, 무리 번호
    attribute vec4 aLane;    // 매듭을 따라갈 각도, 단면 각도와 거리, 출발 시차
    attribute vec4 aGrain;   // 크기, 밝기, 색 변화, 개별 난수

    uniform vec2 uSize;      // 캔버스의 CSS 너비와 높이
    uniform vec2 uCenter;
    uniform vec2 uTilt;
    uniform vec3 uMouse;     // 캔버스 중심 기준 위치, 영향력
    uniform vec3 uHuman;
    uniform vec3 uAI;
    uniform float uPhase;    // 0 ~ 1
    uniform float uUnit;     // 화면에서 구의 반지름
    uniform float uDpr;
    uniform float uRadius;
    uniform float uLight;
    varying mediump vec4 vColor;
    varying mediump float vHaze;

    const float TAU = 6.28318530718;
    mat2 turn(float angle) {
      float c = cos(angle), s = sin(angle);
      return mat2(c, s, -s, c);
    }

    // 표면을 따라 천천히 이동하는 물결과 서로 기울기가 다른 두 구
    vec3 sphere(float side, float clock) {
      vec3 p = aHome.xyz;
      p.xz = turn(side * clock) * p.xz;
      p *= 1.0 + 0.028 * sin(5.0 * p.x + clock) * cos(5.0 * p.z - clock)
               + 0.017 * sin(7.0 * p.y - 2.0 * clock + 3.0 * p.z);
      p.yz = turn(0.24 * sin(clock) + 0.15 * side) * p.yz;
      p.xy = turn(0.52 - 0.19 * side + 0.12 * sin(clock)) * p.xy;
      p.xy += side * vec2(0.97 + 0.05 * sin(clock), -0.66 + 0.054 * sin(clock));
      return p;
    }

    // 큰 원을 2번, 그 둘레의 작은 원을 3번 도는 (2,3) 토러스 매듭
    vec3 knot(float side, float clock) {
      float t = aLane.x + 0.55 * clock;
      float r = 1.16 + 0.71 * cos(3.0 * t);
      vec3 radial = vec3(cos(2.0 * t), sin(2.0 * t), 0.0);
      vec3 axis = vec3(0.0, 0.0, 1.0);
      vec3 p = r * radial + 0.71 * sin(3.0 * t) * axis;

      // 중심선에 수직인 단면에서 두 색을 반대편에 놓고 살짝 비틉니다.
      vec3 normal = cos(3.0 * t) * radial + sin(3.0 * t) * axis;
      vec3 tangent = 2.0 * r * cross(axis, radial)
                   + 2.13 * (cos(3.0 * t) * axis - sin(3.0 * t) * radial);
      vec3 binormal = normalize(cross(tangent, normal));
      float twist = 4.0 * t - clock;
      vec2 offset = turn(twist) * vec2(0.105 * side, 0.0)
                  + turn(aLane.y + twist) * vec2(aLane.z, 0.0);
      p += normal * offset.x + binormal * offset.y;
      p.xy = turn(1.23 + 0.26 * sin(clock)) * p.xy;
      p.yz = turn(-0.1 + 0.30 * sin(clock)) * p.yz;
      p.xz = turn(0.18 * cos(clock)) * p.xz;
      p.y -= 0.14;
      return p;
    }

    void main() {
      float group = aHome.w;
      float side = group * 2.0 - 1.0;
      float clock = TAU * uPhase;
      float rand = aGrain.w;

      // 이웃한 입자들은 비슷한 시간에 출발하되, 한꺼번에 움직이지 않습니다.
      float local = uPhase - aLane.w;
      float m = smoothstep(0.11, 0.318, local) * (1.0 - smoothstep(0.626, 0.853, local));
      vec3 p = mix(sphere(side, clock), knot(side, clock), m);
      float flight = 4.0 * m * (1.0 - m);
      p.y += flight * 0.38 * sin(aLane.x * 2.0 + clock);
      p.z += flight * side * 0.36;

      p.xz = turn(uTilt.x) * p.xz;
      p.yz = turn(uTilt.y) * p.yz;
      float zoom = 8.0 / (8.0 - p.z);
      vec2 pos = p.xy * zoom * uUnit;

      // 투영 후 픽셀 단위로 밀어내야 가로로 긴 화면에서도 반경이 원형입니다.
      vec2 delta = pos - uMouse.xy;
      float dist = length(delta);
      float force = 1.0 - smoothstep(0.0, uRadius, dist);
      pos += delta / max(dist, 0.5) * force * uMouse.z * uRadius * (0.4 + 0.24 * rand);
      gl_Position = vec4((pos + uCenter) * 2.0 / uSize, 0.0, 1.0);

      float depth = smoothstep(-1.1, 1.0, p.z);
      float shimmer = 0.89 + 0.11 * sin(clock * 5.0 + rand * 83.0);
      float size = max(0.65, uUnit / 149.0);
      vHaze = step(10.0, aGrain.x);
      gl_PointSize = aGrain.x * size * zoom * uDpr;

      vec3 base = mix(uHuman, uAI, group);
      vec3 tint = mix(base * base, base, aGrain.z);
      tint = mix(tint, vec3(1.0), max(0.0, aGrain.z - 1.0) * 0.64);
      float light = aGrain.y * (0.46 + 0.72 * depth) * shimmer * uLight;
      light *= (1.0 + m * 0.12) * (1.0 - flight * 0.22);
      vColor = vec4(tint, light);
    }
  `;

  // 프래그먼트 셰이더: 사각 점의 가장자리는 흐리고 중심은 밝게 그립니다.
  const fragmentSource = `
    precision mediump float;
    varying vec4 vColor;
    varying float vHaze;
    void main() {
      vec2 uv = gl_PointCoord * 2.0 - 1.0;
      float d = dot(uv, uv);
      float glow = vHaze > 0.5 ? exp(-3.45 * d)
                               : exp(-15.0 * d) + 0.16 * exp(-3.6 * d);
      gl_FragColor = vec4(vColor.rgb, vColor.a * glow);
    }
  `;

  // 입자마다 처음 한 번만 위치와 성질을 정해 그래픽 메모리에 저장합니다.
  // 같은 난수열을 쓰면 화면 크기를 바꿔도 같은 입자를 이어서 그릴 수 있습니다.
  function makeParticles(count) {
    let seed = 12491;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const tau = Math.PI * 2;
    const data = new Float32Array(count * 12);
    for (let i = 0; i < count; i++) {
      const group = i % 2;
      const u = tau * random();
      const kind = random();
      const grain = random();
      const jitter = random() + random() + random() - 1.5;
      let v = Math.asin(2 * random() - 1);
      let radius = 0.97 + 0.1 * jitter;
      let size = 2.7 + 4.3 * grain ** 3;
      let light = 0.49 + random() * 0.64;
      let tint = 0.12 + random() ** 2 * 1.12;
      let width = 0.14 * Math.sqrt(random());
      let angle = tau * random();

      if (kind < 0.016) {
        // 일부 큰 점을 아주 흐리게 겹쳐 가까운 입자 사이에 빛을 채웁니다.
        size = 90 + random() * 38;
        light = 0.043;
        tint = 0.08;
      } else if (kind < 0.105) {
        // 바깥 먼지와 드물게 보이는 큰 불씨
        const d = random() ** 2;
        radius += d * 1.7;
        width += d * 0.98;
        light *= 0.68 - d * 0.48;
        size *= 1.18;
      } else if (kind < 0.26) {
        radius = Math.cbrt(random()) * 0.92;
        light *= 0.78;
      } else if (kind < 0.48) {
        // 좁은 띠를 따라 점을 촘촘히 놓아 구와 매듭의 흐름을 드러냅니다.
        const band = Math.floor(random() * 6);
        const a = band * 2.42;
        const spread = jitter * (grain ** 3 * 0.08 + 0.004);
        v = 0.16 * (band - 2.5) + 0.48 * Math.sin(u + a)
            + 0.19 * Math.sin(2 * u - a) + spread;
        radius = 1.035 + 0.062 * Math.cos(3 * u + a) + 0.02 * band + spread;
        light *= 0.72 + 0.46 * Math.cos(2 * u + a);
        width = 0.154 + 0.044 * Math.sin(a) + spread;
        angle = a + spread;
        size *= 0.91;
      } else if (kind < 0.76) {
        // 위도에 작은 파동을 더해 구의 표면에 흐르는 여러 가닥을 만듭니다.
        const band = Math.floor(random() * 19) - 9;
        v = band * 0.133 + 0.18 * Math.sin(2 * u + band * 0.36)
            + 0.13 * Math.sin(3 * u + 0.11 * band) + 0.036 * jitter;
        radius = 0.99 + 0.023 * jitter + 0.035 * Math.sin(3 * u + band);
        angle = band * 0.83 + 0.13 * jitter;
        width = 0.113 + 0.046 * Math.sin(band) + 0.014 * jitter;
        size *= 0.96;
        light *= 1.13;
      }
      const y = radius * Math.sin(v);
      const ring = radius * Math.cos(v);
      const delay = 0.048 * (1 + Math.sin(u + 2 * v)) + 0.027 * random();
      data.set([
        ring * Math.cos(u), y, ring * Math.sin(u), group,
        u + group * Math.PI, angle, width, delay,
        size, light, tint, grain,
      ], 12 * i);
    }
    return data;
  }

  function compile(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(shader));
    }
    return shader;
  }

  const uniform = {};
  let particles = 0;
  function initGraphics() {
    const program = gl.createProgram();
    gl.attachShader(program, compile(gl.VERTEX_SHADER, vertexSource));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragmentSource));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program));
    }
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    ['aHome', 'aLane', 'aGrain'].forEach((name, i) => {
      const attribute = gl.getAttribLocation(program, name);
      gl.enableVertexAttribArray(attribute);
      gl.vertexAttribPointer(attribute, 4, gl.FLOAT, false, 48, i * 16);
    });
    for (const name of ['Size', 'Center', 'Mouse', 'Tilt', 'Human', 'AI',
      'Phase', 'Unit', 'Dpr', 'Radius', 'Light']) {
      uniform[name] = gl.getUniformLocation(program, 'u' + name);
    }
    const rgb = hex => hex.slice(1).match(/../g).map(part => parseInt(part, 16) / 255);
    gl.uniform3fv(uniform.Human, rgb(SETTINGS.human));
    gl.uniform3fv(uniform.AI, rgb(SETTINGS.ai));
    gl.uniform1f(uniform.Radius, SETTINGS.cursorRadius);
    // 가산 혼합: 앞의 입자가 뒤를 가리지 않고 겹칠수록 밝아집니다.
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.clearColor(0, 0, 0, 1);
    particles = 0;
  }

  let width, height, centerX, dpr;
  let elapsed = 0, lastFrame = null, frame = null;
  let paused = false, ready = false, dirty = true;
  let inView = false;
  const pointer = { x: 0, y: 0, active: false };
  let tiltX = 0, tiltY = 0, push = 0;

  function resize() {
    if (!ready) return;
    const box = canvas.getBoundingClientRect();
    const scale = Math.min(window.devicePixelRatio || 1, SETTINGS.maxPixelRatio);
    const small = mobile.matches;
    const count = Math.floor(SETTINGS.particles / (small ? 2 : 1));
    if (width === box.width && height === box.height && dpr === scale && particles === count) return;
    width = box.width;
    height = box.height;
    dpr = scale;
    if (!width || !height) return;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
    if (particles !== count) {
      particles = count;
      gl.bufferData(gl.ARRAY_BUFFER, makeParticles(count), gl.STATIC_DRAW);
    }
    // 작은 화면의 캔버스는 글 위에, 큰 화면의 캔버스는 글 오른쪽에 있습니다.
    centerX = small ? 0 : width * 0.041;
    const unit = small ? Math.min(width * 0.209, height * 0.235)
                       : Math.min(width * 0.19, height * 0.194);
    gl.uniform2f(uniform.Size, width, height);
    gl.uniform2f(uniform.Center, centerX, 0);
    gl.uniform1f(uniform.Dpr, dpr);
    gl.uniform1f(uniform.Unit, unit);
    gl.uniform1f(uniform.Light, (small ? 1.32 : 1) * Math.min(1, (unit / 84) ** 1.7));
    pointer.active = false;
    dirty = true;
    sync();
  }

  function draw(dt) {
    const follow = 1 - Math.exp(-dt * 8);
    const active = pointer.active && !reduced.matches;
    tiltX += ((active ? pointer.x / width * 0.32 : 0) - tiltX) * follow;
    tiltY += ((active ? pointer.y / height * 0.36 : 0) - tiltY) * follow;
    push += ((active ? 1 : 0) - push) * follow;
    // 동작 줄이기는 합쳐진 매듭 한 장만 보여 줍니다.
    gl.uniform1f(uniform.Phase, reduced.matches ? 0.5 : elapsed / SETTINGS.period);
    gl.uniform2f(uniform.Tilt, tiltX, tiltY);
    gl.uniform3f(uniform.Mouse, pointer.x, pointer.y, push);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.POINTS, 0, particles);
    dirty = false;
  }

  function animate(now) {
    const dt = lastFrame === null ? 0 : (now - lastFrame) / 1000;
    lastFrame = now;
    elapsed = (elapsed + dt) % SETTINGS.period;
    draw(dt);
    frame = requestAnimationFrame(animate);
  }

  // 재생 조건을 한 군데에서 검사해 탭 복귀 때 애니메이션이 중복되지 않게 합니다.
  function sync() {
    const visible = ready && inView && !document.hidden && width && height;
    const playing = visible && !paused && !reduced.matches;
    if (playing) {
      if (frame === null) frame = requestAnimationFrame(animate);
    } else {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
      lastFrame = null;
      if (visible && dirty) draw(0);
    }
  }

  function controls() {
    if (legend) legend.hidden = !ready;
    if (!motion) return;
    motion.hidden = !ready || reduced.matches;
    motion.classList.toggle('is-paused', paused);
    const label = paused ? motion.dataset.play : motion.dataset.pause;
    motion.setAttribute('aria-label', label);
    motion.title = label;
  }

  motion?.addEventListener('click', () => {
    paused = !paused;
    controls();
    sync();
  });
  hero.addEventListener('pointermove', event => {
    if (event.pointerType === 'touch' || reduced.matches || paused || !ready) return;
    const box = canvas.getBoundingClientRect();
    pointer.x = event.clientX - box.left - width / 2 - centerX;
    pointer.y = box.top + height / 2 - event.clientY;
    pointer.active = true;
  }, { passive: true });
  const leave = () => { pointer.active = false; };
  hero.addEventListener('pointerleave', leave);
  window.addEventListener('blur', leave);
  window.addEventListener('scroll', leave, { passive: true });
  document.addEventListener('visibilitychange', sync);
  reduced.addEventListener('change', () => {
    leave();
    tiltX = tiltY = push = 0;
    dirty = true;
    controls();
    sync();
  });
  window.addEventListener('resize', resize);
  if ('ResizeObserver' in window) new ResizeObserver(resize).observe(canvas);

  function checkView() {
    const rect = canvas.getBoundingClientRect();
    inView = rect.bottom > 0 && rect.top < window.innerHeight;
    sync();
  }
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      // 본문 첫 줄로 이동해 캔버스의 테두리만 화면에 닿은 경우도 멈춥니다.
      inView = entry.isIntersecting && entry.intersectionRatio > 0;
      sync();
    }, { threshold: 0.00001 }).observe(canvas);
  } else {
    window.addEventListener('scroll', checkView, { passive: true });
    window.addEventListener('resize', checkView);
  }

  function start() {
    try {
      initGraphics();
      ready = true;
      checkView();
      resize();
    } catch (error) {
      ready = false;
      console.warn('WebGL 첫 화면을 초기화하지 못했습니다.', error);
      sync();
    }
    controls();
  }
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    ready = false;
    controls();
    sync();
  });
  canvas.addEventListener('webglcontextrestored', start);
  start();
})();
