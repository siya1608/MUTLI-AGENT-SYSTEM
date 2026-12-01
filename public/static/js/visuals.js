(() => {
  // ─── Liquid Specular Sheen on Mouse Move ───────────────────────────────────
  document.addEventListener('pointermove', (e) => {
    const cards = document.querySelectorAll('.liquid-card');
    for (const card of cards) {
      const rect = card.getBoundingClientRect();
      if (
        e.clientX >= rect.left - 40 &&
        e.clientX <= rect.right + 40 &&
        e.clientY >= rect.top - 40 &&
        e.clientY <= rect.bottom + 40
      ) {
        const x = ((e.clientX - rect.left) / rect.width) * 100;
        const y = ((e.clientY - rect.top) / rect.height) * 100;
        card.style.setProperty('--mx', `${x.toFixed(1)}%`);
        card.style.setProperty('--my', `${y.toFixed(1)}%`);
      }
    }
  });

  // ─── Aurora WebGL Background ──────────────────────────────────────────────
  let energyTarget = 1.0;
  let energyCurrent = 1.0;

  const canvas = document.getElementById('aurora-bg');
  const gl = canvas ? canvas.getContext('webgl') : null;

  if (canvas && gl) {
    const resizeCanvas = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
      gl.viewport(0, 0, canvas.width, canvas.height);
    };
    window.addEventListener('resize', resizeCanvas);
    resizeCanvas();

    const vsSource = `
      attribute vec2 position;
      varying vec2 v_uv;
      void main() {
        v_uv = position * 0.5 + 0.5;
        gl_Position = vec4(position, 0.0, 1.0);
      }
    `;

    const fsSource = `
      precision highp float;
      varying vec2 v_uv;
      uniform float u_time;
      uniform float u_energy;

      void main() {
        vec2 uv = v_uv;
        float t = u_time * 0.09;
        vec2 p = uv * 2.8;

        for (int i = 1; i < 5; i++) {
          float fi = float(i);
          p += vec2(
            0.55 / fi * sin(fi * p.y + t + 0.45 * fi) + 0.85,
            0.48 / fi * sin(fi * p.x + t * 1.15 + 0.32 * fi) + 1.25
          );
        }

        float f = 0.5 + 0.5 * sin(p.x + p.y);
        float f2 = 0.5 + 0.5 * cos(p.x * 0.7 - p.y * 0.8 + t * 0.5);

        vec3 obsidian = vec3(0.015, 0.025, 0.065);
        vec3 deepIndigo = vec3(0.055, 0.075, 0.21);
        vec3 cyanGlow = vec3(0.03, 0.16, 0.30);

        vec3 col = mix(obsidian, deepIndigo, smoothstep(0.15, 0.85, f));
        col += cyanGlow * smoothstep(0.35, 0.92, f2) * (0.28 * u_energy);
        col += vec3(0.10, 0.11, 0.36) * pow(f, 2.2) * (0.22 * u_energy);

        // Soft edge vignette
        float dist = distance(uv, vec2(0.5, 0.48));
        col *= 1.0 - smoothstep(0.45, 1.15, dist) * 0.45;

        gl_FragColor = vec4(col, 1.0);
      }
    `;

    const compileShader = (type, src) => {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      return sh;
    };

    const prog = gl.createProgram();
    gl.attachShader(prog, compileShader(gl.VERTEX_SHADER, vsSource));
    gl.attachShader(prog, compileShader(gl.FRAGMENT_SHADER, fsSource));
    gl.linkProgram(prog);
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

    const posAttr = gl.getAttribLocation(prog, 'position');
    gl.enableVertexAttribArray(posAttr);
    gl.vertexAttribPointer(posAttr, 2, gl.FLOAT, false, 0, 0);

    const uTime = gl.getUniformLocation(prog, 'u_time');
    const uEnergy = gl.getUniformLocation(prog, 'u_energy');

    const renderAurora = (t) => {
      energyCurrent += (energyTarget - energyCurrent) * 0.04;
      gl.uniform1f(uTime, t * 0.001);
      gl.uniform1f(uEnergy, energyCurrent);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      requestAnimationFrame(renderAurora);
    };
    requestAnimationFrame(renderAurora);
  }

  // ─── Three.js Neural Core Sphere ──────────────────────────────────────────
  const sphereContainer = document.getElementById('neural-sphere');
  let sphereState = 'idle'; // idle | orchestrating | researching | validating | complete
  let targetMouseX = 0;
  let targetMouseY = 0;

  if (sphereContainer && typeof THREE !== 'undefined') {
    const sw = sphereContainer.clientWidth || window.innerWidth;
    const sh = sphereContainer.clientHeight || 410;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(65, sw / sh, 0.1, 1000);
    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.setSize(sw, sh);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    sphereContainer.appendChild(renderer.domElement);

    const geo = new THREE.IcosahedronGeometry(1.85, 4);
    const pointsMat = new THREE.PointsMaterial({
      color: 0x6366f1,
      size: 0.032,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
    });
    const spherePoints = new THREE.Points(geo, pointsMat);
    scene.add(spherePoints);

    const wireMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      wireframe: true,
      transparent: true,
      opacity: 0.055,
      blending: THREE.AdditiveBlending,
    });
    const wireMesh = new THREE.Mesh(geo, wireMat);
    scene.add(wireMesh);

    const ringGeo = new THREE.TorusGeometry(2.35, 0.008, 12, 96);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x818cf8,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
    });
    const orbitalRing = new THREE.Mesh(ringGeo, ringMat);
    orbitalRing.rotation.x = Math.PI / 2.6;
    scene.add(orbitalRing);

    const partGeo = new THREE.BufferGeometry();
    const N = 320;
    const pos = new Float32Array(N * 3);
    for (let i = 0; i < N * 3; i++) pos[i] = (Math.random() - 0.5) * 9.5;
    partGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const partMat = new THREE.PointsMaterial({
      color: 0xc7d2fe,
      size: 0.014,
      transparent: true,
      opacity: 0.38,
      blending: THREE.AdditiveBlending,
    });
    const particles = new THREE.Points(partGeo, partMat);
    scene.add(particles);

    camera.position.z = 4.2;

    window.addEventListener('pointermove', (e) => {
      targetMouseX = (e.clientX / window.innerWidth - 0.5) * 0.45;
      targetMouseY = (e.clientY / window.innerHeight - 0.5) * 0.3;
    });

    window.addEventListener('resize', () => {
      const w = sphereContainer.clientWidth;
      const h = sphereContainer.clientHeight;
      if (!w || !h) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });

    const stateColors = {
      idle: { p: 0x6366f1, w: 0x38bdf8, speed: 0.0014, energy: 1.0 },
      orchestrating: { p: 0x818cf8, w: 0x6366f1, speed: 0.0045, energy: 1.5 },
      researching: { p: 0x38bdf8, w: 0x0ea5e9, speed: 0.006, energy: 1.75 },
      validating: { p: 0x34d399, w: 0x10b981, speed: 0.005, energy: 1.55 },
      complete: { p: 0x6ee7b7, w: 0x38bdf8, speed: 0.0018, energy: 1.15 },
    };

    const targetColor = new THREE.Color(0x6366f1);
    const targetWire = new THREE.Color(0x38bdf8);

    const animateSphere = (t) => {
      requestAnimationFrame(animateSphere);
      const cfg = stateColors[sphereState] || stateColors.idle;
      energyTarget = cfg.energy;

      targetColor.setHex(cfg.p);
      targetWire.setHex(cfg.w);
      pointsMat.color.lerp(targetColor, 0.06);
      wireMat.color.lerp(targetWire, 0.06);

      spherePoints.rotation.y += cfg.speed;
      wireMesh.rotation.y += cfg.speed;
      spherePoints.rotation.x += cfg.speed * 0.4;
      orbitalRing.rotation.z += cfg.speed * 0.8;

      camera.position.x += (targetMouseX - camera.position.x) * 0.04;
      camera.position.y += (-targetMouseY - camera.position.y) * 0.04;
      camera.lookAt(0, 0, 0);

      const pulse = Math.sin(t * 0.0012) * 0.035 + 1;
      spherePoints.scale.set(pulse, pulse, pulse);
      wireMesh.scale.set(pulse, pulse, pulse);
      particles.rotation.y -= 0.00035;

      renderer.render(scene, camera);
    };
    requestAnimationFrame(animateSphere);
  }

  // ─── SVG Workflow Packet Animator ─────────────────────────────────────────
  function animateEdgePacket(edgeId, color = '#38bdf8', durationMs = 650) {
    const path = document.getElementById(edgeId);
    const packet = document.getElementById('svg-packet');
    if (!path || !packet || typeof path.getTotalLength !== 'function') return;

    const totalLen = path.getTotalLength();
    const start = performance.now();
    packet.setAttribute('fill', color);
    packet.setAttribute('opacity', '1');

    path.classList.add('neural-line-active');

    function frame(now) {
      const progress = Math.min(1, (now - start) / durationMs);
      const pt = path.getPointAtLength(totalLen * progress);
      packet.setAttribute('cx', pt.x);
      packet.setAttribute('cy', pt.y);
      if (progress < 1) {
        requestAnimationFrame(frame);
      } else {
        packet.setAttribute('opacity', '0');
        setTimeout(() => path.classList.remove('neural-line-active'), 400);
      }
    }
    requestAnimationFrame(frame);
  }

  window.MidnightVisuals = {
    setSphereState(next) {
      sphereState = next || 'idle';
    },
    pulseEdge(edgeId, color) {
      animateEdgePacket(edgeId, color);
    },
    async pulseFullPipeline() {
      const sequence = [
        ['edge-input-orch', '#818cf8'],
        ['edge-orch-res', '#38bdf8'],
        ['edge-res-tavily', '#38bdf8'],
        ['edge-tavily-val', '#34d399'],
        ['edge-val-synth', '#6ee7b7'],
      ];
      for (const [edge, col] of sequence) {
        animateEdgePacket(edge, col, 480);
        await new Promise((r) => setTimeout(r, 420));
      }
    },
  };
})();
