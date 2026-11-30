'use strict';
// ============================================================
// 루미 원정대 순수 엔진 (2026-11-30)
//  · DB · 시간 · Math.random 을 쓰지 않는다. 난수는 LR.mixHash 로만 만든다.
//  · 지도·전투·점수는 seed 와 행동 로그로 다시 계산된다(replay). 서버와 화면이 같은 함수를 쓴다.
//  · 규칙을 어기면 RuleError 를 던진다. server.js 는 RuleError 만 400 으로 바꾼다.
// ============================================================
const LR = require('./learning-rules.js');
const D = require('./expedition-data.js');

class RuleError extends Error {}

const HEARTS = { 1: 5, 2: 5, 3: 4, 4: 4, 5: 3 };
const SHARDS_PER_RUN = 6;
const GAMES = ['roomi', 'balance', 'estimate', 'reverse'];
const TYPE_DMG = { '반례': 3, '정의': 2, '예시': 2, '비유': 1 };

// ───────── 난수 · 주간 키 ─────────
function weekKeyOf(day) {
  const d = new Date(String(day) + 'T00:00:00Z');
  const diff = (d.getUTCDay() + 6) % 7;          // 월요일 시작
  d.setUTCDate(d.getUTCDate() - diff);
  return d.toISOString().slice(0, 10);
}
function seedOf(week) { return LR.mixHash('exp:' + week); }
function rngFrom(seed, key) { return LR.mixHash(seed + ':' + key) / 4294967296; }

// 이번 판에 나올 주제 목록. 등불이 가장 흐린 것 → 숙련도가 낮은 것 → 도감 순. 최소 5개.
function topicPool(input) {
  const inp = input || {};
  const out = [];
  const add = (t) => { if (D.TOPICS[t] && !out.includes(t)) out.push(t); };
  (inp.lamps || []).slice().sort((a, b) => (b.decay || 0) - (a.decay || 0)).forEach((l) => add(l.topic));
  Object.entries(inp.mastery || {}).sort((a, b) => a[1] - b[1]).forEach(([t]) => add(t));
  (inp.codex || []).forEach(add);
  for (const t of D.DEFAULT_TOPICS) { if (out.length >= 5) break; add(t); }
  return out;
}

// ───────── 주장 목록 (전투 한 번의 순서: 틀림 · 맞음 · 틀림 · 틀림 · 맞음, 첫 주장은 항상 틀림) ─────────
function claimsFor(topic) {
  const t = D.TOPICS[topic];
  return [
    { text: t.wrong[0], isTrue: false },
    { text: t.truth[0], isTrue: true },
    { text: t.wrong[1], isTrue: false },
    { text: t.wrong[2], isTrue: false },
    { text: t.truth[1], isTrue: true },
  ];
}

// ───────── 지도 생성 ─────────
function genMap(seed, pool, fogByTopic) {
  const fog = fogByTopic || {};
  const nodes = [{ id: 'start', layer: 0, type: 'start', topic: null, fog: 0, elite: false }];
  const layers = {};
  for (let L = 1; L <= 4; L++) {
    const n = rngFrom(seed, 'cnt' + L) < 0.5 ? 2 : 3;
    layers[L] = [];
    for (let i = 0; i < n; i++) {
      const id = 'n' + L + i;
      layers[L].push(id);
      nodes.push({ id, layer: L, type: 'monster', topic: null, fog: 0, elite: false });
    }
  }
  nodes.push({ id: 'boss', layer: 5, type: 'boss', topic: null, fog: 0, elite: false });
  const byId = Object.fromEntries(nodes.map((n) => [n.id, n]));

  // 간선: 앞 층 → 다음 층 (방향 있음). 모든 노드가 길로 이어진다.
  const edges = [];
  const add = (a, b) => { if (!edges.some((e) => e[0] === a && e[1] === b)) edges.push([a, b]); };
  layers[1].forEach((id) => add('start', id));
  for (let L = 1; L <= 3; L++) {
    const cur = layers[L], nxt = layers[L + 1];
    cur.forEach((id, i) => {
      const j = Math.round(i * (nxt.length - 1) / Math.max(cur.length - 1, 1));
      add(id, nxt[j]);
      if (rngFrom(seed, 'e' + L + i) < 0.5) {
        const k = rngFrom(seed, 'x' + L + i) < 0.5 ? j - 1 : j + 1;
        if (k >= 0 && k < nxt.length) add(id, nxt[k]);
      }
    });
    nxt.forEach((id) => { if (!edges.some((e) => e[1] === id)) add(cur[cur.length - 1], id); });
  }
  layers[4].forEach((id) => add(id, 'boss'));

  // 방 종류 (layer1 은 전부 몬스터)
  const typeOf = (id) => {
    const r = rngFrom(seed, 't' + id);
    return r < 0.5 ? 'monster' : r < 0.7 ? 'trial' : r < 0.85 ? 'altar' : 'camp';
  };
  for (let L = 2; L <= 4; L++) layers[L].forEach((id) => { byId[id].type = typeOf(id); });
  const allIds = [].concat(layers[1], layers[2], layers[3], layers[4]);
  if (!layers[3].concat(layers[4]).some((id) => byId[id].type === 'camp')) {
    byId[layers[3][layers[3].length - 1]].type = 'camp';
  }
  if (!allIds.some((id) => byId[id].type === 'altar')) {
    byId[layers[2][layers[2].length - 1]].type = 'altar';
  }

  // 정예 몬스터: 3층·4층마다 하나
  for (const L of [3, 4]) {
    const mons = layers[L].filter((id) => byId[id].type === 'monster');
    if (mons.length) {
      const pick = mons.slice().sort((a, b) => rngFrom(seed, 'el' + a) - rngFrom(seed, 'el' + b))[0];
      byId[pick].elite = true;
    }
  }

  // 주제 · 시련 게임 · 안개
  const bossTopics = [];
  for (let i = 0; i < 3; i++) bossTopics.push(pool[i % pool.length]);
  allIds.forEach((id, k) => {
    const n = byId[id];
    n.topic = pool[(k + seed) % pool.length];
    if (n.type === 'trial') n.game = D.TOPICS[n.topic].trial || GAMES[(seed + k) % 4];
    n.fog = fog[n.topic] || 0;
  });
  byId.boss.topic = bossTopics[0];
  byId.boss.topics = bossTopics;
  return { seed, nodes, edges, bossTopics };
}

