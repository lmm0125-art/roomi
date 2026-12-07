// ============================================================
// 루미 원정대 — 3D 섬 (2026-11-30)
//  · 같은 원정(판)을 3D 로 걸어 다니며 진행한다. 규칙은 전부 서버 · 2D 와 같다(Expedition API).
//  · world.js(대세계)와 별도 엔진 · 씬. 열 때 만들고 닫을 때 dispose 한다.
//  · 의존: window.Expedition (expedition.js), window.BABYLON (CDN), assets/robot-expressive.glb.
//  · ★ 2026-12-07 (v1.95) 씬 정밀화 — 태양 원반 · 젖은 모래 · 나무 색 변형 · 모닥불 돌레/침낭 ·
//    제단 공양 그릇 · 시련 모서리 기둥 · 몬스터 배 무늬 · 발밑 고리 숨결 (구조·규칙·조작 불변)
// ============================================================
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);

  // 수치 (구현 가이드 부록 D)
  const ISLAND_R = 40, WALK_R = 38.5;
  const LAYER_GAP = 13, SPREAD = 11;
  const SPEED = 6, NODE_DIST = 3, SHARD_DIST = 1.5, NODE_PUSH = 1.2;
  const SHARDS = 6;
  const TYPE_NAME = { monster: '오개념 몬스터', trial: '시련의 방', altar: '가르침의 제단', camp: '캠프', boss: '안개 왕', start: '출발' };

  // ───────── 공용 도구 (v1.89 섬 업그레이드) ─────────
  // 저사양 판정: 터치 기기이거나 코어가 4개 이하이면 그림자 · 입자 · 장식을 줄인다
  const LOW = !!(window.matchMedia && matchMedia('(pointer: coarse)').matches) || (navigator.hardwareConcurrency || 8) <= 4;

  // 조작 안내 문구: 터치 기기는 «누르기 · 끌기» 를 먼저 보여 준다(키보드 안내는 빼고)
  const TOUCH = !!(window.matchMedia && matchMedia('(hover: none) and (pointer: coarse)').matches);
  const CTRL_DESK = ['WASD · 방향키로 걷기', '땅을 누르면 그곳으로 걷기', 'E 로 들어가기', 'ESC 로 나가기'];
  const CTRL_TOUCH = ['땅을 톡 누르면 걸어가요', '화면을 끌면 둘러봐요', '가까이 가면 «들어가기» 버튼을 눌러요'];
  const TIP_KEY = 'roomi_isl_tip_v1';

  // 색 팔레트(RGB 0–1)
  const PAL = {
    stone: [0.62, 0.60, 0.57], darkStone: [0.30, 0.29, 0.34], wood: [0.52, 0.36, 0.22],
    cloth: [0.88, 0.22, 0.24], monster: [0.56, 0.36, 0.86], gold: [1, 0.82, 0.32],
    rune: [0.35, 0.9, 1], fire: [1, 0.55, 0.2], bossCore: [0.95, 0.18, 0.28], mint: [0.45, 0.95, 0.78],
  };

  // 시드 고정 난수(mulberry32): 같은 판이면 장식 배치가 항상 같다
  function rngLocal(seed) {
    let a = (seed >>> 0) || 1;
    return () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const lerp3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

  // 섬 가장자리 반지름: 울퉁불퉁하지만 ISLAND_R(40) 아래로 내려가지 않는다(걷는 범위 38.5 보다 항상 바깥)
  function rimR(th) {
    const s = (I.seed % 1000) * 0.01;
    const n = 0.5 + 0.5 * Math.sin(3 * th + s) + 0.3 * Math.sin(5 * th + s * 2.3) + 0.15 * Math.sin(11 * th + s * 5.1);
    return ISLAND_R + Math.max(0, n) * 1.6;
  }
  // 모래 띠 너비: 방향마다 다르다
  function sandW(th) { return 1.2 + 1.0 * (0.5 + 0.5 * Math.sin(4 * th + (I.seed % 97))); }

  // 공용 재질 캐시: 같은 key 는 한 번만 만들고 dispose 때 함께 정리한다
  function mat(key, diffuse, emissive, opts) {
    if (I.mats[key]) return I.mats[key];
    const B = window.BABYLON;
    const m = new B.StandardMaterial('isl_' + key, I.scene);
    m.diffuseColor = new B.Color3(diffuse[0], diffuse[1], diffuse[2]);
    m.specularColor = new B.Color3(0.06, 0.06, 0.06);
    if (emissive) m.emissiveColor = new B.Color3(emissive[0], emissive[1], emissive[2]);
    if (opts && opts.alpha != null) m.alpha = opts.alpha;
    if (opts && opts.twoSided) m.backFaceCulling = false;
    I.mats[key] = m;
    return m;
  }

  const I = {
    engine: null, scene: null, cam: null,
    player: null, anims: {}, animName: '',
    nodes: new Map(),          // id → { root, halo, fog, type, x, z, fadeT }
    shards: [],                // { mesh, idx }
    paths: [],
    keys: {}, target: null,
    open: false, opening: false, cancel: false,
    t: 0, prompt: null, unsub: null,
    onKeyDown: null, onKeyUp: null, onResize: null, pickObs: null,
    seed: 0,
    inst: null,                // SceneInstrumentation(draw call 집계 · 디버그 stats 용)
    mats: {},                  // 공용 재질 캐시(mat())
    tpl: {},                   // 노드 종류별 원본 메시(createInstance 의 원형)
    sun: null, shadow: null, glow: null, motes: null,
    campFx: [], flag: null, fallback: null, debrisSpin: null, dotTex: null,
    seaTex: null, seaGlint: null, foamMat: null, terrain: null,
    deco: [], clouds: [], grassTex: null,
    pring: null, sunDisc: null, sunTex: null,        // ★ v1.95 발밑 고리 · 태양 원반
  };

  function toast(msg) { if (typeof window.toast === 'function') window.toast(msg); }
  function setLoading(on, msg) {
    const l = $('#isl-loading');
    if (!l) return;
    l.classList.toggle('hidden', !on);
    const s = l.querySelector('span');
    if (s && msg) s.textContent = msg;
  }

  // 노드 위치: 층 순서대로 x, 층 안에서 위→아래(z). 2D 지도와 같은 순서를 쓴다.
  function layoutFor(view) {
    const pos = {};
    const byLayer = {};
    view.nodes.forEach((n) => { (byLayer[n.layer] = byLayer[n.layer] || []).push(n); });
    Object.keys(byLayer).forEach((L) => {
      const list = byLayer[L];
      list.forEach((n, i) => {
        pos[n.id] = { x: (Number(L) - 2.5) * LAYER_GAP, z: (i - (list.length - 1) / 2) * SPREAD };
      });
    });
    return pos;
  }

  // 조각 위치: 판의 시드에서 각도를 정한다(규칙과 무관한 배치)
  function shardPos(seed, i) {
    const ang = (i * 2 * Math.PI) / SHARDS + ((seed % 997) / 997) * 2 * Math.PI;
    const rad = 7 + (i % 3) * 4;
    return { x: Math.cos(ang) * rad, z: Math.sin(ang) * rad };
  }

  // ───────── 씬 만들기 ─────────
  // 하늘: 큰 안쪽 구 + 세로 그라데이션 텍스처. 안개는 하늘에 적용하지 않는다(검게 눌리는 것을 막는다)
  function buildSky() {
    const B = window.BABYLON;
    const sky = B.MeshBuilder.CreateSphere('isl_sky', { diameter: 600, segments: 16, sideOrientation: B.Mesh.BACKSIDE }, I.scene);
    sky.infiniteDistance = true;
    sky.isPickable = false;
    sky.applyFog = false;
    const dt = new B.DynamicTexture('isl_skyTex', { width: 4, height: 256 }, I.scene, false);
    const ctx = dt.getContext();
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, '#4a9be0');      // 천정(위)
    g.addColorStop(0.42, '#8fc8ee');
    g.addColorStop(0.52, '#c4e2f3');   // 지평선
    g.addColorStop(1, '#cfe4ec');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 4, 256);
    dt.update();
    const skyMat = new B.StandardMaterial('isl_skyMat', I.scene);
    skyMat.disableLighting = true;
    skyMat.backFaceCulling = false;
    skyMat.emissiveTexture = dt;
    skyMat.diffuseColor = new B.Color3(0, 0, 0);
    skyMat.specularColor = new B.Color3(0, 0, 0);
    sky.material = skyMat;
    I.mats.sky = skyMat;
    I.skyTex = dt;
    // 먼 바다가 흐려지도록 가벼운 선형 안개(바다 끝은 fogEnd 밖이라 보이지 않는다)
    I.scene.fogMode = B.Scene.FOGMODE_LINEAR;
    I.scene.fogStart = 60;
    I.scene.fogEnd = 150;
    I.scene.fogColor = new B.Color3(0.80, 0.90, 0.96);
    buildClouds();
  }

  // 구름: 통통한 덩어리 몇 개를 합친 메시 1종을 createInstance 로 띄워 천천히 흘린다(저사양은 수를 줄인다).
  //   하늘 구와 같은 재질 규칙(조명 끔 · 안개 끔 · emissive)으로 낮 하늘에 자연스럽게 녹인다.
  function buildClouds() {
    const B = window.BABYLON;
    const rng = rngLocal(0xc10d);
    const blobs = [];
    const add = (x, y, z, d) => {
      const s = B.MeshBuilder.CreateSphere('isl_cl', { diameter: d, segments: 6 }, I.scene);
      s.position.set(x, y, z);
      s.scaling.y = 0.62;
      blobs.push(s);
    };
    add(0, 0, 0, 9); add(5.2, -0.4, 1.2, 7); add(-5.4, -0.5, -0.8, 7.4); add(2.2, 1.2, -2.0, 6); add(-2.4, 1.0, 2.2, 5.6);
    const cloud = B.Mesh.MergeMeshes(blobs, true, true);
    cloud.name = 'isl_cloud';
    const cm = new B.StandardMaterial('isl_cloudMat', I.scene);
    cm.disableLighting = true;
    cm.emissiveColor = new B.Color3(1, 1, 1);
    cm.diffuseColor = new B.Color3(0, 0, 0);
    cm.specularColor = new B.Color3(0, 0, 0);
    cm.alpha = 0.9;
    cloud.material = cm;
    cloud.isPickable = false;
    cloud.applyFog = false;
    cloud.isVisible = false;                             // 원본은 숨기고 복제본만 그린다
    I.mats.cloud = cm;
    I.clouds = [];
    const N = LOW ? 6 : 12;
    for (let i = 0; i < N; i++) {
      const m = cloud.createInstance('isl_cloud_' + i);
      const a = (i / N) * Math.PI * 2 + rng() * 0.5, r = 95 + rng() * 55;
      m.position.set(Math.cos(a) * r, 16 + rng() * 20, Math.sin(a) * r);
      m.rotation.y = rng() * Math.PI * 2;
      m.scaling.setAll(1.0 + rng() * 1.3);
      m.isPickable = false;
      m.applyFog = false;
      I.clouds.push({ mesh: m, sp: 0.5 + rng() * 0.7 });
    }
  }

  // 조명: 따뜻한 주광 + 차가운 보조광. 그림자는 주광 하나에만 · 저사양은 끈다. 글로우는 지정한 메시만
  function buildLights() {
    const B = window.BABYLON;
    const hemi = new B.HemisphericLight('isl_hemi', new B.Vector3(0, 1, 0), I.scene);
    hemi.intensity = 0.55;
    hemi.diffuse = new B.Color3(0.78, 0.86, 1.0);
    hemi.groundColor = new B.Color3(0.36, 0.32, 0.28);
    const sun = new B.DirectionalLight('isl_sun', new B.Vector3(-0.5, -1, 0.35), I.scene);
    sun.position = new B.Vector3(40, 70, -30);
    sun.intensity = 1.1;
    sun.diffuse = new B.Color3(1.0, 0.93, 0.80);
    I.sun = sun;
    if (!LOW) {
      I.shadow = new B.ShadowGenerator(1024, sun);
      I.shadow.usePoissonSampling = true;
      I.shadow.setDarkness(0.45);
    }
    I.glow = new B.GlowLayer('isl_glow', I.scene, { mainTextureRatio: LOW ? 0.25 : 0.5 });
    I.glow.intensity = 0.6;
    // ★ 2026-12-07 (v1.95) 태양 원반 — 주광이 오는 방향(40,70,-30) 하늘에 부드러운 발광 디스크.
//    라이트가 아니라 emissive+opacityTexture 이라 조명 예산과 무관(라이트 3개 그대로).
    try {
      const st = new B.DynamicTexture('isl_sunTex', { width: 128, height: 128 }, I.scene, true);
      const sc2 = st.getContext();
      const sg = sc2.createRadialGradient(64, 64, 6, 64, 64, 64);
      sg.addColorStop(0, 'rgba(255,252,240,1)');
      sg.addColorStop(0.35, 'rgba(255,248,222,0.95)');
      sg.addColorStop(0.7, 'rgba(255,238,190,0.32)');
      sg.addColorStop(1, 'rgba(255,238,190,0)');
      sc2.fillStyle = sg; sc2.fillRect(0, 0, 128, 128);
      st.update(); st.hasAlpha = true;
      I.sunTex = st;
      const smat = new B.StandardMaterial('isl_sunMat', I.scene);
      smat.disableLighting = true;
      smat.emissiveColor = new B.Color3(1, 0.98, 0.9);
      smat.diffuseColor = new B.Color3(0, 0, 0);
      smat.specularColor = new B.Color3(0, 0, 0);
      smat.opacityTexture = st;
      I.mats.sun = smat;
      const disc = B.MeshBuilder.CreateDisc('isl_sun', { radius: 15, tessellation: 32 }, I.scene);
      // ★ 낮게(약 13°) — 지면 궤도 카메라(beta 상한 1.47) 로 하늘에 실제로 보이는 높이(수평선 위 아침Sun)
      disc.position = new B.Vector3(40, 12, -30).normalize().scale(268);
      disc.billboardMode = B.Mesh.BILLBOARDMODE_ALL;
      disc.material = smat;
      disc.isPickable = false;
      disc.applyFog = false;
      I.sunDisc = disc;
      glowAdd(disc);
    } catch (e) { /* 태양이 없어도 씬은 계속 */ }
  }

  // 점 (px,pz) 에서 선분 (a→b) 까지의 거리
  function distSeg(px, pz, ax, az, bx, bz) {
    const dx = bx - ax, dz = bz - az;
    const L = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / L));
    return Math.hypot(ax + dx * t - px, az + dz * t - pz);
  }

  // 정점 색: 잔디 2–3톤 · 모래 얼룩 · 바위 띠 · 길 근처 흙색
  function groundColor(ring, x, z, pos, edges) {
    if (ring.kind === 'rock') {
      const g = 0.40 + 0.10 * (0.5 + 0.5 * Math.sin(x * 1.7 + z * 2.3));
      return [g, g * 0.98, g * 0.95];
    }
    if (ring.kind === 'sand') return [0.93, 0.85, 0.62];
    if (ring.kind === 'wetsand') return [0.78, 0.68, 0.50];   // ★ v1.95 물가 바로 위 젖은 모래(한 톤 어둡게)
    const SHADE = [0.34, 0.60, 0.30], SUN = [0.55, 0.80, 0.38], DRY = [0.78, 0.76, 0.50];
    const n = 0.5 + 0.25 * Math.sin(x * 0.19 + I.seed * 0.01) + 0.25 * Math.cos(z * 0.23 - x * 0.07);
    let c = lerp3(SHADE, SUN, Math.min(1, Math.max(0, n)));
    const p = Math.max(0, Math.sin(x * 0.11 + 1.7) * Math.sin(z * 0.13 - 0.4) - 0.55) / 0.45;
    c = lerp3(c, DRY, Math.min(1, p) * 0.8);
    if (ring.t > 0.93) c = lerp3(c, [0.93, 0.85, 0.62], (ring.t - 0.93) / 0.07);
    let dmin = Infinity;
    edges.forEach(([a, b]) => {
      const p1 = pos[a], q1 = pos[b];
      if (!p1 || !q1) return;
      dmin = Math.min(dmin, distSeg(x, z, p1.x, p1.z, q1.x, q1.z));
    });
    if (dmin < 1.8) c = lerp3(c, [0.70, 0.58, 0.40], 1 - dmin / 1.8);
    return c;
  }

  // 잔디 결 텍스처: 흰 바탕에 밝고 어두운 얼룩 + 짧은 풀 결을 그린다. 정점 색(잔디·모래·흙) 위에 «곱해져»
  // 평평하던 땅에 결이 생긴다. 이음매가 보이지 않게 가장자리를 넘는 그림은 주변 9칸에도 함께 그린다.
  function grassDetailTex() {
    const B = window.BABYLON;
    const S = 256;
    const t = new B.DynamicTexture('isl_grassDetail', { width: S, height: S }, I.scene, true);
    const ctx = t.getContext();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, S, S);
    const rng = rngLocal(0x6a55);
    const wrap = (fn) => { for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) fn(ox, oy); };
    for (let i = 0; i < 120; i++) {                     // 큰 얼룩(밝은 곳 / 그늘진 곳) — ★ v1.95 90→120
      const x = rng() * S, y = rng() * S, r = 10 + rng() * 26, dark = rng() < 0.5;
      wrap((ox, oy) => {
        const g = ctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
        g.addColorStop(0, dark ? 'rgba(110,140,104,0.20)' : 'rgba(255,255,224,0.20)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(x + ox, y + oy, r, 0, 6.283); ctx.fill();
      });
    }
    for (let i = 0; i < 1500; i++) {                   // 짧은 풀 결 — ★ v1.95 900→1500(텍스처 1회 비용)
      const x = rng() * S, y = rng() * S, l = 3 + rng() * 5, a = -1.57 + (rng() - 0.5) * 0.9;
      ctx.strokeStyle = rng() < 0.5 ? 'rgba(86,128,78,0.24)' : 'rgba(255,255,214,0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); ctx.stroke();
    }
    t.update();
    t.wrapU = t.wrapV = B.Texture.WRAP_ADDRESSMODE;
    I.grassTex = t;
    return t;
  }

  // 섬 지형: 링(ring) 격자 하나 = mesh 1개 · draw call 1개. 잔디 윗면은 y=0 으로 평평하다(플레이어가 뜨거나 가라앉지 않는다).
  // 메시 이름은 반드시 'island' — onPointer 의 땅 선택이 이 이름으로 찾는다.
  function buildTerrain(pos, edges) {
    const B = window.BABYLON;
    const SEG = 128, GR = 16;                       // 둘레 128칸 · 잔디 링 16겹
    const rings = [];
    for (let k = 0; k <= GR; k++) {
      const t = k / GR;
      rings.push({ r: (th) => rimR(th) * Math.max(t, 0.002), y: () => 0, kind: 'grass', t });
    }
    rings.push({ r: (th) => rimR(th) + sandW(th) * 0.5, y: () => -0.10, kind: 'sand', t: 1 });
    rings.push({ r: (th) => rimR(th) + sandW(th) * 0.86, y: () => -0.28, kind: 'wetsand', t: 1 });   // ★ v1.95 젖은 모래 띠
    rings.push({ r: (th) => rimR(th) + sandW(th), y: () => -0.38, kind: 'sand', t: 1 });
    rings.push({ r: (th) => rimR(th) + sandW(th) + 0.3, y: (th) => -1.1 + 0.25 * Math.sin(7 * th), kind: 'rock', t: 1 });
    rings.push({ r: (th) => rimR(th) + sandW(th) + 0.8, y: () => -2.6, kind: 'rock', t: 1 });
    const P = [], C = [], UV = [], IDX = [], W = SEG + 1;
    rings.forEach((ring) => {
      for (let i = 0; i <= SEG; i++) {              // 이음매를 위해 마지막 점을 한 번 더 둔다
        const th = (i / SEG) * Math.PI * 2, r = ring.r(th);
        const x = Math.cos(th) * r, z = Math.sin(th) * r;
        P.push(x, ring.y(th), z);
        UV.push(x / 7, z / 7);                       // 평면 투영 — 결 텍스처가 7m 마다 한 번 반복된다
        const c = groundColor(ring, x, z, pos, edges);
        C.push(c[0], c[1], c[2], 1);
      }
    });
    for (let k = 0; k < rings.length - 1; k++) {
      for (let i = 0; i < SEG; i++) {
        const a = k * W + i, b = a + 1, c = a + W, d = c + 1;
        IDX.push(a, c, b, b, c, d);
      }
    }
    let N = [];
    B.VertexData.ComputeNormals(P, IDX, N);
    if (N[(W * 2) * 3 + 1] < 0) {                   // 법선이 아래를 보면 삼각형 감는 방향을 뒤집는다
      for (let j = 0; j < IDX.length; j += 3) { const t = IDX[j + 1]; IDX[j + 1] = IDX[j + 2]; IDX[j + 2] = t; }
      N = [];
      B.VertexData.ComputeNormals(P, IDX, N);
    }
    const vd = new B.VertexData();
    vd.positions = P; vd.indices = IDX; vd.normals = N; vd.colors = C; vd.uvs = UV;
    const island = new B.Mesh('island', I.scene);
    vd.applyToMesh(island);
    const gm = mat('ground', [1, 1, 1]);            // 색은 정점 색이 낸다
    gm.useVertexColors = true;
    gm.diffuseTexture = grassDetailTex();           // 정점 색 × 결 텍스처
    island.material = gm;
    island.receiveShadows = true;
    island.freezeWorldMatrix();
    return island;
  }

  // 바다: 물결 텍스처(확산 + 반짝임)를 천천히 반대 방향으로 흘린다. 해안 거품은 섬 윤곽을 따라 3겹 링.
  function buildSea() {
    const B = window.BABYLON;
    const SEG = 128;
    const sea = B.MeshBuilder.CreateGround('isl_sea', { width: 320, height: 320, subdivisions: 1 }, I.scene);
    sea.position.y = -0.35;
    sea.isPickable = false;
    const rng = rngLocal((I.seed ^ 0x5ea) >>> 0);
    const SZ = 256;
    const diff = new B.DynamicTexture('isl_seaTex', { width: SZ, height: SZ }, I.scene, true);
    const glint = new B.DynamicTexture('isl_seaGlint', { width: SZ, height: SZ }, I.scene, true);
    const dctx = diff.getContext(), gctx = glint.getContext();
    dctx.fillStyle = '#2f7fb8'; dctx.fillRect(0, 0, SZ, SZ);
    gctx.fillStyle = '#000'; gctx.fillRect(0, 0, SZ, SZ);
    // 바탕에 큰 농담 얼룩을 깔아 «평평한 파랑» 이 되지 않게 한다(가장자리를 넘는 부분은 9칸에 함께)
    for (let i = 0; i < 26; i++) {
      const x = rng() * SZ, y = rng() * SZ, r = 26 + rng() * 46, deep = rng() < 0.55;
      for (const ox of [-SZ, 0, SZ]) for (const oy of [-SZ, 0, SZ]) {
        const g = dctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
        g.addColorStop(0, deep ? 'rgba(18,70,128,0.26)' : 'rgba(96,178,220,0.22)');
        g.addColorStop(1, 'rgba(47,127,184,0)');
        dctx.fillStyle = g;
        dctx.beginPath(); dctx.arc(x + ox, y + oy, r, 0, 6.283); dctx.fill();
      }
    }
    // 가장자리를 넘는 호는 주변 9칸에도 그려 이음매가 보이지 않게 한다
    const arcAt = (ctx, x, y, r, a0, a1, w, col) => {
      for (const ox of [-SZ, 0, SZ]) for (const oy of [-SZ, 0, SZ]) {
        ctx.strokeStyle = col; ctx.lineWidth = w; ctx.beginPath(); ctx.arc(x + ox, y + oy, r, a0, a1); ctx.stroke();
      }
    };
    for (let i = 0; i < 70; i++) {
      const x = rng() * SZ, y = rng() * SZ, r = 6 + rng() * 22;
      const a0 = rng() * 6.28, a1 = a0 + 0.6 + rng() * 1.2, w = 1 + rng() * 1.5;
      arcAt(dctx, x, y, r, a0, a1, w, `rgba(255,255,255,${(0.08 + rng() * 0.12).toFixed(3)})`);
    }
    for (let i = 0; i < 40; i++) {
      const x = rng() * SZ, y = rng() * SZ, r = 4 + rng() * 14;
      const a0 = rng() * 6.28, a1 = a0 + 0.5 + rng() * 0.9, w = 0.6 + rng() * 0.6;
      arcAt(gctx, x, y, r, a0, a1, w, `rgba(255,255,255,${(0.25 + rng() * 0.15).toFixed(3)})`);
    }
    diff.update(); glint.update();
    diff.wrapU = diff.wrapV = B.Texture.WRAP_ADDRESSMODE;
    glint.wrapU = glint.wrapV = B.Texture.WRAP_ADDRESSMODE;
    diff.uScale = diff.vScale = 16;
    glint.uScale = glint.vScale = 16;
    const sm = new B.StandardMaterial('isl_seaMat', I.scene);
    sm.diffuseTexture = diff;
    sm.emissiveTexture = glint;
    sm.emissiveColor = new B.Color3(0.35, 0.45, 0.5);
    sm.specularColor = new B.Color3(0.5, 0.55, 0.6);
    sm.specularPower = 48;
    sea.material = sm;
    I.seaTex = diff; I.seaGlint = glint;

    // 해안 거품: 섬 윤곽(rimR + sandW) 기준 3겹. 안쪽 흰색 → 바깥으로 갈수록 투명
    const rings = [
      { o: 0.1, c: [1, 1, 1], a: 0.85 },
      { o: 0.9, c: [0.55, 0.9, 0.9], a: 0.55 },
      { o: 6, c: [0.55, 0.9, 0.9], a: 0 },
    ];
    const FP = [], FC = [], FN = [], FI = [], FW = SEG + 1;
    rings.forEach((rg) => {
      for (let i = 0; i <= SEG; i++) {
        const th = (i / SEG) * Math.PI * 2;
        const r = rimR(th) + sandW(th) + rg.o;
        FP.push(Math.cos(th) * r, -0.30, Math.sin(th) * r);
        FC.push(rg.c[0], rg.c[1], rg.c[2], rg.a);
        FN.push(0, 1, 0);
      }
    });
    for (let k = 0; k < rings.length - 1; k++) {
      for (let i = 0; i < SEG; i++) {
        const a = k * FW + i, b = a + 1, c = a + FW, d = c + 1;
        FI.push(a, c, b, b, c, d);
      }
    }
    const fv = new B.VertexData();
    fv.positions = FP; fv.indices = FI; fv.normals = FN; fv.colors = FC;
    const foam = new B.Mesh('isl_foam', I.scene);
    fv.applyToMesh(foam);
    foam.hasVertexAlpha = true;
    foam.isPickable = false;
    const fm = new B.StandardMaterial('isl_foamMat', I.scene);
    fm.diffuseColor = new B.Color3(1, 1, 1);
    fm.emissiveColor = new B.Color3(0.25, 0.3, 0.3);
    fm.specularColor = new B.Color3(0, 0, 0);
    fm.useVertexColors = true;
    fm.backFaceCulling = false;
    foam.material = fm;
    foam.freezeWorldMatrix();
    I.foamMat = fm;

    // 얕은 물: 해안에서 16m 까지 청록빛이 번지고 멀수록 깊은 바다색으로 사라진다(열대 섬 느낌)
    const SH = [
      { o: 0, c: [0.42, 0.90, 0.86], a: 0.62 },
      { o: 5, c: [0.34, 0.80, 0.86], a: 0.38 },
      { o: 16, c: [0.24, 0.62, 0.82], a: 0 },
    ];
    const SP = [], SC = [], SN = [], SI = [];
    SH.forEach((rg) => {
      for (let i = 0; i <= SEG; i++) {
        const th = (i / SEG) * Math.PI * 2;
        const r = rimR(th) + sandW(th) + rg.o;
        SP.push(Math.cos(th) * r, -0.33, Math.sin(th) * r);
        SC.push(rg.c[0], rg.c[1], rg.c[2], rg.a);
        SN.push(0, 1, 0);
      }
    });
    for (let k = 0; k < SH.length - 1; k++) {
      for (let i = 0; i < SEG; i++) {
        const a = k * FW + i, b = a + 1, c = a + FW, d = c + 1;
        SI.push(a, c, b, b, c, d);
      }
    }
    const sv = new B.VertexData();
    sv.positions = SP; sv.indices = SI; sv.normals = SN; sv.colors = SC;
    const shallow = new B.Mesh('isl_shallow', I.scene);
    sv.applyToMesh(shallow);
    shallow.hasVertexAlpha = true;
    shallow.isPickable = false;
    const shm = new B.StandardMaterial('isl_shallowMat', I.scene);
    shm.diffuseColor = new B.Color3(1, 1, 1);
    shm.emissiveColor = new B.Color3(0.18, 0.30, 0.30);
    shm.specularColor = new B.Color3(0, 0, 0);
    shm.useVertexColors = true;
    shm.backFaceCulling = false;
    shallow.material = shm;
    shallow.freezeWorldMatrix();
  }

  // 길: 디딤돌을 노드 사이에 놓는다. 디딤돌은 thin instance 한 메시로 그린다(draw call 1개). 노드 기둥 근처는 건너뛴다.
  function buildPaths(pos, edges) {
    const B = window.BABYLON;
    const rng = rngLocal((I.seed ^ 0x9a7) >>> 0);
    const list = [];
    edges.forEach(([a, b]) => {
      const p = pos[a], q = pos[b];
      if (!p || !q) return;
      const dx = q.x - p.x, dz = q.z - p.z, len = Math.hypot(dx, dz);
      if (len < 4) return;
      const nx = -dz / len, nz = dx / len;                // 길의 법선(옆으로 흔들기용)
      for (let d = 1.8; d <= len - 1.8; d += 1.5) {
        const t = d / len;
        const jit = (rng() - 0.5) * 0.3;
        list.push({
          x: p.x + dx * t + nx * jit, z: p.z + dz * t + nz * jit,
          s: 0.8 + rng() * 0.3, ang: rng() * Math.PI * 2,
        });
      }
    });
    I.paths = [];
    if (!list.length) return;
    const buf = new Float32Array(list.length * 16);
    list.forEach((s, i) => {
      const m = B.Matrix.Compose(new B.Vector3(s.s, 1, s.s), B.Quaternion.RotationAxis(B.Axis.Y, s.ang), new B.Vector3(s.x, 0.04, s.z));
      m.copyToArray(buf, i * 16);
    });
    const step = B.MeshBuilder.CreateCylinder('isl_step', { diameter: 0.9, height: 0.08, tessellation: 7 }, I.scene);
    step.material = mat('step', PAL.stone);
    step.isPickable = false;
    step.thinInstanceSetBuffer('matrix', buf, 16, true);
    step.thinInstanceRefreshBoundingInfo();
    step.freezeWorldMatrix();
    I.paths = [step];
  }

  // 조각: 원본 1개의 createInstance 6개. 위치 · 줍기 판정(SHARD_DIST)은 예전과 같다.
  function buildShards(view) {
    const B = window.BABYLON;
    I.shards = [];
    const src = B.MeshBuilder.CreatePolyhedron('isl_shard', { type: 1, size: 0.32 }, I.scene);
    src.material = mat('shard', PAL.gold, [0.9, 0.7, 0.15]);
    src.isPickable = false;
    src.isVisible = false;                               // 원본은 숨기고 복제본만 그린다
    for (let i = 0; i < SHARDS; i++) {
      const sp = shardPos(view.seed || 0, i);
      const m = src.createInstance('isl_shard_' + i);
      m.position.set(sp.x, 1.0, sp.z);
      m.scaling.set(1, 1.6, 1);
      m.isPickable = false;
      I.shards.push({ mesh: m, idx: i, base: sp });
      glowAdd(m);
    }
  }

  // 장식: 바위 · 풀숲 · 꽃을 thin instance 로 흩뿌린다. 길 · 노드 · 조각 · 시작점 근처는 피한다.
  // 꽃은 색마다 메시를 나눴다(thin instance 색 속성은 StandardMaterial 에서 확실하지 않아서).
  function buildDeco(pos, edges, view) {
    const B = window.BABYLON;
    I.deco = [];
    const rng = rngLocal(((I.seed ^ 0xdec0) >>> 0) || 1);
    const st = pos[view.node] || { x: -32.5, z: 0 };
    const nodes = Object.keys(pos).map((k) => pos[k]);
    const clear = (x, z) => {
      for (const q of nodes) if (Math.hypot(x - q.x, z - q.z) < 3.5) return false;
      for (const [a, b] of edges) {
        const p1 = pos[a], q1 = pos[b];
        if (p1 && q1 && distSeg(x, z, p1.x, p1.z, q1.x, q1.z) < 1.3) return false;
      }
      for (let i = 0; i < SHARDS; i++) {
        const s = shardPos(I.seed || 0, i);
        if (Math.hypot(x - s.x, z - s.z) < 2.0) return false;
      }
      return Math.hypot(x - st.x, z - st.z) >= 3.5;
    };
    const sample = (rMin, rMax, want) => {
      const out = [];
      for (let tries = 0; out.length < want && tries < want * 30; tries++) {
        const r = rMin + Math.sqrt(rng()) * (rMax - rMin);
        const th = rng() * Math.PI * 2;
        const x = Math.cos(th) * r, z = Math.sin(th) * r;
        if (clear(x, z)) out.push({ x, z, ry: rng() * Math.PI * 2, s: 0.8 + rng() * 0.5 });
      }
      return out;
    };
    // 기준 메시 1개 + thin instance: 첫 항목을 기준 자리에 두고 나머지는 상대 행렬로 쓴다
    const thin = (base, items, yOff) => {
      if (!items.length) { base.dispose(); return; }
      base.position.set(items[0].x, yOff, items[0].z);
      const buf = new Float32Array(Math.max(1, items.length - 1) * 16);
      for (let i = 1; i < items.length; i++) {
        const it = items[i];
        const m = B.Matrix.Compose(new B.Vector3(it.s, it.s, it.s), B.Quaternion.RotationAxis(B.Axis.Y, it.ry),
          new B.Vector3(it.x - items[0].x, 0, it.z - items[0].z));
        m.copyToArray(buf, (i - 1) * 16);
      }
      if (items.length > 1) {
        base.thinInstanceSetBuffer('matrix', buf, 16, true);
        base.thinInstanceRefreshBoundingInfo();
      }
      base.isPickable = false;
      base.freezeWorldMatrix();
      I.deco.push(base);
    };
    // 바위(해안 쪽)
    const rockBase = B.MeshBuilder.CreatePolyhedron('isl_rock', { type: 2, size: 0.45 }, I.scene);
    rockBase.material = mat('rock', [0.55, 0.53, 0.50]);
    thin(rockBase, sample(36, 39.5, LOW ? 18 : 36), 0.1);
    // 풀숲: 세 가닥을 합친 덤불
    const cones = [0, 1, 2].map((i) => {
      const c = B.MeshBuilder.CreateCylinder('isl_tuftc' + i, { diameterTop: 0, diameterBottom: 0.12, height: 0.5, tessellation: 4 }, I.scene);
      c.position.set(i === 0 ? -0.07 : (i === 1 ? 0.07 : 0), 0.25, 0);
      c.rotation.z = i === 0 ? 0.3 : (i === 1 ? -0.3 : 0);
      return c;
    });
    const tuft = B.Mesh.MergeMeshes(cones, true, true);
    tuft.name = 'isl_tuft';
    tuft.material = mat('tuft', [0.30, 0.58, 0.26]);
    thin(tuft, sample(0, 36, LOW ? 55 : 110), 0);
    // 꽃: 색마다 메시 1개(줄기 + 꽃송이)
    const FCOL = [[1, 0.85, 0.3], [1, 0.6, 0.75], [0.75, 0.7, 1]];
    const flowers = sample(0, 36, LOW ? 25 : 50);
    FCOL.forEach((col, ci) => {
      const stem = B.MeshBuilder.CreateCylinder('isl_fstem' + ci, { diameter: 0.04, height: 0.35, tessellation: 4 }, I.scene);
      stem.position.y = 0.175;
      const head = B.MeshBuilder.CreateSphere('isl_fhead' + ci, { diameter: 0.16, segments: 4 }, I.scene);
      head.position.y = 0.38;
      const fl = B.Mesh.MergeMeshes([stem, head], true, true);
      fl.name = 'isl_flower' + ci;
      fl.material = mat('flower' + ci, col);
      thin(fl, flowers.filter((_, i) => i % FCOL.length === ci), 0);
    });

    // 나무 2종(둥근 활엽수 · 야자나무): 정점 색으로 칠해 한 메시로 합친 뒤 thin instance.
    //   섬 가장자리 쪽에 배치해 «숲이 둘러싼 섬» 실루엣을 만들고, 노드·길·조각·시작점은 피한다.
    const clearWide = (x, z) => {
      for (const q of nodes) if (Math.hypot(x - q.x, z - q.z) < 5.5) return false;
      for (const [a, b] of edges) {
        const p1 = pos[a], q1 = pos[b];
        if (p1 && q1 && distSeg(x, z, p1.x, p1.z, q1.x, q1.z) < 2.6) return false;
      }
      for (let i = 0; i < SHARDS; i++) {
        const s = shardPos(I.seed || 0, i);
        if (Math.hypot(x - s.x, z - s.z) < 3.0) return false;
      }
      return Math.hypot(x - st.x, z - st.z) >= 5.5;
    };
    const sampleWide = (rMin, rMax, want) => {
      const out = [];
      for (let tries = 0; out.length < want && tries < want * 40; tries++) {
        const r = rMin + Math.sqrt(rng()) * (rMax - rMin);
        const th = rng() * Math.PI * 2;
        const x = Math.cos(th) * r, z = Math.sin(th) * r;
        if (clearWide(x, z)) out.push({ x, z, ry: rng() * Math.PI * 2, s: 0.85 + rng() * 0.45 });
      }
      return out;
    };
    const BARK = [0.42, 0.30, 0.20], LEAF_A = [0.28, 0.62, 0.30], LEAF_B = [0.38, 0.72, 0.34];
    const LEAF_C = [0.45, 0.66, 0.24], LEAF_D = [0.55, 0.75, 0.30];   // ★ v1.95 두 번째 색 변형(황록) — 같은 나무라도 개체색이 달라 숲이 풍부해 보인다
    // 둥근 활엽수: 줄기 + 잎 덩어리 3개 — ★ v1.95 색 변형 2종을 반반씩 심는다(메시 2개 추가, 드로우콜 +2)
    {
      const mkTree = (name, la, lb) => {
        const trunk = B.MeshBuilder.CreateCylinder(name + 'Tr', { diameterTop: 0.26, diameterBottom: 0.38, height: 1.7, tessellation: 7 }, I.scene);
        trunk.position.y = 0.85;
        const l1 = B.MeshBuilder.CreateSphere(name + 'L1', { diameter: 2.0, segments: 6 }, I.scene); l1.position.set(0, 2.4, 0);
        const l2 = B.MeshBuilder.CreateSphere(name + 'L2', { diameter: 1.5, segments: 6 }, I.scene); l2.position.set(0.65, 2.0, 0.3);
        const l3 = B.MeshBuilder.CreateSphere(name + 'L3', { diameter: 1.4, segments: 6 }, I.scene); l3.position.set(-0.6, 2.1, -0.35);
        return paintMerge(name, [
          { mesh: trunk, color: BARK }, { mesh: l1, color: la }, { mesh: l2, color: lb }, { mesh: l3, color: lb },
        ]);
      };
      const spots = sampleWide(17, 36.5, LOW ? 10 : 22);
      const treeA = mkTree('isl_treeRound', LEAF_A, LEAF_B);
      const treeB = mkTree('isl_treeRound2', LEAF_C, LEAF_D);
      thin(treeA, spots.filter((_, i) => i % 2 === 0), 0);
      thin(treeB, spots.filter((_, i) => i % 2 === 1), 0);
      if (I.shadow) { I.shadow.addShadowCaster(treeA, false); I.shadow.addShadowCaster(treeB, false); }
    }
    // 야자나무: 살짝 휜 줄기 + 부채 잎 7장 — ★ v1.95 색 변형 2종 반반(황록 잎)
    {
      const mkPalm = (name, la, lb) => {
        const seg1 = B.MeshBuilder.CreateCylinder(name + 'S1', { diameterTop: 0.20, diameterBottom: 0.28, height: 1.5, tessellation: 6 }, I.scene);
        seg1.position.y = 0.75;
        const seg2 = B.MeshBuilder.CreateCylinder(name + 'S2', { diameterTop: 0.16, diameterBottom: 0.20, height: 1.5, tessellation: 6 }, I.scene);
        seg2.position.set(0.14, 2.2, 0); seg2.rotation.z = -0.18;
        const parts = [{ mesh: seg1, color: BARK }, { mesh: seg2, color: BARK }];
        for (let k = 0; k < 7; k++) {
          // 잎: 납작하게 누른 타원 — 각진 판 대신 끝이 둥근 잎 모양이 된다
          const leaf = B.MeshBuilder.CreateSphere(name + 'Pl' + k, { diameter: 1, segments: 5 }, I.scene);
          const a = (k / 7) * Math.PI * 2;
          leaf.scaling.set(1.5, 0.07, 0.36);
          leaf.position.set(0.26 + Math.cos(a) * 0.74, 2.84, Math.sin(a) * 0.74);
          leaf.rotation.y = -a;
          leaf.rotation.z = -0.46;                        // 끝이 처지도록 기울인다
          parts.push({ mesh: leaf, color: k % 2 ? la : lb });
        }
        const palm = paintMerge(name, parts);
        rebuildNormals(palm);                             // 납작하게 누른 잎은 법선이 깨지기 쉬워 다시 계산한다
        return palm;
      };
      const spots = sampleWide(20, 38, LOW ? 6 : 12);
      const palmA = mkPalm('isl_palm', LEAF_A, LEAF_B);
      const palmB = mkPalm('isl_palm2', LEAF_C, LEAF_D);
      thin(palmA, spots.filter((_, i) => i % 2 === 0), 0);
      thin(palmB, spots.filter((_, i) => i % 2 === 1), 0);
      if (I.shadow) { I.shadow.addShadowCaster(palmA, false); I.shadow.addShadowCaster(palmB, false); }
    }
    // 덤불: 잎 덩어리 2개
    {
      const b1 = B.MeshBuilder.CreateSphere('isl_bu1', { diameter: 0.9, segments: 5 }, I.scene); b1.position.y = 0.32; b1.scaling.y = 0.7;
      const b2 = B.MeshBuilder.CreateSphere('isl_bu2', { diameter: 0.7, segments: 5 }, I.scene); b2.position.set(0.45, 0.26, 0.2); b2.scaling.y = 0.7;
      const bush = paintMerge('isl_bush', [{ mesh: b1, color: LEAF_A }, { mesh: b2, color: LEAF_B }]);
      rebuildNormals(bush);
      thin(bush, sampleWide(8, 37, LOW ? 16 : 34), 0);
    }
  }

  // 합친 메시의 법선을 정점 위치에서 다시 계산한다(비균등 스케일로 누른 도형의 음영이 검게 죽는 것을 막는다)
  function rebuildNormals(mesh) {
    const B = window.BABYLON;
    try {
      const pos = mesh.getVerticesData(B.VertexBuffer.PositionKind);
      const idx = mesh.getIndices();
      if (!pos || !idx) return;
      const n = [];
      B.VertexData.ComputeNormals(pos, idx, n);
      mesh.setVerticesData(B.VertexBuffer.NormalKind, n);
    } catch (e) { /* 실패해도 원본 법선으로 계속 */ }
  }

  // 떠다니는 빛가루: 공용 점 텍스처 파티클(저사양은 줄인다)
  function buildMotes() {
    const B = window.BABYLON;
    const ps = new B.ParticleSystem('isl_motes', LOW ? 25 : 60, I.scene);
    ps.particleTexture = dotTex();
    ps.emitter = new B.Vector3(0, 0, 0);
    ps.minEmitBox = new B.Vector3(-34, 0.4, -34);
    ps.maxEmitBox = new B.Vector3(34, 3.0, 34);
    ps.direction1 = new B.Vector3(-0.1, 0.05, -0.1);
    ps.direction2 = new B.Vector3(0.1, 0.2, 0.1);
    ps.minLifeTime = 4;
    ps.maxLifeTime = 8;
    ps.minSize = 0.08;
    ps.maxSize = 0.18;
    ps.emitRate = 8;
    ps.color1 = new B.Color4(1, 0.95, 0.6, 0.9);
    ps.color2 = new B.Color4(0.8, 1, 0.85, 0.8);
    ps.colorDead = new B.Color4(1, 0.9, 0.5, 0);
    ps.blendMode = B.ParticleSystem.BLENDMODE_ADD;
    ps.minEmitPower = 0.1;
    ps.maxEmitPower = 0.3;
    ps.start();
    I.motes = ps;
  }

  function buildScene(view) {
    const B = window.BABYLON;
    const canvas = $('#island-canvas');
    I.engine = new B.Engine(canvas, true, { stencil: true });
    I.engine.setHardwareScalingLevel(Math.min(1.5, window.devicePixelRatio || 1));
    I.scene = new B.Scene(I.engine);
    I.scene.clearColor = new B.Color4(0.80, 0.90, 0.96, 1);   // 지평선 색과 같게 맞춘다
    I.scene.skipPointerMovePicking = true;                   // 포인터 이동마다 pick 을 돌지 않는다(탭 판정만 쓴다)
    I.scene.autoClearDepthAndStencil = true;
    I.quality = 0;                                           // 0 = 원본 · 1 = 그림자/글로우 끔 · 2 = 해상도까지 낮춤
    I.probe = { t: 0, f: 0, low: 0 };
    buildSky();
    buildLights();

    buildSea();

    // 지형(잔디 · 모래 · 바위 띠): 길 색을 칠하려고 노드 위치와 길 정보를 함께 넘긴다
    const pos = layoutFor(view);
    I.terrain = buildTerrain(pos, view.edges);

    // 노드 · 길
    I.nodes = new Map();
    view.nodes.forEach((n) => buildNode(n, pos[n.id]));
    buildCampFx();
    buildPaths(pos, view.edges);

    // 조각 · 장식 · 떠다니는 빛가루
    buildShards(view);
    buildDeco(pos, view.edges, view);
    buildMotes();

    // 플레이어 (로봇 GLB, 실패하면 캡슐)
    I.player = new B.TransformNode('islPlayer', I.scene);
    // 시작은 노드 기둥에서 조금 떨어진 안쪽(섬 가운데 쪽)에 세운다
    const sp0 = pos[view.node] || { x: -32.5, z: 0 };
    const len = Math.hypot(sp0.x, sp0.z) || 1;
    const startPos = { x: sp0.x - (sp0.x / len) * 2.5, z: sp0.z - (sp0.z / len) * 2.5 };
    I.player.position.set(startPos.x, 0, startPos.z);
    // 발밑 고리: «이게 나다» 표시(민트색 · 빛남). 플레이어를 따라다닌다.
    const pring = B.MeshBuilder.CreateTorus('isl_pring', { diameter: 1.5, thickness: 0.09, tessellation: 32 }, I.scene);
    pring.parent = I.player;
    pring.position.y = 0.05;
    pring.isPickable = false;
    pring.material = mat('pring', PAL.mint, PAL.mint);
    glowAdd(pring);
    I.pring = pring;                                        // ★ v1.95 숨결 애니메이션용 참조
    I.cam = new B.ArcRotateCamera('islCam', -Math.PI / 2, 1.12, 13, new B.Vector3(startPos.x, 1.4, startPos.z), I.scene);
    I.cam.lowerRadiusLimit = 8;
    I.cam.upperRadiusLimit = 22;
    I.cam.lowerBetaLimit = 0.5;
    I.cam.upperBetaLimit = 1.47;   // ★ v1.95 1.38→1.47 — 하늘의 태양 원반이 프레임에 들어오게(지면 위 5.8° 유지)
    I.cam.minZ = 0.3;
    I.cam.maxZ = 800;
    I.cam.panningSensibility = 0;
    I.cam.attachControl(canvas, true);
    // 디버그 집계: draw call 수를 세기 위해 켠다(화면 동작에는 영향 없음)
    I.inst = new B.SceneInstrumentation(I.scene);
    I.inst.captureDrawCalls = true;
    return loadPlayer();
  }

  // ───────── 노드 모델 (v1.89): 몸통은 색칠해 한 메시로 합치고, 빛나는 부분(core)은 따로 둔다 ─────────
  // 같은 종류의 노드는 원형(템플릿)의 createInstance 로 만든다. 원형은 처음 나온 노드가 그대로 쓴다.
  function glowAdd(m) {
    if (I.glow && m) { try { I.glow.addIncludedOnlyMesh(m); } catch (e) { /* 무시 */ } }
  }
  function wrapAng(a) {
    while (a > Math.PI) a -= 2 * Math.PI;
    while (a < -Math.PI) a += 2 * Math.PI;
    return a;
  }

  // 여러 메시를 정점 색으로 칠해 하나로 합친다(재질 1개 · draw call 1개)
  function paintMerge(name, parts) {
    const B = window.BABYLON;
    parts.forEach(({ mesh, color }) => {
      const n = mesh.getTotalVertices(), cols = new Array(n * 4);
      for (let i = 0; i < n; i++) { cols[i * 4] = color[0]; cols[i * 4 + 1] = color[1]; cols[i * 4 + 2] = color[2]; cols[i * 4 + 3] = 1; }
      mesh.setVerticesData(B.VertexBuffer.ColorKind, cols);
    });
    const m = parts.length === 1 ? parts[0].mesh : B.Mesh.MergeMeshes(parts.map((p) => p.mesh), true, true);
    m.name = name;
    const vm = mat('vc', [1, 1, 1]);
    vm.useVertexColors = true;
    m.material = vm;
    return m;
  }

  // 종류별 모양 정의: body(색 있는 몸통) · core(빛나는 부분, 단색) · coreY(core 높이)
  function modelFor(type) {
    const B = window.BABYLON, S = I.scene;
    const body = [], core = [];
    let coreCol = [1, 1, 1], coreY = 0;
    const put = (mesh, color, x, y, z) => { mesh.position.set(x || 0, y || 0, z || 0); body.push({ mesh, color }); return mesh; };
    const bare = (mesh, x, y, z) => { mesh.position.set(x || 0, y || 0, z || 0); core.push(mesh); return mesh; };
    const Cyl = (name, o) => B.MeshBuilder.CreateCylinder(name, o, S);
    if (type === 'start') {
      put(Cyl('isl_sbase', { diameter: 1.2, height: 0.3, tessellation: 12 }), PAL.stone, 0, 0.15, 0);
      put(Cyl('isl_spole', { diameter: 0.12, height: 3.2, tessellation: 8 }), PAL.wood, 0, 1.6, 0);
      bare(B.MeshBuilder.CreateSphere('isl_sfin', { diameter: 0.24, segments: 8 }, S), 0, 0, 0);
      coreCol = PAL.gold; coreY = 3.25;
    } else if (type === 'monster') {
      const b = put(B.MeshBuilder.CreateSphere('isl_mbody', { diameter: 1.6, segments: 12 }, S), PAL.monster, 0, 1.0, 0);
      b.scaling.y = 0.85;
      // ★ 2026-12-07 (v1.95) 배 무늬 — 앞면 아래에 어두운 패치(오개념 몬스터 실루엣 강조)
      const belly = put(B.MeshBuilder.CreateSphere('isl_mbelly', { diameter: 1.3, segments: 8 }, S), [0.42, 0.27, 0.66], 0, 0.72, 0.55);
      belly.scaling.z = 0.45;
      [-1, 1].forEach((side) => {
        const h = put(Cyl('isl_mhorn', { diameterTop: 0, diameterBottom: 0.25, height: 0.45, tessellation: 6 }), PAL.darkStone, side * 0.35, 1.65, 0);
        h.rotation.z = -side * 0.35;
        put(B.MeshBuilder.CreateSphere('isl_mfoot', { diameter: 0.4, segments: 6 }, S), PAL.monster, side * 0.35, 0.22, 0.1);
        bare(B.MeshBuilder.CreateSphere('isl_meye', { diameter: 0.26, segments: 6 }, S), side * 0.28, 1.15, 0.66);
      });
      coreCol = [1, 0.96, 0.7]; coreY = 0;               // 눈은 몸과 같은 기준(루트)에 둔다 → 같이 돈다
    } else if (type === 'trial') {
      put(Cyl('isl_t1', { diameter: 1.4, height: 0.35, tessellation: 12 }), PAL.stone, 0, 0.18, 0);
      put(Cyl('isl_t2', { diameter: 0.8, height: 0.9, tessellation: 12 }), PAL.stone, 0, 0.8, 0);
      put(Cyl('isl_t3', { diameter: 1.2, height: 0.16, tessellation: 12 }), PAL.stone, 0, 1.33, 0);
      // ★ 2026-12-07 (v1.95) 모서리 기둥 4개 — 받침 네 모서리(시련의 방 골격이 단단해 보인다)
      for (let k = 0; k < 4; k++) {
        const ta = Math.PI / 4 + k * Math.PI / 2;
        put(Cyl('isl_tcp' + k, { diameter: 0.16, height: 0.55, tessellation: 6 }, S), PAL.stone,
          Math.cos(ta) * 0.52, 0.44, Math.sin(ta) * 0.52);
      }
      const ring = bare(B.MeshBuilder.CreateTorus('isl_ring', { diameter: 1.1, thickness: 0.07, tessellation: 24 }, S), 0, 0, 0);
      ring.rotation.x = Math.PI / 2;                     // 세운 고리
      bare(B.MeshBuilder.CreatePolyhedron('isl_rune', { type: 1, size: 0.22 }, S), 0, 0, 0);
      coreCol = PAL.rune; coreY = 2.0;
    } else if (type === 'altar') {
      put(Cyl('isl_a1', { diameter: 2.6, height: 0.3, tessellation: 8 }), PAL.stone, 0, 0.15, 0);
      put(Cyl('isl_a2', { diameter: 2.0, height: 0.25, tessellation: 8 }), PAL.stone, 0, 0.42, 0);
      put(B.MeshBuilder.CreateTorus('isl_a3', { diameter: 1.7, thickness: 0.08, tessellation: 24 }, S), PAL.darkStone, 0, 0.56, 0);
      for (let k = 0; k < 6; k++) {
        const th = k * Math.PI / 3;
        put(B.MeshBuilder.CreateBox('isl_a4', { width: 0.22, height: 0.7, depth: 0.22 }, S), PAL.stone, Math.cos(th) * 1.05, 0.9, Math.sin(th) * 1.05);
      }
      // ★ 2026-12-07 (v1.95) 공양 그릇 2개 — 두 번째 받침 위 양쪽(가르침을 모아 두는 곳 인상)
      [-1, 1].forEach((s) => {
        put(Cyl('isl_abowl' + (s + 1), { diameter: 0.24, height: 0.1, tessellation: 8 }, S), [0.72, 0.58, 0.32], s * 0.62, 0.6, 0.3);
      });
      bare(B.MeshBuilder.CreateSphere('isl_ao', { diameter: 0.6, segments: 10 }, S), 0, 0, 0);
      coreCol = PAL.gold; coreY = 1.4;
    } else if (type === 'camp') {
      put(Cyl('isl_tent', { diameterTop: 0, diameterBottom: 2.2, height: 1.8, tessellation: 3 }), [0.92, 0.62, 0.30], 0, 0.9, 0);
      for (let k = 0; k < 3; k++) {
        const log = Cyl('isl_log', { diameter: 0.14, height: 0.8, tessellation: 6 });
        log.rotation.z = Math.PI / 2;
        log.rotation.y = k * 1.05;
        put(log, PAL.wood, 1.4, 0.1, 0);
      }
      // ★ 2026-12-07 (v1.95) 모닥불 돌레 — 불꿘(1.4, 0, 0) 주위 돌 5개(안전하고 아늑해 보인다)
      for (let k = 0; k < 5; k++) {
        const fa = (k / 5) * Math.PI * 2 + 0.4;
        const st = put(B.MeshBuilder.CreatePolyhedron('isl_fst' + k, { type: 1, size: 0.17 }, S), PAL.stone,
          1.4 + Math.cos(fa) * 0.5, 0.09, Math.sin(fa) * 0.5);
        st.rotation.y = k * 1.3;
      }
      // ★ v1.95 침낭 — 텐트 입구 쪽 바닥에(캠프가 «살고 있는 곳» 처럼 보이게)
      const bed = put(B.MeshBuilder.CreateBox('isl_bed', { width: 0.62, height: 0.13, depth: 0.42 }, S), [0.55, 0.72, 0.62], 0.66, 0.07, 0.7);
      bed.rotation.y = 0.7;
      bare(Cyl('isl_flame', { diameterTop: 0, diameterBottom: 0.42, height: 0.65, tessellation: 6 }), 1.4, 0, 0);
      coreCol = PAL.fire; coreY = 0.7;
    } else if (type === 'boss') {
      put(Cyl('isl_ob', { diameterTop: 0.6, diameterBottom: 2.6, height: 5.5, tessellation: 6 }), PAL.darkStone, 0, 2.75, 0);
      for (let k = 0; k < 4; k++) {
        const th = k * Math.PI / 2;
        const sp = put(Cyl('isl_spike', { diameterTop: 0, diameterBottom: 0.5, height: 1.6, tessellation: 5 }), PAL.darkStone, Math.cos(th) * 1.2, 0.8, Math.sin(th) * 1.2);
        if (k === 0) sp.rotation.z = -0.5;               // +x 쪽으로 기울인다
        else if (k === 1) sp.rotation.x = 0.5;           // +z
        else if (k === 2) sp.rotation.z = 0.5;           // -x
        else sp.rotation.x = -0.5;                       // -z
      }
      bare(B.MeshBuilder.CreateSphere('isl_obc', { diameter: 0.9, segments: 12 }, S), 0, 0, 0);
      coreCol = PAL.bossCore; coreY = 6.0;
    } else {
      put(B.MeshBuilder.CreateBox('isl_unknown', { size: 1 }, S), [0.6, 0.6, 0.6], 0, 0.5, 0);
    }
    const coreMesh = core.length === 0 ? null : (core.length === 1 ? core[0] : B.Mesh.MergeMeshes(core, true, true));
    return { body: paintMerge('isl_body_' + type, body), core: coreMesh, coreCol, coreY };
  }

  // 종류별 원형: 몸통(merge) + 빛나는 부분 재질
  function buildModelTemplate(type) {
    const m = modelFor(type);
    if (m.core) {
      m.core.name = 'isl_core_' + type;
      m.core.material = mat('core_' + type, m.coreCol, m.coreCol.map((c) => c * 0.8));
    }
    return { body: m.body, core: m.core, coreY: m.coreY, type };
  }

  // 안개 농도 3단계: 재질 3개를 노드들이 나눠 쓴다
  function fogMat(v) {
    const tier = v < 34 ? 'lo' : (v < 67 ? 'mid' : 'hi');
    const alpha = tier === 'lo' ? 0.25 : (tier === 'mid' ? 0.4 : 0.55);
    return mat('fog_' + tier, [0.80, 0.82, 0.88], [0.35, 0.36, 0.40], { alpha });
  }

  // 등불 점(발광 입자)용 공용 텍스처
  function dotTex() {
    if (I.dotTex) return I.dotTex;
    const B = window.BABYLON;
    const t = new B.DynamicTexture('isl_dot', { width: 32, height: 32 }, I.scene, false);
    const ctx = t.getContext();
    const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.4, 'rgba(255,255,255,0.6)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 32, 32);
    t.update();
    t.hasAlpha = true;
    I.dotTex = t;
    return t;
  }

  // 시작 깃발: 천을 얇은 격자로 만들어 흔든다(정점 높이를 매 프레임 바꾼다)
  function buildFlag(root) {
    const B = window.BABYLON;
    const cloth = B.MeshBuilder.CreateGround('isl_flag', { width: 1.2, height: 0.7, subdivisions: 8, updatable: true }, I.scene);
    cloth.rotation.x = -Math.PI / 2;
    cloth.position.set(0.62, 2.75, 0);
    cloth.parent = root;
    cloth.isPickable = false;
    cloth.material = mat('cloth', PAL.cloth, [0.25, 0.05, 0.05], { twoSided: true });
    I.flag = { mesh: cloth, base: cloth.getVerticesData(B.VertexBuffer.PositionKind).slice() };
  }

  // 보스 주변 잔해: 한 돌을 기준으로 10개(기준 1 + thin instance 9). 전체가 천천히 돈다.
  function buildDebris(root) {
    const B = window.BABYLON;
    const spin = new B.TransformNode('isl_debrisSpin', I.scene);
    spin.parent = root;
    spin.position.set(0, 1.6, 0);
    const rng = rngLocal(((I.seed ^ 0xb055) >>> 0) || 1);
    const P = [];
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      P.push({ x: Math.cos(a) * 3.0, y: (rng() - 0.5) * 1.2, z: Math.sin(a) * 3.0, r: rng() * 6, p: rng() * 6 });
    }
    const rock = B.MeshBuilder.CreatePolyhedron('isl_debris', { type: 2, size: 0.32 }, I.scene);
    rock.parent = spin;
    rock.isPickable = false;
    rock.material = mat('darkStone', PAL.darkStone);
    rock.position.set(P[0].x, P[0].y, P[0].z);          // 기준 돌은 0번 자리에 둔다
    const buf = new Float32Array(9 * 16);
    for (let i = 1; i < 10; i++) {
      const q = B.Quaternion.RotationYawPitchRoll(P[i].r, P[i].p, 0);
      const m = B.Matrix.Compose(new B.Vector3(1, 1, 1), q, new B.Vector3(P[i].x - P[0].x, P[i].y - P[0].y, P[i].z - P[0].z));
      m.copyToArray(buf, (i - 1) * 16);
    }
    rock.thinInstanceSetBuffer('matrix', buf, 16, true);
    rock.thinInstanceRefreshBoundingInfo();
    I.debrisSpin = spin;
  }

  // 캠프: 앞의 두 개에 따뜻한 점광, 첫 번째에 불씨 입자(저사양은 생략)
  function buildCampFx() {
    const B = window.BABYLON;
    let k = 0;
    I.nodes.forEach((e) => {
      if (e.type !== 'camp') return;
      k++;
      const fx = { core: e.core, light: null, ps: null };
      const fire = new B.Vector3(e.x + 1.4, 0.6, e.z);
      if (k <= 2) {
        const pl = new B.PointLight('isl_campLight' + k, fire, I.scene);
        pl.diffuse = new B.Color3(1, 0.62, 0.3);
        pl.intensity = 0.7;
        pl.range = 7;
        pl.includedOnlyMeshes = [I.terrain, e.main];
        fx.light = pl;
      }
      if (k === 1 && !LOW) {
        const ps = new B.ParticleSystem('isl_sparks', 40, I.scene);
        ps.particleTexture = dotTex();
        ps.emitter = fire;
        ps.minEmitBox = new B.Vector3(-0.05, 0, -0.05);
        ps.maxEmitBox = new B.Vector3(0.05, 0, 0.05);
        ps.direction1 = new B.Vector3(-0.2, 0.8, -0.2);
        ps.direction2 = new B.Vector3(0.2, 1.2, 0.2);
        ps.minLifeTime = 0.6; ps.maxLifeTime = 1.2;
        ps.minSize = 0.05; ps.maxSize = 0.12;
        ps.minEmitPower = 0.2; ps.maxEmitPower = 0.5;
        ps.emitRate = 10;
        ps.color1 = new B.Color4(1, 0.7, 0.3, 1);
        ps.color2 = new B.Color4(1, 0.7, 0.3, 1);
        ps.colorDead = new B.Color4(1, 0.4, 0.1, 0);
        ps.gravity = new B.Vector3(0, 0.3, 0);
        ps.blendMode = B.ParticleSystem.BLENDMODE_ADD;
        ps.start();
        fx.ps = ps;
      }
      I.campFx.push(fx);
    });
  }

  // 노드 하나: 몸통 + 빛나는 부분 + 고리(halo) + 안개(있으면). 종류가 같으면 원형에서 복제한다.
  function buildNode(n, p) {
    const B = window.BABYLON;
    if (!p) return;
    const root = new B.TransformNode('node_' + n.id, I.scene);
    root.position.set(p.x, 0, p.z);
    let t = I.tpl[n.type];
    let body, core;
    if (!t) {
      t = I.tpl[n.type] = buildModelTemplate(n.type);   // 이 노드가 원형이 된다
      body = t.body;
      core = t.core;
    } else {
      body = t.body.createInstance('isl_body_' + n.id);
      core = t.core ? t.core.createInstance('isl_core_' + n.id) : null;
      body.position.set(0, 0, 0); body.rotation.set(0, 0, 0); body.scaling.set(1, 1, 1);
    }
    body.parent = root;
    if (I.shadow) I.shadow.addShadowCaster(body, false);   // 노드 몸통만 그림자를 드리운다
    const hasFog = n.fog > 0 && n.type !== 'start' && n.type !== 'boss';
    if (core) {
      core.parent = root;
      core.position.set(0, t.coreY, 0);
      if (!hasFog) glowAdd(core);                        // 안개 낀 노드는 걷힐 때까지 빛나지 않는다
    }
    const halo = B.MeshBuilder.CreateTorus('halo_' + n.id, { diameter: 3.2, thickness: 0.15, tessellation: 32 }, I.scene);
    halo.position.y = 0.06;
    halo.parent = root;
    glowAdd(halo);
    if (n.type === 'start') buildFlag(root);
    if (n.type === 'boss') buildDebris(root);
    let fog = null;
    if (hasFog) {
      fog = B.MeshBuilder.CreateSphere('fog_' + n.id, { diameter: 5 }, I.scene);
      fog.position.y = 1.4;
      fog.parent = root;
      fog.isPickable = false;
      fog.material = fogMat(n.fog);
    }
    I.nodes.set(n.id, { root, halo, main: body, core, fog, type: n.type, x: p.x, z: p.z, fadeT: 0, coreY: t.coreY });
  }

  // 고리 색: 상태마다 공용 재질 하나. 사용 가능한 노드는 더 밝게 빛나서 «눌러 볼 수 있다» 가 보인다.
  const HALO_C = { visited: [0.3, 0.8, 0.6], current: [0.2, 0.5, 1], available: [1, 0.7, 0.1], locked: [0.5, 0.55, 0.6] };
  function paintHalo(entry, state) {
    if (!entry.halo) return;
    const c = HALO_C[state] || [0.5, 0.5, 0.5];
    const k = state === 'available' ? 1 : 0.6;
    entry.halo.material = mat('halo_' + (HALO_C[state] ? state : 'etc'), c, [c[0] * k, c[1] * k, c[2] * k]);
  }

  function syncView(view) {
    if (!I.scene || !view) return;
    view.nodes.forEach((n) => {
      const e = I.nodes.get(n.id);
      if (!e) return;
      const prev = e.state;
      paintHalo(e, n.state);
      if (n.state === 'visited' && prev !== 'visited' && e.fog) e.fadeT = 0.6;   // 지나온 안개는 천천히 걷힌다
      e.state = n.state;
    });
    view.shards.forEach((idx) => {
      const s = I.shards.find((x) => x.idx === idx);
      if (s && s.mesh) s.mesh.setEnabled(false);
    });
    updateHud(view);
  }

  function updateHud(view) {
    const set = (id, v) => { const e = $(id); if (e) e.textContent = v; };
    set('#isl-hearts', `❤ ${view.hearts} / ${view.maxHearts}`);
    set('#isl-score', `점수 ${view.score}`);
    set('#isl-shards', `🧩 ${view.shards.length} / ${SHARDS}`);
  }

  // ───────── 플레이어 ─────────
  function loadPlayer() {
    const B = window.BABYLON;
    return B.SceneLoader.ImportMeshAsync('', 'assets/', 'robot-expressive.glb', I.scene).then((res) => {
      if (I.cancel) return;
      const model = res.meshes[0];
      const bounds = model.getHierarchyBoundingVectors(true);
      const h = Math.max(0.1, bounds.max.y - bounds.min.y);
      const s = 2.3 / h;
      model.scaling.scaleInPlace(s);
      model.position.y = -bounds.min.y * s;
      model.parent = I.player;
      if (I.shadow) {
        res.meshes.forEach((m) => {
          if (typeof m.getTotalVertices === 'function' && m.getTotalVertices() > 0) I.shadow.addShadowCaster(m, false);
          m.isPickable = false;
        });
      }
      (res.animationGroups || []).forEach((g) => { g.stop(); I.anims[g.name] = g; });
      setAnim('Idle');
    }).catch(() => {
      // GLB 를 못 읽으면 캡슐 + 얼굴(visor · 눈)로 대신한다(이동은 그대로 된다). 얼굴은 캡슐의 자식이라 같이 흔들린다.
      const cap = B.MeshBuilder.CreateCapsule('fallbackRobot', { height: 2.3, radius: 0.45 }, I.scene);
      cap.position.y = 1.15;
      cap.parent = I.player;
      I.fallback = cap;
      const visor = B.MeshBuilder.CreateBox('isl_visor', { width: 0.6, height: 0.28, depth: 0.1 }, I.scene);
      visor.position.set(0, 0.45, 0.4);
      visor.parent = cap;
      visor.material = mat('visor', [0.18, 0.29, 0.26]);
      [-1, 1].forEach((side) => {
        const eye = B.MeshBuilder.CreateSphere('isl_feye', { diameter: 0.1, segments: 6 }, I.scene);
        eye.position.set(side * 0.13, 0.47, 0.46);
        eye.parent = cap;
        eye.material = mat('eye', [0.65, 0.95, 0.82], [0.65, 0.95, 0.82]);
      });
    });
  }
  function setAnim(name) {
    if (I.animName === name) return;
    const g = I.anims[name] || I.anims.Idle;
    Object.keys(I.anims).forEach((k) => { try { I.anims[k].stop(); } catch (e) { /* 무시 */ } });
    if (g) { g.start(true, 1.0, g.from, g.to, false); }
    I.animName = name;
  }

  // ───────── 입력 · 이동 · 상호작용 ─────────
  function onPointer(pi) {
    if (!I.scene || !I.open) return;
    if (pi.type !== window.BABYLON.PointerEventTypes.POINTERTAP) return;
    if (locked()) return;
    const hit = I.scene.pick(I.scene.pointerX, I.scene.pointerY, (m) => m.name === 'island');
    if (hit && hit.hit && hit.pickedPoint) {
      I.target = { x: hit.pickedPoint.x, z: hit.pickedPoint.z };
    }
  }
  function locked() {
    const v = window.Expedition && window.Expedition.view();
    return !!(v && v.room);       // 방 안에서는 걷지 않는다
  }
  function moveStep(dt) {
    const B = window.BABYLON;
    const cam = I.cam;
    const fwd = cam.target.subtract(cam.position);
    fwd.y = 0;
    fwd.normalize();
    const right = B.Vector3.Cross(B.Axis.Y, fwd);
    let kx = 0, ky = 0;
    if (I.keys.w || I.keys.ArrowUp) ky += 1;
    if (I.keys.s || I.keys.ArrowDown) ky -= 1;
    if (I.keys.d || I.keys.ArrowRight) kx += 1;
    if (I.keys.a || I.keys.ArrowLeft) kx -= 1;
    let dir = null;
    if (kx || ky) {
      I.target = null;
      dir = fwd.scale(ky).add(right.scale(kx));
      dir.normalize();
    } else if (I.target) {
      const dx = I.target.x - I.player.position.x, dz = I.target.z - I.player.position.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.3) I.target = null;
      else dir = new B.Vector3(dx / d, 0, dz / d);
    }
    if (dir && !locked()) {
      const step = Math.min(SPEED * dt, 999);
      I.player.position.addInPlace(dir.scale(step));
      I.player.rotation.y = Math.atan2(dir.x, dir.z);
      setAnim('Walking');
    } else {
      setAnim('Idle');
    }
    // 섬 밖으로 못 나가고, 노드 기둥은 밀어낸다
    const px = I.player.position.x, pz = I.player.position.z;
    const r = Math.hypot(px, pz);
    if (r > WALK_R) { I.player.position.x = (px / r) * WALK_R; I.player.position.z = (pz / r) * WALK_R; }
    I.nodes.forEach((e) => {
      const dx = I.player.position.x - e.x, dz = I.player.position.z - e.z;
      const d = Math.hypot(dx, dz);
      if (d > 0 && d < NODE_PUSH) {
        I.player.position.x = e.x + (dx / d) * NODE_PUSH;
        I.player.position.z = e.z + (dz / d) * NODE_PUSH;
      }
    });
  }

  function nearest(view) {
    let best = null, bestD = Infinity;
    const pl = I.player.position;
    I.nodes.forEach((e, id) => {
      const st = (view.nodes.find((n) => n.id === id) || {}).state;
      if (st !== 'available') return;
      const d = Math.hypot(pl.x - e.x, pl.z - e.z);
      if (d < NODE_DIST && d < bestD) { best = id; bestD = d; }
    });
    return best;
  }

  function updatePrompt(view) {
    const btn = $('#isl-prompt');
    if (!btn) return;
    let text = null, act = null;
    if (view.room) {
      text = view.room.done ? '방 마무리하기' : '방으로 돌아가기';
      act = () => window.Expedition.open();
    } else {
      const id = nearest(view);
      if (id) {
        const n = view.nodes.find((x) => x.id === id);
        text = `들어가기: ${TYPE_NAME[n.type] || '방'}${n.topic ? ' · 〈' + n.topic + '〉' : ''}`;
        act = () => enterNode(id);
      }
    }
    if (!text) { btn.classList.add('hidden'); I.prompt = null; return; }
    btn.textContent = text;
    btn.classList.remove('hidden');
    I.prompt = act;
  }

  async function enterNode(id) {
    const E = window.Expedition;
    if (!E) return;
    const r = await E.move(id);
    if (r) E.open();           // 방 화면은 2D 모달로 열린다(섬 위에 겹쳐 보인다)
  }

  function pickShards(view) {
    if (view.room) return;
    const pl = I.player.position;
    I.shards.forEach((s) => {
      if (!s.mesh || !s.mesh.isEnabled() || view.shards.includes(s.idx)) return;
      if (Math.hypot(pl.x - s.base.x, pl.z - s.base.z) < SHARD_DIST) {
        s.mesh.setEnabled(false);
        window.Expedition.act({ type: 'shard', idx: s.idx }).then((r) => {
          if (r && r.result) toast(`🧩 조각을 주웠어요 (${r.result.shardCount} / ${SHARDS})`);
        });
      }
    });
  }

  function update(dt) {
    I.t += dt;
    // 바다 흐름 · 거품 맥박(반대 방향으로 흘려 반짝임이 살아 있게 보인다)
    if (I.seaTex) { I.seaTex.uOffset += dt * 0.010; I.seaTex.vOffset += dt * 0.004; }
    if (I.seaGlint) { I.seaGlint.uOffset -= dt * 0.006; I.seaGlint.vOffset += dt * 0.009; }
    if (I.foamMat) I.foamMat.alpha = 0.75 + 0.2 * Math.sin(I.t * 1.6);
    // 구름은 바람을 타고 같은 방향으로 흐른다(섬 밖으로 나가면 반대편에서 다시 들어온다)
    if (I.clouds) {
      I.clouds.forEach((c) => {
        c.mesh.position.x += dt * c.sp;
        if (c.mesh.position.x > 190) c.mesh.position.x = -190;
      });
    }
    const view = window.Expedition ? window.Expedition.view() : null;
    if (!view) return;
    moveStep(dt);
    // 노드 연출
    I.nodes.forEach((e) => {
      if (e.type === 'monster' && e.main) {              // 몬스터는 플레이어 쪽을 바라본다(눈도 같이 돈다)
        const pl = I.player.position;
        const want = Math.atan2(pl.x - e.x, pl.z - e.z);
        e.main.rotation.y += wrapAng(want - e.main.rotation.y) * Math.min(1, dt * 3);
        if (e.core) e.core.rotation.y = e.main.rotation.y;
      }
      if (e.type === 'boss' && e.core) e.core.scaling.setAll(1 + 0.12 * Math.sin(I.t * 2.2));
      if (e.type === 'altar' && e.core) e.core.scaling.setAll(1 + 0.08 * Math.sin(I.t * 3));
      if (e.type === 'trial' && e.core) {
        e.core.rotation.y += dt * 1.2;
        e.core.position.y = e.coreY + 0.1 * Math.sin(I.t * 2);
      }
      if (e.state === 'available') e.halo.position.y = 0.06 + Math.sin(I.t * 3) * 0.08;
      if (e.fadeT > 0 && e.fog) {
        e.fadeT = Math.max(0, e.fadeT - dt);
        const k = e.fadeT / 0.6;
        e.fog.scaling.set(k, k, k);
        if (e.fadeT === 0) {
          e.fog.setEnabled(false);
          glowAdd(e.core);                               // 안개가 걷히면 빛나기 시작한다
        }
      }
    });
    // 시작 깃발 · 보스 잔해 · 캠프 불꽃
    if (I.flag && !LOW) {
      const B = window.BABYLON;
      const arr = I.flag.base.slice();
      for (let i = 0; i < arr.length / 3; i++) {
        const x = arr[i * 3];
        arr[i * 3 + 1] += Math.sin(I.t * 4 + (x + 0.6) * 5) * 0.10 * ((x + 0.6) / 1.2);
      }
      I.flag.mesh.updateVerticesData(B.VertexBuffer.PositionKind, arr);
    }
    if (I.debrisSpin) I.debrisSpin.rotation.y += dt * 0.35;
    if (I.fallback) I.fallback.position.y = 1.15 + 0.04 * Math.sin(I.t * 3);
    I.campFx.forEach((fx, i) => {
      if (fx.core) fx.core.scaling.y = 1 + 0.15 * Math.sin(I.t * 11 + i) + 0.08 * Math.sin(I.t * 17 + i);
      if (fx.light) fx.light.intensity = 0.6 + 0.15 * Math.sin(I.t * 13 + i) + 0.1 * Math.sin(I.t * 7);
    });
    I.shards.forEach((s) => {
      if (!s.mesh || !s.mesh.isEnabled()) return;
      s.mesh.rotation.y += dt * 1.5;
      s.mesh.position.y = 1.0 + Math.sin(I.t * 2 + s.idx) * 0.15;
    });
    // 카메라는 플레이어를 따라간다
    const tgt = I.player.position.add(new window.BABYLON.Vector3(0, 1.4, 0));
    I.cam.target = window.BABYLON.Vector3.Lerp(I.cam.target, tgt, Math.min(1, dt * 6));
    if (I.pring) I.pring.scaling.setAll(1 + 0.045 * Math.sin(I.t * 2.6));   // ★ v1.95 발밑 고리 숨결
    pickShards(view);
    updatePrompt(view);
    watchFps(dt);
  }

  // FPS 감시 — 2.5초 평균이 26fps 미만으로 2번 연속이면 한 단계 낮춘다(내려가기만, 되올리지 않는다).
  //   1단계: 그림자 · 글로우 · 빛가루 끔 / 2단계: 렌더 해상도까지 낮춤.
  function watchFps(dt) {
    const p = I.probe;
    if (!p || I.quality >= 2) return;
    p.f++; p.t += dt;
    if (p.t < 2.5) return;
    const fps = p.f / p.t;
    p.f = 0; p.t = 0;
    if (fps >= 26) { p.low = 0; return; }
    if (++p.low < 2) return;
    p.low = 0;
    I.quality++;
    if (I.quality === 1) {
      if (I.shadow) { try { I.shadow.getShadowMap().renderList = []; } catch (e) { /* 무시 */ } }
      if (I.glow) { try { I.glow.isEnabled = false; } catch (e) { /* 무시 */ } }
      if (I.motes) { try { I.motes.stop(); } catch (e) { /* 무시 */ } }
      if (I.campFx) I.campFx.forEach((fx) => { if (fx.ps) { try { fx.ps.stop(); } catch (e) { /* 무시 */ } } });
    } else if (I.engine) {
      I.engine.setHardwareScalingLevel(Math.max(2, (window.devicePixelRatio || 1) * 1.6));
    }
  }

  // ───────── 열기 · 닫기 ─────────
  function webglOk() {
    const B = window.BABYLON;
    if (!B || !B.Engine) return false;
    try { return !B.Engine.isSupported || B.Engine.isSupported(); } catch (e) { return false; }
  }

  // 아래쪽 조작 바 + 처음 한 번만 보이는 안내 카드(«알겠어요» 를 누르면 localStorage 에 기록)
  function showControls() {
    const list = TOUCH ? CTRL_TOUCH : CTRL_DESK;
    const bar = $('#isl-controls');
    if (bar) bar.textContent = list.join(' · ');
    let seen = false;
    try { seen = localStorage.getItem(TIP_KEY) === '1'; } catch (e) { /* 무시 */ }
    const tip = $('#isl-tip'), ul = $('#isl-tip-list');
    if (!tip || !ul || seen) return;
    ul.textContent = '';
    list.forEach((s) => { const li = document.createElement('li'); li.textContent = s; ul.appendChild(li); });
    tip.classList.remove('hidden');
    const ok = $('#isl-tip-ok');
    if (ok) ok.onclick = () => {
      tip.classList.add('hidden');
      try { localStorage.setItem(TIP_KEY, '1'); } catch (e) { /* 무시 */ }
    };
  }

  async function open() {
    if (I.open || I.opening) return;
    const E = window.Expedition;
    if (!E) return;
    if (!webglOk()) {
      toast('이 기기에서는 3D 섬을 켤 수 없어요. 2D 지도로 할게요');
      E.open();
      return;
    }
    I.opening = true;
    I.cancel = false;
    const screen = $('#island-screen');
    if (screen) screen.classList.remove('hidden');
    setLoading(true, '섬을 만드는 중…');
    try {
      const run = await E.ensure();
      if (I.cancel) return;
      if (!run) {
        toast('오늘 원정은 모두 떠났어요. 내일 또 와요!');
        close();
        return;
      }
      const view = E.view();
      I.seed = view.seed || 0;
      view.seed = I.seed;
      await buildScene(view);
      if (I.cancel) { disposeScene(); return; }
      setLoading(false);
      showControls();
      I.onKeyDown = (e) => {
        const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
        if (k === 'Escape') { close(); return; }
        if (k === 'e' || k === 'E') { if (I.prompt) I.prompt(); return; }
        if ('wasdWASD'.includes(e.key) || e.key.startsWith('Arrow')) { I.keys[k] = true; e.preventDefault(); }
      };
      I.onKeyUp = (e) => { const k = e.key.length === 1 ? e.key.toLowerCase() : e.key; I.keys[k] = false; };
      window.addEventListener('keydown', I.onKeyDown);
      window.addEventListener('keyup', I.onKeyUp);
      I.onResize = () => { if (I.engine) I.engine.resize(); };
      window.addEventListener('resize', I.onResize);
      I.pickObs = I.scene.onPointerObservable.add(onPointer);
      const promptBtn = $('#isl-prompt');
      if (promptBtn) promptBtn.onclick = () => { if (I.prompt) I.prompt(); };
      I.unsub = E.onChange(() => { if (I.open) syncView(E.view()); });
      syncView(view);
      I.engine.runRenderLoop(() => {
        const dt = Math.min(0.05, I.engine.getDeltaTime() / 1000);
        update(dt);
        I.scene.render();
      });
      I.open = true;
    } catch (e) {
      toast(e.message || '3D 섬을 열지 못했어요');
      close();
    } finally {
      I.opening = false;
    }
  }

  function disposeScene() {
    try { if (I.inst) I.inst.dispose(); } catch (e) { /* 무시 */ }
    try { if (I.scene) I.scene.dispose(); } catch (e) { /* 무시 */ }
    try { if (I.engine) I.engine.dispose(); } catch (e) { /* 무시 */ }
    I.scene = null; I.engine = null; I.cam = null; I.player = null;
    I.nodes = new Map(); I.shards = []; I.paths = []; I.anims = {}; I.animName = '';
    I.mats = {}; I.tpl = {}; I.campFx = [];
    I.sun = null; I.shadow = null; I.glow = null; I.skyTex = null; I.sunDisc = null; I.sunTex = null; I.pring = null;
    I.seaTex = null; I.seaGlint = null; I.foamMat = null; I.terrain = null; I.debrisSpin = null; I.flag = null; I.dotTex = null;
    I.deco = []; I.fallback = null; I.motes = null; I.debrisSpin = null;
    I.clouds = []; I.grassTex = null;
  }

  function close() {
    I.cancel = true;
    if (I.onKeyDown) window.removeEventListener('keydown', I.onKeyDown);
    if (I.onKeyUp) window.removeEventListener('keyup', I.onKeyUp);
    if (I.onResize) window.removeEventListener('resize', I.onResize);
    I.onKeyDown = I.onKeyUp = I.onResize = null;
    if (I.unsub) { try { I.unsub(); } catch (e) { /* 무시 */ } I.unsub = null; }
    if (I.pickObs && I.scene) { try { I.scene.onPointerObservable.remove(I.pickObs); } catch (e) { /* 무시 */ } }
    I.pickObs = null;
    try { if (I.engine) I.engine.stopRenderLoop(); } catch (e) { /* 무시 */ }
    disposeScene();
    I.keys = {}; I.target = null; I.prompt = null;
    const tipEl = $('#isl-tip');
    if (tipEl) tipEl.classList.add('hidden');
    I.open = false;
    const screen = $('#island-screen');
    if (screen) screen.classList.add('hidden');
    const btn = $('#isl-prompt');
    if (btn) btn.classList.add('hidden');
  }

  // 디버그용 수치: 장면 메시 · 재질 · draw call · FPS (씬이 없으면 null)
  function statsNow() {
    if (!I.scene) return null;
    const sc = I.scene;
    let instances = 0;
    sc.meshes.forEach((m) => { instances += (m.instances ? m.instances.length : 0); });
    const dc = I.inst && I.inst.drawCallsCounter ? I.inst.drawCallsCounter.current
      : (I.engine && I.engine._drawCalls ? I.engine._drawCalls.current : -1);
    return {
      player: I.player ? { x: +I.player.position.x.toFixed(2), z: +I.player.position.z.toFixed(2) } : null,
      meshes: sc.meshes.length, instances, active: sc.getActiveMeshes().length,
      materials: sc.materials.length, textures: sc.textures.length,
      particles: sc.particleSystems.length, lights: sc.lights.length,
      drawCalls: dc, fps: I.engine ? Math.round(I.engine.getFps()) : 0,
    };
  }

  window.Island = {
    open,
    close,
    refresh: () => { if (I.open && window.Expedition) syncView(window.Expedition.view()); },
    stats: statsNow,
  };

  const islClose = $('#isl-close');
  if (islClose) islClose.addEventListener('click', close);
  const islMap = $('#isl-map');
  if (islMap) islMap.addEventListener('click', () => { close(); if (window.Expedition) window.Expedition.open(); });
  const islBtn = $('#btn-island');
  if (islBtn) islBtn.addEventListener('click', open);
})();
