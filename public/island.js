// ============================================================
// 루미 원정대 — 3D 섬 (2026-11-30)
//  · 같은 원정(판)을 3D 로 걸어 다니며 진행한다. 규칙은 전부 서버 · 2D 와 같다(Expedition API).
//  · world.js(대세계)와 별도 엔진 · 씬. 열 때 만들고 닫을 때 dispose 한다.
//  · 의존: window.Expedition (expedition.js), window.BABYLON (CDN), assets/robot-expressive.glb.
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
  function buildScene(view) {
    const B = window.BABYLON;
    const canvas = $('#island-canvas');
    I.engine = new B.Engine(canvas, true, { stencil: true });
    I.engine.setHardwareScalingLevel(Math.min(1.5, window.devicePixelRatio || 1));
    I.scene = new B.Scene(I.engine);
    I.scene.clearColor = new B.Color4(0.55, 0.8, 0.95, 1);

    const hemi = new B.HemisphericLight('hemi', new B.Vector3(0, 1, 0), I.scene);
    hemi.intensity = 0.75;
    const sun = new B.DirectionalLight('sun', new B.Vector3(-0.4, -1, 0.3), I.scene);
    sun.intensity = 0.9;
    const glow = new B.GlowLayer('glow', I.scene);
    glow.intensity = 0.6;

    const sea = B.MeshBuilder.CreateGround('sea', { width: 300, height: 300 }, I.scene);
    sea.position.y = -0.4;
    const seaMat = new B.StandardMaterial('seaMat', I.scene);
    seaMat.diffuseColor = new B.Color3(0.2, 0.5, 0.8);
    seaMat.alpha = 0.92;
    sea.material = seaMat;

    const island = B.MeshBuilder.CreateCylinder('island', { diameter: ISLAND_R * 2, height: 2, tessellation: 64 }, I.scene);
    island.position.y = -1;
    const grass = new B.StandardMaterial('grassMat', I.scene);
    grass.diffuseColor = new B.Color3(0.45, 0.75, 0.35);
    island.material = grass;

    const sand = B.MeshBuilder.CreateTorus('sand', { diameter: ISLAND_R * 2 + 0.6, thickness: 1.2, tessellation: 64 }, I.scene);
    sand.position.y = 0.05;
    const sandMat = new B.StandardMaterial('sandMat', I.scene);
    sandMat.diffuseColor = new B.Color3(0.93, 0.85, 0.6);
    sand.material = sandMat;

    // 노드 · 길
    const pos = layoutFor(view);
    I.nodes = new Map();
    view.nodes.forEach((n) => buildNode(n, pos[n.id]));
    I.paths = [];
    view.edges.forEach(([a, b], i) => {
      const p = pos[a], q = pos[b];
      if (!p || !q) return;
      const tube = B.MeshBuilder.CreateTube('path' + i, {
        path: [new B.Vector3(p.x, 0.12, p.z), new B.Vector3(q.x, 0.12, q.z)], radius: 0.35, tessellation: 8,
      }, I.scene);
      const m = new B.StandardMaterial('pathMat' + i, I.scene);
      m.diffuseColor = new B.Color3(0.8, 0.7, 0.5);
      tube.material = m;
      I.paths.push(tube);
    });

    // 조각
    I.shards = [];
    for (let i = 0; i < SHARDS; i++) {
      const sp = shardPos(view.seed || 0, i);
      const box = B.MeshBuilder.CreateBox('shard' + i, { size: 0.5 }, I.scene);
      box.position.set(sp.x, 1.0, sp.z);
      const mat = new B.StandardMaterial('shardMat' + i, I.scene);
      mat.diffuseColor = new B.Color3(1, 0.85, 0.3);
      mat.emissiveColor = new B.Color3(0.6, 0.45, 0.05);
      box.material = mat;
      I.shards.push({ mesh: box, idx: i, base: sp });
    }

    // 플레이어 (로봇 GLB, 실패하면 캡슐)
    I.player = new B.TransformNode('islPlayer', I.scene);
    // 시작은 노드 기둥에서 조금 떨어진 안쪽(섬 가운데 쪽)에 세운다
    const sp0 = pos[view.node] || { x: -32.5, z: 0 };
    const len = Math.hypot(sp0.x, sp0.z) || 1;
    const startPos = { x: sp0.x - (sp0.x / len) * 2.5, z: sp0.z - (sp0.z / len) * 2.5 };
    I.player.position.set(startPos.x, 0, startPos.z);
    I.cam = new B.ArcRotateCamera('islCam', -Math.PI / 2, 1.05, 16, new B.Vector3(startPos.x, 1.4, startPos.z), I.scene);
    I.cam.lowerRadiusLimit = 10;
    I.cam.upperRadiusLimit = 26;
    I.cam.lowerBetaLimit = 0.4;
    I.cam.upperBetaLimit = 1.45;
    I.cam.panningSensibility = 0;
    I.cam.attachControl(canvas, true);
    return loadPlayer();
  }

  function buildNode(n, p) {
    const B = window.BABYLON;
    if (!p) return;
    const root = new B.TransformNode('node_' + n.id, I.scene);
    root.position.set(p.x, 0, p.z);
    const color = {
      monster: [0.55, 0.35, 0.85], trial: [0.5, 0.55, 0.6], altar: [0.95, 0.8, 0.35],
      camp: [0.95, 0.55, 0.3], boss: [0.1, 0.12, 0.16], start: [0.9, 0.3, 0.3],
    }[n.type] || [0.6, 0.6, 0.6];
    const mat = new B.StandardMaterial('nmat_' + n.id, I.scene);
    mat.diffuseColor = new B.Color3(color[0], color[1], color[2]);
    mat.emissiveColor = new B.Color3(color[0] * 0.25, color[1] * 0.25, color[2] * 0.25);
    let main = null;
    if (n.type === 'monster') {
      main = B.MeshBuilder.CreatePolyhedron('mon_' + n.id, { type: 1, size: 0.9 }, I.scene);
      main.position.y = 1.4;
    } else if (n.type === 'trial') {
      main = B.MeshBuilder.CreateCylinder('trial_' + n.id, { diameterTop: 0.7, diameterBottom: 1.2, height: 2.2, tessellation: 12 }, I.scene);
      main.position.y = 1.1;
    } else if (n.type === 'altar') {
      main = B.MeshBuilder.CreateCylinder('altar_' + n.id, { diameter: 2.2, height: 0.25, tessellation: 24 }, I.scene);
      main.position.y = 0.12;
      const orb = B.MeshBuilder.CreateSphere('orb_' + n.id, { diameter: 0.8 }, I.scene);
      orb.position.y = 1.3;
      orb.material = mat;
    } else if (n.type === 'camp') {
      main = B.MeshBuilder.CreateCylinder('camp_' + n.id, { diameterTop: 0, diameterBottom: 2.2, height: 1.6, tessellation: 4 }, I.scene);
      main.position.y = 0.8;
    } else if (n.type === 'boss') {
      main = B.MeshBuilder.CreateCylinder('boss_' + n.id, { diameterTop: 0.2, diameterBottom: 2.4, height: 6, tessellation: 12 }, I.scene);
      main.position.y = 3;
    } else {
      main = B.MeshBuilder.CreateCylinder('start_' + n.id, { diameter: 0.14, height: 3 }, I.scene);
      main.position.y = 1.5;
      const flag = B.MeshBuilder.CreateBox('flag_' + n.id, { width: 1.1, height: 0.6, depth: 0.05 }, I.scene);
      flag.position.set(0.55, 2.7, 0);
      flag.parent = root;
      const fm = new B.StandardMaterial('flagMat', I.scene);
      fm.diffuseColor = new B.Color3(0.9, 0.2, 0.2);
      flag.material = fm;
    }
    if (main) { main.parent = root; main.material = mat; }

    const halo = B.MeshBuilder.CreateTorus('halo_' + n.id, { diameter: 3.2, thickness: 0.15, tessellation: 32 }, I.scene);
    halo.position.y = 0.06;
    halo.parent = root;
    let fog = null;
    if (n.fog > 0 && n.type !== 'start' && n.type !== 'boss') {
      fog = B.MeshBuilder.CreateSphere('fog_' + n.id, { diameter: 5 }, I.scene);
      fog.position.y = 1.4;
      fog.parent = root;
      const fm = new B.StandardMaterial('fogMat_' + n.id, I.scene);
      fm.diffuseColor = new B.Color3(0.5, 0.52, 0.58);
      fm.alpha = 0.15 + 0.4 * (n.fog / 100);
      fog.material = fm;
    }
    I.nodes.set(n.id, { root, halo, main, fog, type: n.type, x: p.x, z: p.z, fadeT: 0 });
  }

  function paintHalo(entry, state) {
    const B = window.BABYLON;
    if (!entry.halo) return;
    const m = entry.halo.material || new B.StandardMaterial('haloMat', I.scene);
    const c = {
      visited: [0.3, 0.8, 0.6], current: [0.2, 0.5, 1], available: [1, 0.7, 0.1], locked: [0.5, 0.55, 0.6],
    }[state] || [0.5, 0.5, 0.5];
    m.diffuseColor = new B.Color3(c[0], c[1], c[2]);
    m.emissiveColor = new B.Color3(c[0] * 0.6, c[1] * 0.6, c[2] * 0.6);
    entry.halo.material = m;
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
      (res.animationGroups || []).forEach((g) => { g.stop(); I.anims[g.name] = g; });
      setAnim('Idle');
    }).catch(() => {
      // GLB 를 못 읽으면 단순한 캡슐로 대신한다(이동은 그대로 된다)
      const cap = B.MeshBuilder.CreateCapsule('fallbackRobot', { height: 2.3, radius: 0.45 }, I.scene);
      cap.position.y = 1.15;
      cap.parent = I.player;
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
    const view = window.Expedition ? window.Expedition.view() : null;
    if (!view) return;
    moveStep(dt);
    // 노드 연출
    I.nodes.forEach((e, id) => {
      const st = e.state;
      if (e.main && (e.type === 'monster' || e.type === 'boss')) e.main.rotation.y += dt * 0.8;
      if (st === 'available') e.halo.position.y = 0.06 + Math.sin(I.t * 3) * 0.08;
      if (e.fadeT > 0 && e.fog) {
        e.fadeT = Math.max(0, e.fadeT - dt);
        const k = e.fadeT / 0.6;
        e.fog.scaling.set(k, k, k);
        if (e.fadeT === 0) e.fog.setEnabled(false);
      }
    });
    I.shards.forEach((s) => {
      if (!s.mesh || !s.mesh.isEnabled()) return;
      s.mesh.rotation.y += dt * 1.5;
      s.mesh.position.y = 1.0 + Math.sin(I.t * 2 + s.idx) * 0.15;
    });
    // 카메라는 플레이어를 따라간다
    const tgt = I.player.position.add(new window.BABYLON.Vector3(0, 1.4, 0));
    I.cam.target = window.BABYLON.Vector3.Lerp(I.cam.target, tgt, Math.min(1, dt * 6));
    pickShards(view);
    updatePrompt(view);
  }

  // ───────── 열기 · 닫기 ─────────
  function webglOk() {
    const B = window.BABYLON;
    if (!B || !B.Engine) return false;
    try { return !B.Engine.isSupported || B.Engine.isSupported(); } catch (e) { return false; }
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
    try { if (I.scene) I.scene.dispose(); } catch (e) { /* 무시 */ }
    try { if (I.engine) I.engine.dispose(); } catch (e) { /* 무시 */ }
    I.scene = null; I.engine = null; I.cam = null; I.player = null;
    I.nodes = new Map(); I.shards = []; I.paths = []; I.anims = {}; I.animName = '';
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
    I.open = false;
    const screen = $('#island-screen');
    if (screen) screen.classList.add('hidden');
    const btn = $('#isl-prompt');
    if (btn) btn.classList.add('hidden');
  }

  window.Island = {
    open,
    close,
    refresh: () => { if (I.open && window.Expedition) syncView(window.Expedition.view()); },
  };

  const islClose = $('#isl-close');
  if (islClose) islClose.addEventListener('click', close);
  const islMap = $('#isl-map');
  if (islMap) islMap.addEventListener('click', () => { close(); if (window.Expedition) window.Expedition.open(); });
  const islBtn = $('#btn-island');
  if (islBtn) islBtn.addEventListener('click', open);
})();
