(() => {
  'use strict';

  // 두 페이지가 함께 쓰는 값입니다. 입자 색은 6자리 16진수로 적습니다.
  const SETTINGS = {
    particles: 44000,       // 첫 화면의 입자 수, 휴대폰은 절반
    closingParticles: 30000,
    human: '#ff9340',       // 사람
    ai: '#5cc7ff',          // AI
    period: 16,             // 두 구 → 매듭 → 두 구 (초)
    closingTime: 3.6,       // 연락처에서 두 무리가 합쳐지는 시간 (초)
    cursorRadius: 94,
    maxPixelRatio: 2,       // 큰 화면에서 과도한 전력 사용 방지
  };

  const one = (selector, parent = document) => parent.querySelector(selector);
  const all = (selector, parent = document) => Array.from(parent.querySelectorAll(selector));
  const ko = document.documentElement.lang === 'ko';
  const tr = (k, e) => ko ? k : e;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const mobile = matchMedia('(max-width: 760px), (max-width: 960px) and (orientation: portrait), (pointer: coarse) and (max-height: 500px)');
  let paused = false;
  const players = [];
  function updatePlayback() {
    document.body.classList.toggle('paused', paused);
    document.body.classList.toggle('suspended', document.hidden || !!one('dialog[open]'));
    players.forEach(sync => sync());
  }
  document.documentElement.style.setProperty('--human', SETTINGS.human);
  document.documentElement.style.setProperty('--ai', SETTINGS.ai);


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
    uniform float uScroll;   // 자기소개로 내려가는 정도
    uniform float uEnding;   // 첫 장면은 -1, 마지막 장면은 0에서 1로 이동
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
      float t = aLane.x + (uEnding < 0.0 ? 0.55 : 1.0) * clock;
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
      // 일정 비율의 점을 가는 나선 위에서 서로 반대 방향으로 흘립니다.
      vec3 home = sphere(side, clock);
      bool bridge = rand < 0.083 && aGrain.x < 10.0;
      if (bridge) {
        float s = fract(aLane.x / TAU + uPhase * 2.0);
        float v = side * (1.0 - 2.0 * s);
        float bend = sin(3.14159 * s);
        float a = floor(rand * 60.0) * 1.256637 + clock + v * 2.6;
        vec3 arc = vec3(v * 1.52, -v * 0.96, 0.0);
        arc.xy += vec2(0.55, 0.83) * (0.44 * sin(a) * bend + aHome.y * 0.019);
        arc.z += 0.4 * cos(a) * bend;
        home = mix(home, arc, smoothstep(0.0, 0.22, min(s, 1.0 - s)));
      }
      if (uEnding >= 0.0) m = smoothstep(0.035, 0.87, uEnding - aLane.w);
      m = mix(m, 1.0, smoothstep(0.0, 0.79, uScroll));
      vec3 p = mix(home, knot(side, clock), m);
      p.xy = turn(0.82 * uScroll) * p.xy;
      p += aHome.xyz * smoothstep(0.42, 1.0, uScroll) * 1.45;
      p *= 1.0 - 0.45 * uScroll;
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
      if (bridge) {
        gl_PointSize *= mix(1.65, 1.0, m);
        light *= mix(1.72, 1.0, m);
      }
      vColor = vec4(tint, light * (1.0 - smoothstep(0.08, 1.0, uScroll)));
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



  // 첫 화면을 지나면 해당 캔버스가 멈춥니다. 연락처는 보일 때 처음 준비합니다.
  function installScene(root) {
    const closing = root.id === 'contact';
    const stage = one('.stage', root);
    const canvas = one('canvas', stage);
    const button = one('.motion', root);
    const legend = one('.legend', root);
    const ring = one('.progress', button);
    let gl = null;
    let ready = false, unavailable = false;
    let inside = false, dirty = true;
    let width = 0, height = 0, origin = 0, ratio = 0;
    let frame = null, previous = null, elapsed = 0;
    let tiltX = 0, tiltY = 0, push = 0;
    let travel = 0;
    const mouse = {x:0, y:0, active:false};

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
      for (const name of ['Scroll', 'Ending', 'Size', 'Center', 'Mouse', 'Tilt', 'Human', 'AI',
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



    function controls() {
      if (legend) legend.hidden = !ready;
      button.hidden = !ready || reduced.matches;
      button.title = paused ? button.dataset.play : button.dataset.pause;
      button.setAttribute('aria-label', button.title);
      root.classList.toggle('no-gl', unavailable);
    }

    function initialize() {
      try {
        gl = canvas.getContext('webgl', {
          alpha:false, antialias:false, depth:false, stencil:false, powerPreference:'low-power'
        });
        if (gl) {
          initGraphics();
          ready = true;
          dirty = true;
        }
      } catch (error) {
        console.warn('3D 장면을 시작하지 못했습니다.', error);
      }
      unavailable = !ready;
      controls();
    }

    function measure() {
      if (!ready) return;
      const box = canvas.getBoundingClientRect();
      if (box.width <= 0 || box.height <= 0) return;
      const small = mobile.matches;
      const density = Math.min(window.devicePixelRatio || 1, SETTINGS.maxPixelRatio,
        Math.sqrt(2100000 / (box.width * box.height)));
      const count = Math.floor((closing ? SETTINGS.closingParticles : SETTINGS.particles) / (small ? 2 : 1));
      if (width === box.width && height === box.height && ratio === density && count === particles) return;
      width = box.width;
      height = box.height;
      ratio = density;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      gl.viewport(0, 0, canvas.width, canvas.height);
      if (particles !== count) {
        particles = count;
        gl.bufferData(gl.ARRAY_BUFFER, makeParticles(count), gl.STATIC_DRAW);
      }
      origin = small ? 0 : width * (closing ? 0.024 : 0.041);
      const unit = closing ? Math.min(width * 0.174, height * 0.193)
        : small ? Math.min(width * 0.209, height * 0.235) : Math.min(width * 0.19, height * 0.19);
      gl.uniform2f(uniform.Size, width, height);
      gl.uniform2f(uniform.Center, origin, 0);
      gl.uniform1f(uniform.Dpr, ratio);
      gl.uniform1f(uniform.Unit, unit);
      const light = (small ? 1.32 : 1) * Math.min(1, (unit / 84) ** 1.7);
      gl.uniform1f(uniform.Light, light * (closing ? 1.17 : 1));
      mouse.active = false;
      dirty = true;
    }

    function scrollPosition() {
      mouse.active = false;
      if (closing || !inside || paused) return;
      const run = Math.max(1, mobile.matches ? height : root.offsetHeight);
      travel = reduced.matches ? 0 : Math.min(1, Math.max(0, window.scrollY / run));
      stage.style.transform = mobile.matches ? '' : 'translateY(' + travel * 39 + '%)';
    }

    function draw(dt) {
      const follow = 1 - Math.exp(-dt * 8);
      const active = mouse.active && !reduced.matches;
      tiltX += ((active ? mouse.x / width * .32 : 0) - tiltX) * follow;
      tiltY += ((active ? mouse.y / height * .36 : 0) - tiltY) * follow;
      push += ((active ? 1 : 0) - push) * follow;

      const phase = reduced.matches ? .5 : (elapsed / (SETTINGS.period * (closing ? 1.9 : 1))) % 1;
      const ending = reduced.matches ? 1 : Math.min(1, elapsed / SETTINGS.closingTime);
      gl.uniform1f(uniform.Ending, closing ? ending : -1);
      gl.uniform1f(uniform.Scroll, reduced.matches ? 0 : travel);
      gl.uniform1f(uniform.Phase, phase);
      gl.uniform2f(uniform.Tilt, tiltX, tiltY);
      gl.uniform3f(uniform.Mouse, mouse.x, mouse.y, push);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.POINTS, 0, particles);
      ring.style.strokeDashoffset = (100 * (1 - phase)).toFixed(2);
      dirty = false;
    }

    function animate(now) {
      const dt = previous === null ? 0 : (now - previous) / 1000;
      if (previous === null || dt >= .015) {
        elapsed += dt;
        previous = now;
        draw(dt);
      }
      frame = requestAnimationFrame(animate);
    }

    // 화면 밖, 탭 숨김, 대화창, 수동 정지와 동작 줄이기를 한 곳에서 처리합니다.
    function sync() {
      const visible = inside && !document.hidden && !one('dialog[open]');
      root.classList.toggle('out-of-view', !inside);
      if (visible && !unavailable && !ready) initialize();
      controls();
      if (visible && ready) {
        measure();
        scrollPosition();
      }
      const show = visible && ready && width && height;
      if (show && !paused && !reduced.matches) {
        if (frame === null) frame = requestAnimationFrame(animate);
      } else {
        if (frame !== null) cancelAnimationFrame(frame);
        frame = previous = null;
        if (show && dirty) draw(0);
      }
    }

    players.push(sync);
    button.addEventListener('click', () => {
      paused = !paused;
      updatePlayback();
    });
    root.addEventListener('pointermove', e => {
      if (e.pointerType === 'touch' || paused || reduced.matches || !ready) return;
      const box = canvas.getBoundingClientRect();
      mouse.x = e.clientX - box.left - width / 2 - origin;
      mouse.y = box.top + height / 2 - e.clientY;
      mouse.active = true;
    }, {passive:true});
    const leave = () => { mouse.active = false; };
    root.addEventListener('pointerleave', leave);
    window.addEventListener('blur', leave);
    window.addEventListener('scroll', scrollPosition, {passive:true});
    window.addEventListener('resize', sync);
    reduced.addEventListener('change', () => {
      leave();
      tiltX = tiltY = push = travel = 0;
      stage.style.transform = '';
      dirty = true;
      sync();
    });
    canvas.addEventListener('webglcontextlost', e => {
      e.preventDefault();
      ready = false;
      unavailable = true;
      sync();
    });
    canvas.addEventListener('webglcontextrestored', () => {
      unavailable = false;
      sync();
    });
    if ('ResizeObserver' in window) new ResizeObserver(sync).observe(canvas);
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(([entry]) => {
        inside = entry.isIntersecting && entry.intersectionRatio > 0;
        sync();
      }, {threshold:0.00001}).observe(canvas);
    } else {
      const check = () => {
        const bounds = canvas.getBoundingClientRect();
        inside = bounds.bottom > 0 && bounds.top < innerHeight;
        sync();
      };
      window.addEventListener('scroll', check, {passive:true});
      window.addEventListener('resize', check);
      check();
    }
  }

  all('.scene').forEach(installScene);
  document.addEventListener('visibilitychange', updatePlayback);
  window.addEventListener('pageshow', updatePlayback);


  // 메뉴에서 언어를 바꿀 때 현재 읽는 구역을 유지합니다.
  const mast = one('.mast');
  const navLinks = all('.major a');
  const destinations = all('a[href^="#"]', one('#sections')).map(a => one(a.hash));
  const languages = all('.languages a');
  let lastSection, pending;
  function highlight() {
    pending = false;
    mast.classList.toggle('compact', window.scrollY > 28);
    const current = destinations.filter(el => el.getBoundingClientRect().top <= innerHeight * .34);
    let section = current.length ? current[current.length - 1].id : 'top';
    if (window.scrollY + innerHeight >= document.documentElement.scrollHeight - 3) section = 'contact';
    if (section === lastSection) return;
    lastSection = section;
    const group = { honors:'news' };
    navLinks.forEach(link => {
      if (link.hash === '#' + (group[section] || section)) link.setAttribute('aria-current','location');
      else link.removeAttribute('aria-current');
    });
    languages.forEach(link => { link.hash = section === 'top' ? '' : section; });
  }
  function requestHighlight() {
    if (!pending) {
      pending = true;
      requestAnimationFrame(highlight);
    }
  }
  window.addEventListener('scroll',requestHighlight,{passive:true});
  window.addEventListener('resize',requestHighlight);
  highlight();

  // 대화창을 열면 배경 3D 렌더링을 멈추고, 닫으면 원래 요소로 포커스가 돌아갑니다.
  function openDialog(dialog) {
    dialog.showModal();
    updatePlayback();
  }
  all('dialog').forEach(dialog => {
    one('[data-close]',dialog).addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', updatePlayback);
    dialog.addEventListener('click', e => {
      if (e.target !== dialog) return;
      const r = dialog.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.close();
    });
  });
  const menu = one('#sections');
  one('.toggle').addEventListener('click',()=>openDialog(menu));
  all('a',menu).forEach(link => link.addEventListener('click',()=>menu.close()));

  // 실제 PDF가 준비된 링크에서만 미리보기를 엽니다.
  const pdf = one('#pdf');
  const doc = one('.document', pdf);
  all('[data-pdf]').forEach(link=>link.addEventListener('click',e=>{
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || !pdf.showModal) return;
    if (navigator.pdfViewerEnabled === false || matchMedia('(pointer: coarse)').matches) return;
    e.preventDefault();
    one('#pdf-title').textContent = link.getAttribute('aria-label') || link.textContent.trim();
    all('.pdf-links a').forEach(a=>a.href = link.href);
    const preview = document.createElement('object');
    preview.type = 'application/pdf';
    preview.data = link.href;
    preview.setAttribute('aria-label',one('#pdf-title').textContent);
    const fallback = document.createElement('p');
    fallback.textContent = tr('아래 링크에서 PDF를 열거나 내려받을 수 있습니다.','Open or download the PDF using the links below.');
    preview.append(fallback);
    doc.replaceChildren(preview);
    openDialog(pdf);
  }));
  pdf.addEventListener('close',()=>doc.replaceChildren());

  // 체험 전용 예문입니다. 연구 결과나 실제 학생 문장을 사용하지 않습니다.
  const examples = [
    {
      before:'She ', wrong:'go', right:'goes', after:' to school every morning.',
      hint:tr('주어가 ‘She’이고 현재 시제예요. 동사 끝에 무엇을 붙여야 할까요?', 'The subject is “She”. How does that change the verb in the present tense?'),
      reason:tr('주어가 3인칭 단수라서 ‘go’를 ‘goes’로 바꿔요.', 'Use “goes” to agree with the third-person singular subject.')
    },
    {
      before:'I ', wrong:'see', right:'saw', after:' a fox yesterday.',
      hint:tr('‘yesterday’가 나타내는 시간에 맞게 동사를 바꿔 보세요.', 'The word “yesterday” tells you when it happened. Which tense fits?'),
      reason:tr('어제 일어난 일이므로 ‘see’의 과거형인 ‘saw’를 써요.', 'It happened yesterday, so use “saw”, the past tense of “see”.')
    },
    {
      before:'We packed three ', wrong:'box', right:'boxes', after:' for the trip.',
      hint:tr('상자가 세 개라면 ‘box’의 끝은 어떻게 달라질까요?', 'The number three tells you how many there are. What ending does “box” need?'),
      reason:tr('상자가 여러 개이므로 ‘box’ 뒤에 ‘es’를 붙여 ‘boxes’로 써요.', 'There is more than one box. Add “es” to form “boxes”.')
    }
  ];
  const exercise = one('.exercise');
  const modes = all('.choices button');
  let example = 0, mode = 0;
  function flip(el) {
    if (reduced.matches || paused || !el.animate) return;
    el.animate([{opacity:.3,transform:'translateY(5px)'},{opacity:1,transform:'translateY(0)'}],{duration:260,easing:'ease-out'});
  }
  function showExample() {
    const item = examples[example];
    const mark = document.createElement('mark');
    mark.textContent = mode === 2 ? item.right : item.wrong;
    const sentence = one('.sentence');
    sentence.replaceChildren(item.before,mark,item.after);
    exercise.dataset.mode = mode;
    modes.forEach((b,i)=>b.setAttribute('aria-pressed',i === mode));
    const clue = tr('‘'+item.wrong+'’가 있는 자리를 다시 살펴보세요.', 'Take another look at the word “'+item.wrong+'”.');
    one('#reply').textContent = [clue, item.hint, item.reason][mode];
    one('.count',exercise).textContent = countText(example,examples.length);
    flip(mark);
    flip(one('#reply'));
  }
  function countText(i,total) {
    const digits = x => String(x).padStart(2,'0');
    return digits(i+1)+' / '+digits(total);
  }
  modes.forEach((button,i)=>button.addEventListener('click',()=>{mode=i; showExample();}));
  all('[data-step]',exercise).forEach(b=>b.addEventListener('click',()=>{
    example = (example + Number(b.dataset.step) + examples.length) % examples.length;
    mode = 0;
    showExample();
    flip(one('.sentence'));
  }));

  // 저장소의 연구 자료와 구분되는 장식용 도형입니다. 각각 한 점, 두 파동, 세 고리를 그립니다.
  function illustration(svg) {
    const ns = 'http://www.w3.org/2000/svg';
    const kind = svg.dataset.shape;
    const uid = 'ink-'+kind;
    const gradient = document.createElementNS(ns,'linearGradient');
    gradient.id = uid;
    const colors = kind === 'audit' ? ['#489cff','#afefff','#329cd9'] :
      kind === 'focus' ? ['#ff8746','#ffbc8e','#ffe0ae'] : ['#ff995a','#ead5c5','#5cc7ff'];
    colors.forEach((color,i)=>{
      const stop = document.createElementNS(ns,'stop');
      stop.setAttribute('offset',i/2);
      stop.setAttribute('stop-color',color);
      gradient.append(stop);
    });
    svg.append(gradient);
    for(let i=0; i<33; i++) {
      const line = document.createElementNS(ns,'path');
      const a = i/32;
      const t = a*2-1;
      let d;
      if(kind==='audit') {
        d='M8 '+(85+t*19)+' C84 '+(-60+110*a)+' 106 '+(246-145*a)+' 174 '+(98-t*17)+' S255 '+(-34+135*a)+' 332 '+(79+t*20);
      } else if (kind==='focus') {
        d='M18 '+(85+70*t)+' C119 '+(103+72*t)+' 164 '+(85-100*t)+' 209 85 S285 '+(85+32*t)+' 322 '+(85+t*12);
      } else {
        d='';
        for(let j=0;j<=132;j++) {
          const u = j/132*Math.PI*2;
          const x = 170+(105+26*t)*Math.sin(2*u+.38*t);
          const y = 85+(60+10*t)*Math.cos(3*u+.4*t);
          d+=(j?'L':'M')+x.toFixed(1)+' '+y.toFixed(1);
        }
      }
      line.setAttribute('d',d);
      line.setAttribute('stroke','url(#'+uid+')');
      line.setAttribute('opacity',kind === 'collaboration' ? '.38' : String(.38+.47*a));
      if (i%4===0) line.setAttribute('stroke-dasharray','1 4');
      svg.append(line);
      // 구역이 처음 보일 때 세 점이 각 곡선을 한 번씩 따라갑니다.
      if (i === 8 || i === 16 || i === 24) {
        const dot = line.cloneNode(false);
        dot.setAttribute('class','traveller');
        dot.setAttribute('pathLength','100');
        dot.setAttribute('stroke-dasharray','.1 101');
        dot.style.setProperty('--step',i / 32 + 's');
        svg.append(dot);
      }
    }
  }
  all('.lines').forEach(illustration);

  // 모션 효과가 꺼져 있거나 자바스크립트가 실행되지 않아도 본문은 보입니다.
  if ('IntersectionObserver' in window) {
    const entering = new IntersectionObserver(items=>{
      for(const item of items) if(item.isIntersecting) {
        if (!paused && !reduced.matches) item.target.classList.add('arrive');
        entering.unobserve(item.target);
      }
    },{rootMargin:'0px 0px -3% 0px'});
    all('.rise').forEach(el=>entering.observe(el));
  }


  // 각 논문 행에서 제목·저자·연도를 그대로 가져옵니다.
  const citation = one('#citation');
  const area = one('textarea',citation);
  const status = one('[role=status]',citation);
  let selectedPaper;
  function cite(bib) {
    const paper = selectedPaper;
    const read = selector => one(selector,paper).textContent.trim();
    const title = read('h3');
    const authors = read('.authors');
    const year = read('.pub-meta span');
    const [venue, note = ''] = read('.venue').split(' · ');
    const url = one('a.source',paper)?.href;
    const {bibtype:kind = 'misc', pages} = paper.dataset;
    const escapeTeX = s => s.replace(/[&%_#$]/g, '\\$&');
    const authorList = authors.split(', ').map(author=>{
      author = escapeTeX(author);
      if (ko) return '{'+author+'}';
      const words = author.split(' ');
      return words.pop()+', '+words.join(' ');
    });
    const details = [venue, note].filter(Boolean).join(', ');
    const text = [authors+' ('+year+').',title+'.',details+'.',url].filter(Boolean).join(' ');
    const fields = {
      author:authorList.join(' and '),
      title:'{'+escapeTeX(title)+'}',
      year,
      ...(kind === 'inproceedings' ? {booktitle:escapeTeX(venue)} : {note:escapeTeX(details)}),
      ...(pages && {pages}),
      ...(url && {url})
    };
    const record = '@'+kind+'{Lee'+year+paper.id.replace('-paper','')+',\n'+
      Object.entries(fields).map(([key,value])=>'  '+key+' = {'+value+'}').join(',\n')+'\n}';
    area.value = bib ? record : text;
    status.textContent = '';
    all('.format button').forEach((button,n)=>button.setAttribute('aria-pressed',n === Number(bib)));
  }
  all('.expand-paper').forEach(button=>button.addEventListener('click',()=>{
    const summary = document.getElementById(button.getAttribute('aria-controls'));
    summary.hidden = !summary.hidden;
    button.setAttribute('aria-expanded',!summary.hidden);
  }));
  all('.cite').forEach(button=>button.addEventListener('click',()=>{
    selectedPaper = button.closest('.paper');
    cite(false);
    openDialog(citation);
  }));
  all('.format button').forEach((b,i)=>b.addEventListener('click',()=>cite(i===1)));
  async function copy(text, el) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // 파일로 열었을 때 브라우저가 클립보드를 제한하면 직접 복사할 수 있게 선택합니다.
      if (el.select) { el.focus(); el.select(); }
      else {
        const range = document.createRange();
        range.selectNodeContents(el);
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
      }
      try { return document.execCommand('copy'); } catch { return false; }
    }
  }
  one('.copy-cite').addEventListener('click',async()=>{
    status.textContent = await copy(area.value,area) ? tr('복사했습니다.','Copied.') : tr('선택된 내용을 복사하세요.','Copy the selected text.');
  });
  let timer;
  one('.copy-email').addEventListener('click',async()=>{
    const email = one('.email');
    const ok = await copy(email.textContent.trim(),email);
    const toast=one('.toast');
    toast.textContent = ok ? tr('이메일 주소를 복사했습니다.','Email address copied.') : tr('선택된 주소를 복사하세요.','Copy the selected address.');
    clearTimeout(timer);
    timer = setTimeout(()=>{ toast.textContent=''; },2500);
  });

  // ONESETGO 슬라이드와 확대 보기에서 같은 순서를 유지합니다.
  const gallery = one('.gallery');
  const viewer = one('#viewer');
  const port = one('#slide-port');
  const magnify = one('.magnify');
  const pictures = all('.screen-open img');
  const captions = all('.slide-text p');
  let slide = 0;

  // 휴대폰에서도 큰 원본을 읽을 수 있게 합니다. 버튼으로 열면 시연 화면이 중앙에 옵니다.
  function zoomSlide(large, x = .7, y = .5) {
    port.classList.toggle('enlarged',large);
    magnify.setAttribute('aria-pressed',large);
    one('span',magnify).textContent = large ? tr('축소','Zoom out') : tr('확대','Zoom in');
    if (large) {
      port.scrollLeft = port.scrollWidth * x - port.clientWidth / 2;
      port.scrollTop = port.scrollHeight * y - port.clientHeight / 2;
    }
  }
  magnify.addEventListener('click',() => zoomSlide(!port.classList.contains('enlarged')));
  one('img',port).addEventListener('click',event=>{
    const box = event.currentTarget.getBoundingClientRect();
    zoomSlide(!port.classList.contains('enlarged'),
      (event.clientX-box.left)/box.width, (event.clientY-box.top)/box.height);
  });
  viewer.addEventListener('close',()=>zoomSlide(false));
  function setSlide(index) {
    slide = (index + pictures.length) % pictures.length;
    pictures.forEach((image,i)=>{
      image.hidden = i !== slide;
      captions[i].hidden = i !== slide;
    });
    all('.gallery .count, #viewer .count').forEach(el=>el.textContent=countText(slide,pictures.length));
    flip(pictures[slide]);
    if (viewer.open) {
      zoomSlide(false);
      const picture = one('img',viewer);
      picture.src = pictures[slide].src;
      picture.alt = pictures[slide].alt;
    }
  }
  all('.screen-open, .zoom').forEach(button=>button.addEventListener('click',()=>{
    openDialog(viewer);
    setSlide(slide);
  }));
  for(const panel of [gallery,viewer]) {
    all('[data-step]',panel).forEach(button=>button.addEventListener('click',()=>setSlide(slide+Number(button.dataset.step))));
    panel.addEventListener('keydown',event=>{
      if (event.target === port && port.classList.contains('enlarged')) return;
      if(event.key==='ArrowLeft' || event.key==='ArrowRight'){
        event.preventDefault();
        setSlide(slide+(event.key==='ArrowLeft' ? -1 : 1));
      }
    });
    let start;
    panel.addEventListener('touchstart',e=>{
      start=e.touches.length===1 && !port.classList.contains('enlarged') ? e.touches[0] : null;
    },{passive:true});
    panel.addEventListener('touchend',e=>{
      if (!start) return;
      const dx = e.changedTouches[0].clientX - start.clientX;
      const dy = e.changedTouches[0].clientY - start.clientY;
      if(Math.abs(dx)>55 && Math.abs(dx)>Math.abs(dy)*1.4) setSlide(slide+(dx<0?1:-1));
      start=null;
    },{passive:true});
  }
})();
