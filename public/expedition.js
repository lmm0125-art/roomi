// ============================================================
// 루미 원정대 — 2D 지도 · 방 화면 (2026-11-30)
//  · 규칙은 서버(lib/expedition.js)가 판단한다. 여기서는 보여 주고 행동을 보낼 뿐이다.
//  · 3D 섬(island.js)도 같은 window.Expedition API 를 쓴다.
//  · 서버에서 온 글자는 모두 textContent 로 넣는다(innerHTML 금지).
//  · 의존: app.js 의 $ · api · toast · closeGame(모달 닫기), minigames.js 의 window.MiniGames.
// ============================================================
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const NS = 'http://www.w3.org/2000/svg';
  const ICON = { start: '🚩', monster: '👾', trial: '🛠', altar: '🕯', camp: '⛺', boss: '👑' };
  const GAME_NAME = { roomi: '루미 훈련소', balance: '균형 공방', estimate: '어림 항해', reverse: '거꾸로 질문소' };
  const GAME_MODAL = { roomi: 'game-roomi', balance: 'game-balance', estimate: 'game-estimate', reverse: 'game-reverse' };

  const cur = { run: null, state: null, last: null, busy: false };
  const listeners = [];

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = String(text);
    return e;
  }
  function svgEl(tag, attrs) {
    const e = document.createElementNS(NS, tag);
    Object.keys(attrs || {}).forEach((k) => e.setAttribute(k, String(attrs[k])));
    return e;
  }
  function notify() { listeners.forEach((fn) => { try { fn(cur.run); } catch (e) { /* 구독자 오류는 무시 */ } }); }
  function modalEl() { return $('#expedition-modal'); }
  function roomBox() { return $('#exp-room'); }

  // ───────── 서버 호출 ─────────
  async function loadState() {
    const st = await api('/api/expedition/state', undefined, 15000);
    cur.state = st;
    return st;
  }
  async function loadRun() {
    const r = await api('/api/expedition/run', undefined, 15000);
    cur.run = r.run || null;
    return cur.run;
  }
  async function begin(grade) {
    try {
      await api('/api/expedition/start', { grade }, 20000);
      await loadRun();
      cur.last = null;
      render();
    } catch (e) { toast(e.message); }
  }

  // 행동 보내기. 응답의 run 으로 화면을 다시 그린다. 같은 순간 두 번 누르지 않도록 막는다.
  async function act(action, extra) {
    if (cur.busy) return null;
    cur.busy = true;
    try {
      const r = await api('/api/expedition/act', Object.assign({ action }, extra || {}), 30000);
      cur.last = r.result || null;
      cur.run = r.run || cur.run;
      if (r.ended) toast(r.run.status === 'won' ? '🏆 원정 승리! 경험치와 카드를 얻었어요' : '원정이 끝났어요. 다음 판에서 다시 도전해요');
      render();
      return r;
    } catch (e) {
      toast(e.message);
      return null;
    } finally {
      cur.busy = false;
    }
  }

  // ───────── 지도 ─────────
  function layoutOf(run) {
    const pos = {};
    const byLayer = {};
    run.nodes.forEach((n) => { (byLayer[n.layer] = byLayer[n.layer] || []).push(n); });
    Object.keys(byLayer).forEach((L) => {
      const list = byLayer[L];
      const x = 40 + Number(L) * 104;
      list.forEach((n, i) => { pos[n.id] = { x, y: 130 + (i - (list.length - 1) / 2) * 72 }; });
    });
    return pos;
  }

  function drawMap(run) {
    const svg = $('#exp-map');
    if (!svg) return;
    svg.textContent = '';
    if (!run) return;
    const pos = layoutOf(run);
    const byId = Object.fromEntries(run.nodes.map((n) => [n.id, n]));
    run.edges.forEach(([a, b]) => {
      const p = pos[a], q = pos[b];
      if (!p || !q) return;
      const done = byId[a].state === 'visited' && (byId[b].state === 'visited' || byId[b].state === 'current');
      const next = byId[a].state === 'current' && byId[b].state === 'available';
      svg.appendChild(svgEl('line', {
        x1: p.x, y1: p.y, x2: q.x, y2: q.y,
        class: 'exp-edge' + (done ? ' exp-edge-done' : next ? ' exp-edge-next' : ''),
      }));
    });
    run.nodes.forEach((n) => {
      const p = pos[n.id];
      const canGo = n.state === 'available' && !run.room;
      const g = svgEl('g', { class: 'exp-node exp-' + n.state + ' exp-type-' + n.type, transform: `translate(${p.x},${p.y})` });
      if (n.fog >= 50) g.appendChild(svgEl('circle', { r: 27, class: 'exp-fog', 'fill-opacity': (n.fog / 100).toFixed(2) }));
      if (n.elite) g.appendChild(svgEl('circle', { r: 23, class: 'exp-elite' }));
      g.appendChild(svgEl('circle', { r: 18, class: 'exp-dot' }));
      const icon = svgEl('text', { class: 'exp-icon', 'text-anchor': 'middle', y: 6 });
      icon.textContent = ICON[n.type] || '•';
      g.appendChild(icon);
      if (n.topic) {
        const label = svgEl('text', { class: 'exp-label', 'text-anchor': 'middle', y: 36 });
        label.textContent = n.topic;
        g.appendChild(label);
      }
      if (canGo) {
        g.setAttribute('role', 'button');
        g.setAttribute('tabindex', '0');
        g.addEventListener('click', () => act({ type: 'move', to: n.id }));
        g.addEventListener('keydown', (e) => { if (e.key === 'Enter') act({ type: 'move', to: n.id }); });
      }
      svg.appendChild(g);
    });
  }

  // ───────── 방 ─────────
  function actBtn(label, action, cls, extra) {
    const b = el('button', cls || 'btn ghost', label);
    b.type = 'button';
    b.addEventListener('click', () => act(action, extra));
    return b;
  }
  function feedbackText(res) {
    if (!res) return null;
    if (res.entered) return null;
    if (res.passed === true) return '시련을 통과했어요! +80점';
    if (res.passed === false) return '시련에 실패했어요. 하트 −1';
    if (res.verified !== undefined) return res.verified ? '루미가 이해했어요! 등불이 켜졌어요.' : '아직 루미에게 닿지 않았어요. 다시 설명해 봐요.';
    if (res.shardCount !== undefined) return `🧩 조각 ${res.shardCount} / 6`;
    if (res.claimWasTrue !== undefined) {
      const lead = res.correct ? '좋아요!' : '아쉬워요.';
      const truth = res.claimWasTrue ? '이 말은 맞는 말이었어요.' : '이 말은 틀린 말이었어요.';
      const dmg = res.damage ? ` 피해 ${res.damage}.` : '';
      const lost = res.heartsLost ? ` 하트 −${res.heartsLost}.` : '';
      const kill = res.defeated ? ' 몬스터를 물리쳤어요!' : '';
      return `${lead} ${truth}${dmg}${lost}${kill}`;
    }
    return null;
  }

  function drawBattle(box, r) {
    const boss = r.kind === 'boss';
    box.appendChild(el('b', 'exp-title', boss ? `👑 안개 왕 · 1단계 · 〈${r.topic}〉` : `👾 오개념 몬스터 · 〈${r.topic}〉`));
    const hp = el('div', 'exp-hp');
    const fill = el('i');
    fill.style.width = Math.round((100 * r.hp) / Math.max(1, r.maxHp)) + '%';
    hp.appendChild(fill);
    box.appendChild(hp);
    box.appendChild(el('span', 'exp-hp-text', `몬스터 체력 ${r.hp} / ${r.maxHp}`));
    box.appendChild(el('div', 'exp-bubble', '「' + r.claim + '」'));
    box.appendChild(el('p', 'exp-hint', '이 말이 맞는지 생각해 봐요. 맞으면 인정하고, 틀리면 알맞은 카드를 내요.'));
    const hand = el('div', 'exp-hand');
    r.hand.forEach((c) => {
      const b = el('button', 'exp-hcard exp-hcard-' + c.type);
      b.type = 'button';
      b.disabled = !!r.done;
      b.appendChild(el('span', 'exp-card-type', c.type));
      b.appendChild(el('span', 'exp-card-topic', c.topic));
      b.appendChild(el('span', 'exp-card-text', c.text));
      b.addEventListener('click', () => act({ type: 'play', cardId: c.id }));
      hand.appendChild(b);
    });
    box.appendChild(hand);
    if (!r.done) box.appendChild(actBtn('🙆 맞는 말이야 (인정하기)', { type: 'admit' }, 'btn ghost'));
  }

  function startTrial(r) {
    if (!window.MiniGames) { toast('게임을 불러오지 못했어요'); return; }
    const modalId = GAME_MODAL[r.game];
    window.MiniGames.open(r.game, {
      hard: true,
      onDone: (score) => {
        const m = modalId && document.getElementById(modalId);
        if (m) m.classList.add('hidden');
        if (window.MiniGames.stop) window.MiniGames.stop(modalId);
        act({ type: 'trial', score: score });
      },
    });
  }
  function drawTrial(box, r) {
    box.appendChild(el('b', 'exp-title', `🛠 시련 · ${GAME_NAME[r.game] || '연습'}`));
    box.appendChild(el('p', 'exp-hint', `〈${r.topic}〉 문제를 어려움 모드로 풀어요. 기준 점수를 넘으면 통과!`));
    if (!r.done) {
      const b = el('button', 'btn primary', '시련 시작');
      b.type = 'button';
      b.addEventListener('click', () => startTrial(r));
      box.appendChild(b);
    }
  }

  function drawAltar(box, r) {
    box.appendChild(el('b', 'exp-title', `🕯 가르침의 제단 · 〈${r.topic}〉`));
    box.appendChild(el('p', 'exp-hint', '루미에게 이 개념을 네 말로 설명해 줘. 맞게 설명하면 등불이 켜지고 반례 카드를 얻어요.'));
    if (!r.done) {
      const ta = el('textarea', 'exp-altar');
      ta.maxLength = 200;
      ta.rows = 3;
      ta.placeholder = '예: 분모가 같으면 분자끼리 더하고 분모는 그대로 둬요';
      const send = el('button', 'btn primary', '루미에게 설명하기');
      send.type = 'button';
      send.addEventListener('click', () => {
        const text = ta.value.trim();
        if (text.length < 5) { toast('조금 더 자세히 설명해 줘요 (5자 이상)'); return; }
        act({ type: 'altar' }, { text: text });
      });
      box.appendChild(ta);
      box.appendChild(send);
    }
  }

  function drawCamp(box, r) {
    box.appendChild(el('b', 'exp-title', '⛺ 캠프'));
    box.appendChild(el('p', 'exp-hint', '잠깐 쉬어 갈까요?'));
    if (!r.done) {
      box.appendChild(actBtn('쉬기 (하트 +2)', { type: 'camp', choice: 'rest' }, 'btn primary'));
      box.appendChild(actBtn('집중하기 (다음 전투 첫 카드 +1)', { type: 'camp', choice: 'focus' }, 'btn ghost'));
    }
  }

  function drawEnd(box, run) {
    const won = run.status === 'won';
    box.appendChild(el('b', 'exp-title', won ? '🏆 안개 왕을 물리쳤어요!' : '💔 하트가 모두 떨어졌어요'));
    box.appendChild(el('p', 'exp-hint', `최종 점수 ${run.score} · 등급 ${run.grade}`));
    box.appendChild(el('p', 'exp-hint', won
      ? '다음 등급이 열렸어요. 지도는 다음 주에 새로 나와요.'
      : '지도는 이번 주 내내 같아요. 다른 길로 다시 도전해 봐요.'));
    const b = el('button', 'btn ghost', '닫기');
    b.type = 'button';
    b.addEventListener('click', close);
    box.appendChild(b);
  }

  function drawStartPanel(box, st) {
    box.textContent = '';
    box.appendChild(el('b', 'exp-title', '이번 주 원정 · 잊혀진 지도'));
    box.appendChild(el('p', 'exp-hint', '이번 주 지도는 모두 같아요. 길과 방은 루미가 잊어버린 것에 따라 달라져요.'));
    if (st.startsLeftToday <= 0 && !st.active) {
      box.appendChild(el('p', 'exp-hint', '오늘 원정은 모두 떠났어요. 내일 또 와요!'));
      return;
    }
    const row = el('div', 'exp-grades');
    for (let g = 1; g <= st.maxGrade; g++) {
      const b = el('button', 'btn ghost small', `등급 ${g}`);
      b.type = 'button';
      b.addEventListener('click', () => begin(g));
      row.appendChild(b);
    }
    box.appendChild(row);
    box.appendChild(el('p', 'exp-hint', `최고 점수 ${st.bestScore} · 이번 주 ${st.weekRank ? st.weekRank + '위' : '기록 없음'} · 카드 ${st.deckCount}장`));
  }

  function drawRoom(run) {
    const box = roomBox();
    if (!box) return;
    box.textContent = '';
    const fb = feedbackText(cur.last);
    if (fb) box.appendChild(el('div', 'exp-feedback', fb));
    if (run.status !== 'active') { drawEnd(box, run); return; }
    const r = run.room;
    if (!r) { box.appendChild(el('p', 'exp-hint', '지도에서 빛나는 길을 골라 가요.')); return; }
    if (r.kind === 'monster' || (r.kind === 'boss' && r.sub === 'battle')) drawBattle(box, r);
    else if (r.kind === 'trial' || (r.kind === 'boss' && r.sub === 'trial')) drawTrial(box, r);
    else if (r.kind === 'altar' || (r.kind === 'boss' && r.sub === 'altar')) drawAltar(box, r);
    else if (r.kind === 'camp') drawCamp(box, r);
    if (r.done) box.appendChild(actBtn('계속 가기', { type: 'leave' }, 'btn primary'));
  }

  function render() {
    const run = cur.run;
    const title = $('#exp-title');
    if (title) title.textContent = run ? `루미 원정대 · 등급 ${run.grade}` : '루미 원정대';
    const hearts = $('#exp-hearts');
    if (hearts) hearts.textContent = run ? `❤ ${run.hearts} / ${run.maxHearts}` : '';
    const score = $('#exp-score');
    if (score) score.textContent = run ? `점수 ${run.score}` : '';
    drawMap(run);
    if (run) drawRoom(run);
    else if (roomBox()) loadState().then((st) => drawStartPanel(roomBox(), st)).catch((e) => toast(e.message));
    notify();
  }

  // ───────── 열기 · 닫기 · 홈 카드 ─────────
  async function open() {
    const m = modalEl();
    if (!m) return;
    m.classList.remove('hidden');
    cur.last = null;
    try { await loadRun(); } catch (e) { toast(e.message); }
    render();
  }
  function close() {
    const m = modalEl();
    if (m) m.classList.add('hidden');
    cur.last = null;
    notify();
  }
  async function refreshHero() {
    const meta = $('#exp-hero-meta');
    const btn = $('#btn-expedition');
    if (!meta) return;
    try {
      const st = await loadState();
      meta.textContent = `최고 등급 ${st.maxGrade} · 최고 점수 ${st.bestScore} · 이번 주 ${st.weekRank ? st.weekRank + '위' : '기록 없음'}`;
      if (btn) btn.textContent = st.active ? '이어서 하기' : '원정 시작';
    } catch (e) {
      meta.textContent = '원정 정보를 불러오지 못했어요';
    }
  }
  // 3D 섬이 쓰는 입구: 진행 중인 판이 없으면 가장 높은 열린 등급으로 한 판을 시작한다.
  async function ensure() {
    const run = await loadRun();
    if (run) return run;
    const st = await loadState();
    if (st.startsLeftToday <= 0 && !st.active) return null;
    await begin(st.maxGrade);
    return cur.run;
  }

  window.Expedition = {
    open, close, act,
    move: (id) => act({ type: 'move', to: id }),
    view: () => cur.run,
    last: () => cur.last,
    onChange: (fn) => { listeners.push(fn); },
    refreshHero, ensure, render,
  };

  const closeBtn = $('#exp-close');
  if (closeBtn) closeBtn.addEventListener('click', close);
  const heroBtn = $('#btn-expedition');
  if (heroBtn) heroBtn.addEventListener('click', open);
  const toIsland = $('#exp-to-island');
  if (toIsland) toIsland.addEventListener('click', () => { close(); if (window.Island) window.Island.open(); });
})();