// ───────── 상태 ─────────
function clampGrade(g) { const n = Math.floor(Number(g)); return n >= 1 && n <= 5 ? n : 1; }
function newState(map, grade) {
  const g = clampGrade(grade);
  return {
    grade: g, hearts: HEARTS[g], maxHearts: HEARTS[g], score: 0,
    node: 'start', visited: ['start'], status: 'active', room: null,
    shards: [], campFocus: false, bossPhase: 0, turn: 0,
  };
}

const nodeOf = (map, id) => map.nodes.find((n) => n.id === id);
const exitsOf = (map, id) => map.edges.filter((e) => e[0] === id).map((e) => e[1]);
const cardOf = (map, id) => (map.deck || []).find((c) => c.id === id);
const needBattle = (room) => !!room && (room.kind === 'monster' || (room.kind === 'boss' && room.sub === 'battle'));
const isBossSub = (room, sub) => !!room && room.kind === 'boss' && room.sub === sub;

function shuffled(map, key, ids) {
  const a = ids.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rngFrom(map.seed, key + ':' + i) * (i + 1));
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}
function monsterHp(n, grade) { return (n.elite ? 5 : 3) + (n.fog >= 50 ? 1 : 0) + (grade - 1); }
function claimFor(room) { return claimsFor(room.topic)[room.claimIdx % 5]; }

function battleRoom(map, key, kind, topic, hp, sub) {
  const ids = (map.deck || []).map((c) => c.id);
  if (!ids.length) throw new RuleError('손에 든 카드가 없어요');
  const order = shuffled(map, 'deck:' + key, ids);
  // 같은 주제 카드(same)를 손에 항상 한 장 이상 둔다. 없으면 이길 수 없는 전투가 생긴다.
  const same = order.filter((id) => (cardOf(map, id) || {}).topic === topic);
  const hand = [0, 1, 2].map((i) => order[i % order.length]);
  let sameIdx = 0;
  if (same.length && !hand.some((id) => same.includes(id))) { hand[0] = same[0]; sameIdx = 1; }
  return {
    kind, sub: sub || null, node: key, topic, hp, maxHp: hp, claimIdx: 0,
    order, drawIdx: 3, hand, same, sameIdx,
    lastType: null, done: false,
  };
}
function bossTrialRoom(map, state) {
  const topic = map.bossTopics[1];
  const game = D.TOPICS[topic].trial || GAMES[(map.seed + 1) % 4];
  return { kind: 'boss', sub: 'trial', node: 'boss', bossPhase: 2, topic, game, done: false };
}
function bossAltarRoom(map) {
  return { kind: 'boss', sub: 'altar', node: 'boss', bossPhase: 3, topic: map.bossTopics[2], done: false };
}
function enterRoom(map, state, n) {
  if (n.type === 'boss') {
    state.bossPhase = 1;
    return battleRoom(map, n.id, 'boss', n.topics[0], 6 + (state.grade - 1), 'battle');
  }
  if (n.type === 'monster') return battleRoom(map, n.id, 'monster', n.topic, monsterHp(n, state.grade), null);
  if (n.type === 'trial') return { kind: 'trial', node: n.id, topic: n.topic, game: n.game, done: false };
  if (n.type === 'altar') return { kind: 'altar', node: n.id, topic: n.topic, done: false };
  if (n.type === 'camp') return { kind: 'camp', node: n.id, done: false };
  throw new RuleError('이 방은 들어갈 수 없어요');
}

