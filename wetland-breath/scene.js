import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

// Create a crisp 3-step gradient texture for Three.js MeshToonMaterial
function createToonGradient() {
  const data = new Uint8Array([
    95, 130, 125, 255,
    185, 215, 200, 255,
    255, 255, 248, 255
  ]);
  const tex = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

// Custom Cel-Shaded Translucent TPU Inflatable Material (三渲二 + Fresnel Rim Glow)
function createTpuMaterial(baseHex, shadowHex, rimHex) {
  return new THREE.ShaderMaterial({
    transparent: true,
    side: THREE.DoubleSide,
    uniforms: {
      uLightDir: { value: new THREE.Vector3(0.6, 0.85, 0.45).normalize() },
      uBaseColor: { value: new THREE.Color(baseHex) },
      uShadowColor: { value: new THREE.Color(shadowHex) },
      uRimColor: { value: new THREE.Color(rimHex) },
      uBreath: { value: 0.4 },
      uTime: { value: 0.0 }
    },
    vertexShader: `
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      varying vec2 vUv;
      uniform float uBreath;
      uniform float uTime;
      void main() {
        vUv = uv;
        // Subtle organic air-pressure surface billow
        vec3 pos = position + normal * (uBreath * 0.045 + sin(uTime * 2.5 + position.x * 3.0) * 0.008 * uBreath);
        vec4 worldPos = modelMatrix * vec4(pos, 1.0);
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      varying vec2 vUv;
      uniform vec3 uLightDir;
      uniform vec3 uBaseColor;
      uniform vec3 uShadowColor;
      uniform vec3 uRimColor;
      uniform float uBreath;

      void main() {
        vec3 N = normalize(gl_FrontFacing ? vNormalW : -vNormalW);
        vec3 V = normalize(vViewDir);
        float ndl = dot(N, normalize(uLightDir));

        // 3-band cel shading quantization
        float band = ndl > 0.42 ? 1.0 : (ndl > -0.08 ? 0.62 : 0.25);
        vec3 col = mix(uShadowColor, uBaseColor, band);

        // Specular cel highlight dot
        vec3 H = normalize(normalize(uLightDir) + V);
        float spec = step(0.88, max(dot(N, H), 0.0));
        col += vec3(0.28, 0.30, 0.26) * spec;

        // BOTW-style luminous Fresnel rim glow (stronger when inflated!)
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 2.3);
        col = mix(col, uRimColor, fresnel * (0.45 + 0.42 * uBreath));

        // Subtle heat-sealed TPU seam line near silhouette edge
        float edgeInk = smoothstep(0.76, 0.92, fresnel);
        col = mix(col, uShadowColor * 0.65, edgeInk * 0.38);

        float alpha = mix(0.76, 0.95, fresnel * 0.65 + uBreath * 0.22);
        gl_FragColor = vec4(col, alpha);
      }
    `
  });
}

// Custom Stylized Zelda Toon Water Pond Shader (Caustics + Shore Foam + Reactive Breath Ripples)
function createToonWaterMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    uniforms: {
      uTime: { value: 0 },
      uBreath: { value: 0.3 },
      uRippleStrength: { value: 1.0 },
      uShallowColor: { value: new THREE.Color('#6EDAD0') },
      uDeepColor: { value: new THREE.Color('#1D7D8C') },
      uFoamColor: { value: new THREE.Color('#F5FFF9') }
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      uniform float uTime;
      uniform float uBreath;
      uniform float uRippleStrength;
      uniform vec3 uShallowColor;
      uniform vec3 uDeepColor;
      uniform vec3 uFoamColor;

      void main() {
        float dist = length(vWorldPos.xz);

        // Depth gradient with stepped cel bands
        float depthT = smoothstep(1.2, 10.5, dist);
        float celDepth = floor(depthT * 3.0) / 3.0;
        vec3 waterCol = mix(uShallowColor, uDeepColor, mix(depthT, celDepth, 0.55));

        // Stylized animated caustics
        float c1 = sin(vWorldPos.x * 2.4 + uTime * 1.1) * cos(vWorldPos.z * 2.4 - uTime * 0.9);
        float c2 = sin((vWorldPos.x + vWorldPos.z) * 1.8 - uTime * 0.8);
        float caustic = smoothstep(0.55, 0.72, (c1 + c2) * 0.5 + 0.3);
        waterCol = mix(waterCol, uFoamColor, caustic * 0.16);

        // Expanding white concentric breath ripples around the TPU sculpture
        float ringWave = sin(dist * 3.6 - uTime * 3.2);
        float ringMask = smoothstep(0.82 - uBreath * 0.14, 0.96, ringWave);
        float ringFade = smoothstep(7.2, 1.4, dist) * smoothstep(0.6, 1.5, dist);
        float ripple = ringMask * ringFade * (0.28 + 0.72 * uBreath) * uRippleStrength;

        // Crisp shore foam around outer wetland ring
        float shoreFoam = smoothstep(5.4, 6.2, dist + sin(atan(vWorldPos.z, vWorldPos.x) * 8.0 + uTime) * 0.18)
                        * smoothstep(7.6, 6.4, dist);

        vec3 finalCol = mix(waterCol, uFoamColor, clamp(ripple + shoreFoam * 0.65, 0.0, 0.92));

        // Soft distance horizon fade
        float edgeAlpha = smoothstep(26.0, 14.0, dist);
        gl_FragColor = vec4(finalCol, 0.92 * edgeAlpha);
      }
    `
  });
}

// Custom Painted BOTW Sky Dome Shader
function createSkyDome() {
  const geo = new THREE.SphereGeometry(65, 32, 20);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTop: { value: new THREE.Color('#4EA8DE') },
      uMid: { value: new THREE.Color('#B9ECEB') },
      uHorizon: { value: new THREE.Color('#FDF0C5') },
      uSunDir: { value: new THREE.Vector3(0.55, 0.38, -0.74).normalize() }
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vDir;
      uniform vec3 uTop;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      uniform vec3 uSunDir;
      void main() {
        float h = clamp(vDir.y, 0.0, 1.0);
        vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.28, h));
        col = mix(col, uTop, smoothstep(0.22, 0.85, h));

        // Soft painterly sun halo
        float sunAmt = max(dot(normalize(vDir), uSunDir), 0.0);
        col += vec3(1.0, 0.96, 0.80) * smoothstep(0.985, 0.996, sunAmt) * 0.9;
        col += vec3(1.0, 0.92, 0.72) * pow(sunAmt, 10.0) * 0.35;

        gl_FragColor = vec4(col, 1.0);
      }
    `
  });
  return new THREE.Mesh(geo, mat);
}