// 낸 카드 자리에 들어갈 다음 카드. 손에 같은 주제 카드가 하나도 안 남으면 same 목록에서 꺼낸다.
function nextCard(map, room, idx) {
  let next = room.order[room.drawIdx % room.order.length];
  room.drawIdx += 1;
  const topicLeft = room.hand.some((id, k) => k !== idx && (cardOf(map, id) || {}).topic === room.topic);
  if (!topicLeft && room.same && room.same.length) {
    next = room.same[room.sameIdx % room.same.length];
    room.sameIdx += 1;
  }
  return next;
}

// 전투 한 턴의 공통 마무리: 주장을 넘기고, 몬스터 · 하트 · 보스 단계를 갱신한다.
function finishBattle(state, map, room, info, result) {
  state.hearts = Math.max(0, state.hearts - info.heartsLost);
  room.claimIdx = (room.claimIdx + 1) % 5;
  result.monsterHp = Math.max(0, room.hp);
  if (room.hp <= 0) {
    room.hp = 0;
    result.defeated = true;
    if (room.kind === 'monster') {
      state.score += nodeOf(map, room.node).elite ? 150 : 100;
      room.done = true;
    } else {
      state.score += 100;
      state.room = bossTrialRoom(map, state);
      state.bossPhase = 2;
    }
  }
  if (state.hearts <= 0) {
    state.status = 'lost';
    if (state.room) state.room.done = true;
  }
  return result;
}

// ───────── 행동 ─────────
function applyAction(prev, map, action, ctx) {
  const state = JSON.parse(JSON.stringify(prev));
  const c = ctx || {};
  const a = action || {};
  if (state.status !== 'active') throw new RuleError('이 원정은 이미 끝났어요');
  const room = state.room;
  const result = { ok: true };
  state.turn += 1;

  switch (a.type) {
    case 'move': {
      if (room) throw new RuleError('방 안에 있을 때는 길을 갈 수 없어요');
      if (!exitsOf(map, state.node).includes(a.to)) throw new RuleError('그 길은 아직 이어지지 않았어요');
      if (state.visited.includes(a.to)) throw new RuleError('이미 지나온 길이에요');
      const n = nodeOf(map, a.to);
      state.node = a.to;
      state.visited.push(a.to);
      state.room = enterRoom(map, state, n);
      result.entered = n.type;
      break;
    }
    case 'play': {
      if (!needBattle(room) || room.done) throw new RuleError('지금은 카드를 낼 전투가 없어요');
      const idx = room.hand.indexOf(a.cardId);
      if (idx < 0) throw new RuleError('그 카드는 손에 없어요');
      const card = cardOf(map, a.cardId);
      const claim = claimFor(room);
      const matched = !!card && card.topic === room.topic;
      const info = { heartsLost: 0, damage: 0, correct: false };
      if (!claim.isTrue && matched) {
        info.correct = true;
        info.damage = TYPE_DMG[card.type] || 1;
        if (card.type === '정의' && (room.lastType === '예시' || room.lastType === '비유')) info.damage += 1;
        if (state.campFocus) info.damage += 1;
        room.lastType = card.type;
      } else {
        info.heartsLost = 1;
      }
      state.campFocus = false;
      room.hp -= info.damage;
      room.hand[idx] = nextCard(map, room, idx);
      Object.assign(result, info, { claimWasTrue: claim.isTrue, cardId: a.cardId });
      finishBattle(state, map, room, info, result);
      break;
    }
    case 'admit': {
      if (!needBattle(room) || room.done) throw new RuleError('지금은 인정할 주장이 없어요');
      const claim = claimFor(room);
      const info = claim.isTrue
        ? { heartsLost: 0, damage: 1, correct: true }
        : { heartsLost: 1, damage: 0, correct: false };
      room.hp -= info.damage;
      Object.assign(result, info, { claimWasTrue: claim.isTrue });
      finishBattle(state, map, room, info, result);
      break;
    }
    case 'trial': {
      const isTrial = room && (room.kind === 'trial' || isBossSub(room, 'trial'));
      if (!isTrial || room.done) throw new RuleError('지금은 시련 중이 아니에요');
      const score = Number(a.score);
      if (!Number.isFinite(score)) throw new RuleError('시련 점수가 이상해요');
      const pass = score >= D.TRIAL_PASS[room.game];
      result.passed = pass;
      if (pass) {
        state.score += 80;
        if (room.kind === 'trial') {
          room.done = true;
          room.passed = true;
          const has = (map.deck || []).some((cd) => cd.topic === room.topic && cd.type === '비유');
          if (!has) result.deckAdd = { topic: room.topic, type: '비유' };
        } else {
          state.bossPhase = 3;
          state.room = bossAltarRoom(map);
        }
      } else {
        state.hearts = Math.max(0, state.hearts - 1);
        if (room.kind === 'trial') room.done = true;   // 일반 시련은 한 번 실패로 끝난다
      }
      if (state.hearts <= 0) { state.status = 'lost'; if (state.room) state.room.done = true; }
      break;
    }
    case 'altar': {
      const isAltar = room && (room.kind === 'altar' || isBossSub(room, 'altar'));
      if (!isAltar || room.done) throw new RuleError('지금은 설명할 곳이 아니에요');
      const verified = c.verified === true;
      result.verified = verified;
      if (room.kind === 'altar') {
        room.done = true;
        if (verified) {
          state.score += 120;
          result.deckAdd = { topic: room.topic, type: '반례' };
          result.lampLit = room.topic;
        }
      } else if (verified) {
        state.score += 300;
        state.score = Math.floor((state.score + state.hearts * 20) * (1 + 0.25 * (state.grade - 1)));
        state.status = 'won';
        room.done = true;
        result.lampLit = room.topic;
      } else {
        state.hearts = Math.max(0, state.hearts - 1);    // 보스 제단 실패는 하트 1개 — 방은 그대로 두고 다시 설명
        if (state.hearts <= 0) { state.status = 'lost'; room.done = true; }
      }
      break;
    }
    case 'camp': {
      if (!room || room.kind !== 'camp' || room.done) throw new RuleError('지금은 쉴 곳이 아니에요');
      if (a.choice === 'rest') state.hearts = Math.min(state.maxHearts, state.hearts + 2);
      else if (a.choice === 'focus') state.campFocus = true;
      else throw new RuleError('쉬기 또는 집중을 골라 주세요');
      room.done = true;
      break;
    }
    case 'leave': {
      if (!room || !room.done) throw new RuleError('방이 아직 끝나지 않았어요');
      state.room = null;
      break;
    }
    case 'shard': {
      if (room) throw new RuleError('방 안에서는 조각을 주울 수 없어요');
      const idx = Number(a.idx);
      if (!Number.isInteger(idx) || idx < 0 || idx >= SHARDS_PER_RUN) throw new RuleError('조각 번호가 이상해요');
      if (state.shards.includes(idx)) throw new RuleError('이미 주운 조각이에요');
      state.shards.push(idx);
      if (state.shards.length % 3 === 0) state.hearts = Math.min(state.maxHearts, state.hearts + 1);
      result.shardCount = state.shards.length;
      break;
    }
    default:
      throw new RuleError('알 수 없는 행동이에요');
  }
  return { state, result };
}