export class WetlandScene {
  constructor(container) {
    this.container = container;
    this.preset = 'water';
    this.time = 0;
    this.breath = 0.2;
    this.burstEnergy = 0;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog('#D8F0E8', 16, 48);

    this.camera = new THREE.PerspectiveCamera(
      42,
      container.clientWidth / container.clientHeight,
      0.1,
      120
    );
    this.defaultCamPos = new THREE.Vector3(0, 3.8, 7.2);
    this.targetCamPos = this.defaultCamPos.clone();
    this.camera.position.copy(this.defaultCamPos);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.enablePan = false;
    this.controls.minDistance = 4.0;
    this.controls.maxDistance = 12.5;
    this.controls.maxPolarAngle = Math.PI * 0.46;
    this.controls.minPolarAngle = Math.PI * 0.14;
    this.controls.target.set(0, 1.05, 0);

    this.toonGrad = createToonGradient();
    this.tpuMaterials = [];
    this.reeds = [];
    this.windRibbons = [];

    this._setupLights();
    this._buildEnvironment();
    this._buildSculptures();
    this._buildParticles();
    this._buildWindRibbons();
    this.setPreset('water');

    window.addEventListener('resize', () => this._onResize());
  }

  _setupLights() {
    const hemi = new THREE.HemisphereLight('#E7F9FF', '#4C8B68', 1.15);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight('#FFF6DD', 1.65);
    sun.position.set(7, 11, 5);
    this.scene.add(sun);

    const rim = new THREE.DirectionalLight('#6EF2C5', 0.65);
    rim.position.set(-6, 4, -7);
    this.scene.add(rim);
  }