// 이벤트 로그를 처음부터 다시 적용해 현재 상태를 만든다.
function replay(map, grade, events) {
  let st = newState(map, grade);
  for (const ev of events || []) st = applyAction(st, map, ev.action, ev.ctx || {}).state;
  return st;
}

// 화면에 보내는 모양. 주장의 참 · 거짓은 넣지 않는다(행동 뒤 result 에서만 알려 준다).
function viewOf(state, map) {
  const exits = state.room ? [] : exitsOf(map, state.node);
  const nodes = map.nodes.map((n) => ({
    id: n.id, layer: n.layer, type: n.type,
    topic: n.type === 'boss' ? null : n.topic,
    fog: n.fog || 0, elite: !!n.elite,
    state: n.id === state.node ? 'current'
      : state.visited.includes(n.id) ? 'visited'
      : exits.includes(n.id) ? 'available' : 'locked',
  }));
  let room = null;
  if (state.room) {
    const r = state.room;
    room = {
      kind: r.kind, sub: r.sub || null, bossPhase: r.bossPhase || null,
      topic: r.topic || null, done: !!r.done,
    };
    if (r.game) room.game = r.game;
    if (needBattle(r)) {
      room.hp = r.hp;
      room.maxHp = r.maxHp;
      room.claim = claimFor(r).text;
      room.hand = r.hand.map((id) => cardOf(map, id)).filter(Boolean)
        .map((c) => ({ id: c.id, topic: c.topic, type: c.type, text: c.text }));
    }
  }
  return {
    status: state.status, grade: state.grade,
    hearts: state.hearts, maxHearts: state.maxHearts, score: state.score,
    node: state.node, shards: state.shards.slice(), bossPhase: state.bossPhase,
    seed: map.seed, nodes, edges: map.edges.map((e) => e.slice()), room,
  };
}

module.exports = {
  RuleError, HEARTS, SHARDS_PER_RUN, GAMES,
  weekKeyOf, seedOf, rngFrom, topicPool, claimsFor, genMap,
  newState, applyAction, replay, viewOf,
};