  _buildEnvironment() {
    // Painted BOTW Sky Dome
    this.scene.add(createSkyDome());

    // Stylized Toon Water Pond
    this.waterMat = createToonWaterMaterial();
    const water = new THREE.Mesh(new THREE.CircleGeometry(28, 64), this.waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.y = 0;
    this.scene.add(water);

    // Center mossy sanctuary stone pedestal
    const stoneMat = new THREE.MeshToonMaterial({ color: '#8FA89B', gradientMap: this.toonGrad });
    const mossMat = new THREE.MeshToonMaterial({ color: '#6FB96D', gradientMap: this.toonGrad });
    const darkMossMat = new THREE.MeshToonMaterial({ color: '#4B8E5C', gradientMap: this.toonGrad });

    const baseStone = new THREE.Mesh(new THREE.CylinderGeometry(1.55, 1.85, 0.36, 24), stoneMat);
    baseStone.position.y = 0.02;
    this.scene.add(baseStone);

    const runeRing = new THREE.Mesh(
      new THREE.RingGeometry(1.22, 1.36, 40),
      new THREE.MeshBasicMaterial({ color: '#6EF2C5', side: THREE.DoubleSide, transparent: true, opacity: 0.72 })
    );
    runeRing.rotation.x = -Math.PI / 2;
    runeRing.position.y = 0.21;
    this.runeRing = runeRing;
    this.scene.add(runeRing);

    // Surrounding mossy wetland islands (arc in background & sides)
    const islandSpecs = [
      { x: -5.4, z: -3.2, rx: 3.1, rz: 2.3, h: 0.65 },
      { x: 5.2, z: -3.8, rx: 3.4, rz: 2.5, h: 0.75 },
      { x: -0.4, z: -6.8, rx: 4.5, rz: 2.4, h: 0.9 },
      { x: -6.4, z: 2.6, rx: 2.3, rz: 1.8, h: 0.45 },
      { x: 6.3, z: 2.2, rx: 2.4, rz: 1.9, h: 0.5 }
    ];
    for (const is of islandSpecs) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12), mossMat);
      m.scale.set(is.rx, is.h, is.rz);
      m.position.set(is.x, -0.08, is.z);
      this.scene.add(m);
    }

    // Distant misty BOTW-style mountain silhouettes
    const mtnMat = new THREE.MeshToonMaterial({ color: '#6CAAB0', gradientMap: this.toonGrad });
    const mtns = [
      { x: -16, z: -24, r: 8, h: 9.5 },
      { x: 2, z: -28, r: 10, h: 11.5 },
      { x: 18, z: -23, r: 9, h: 8.5 }
    ];
    for (const mt of mtns) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(mt.r, mt.h, 7), mtnMat);
      cone.position.set(mt.x, mt.h * 0.42 - 0.5, mt.z);
      this.scene.add(cone);
    }

    // Floating Lily Pads around the pond
    const padGeo = new THREE.CylinderGeometry(0.45, 0.45, 0.04, 18, 1, false, 0.25, Math.PI * 1.82);
    const padPositions = [
      [-2.4, 1.5, 0.9], [2.6, 1.4, 1.1], [-2.9, -1.3, 0.85],
      [2.8, -1.6, 1.0], [1.2, 2.7, 0.75], [-1.5, 2.8, 0.8]
    ];
    this.lilyPads = [];
    for (const [px, pz, sc] of padPositions) {
      const pad = new THREE.Mesh(padGeo, darkMossMat);
      pad.scale.setScalar(sc);
      pad.position.set(px, 0.03, pz);
      pad.rotation.y = Math.random() * Math.PI * 2;
      this.scene.add(pad);
      this.lilyPads.push({ mesh: pad, baseY: 0.03, phase: Math.random() * 6.28 });
    }

    // Swaying Wetland Reeds (clustered on the mossy banks)
    const reedGeo = new THREE.ConeGeometry(0.055, 1.75, 5);
    reedGeo.translate(0, 0.875, 0);
    const reedMat = new THREE.MeshToonMaterial({ color: '#5AA45C', gradientMap: this.toonGrad });
    const tipMat = new THREE.MeshToonMaterial({ color: '#C9A86A', gradientMap: this.toonGrad });

    const clusters = [
      [-4.6, -2.5], [-5.5, -1.9], [4.5, -2.9], [5.4, -2.1],
      [-2.1, -5.6], [1.8, -5.7], [-5.8, 2.1], [5.7, 1.8]
    ];
    for (const [cx, cz] of clusters) {
      for (let i = 0; i < 6; i++) {
        const g = new THREE.Group();
        const stalk = new THREE.Mesh(reedGeo, reedMat);
        const hScale = 0.75 + Math.random() * 0.65;
        stalk.scale.set(1, hScale, 1);
        g.add(stalk);

        if (i % 2 === 0) {
          const tip = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.22, 4, 6), tipMat);
          tip.position.y = 1.55 * hScale;
          g.add(tip);
        }
        g.position.set(cx + (Math.random() - 0.5) * 1.4, 0.15, cz + (Math.random() - 0.5) * 1.2);
        this.scene.add(g);
        this.reeds.push({ group: g, offset: Math.random() * 6.28, amp: 0.08 + Math.random() * 0.07 });
      }
    }
  }

  _buildSculptures() {
    this.sculptureRoot = new THREE.Group();
    this.sculptureRoot.position.set(0, 0.28, 0);
    this.scene.add(this.sculptureRoot);

    // 1. WATER SCULPTURE — Concentric translucent TPU ripple dome + floating air torus rings
    this.waterGroup = new THREE.Group();
    const waterTpuMat = createTpuMaterial('#F4FFFD', '#6BC3C8', '#7AF5E8');
    this.tpuMaterials.push(waterTpuMat);

    this.waterCore = new THREE.Mesh(new THREE.SphereGeometry(0.85, 32, 24), waterTpuMat);
    this.waterCore.scale.set(1.2, 0.55, 1.2);
    this.waterCore.position.y = 0.55;
    this.waterGroup.add(this.waterCore);

    this.waterRing1 = new THREE.Mesh(new THREE.TorusGeometry(1.12, 0.18, 16, 48), waterTpuMat);
    this.waterRing1.rotation.x = Math.PI / 2;
    this.waterRing1.position.y = 0.42;
    this.waterGroup.add(this.waterRing1);

    this.waterRing2 = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.14, 16, 40), waterTpuMat);
    this.waterRing2.rotation.x = Math.PI / 2;
    this.waterRing2.position.y = 0.85;
    this.waterGroup.add(this.waterRing2);
    this.sculptureRoot.add(this.waterGroup);

    // 2. PLANTS SCULPTURE — Double-layer 5-petal translucent TPU Lotus that unfolds!
    this.plantsGroup = new THREE.Group();
    const plantTpuMat = createTpuMaterial('#FFFDF7', '#7FC497', '#9DF7C8');
    const innerPetalMat = createTpuMaterial('#FFF5F2', '#D9A7B0', '#FFE3A3');
    this.tpuMaterials.push(plantTpuMat, innerPetalMat);

    // Sculpted petal geometry (elongated soft cushion)
    const petalGeo = new THREE.SphereGeometry(0.42, 22, 16);
    petalGeo.scale(0.62, 1.55, 0.24);
    petalGeo.translate(0, 0.62, 0);

    this.outerPetals = [];
    this.innerPetals = [];

    for (let i = 0; i < 5; i++) {
      const angle = (i / 5) * Math.PI * 2;
      const pivot = new THREE.Group();
      pivot.position.y = 0.25;
      pivot.rotation.y = angle;
      const mesh = new THREE.Mesh(petalGeo, plantTpuMat);
      pivot.add(mesh);
      this.plantsGroup.add(pivot);
      this.outerPetals.push(pivot);

      const innerPivot = new THREE.Group();
      innerPivot.position.y = 0.30;
      innerPivot.rotation.y = angle + Math.PI / 5;
      const innerMesh = new THREE.Mesh(petalGeo, innerPetalMat);
      innerMesh.scale.setScalar(0.74);
      innerPivot.add(innerMesh);
      this.plantsGroup.add(innerPivot);
      this.innerPetals.push(innerPivot);
    }

    const coreGlow = new THREE.Mesh(
      new THREE.SphereGeometry(0.28, 18, 14),
      new THREE.MeshBasicMaterial({ color: '#FCE588' })
    );
    coreGlow.position.y = 0.42;
    this.lotusCore = coreGlow;
    this.plantsGroup.add(coreGlow);
    this.sculptureRoot.add(this.plantsGroup);

    // 3. BIRD SCULPTURE — Sculptural Twin-Chamber Translucent TPU Wings that Flap & Lift!
    this.birdGroup = new THREE.Group();
    const birdTpuMat = createTpuMaterial('#FFFFFF', '#7BB3D4', '#8CEBFF');
    this.tpuMaterials.push(birdTpuMat);

    // Build graceful curved wing shape
    const wingShape = new THREE.Shape();
    wingShape.moveTo(0, 0);
    wingShape.quadraticCurveTo(0.85, 0.55, 1.95, 0.22);
    wingShape.quadraticCurveTo(1.55, -0.35, 0.85, -0.45);
    wingShape.quadraticCurveTo(0.35, -0.38, 0, -0.18);
    wingShape.closePath();

    const wingGeo = new THREE.ExtrudeGeometry(wingShape, {
      depth: 0.14,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.07,
      bevelSegments: 5
    });
    wingGeo.center();
    wingGeo.translate(0.95, 0, 0);

    this.birdBody = new THREE.Group();
    this.birdBody.position.y = 1.05;

    const keel = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.72, 8, 14), birdTpuMat);
    keel.rotation.x = Math.PI / 2;
    this.birdBody.add(keel);

    this.leftWingPivot = new THREE.Group();
    const leftWing = new THREE.Mesh(wingGeo, birdTpuMat);
    leftWing.scale.x = -1;
    this.leftWingPivot.add(leftWing);
    this.birdBody.add(this.leftWingPivot);

    this.rightWingPivot = new THREE.Group();
    const rightWing = new THREE.Mesh(wingGeo, birdTpuMat);
    this.rightWingPivot.add(rightWing);
    this.birdBody.add(this.rightWingPivot);

    this.birdGroup.add(this.birdBody);
    this.sculptureRoot.add(this.birdGroup);
  }

  _buildParticles() {
    const count = 90;
    const pos = new Float32Array(count * 3);
    this.particleBase = [];
    for (let i = 0; i < count; i++) {
      const r = 0.8 + Math.random() * 6.5;
      const a = Math.random() * Math.PI * 2;
      const x = Math.cos(a) * r;
      const y = 0.4 + Math.random() * 3.8;
      const z = Math.sin(a) * r;
      pos[i * 3] = x;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = z;
      this.particleBase.push({ x, y, z, speed: 0.35 + Math.random() * 0.65, phase: Math.random() * 6.28 });
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color: '#FFF6B8',
      size: 0.14,
      transparent: true,
      opacity: 0.85
    });
    this.particles = new THREE.Points(geo, mat);
    this.scene.add(this.particles);
  }

  _buildWindRibbons() {
    // Stylized BOTW white updraft ribbons (visible mainly in Bird Lift mode)
    this.ribbonGroup = new THREE.Group();
    const ribbonMat = new THREE.MeshBasicMaterial({
      color: '#FFFFFF',
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide
    });
    for (let i = 0; i < 4; i++) {
      const pts = [];
      const radius = 1.45 + i * 0.25;
      const startAngle = (i / 4) * Math.PI * 2;
      for (let s = 0; s <= 18; s++) {
        const t = s / 18;
        const ang = startAngle + t * Math.PI * 1.4;
        pts.push(new THREE.Vector3(Math.cos(ang) * radius, 0.3 + t * 2.4, Math.sin(ang) * radius));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.024, 6, false), ribbonMat.clone());
      this.ribbonGroup.add(tube);
      this.windRibbons.push(tube);
    }
    this.scene.add(this.ribbonGroup);
  }

  setPreset(preset) {
    this.preset = preset;
    this.waterGroup.visible = preset === 'water';
    this.plantsGroup.visible = preset === 'plants';
    this.birdGroup.visible = preset === 'bird';

    // Gentle camera angle shifts for each sculpture
    if (preset === 'water') {
      this.targetCamPos.set(0.4, 3.6, 7.0);
    } else if (preset === 'plants') {
      this.targetCamPos.set(-1.2, 4.1, 6.4);
    } else {
      this.targetCamPos.set(1.6, 3.2, 7.4);
    }
    this.camTransition = 0.8;
  }

  resetCamera() {
    this.targetCamPos.copy(this.defaultCamPos);
    this.camTransition = 1.0;
  }

  triggerBurst() {
    this.burstEnergy = 1.0;
  }

  update(dt, breathLevel) {
    this.time += dt;
    this.breath = breathLevel; // [0..1]
    this.burstEnergy = Math.max(0, this.burstEnergy - dt * 0.9);

    // Smooth camera preset transition (stops if user drags)
    if (this.camTransition > 0) {
      this.camera.position.lerp(this.targetCamPos, Math.min(1, dt * 3.5));
      this.camTransition -= dt;
    }
    this.controls.update();

    // Update shaders
    this.waterMat.uniforms.uTime.value = this.time;
    this.waterMat.uniforms.uBreath.value = breathLevel;
    this.waterMat.uniforms.uRippleStrength.value = this.preset === 'water' ? 1.25 : 0.65;

    for (const m of this.tpuMaterials) {
      m.uniforms.uBreath.value = breathLevel;
      m.uniforms.uTime.value = this.time;
    }

    // Glowing floor rune pulse
    this.runeRing.material.opacity = 0.42 + breathLevel * 0.52;
    this.runeRing.scale.setScalar(1.0 + breathLevel * 0.08);

    // Animate active 3D TPU sculpture
    if (this.preset === 'water') {
      const s = 0.88 + breathLevel * 0.34;
      this.waterCore.scale.set(1.15 * s, 0.42 + breathLevel * 0.42, 1.15 * s);
      this.waterRing1.scale.setScalar(0.92 + breathLevel * 0.28);
      this.waterRing1.position.y = 0.38 + breathLevel * 0.16;
      this.waterRing2.scale.setScalar(0.86 + breathLevel * 0.36);
      this.waterRing2.position.y = 0.72 + breathLevel * 0.32;
      this.waterGroup.rotation.y = this.time * 0.18;
    } else if (this.preset === 'plants') {
      const openOuter = 0.25 + breathLevel * 0.95; // petals unfold outward
      const openInner = 0.12 + breathLevel * 0.65;
      for (const p of this.outerPetals) {
        p.children[0].rotation.x = openOuter;
      }
      for (const p of this.innerPetals) {
        p.children[0].rotation.x = openInner;
      }
      this.lotusCore.scale.setScalar(0.85 + breathLevel * 0.45);
      this.plantsGroup.rotation.y = this.time * 0.14;
    } else {
      const flap = -0.35 + breathLevel * 0.95; // wing lift
      this.leftWingPivot.rotation.z = -flap;
      this.rightWingPivot.rotation.z = flap;
      this.birdBody.position.y = 0.95 + breathLevel * 0.55 + Math.sin(this.time * 2.2) * 0.05;
      this.birdGroup.rotation.y = Math.sin(this.time * 0.45) * 0.25;
    }

    // Wind ribbons (active for Bird, subtle otherwise)
    this.ribbonGroup.rotation.y += dt * (this.preset === 'bird' ? 1.8 : 0.45);
    for (const tube of this.windRibbons) {
      const targetOp = this.preset === 'bird' ? (0.22 + breathLevel * 0.55) : 0.0;
      tube.material.opacity += (targetOp - tube.material.opacity) * Math.min(1, dt * 5);
    }

    // Wind-swaying reeds
    const windBoost = 1.0 + breathLevel * 0.6;
    for (const r of this.reeds) {
      r.group.rotation.z = Math.sin(this.time * 1.7 + r.offset) * r.amp * windBoost;
      r.group.rotation.x = Math.cos(this.time * 1.3 + r.offset) * r.amp * 0.6;
    }

    // Gentle bobbing lily pads
    for (const lp of this.lilyPads) {
      lp.mesh.position.y = lp.baseY + Math.sin(this.time * 1.6 + lp.phase) * 0.025;
    }

    // Drifting golden pollen / firefly particles
    const posAttr = this.particles.geometry.attributes.position;
    for (let i = 0; i < this.particleBase.length; i++) {
      const b = this.particleBase[i];
      const lift = (this.time * b.speed * 0.45 + (this.preset === 'plants' ? breathLevel * 0.6 : 0)) % 4.0;
      posAttr.setXYZ(
        i,
        b.x + Math.sin(this.time * 0.9 + b.phase) * (0.35 + this.burstEnergy * 0.8),
        0.35 + ((b.y + lift) % 4.2),
        b.z + Math.cos(this.time * 0.8 + b.phase) * (0.35 + this.burstEnergy * 0.8)
      );
    }
    posAttr.needsUpdate = true;
    this.particles.material.size = 0.13 + this.burstEnergy * 0.14;

    this.renderer.render(this.scene, this.camera);
  }

  _onResize() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }
}
