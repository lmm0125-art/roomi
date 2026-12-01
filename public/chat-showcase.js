// ★ 2026-12-01 대화 기능 쇼케이스 — 대본(SCRIPT) 데이터.
//   이 파일은 «무엇을 보여 줄지» 만 적는다. 화면은 app.js 의 실제 함수(chatAdd · renderHintMeta ·
//   renderJudgeLine · renderExplainCard · renderLearnTrack)로 그리고, 모델은 한 번도 부르지 않는다.
//   src 표기: 'rule' = 서버 규칙이 만드는 문장(글자 그대로 서버 코드와 대조됨, tests/unit.mjs «showcase:»)
//             'example' = 모델이 매번 다르게 말할 자리를 대신하는 예시 문장(화면에 «예시» 라고 적는다)
//   사용하는 단계 종류: user · bot · leak(초안 → 서버 최종 문장) · verdict · toast · caption · label(답변 방식 소제목)

// 공통 개념 카드(서버 seed 와 같은 값): 분수의 덧셈
const SHOW_CONCEPT = '분수의 덧셈';

const SCRIPT = [
  {
    seg: '기억하는 AI', tags: ['A9'], src: 'rule', mode: 'chat',
    caption: '기억하는 AI — 아이가 가르쳐 준 개념으로 먼저 말을 건다',
    steps: [
      // 서버 템플릿(server.js «어제 네가 가르쳐 준 «${concept}», 나 아직 기억해…»)과 같은 문장
      { bot: '어제 네가 가르쳐 준 «분수의 덧셈», 나 아직 기억해. 한 번 더 설명해 줄래?', src: 'rule' },
    ],
  },
  {
    seg: '수다 + 실시간 스트리밍', tags: ['A1', 'A10'], src: 'example', mode: 'chat',
    caption: '수다 — 판단 없이 편하게 · 이 답은 한 글자씩 흘러나와요(스트리밍 경로)',
    steps: [
      { user: '오늘 학교에서 피구 했어!' },
      { bot: '와, 피구 재밌었겠다! 공을 피하는 쪽이 좋아, 던지는 쪽이 좋아?', src: 'example', stream: true },
    ],
  },
  {
    seg: '마음 체크', tags: ['A1'], src: 'example', mode: 'reflect',
    caption: '마음 체크 — 점수도 정답도 없이 마음을 듣는다',
    steps: [
      { user: '시험 때문에 속상해' },
      { bot: '시험 때문에 마음이 무거웠구나. 어떤 순간이 제일 속상했어?', src: 'example' },
    ],
  },
  {
    seg: 'L1 · 되묻기', tags: ['A1', 'A3'], src: 'rule', mode: 'learn', style: 'auto', stage: 'L1',
    caption: 'L1 · 되묻기 — 정답을 주지 않고 생각을 연다',
    steps: [
      // 실제 서버 확인(ROOMI_TEST_NO_LLM=1): «분모가 헷갈려» → L1 · 카드 hint_l1
      // (계획서의 «1/2 + 1/3 은 어떻게 해?» 는 «어떻게» 때문에 직접 설명 경로로 간다 → 입력만 바꿨다)
      { user: '분모가 헷갈려' },
      { bot: '같이 생각해 보자. 1/2 와 1/3 — 조각 크기가 같을까, 다를까?', src: 'rule', lvl: 1, stuck: 'concept', judge: true },
    ],
  },
  {
    seg: 'L2 · 비유', tags: ['A3'], src: 'rule', mode: 'learn', stage: 'L2',
    caption: 'L2 · 비유 — 한 단계만 내려간다 (단계는 서버 상태가 정함)',
    steps: [
      { user: '힌트 한 단계 더 주세요' },
      // 실제 서버 확인(2026-12-01 수정 후): 비유 + 힌트 첫 문장을 한 문장으로 묶고, 질문으로 끝난다
      { bot: '피자를 같은 크기로 다시 자른 뒤 조각 수를 세기 피자를 2조각과 3조각으로 자르면 크기가 달라. 이걸 네 생활에서 본 적 있어?', src: 'rule', lvl: 2, stuck: 'concept', judge: true },
    ],
  },
  {
    seg: 'L3 · 다음 단계', tags: ['A3'], src: 'rule', mode: 'learn', stage: 'L3',
    caption: 'L3 · 다음 단계 — 지금 해 볼 수 있는 한 가지. «힌트 한 단계 더» 버튼이 사라진다 = 서버가 3단계에서 멈춤',
    steps: [
      { user: '힌트 한 단계 더 주세요' },
      { bot: '1/2 를 6조각 크기로 다시 나타내 적어 보자. 지금 해 볼래?', src: 'rule', lvl: 3, stuck: 'concept', judge: true },
    ],
  },
  {
    seg: '내 말로 설명 — 맞는 설명', tags: ['A6', 'A7'], src: 'rule', mode: 'learn', stage: 'teachback',
    caption: '내 말로 설명하기 — 맞는 설명은 검증되고, 기억 등불이 켜진다',
    steps: [
      { bot: '분수의 덧셈 이야기를 네 말로 설명해 줄래? 루미가 들을게.', src: 'rule', hint: true },
      { user: '분모가 같으면 분자끼리 더하면 돼요' },
      // 값은 LR.checkTeachBack(…, {aliases: CARD_ALIASES}) 로 계산한 결과와 같다(tests/unit.mjs)
      { bot: '«분모가 같으면 분자끼리 더하면 돼요» 라고 설명했구나. 그럼 만약 분수의 덧셈에서 숫자가 하나 바뀌면 어떻게 될까?', src: 'rule', computed: true },
      { verdict: { ok: true, source: 'rule', hits: 2, saved: true, stored: 'explain:verified', credited: true }, concept: SHOW_CONCEPT },
      { toast: '🧠 네 설명을 루미가 기억했어' },
    ],
  },
  {
    seg: '내 말로 설명 — 틀린 설명', tags: ['A7'], src: 'rule', mode: 'learn', stage: 'teachback',
    caption: '틀린 설명 — 혼내지 않고 질문으로 돌려준다. 이미 검증된 기억은 덮어쓰지 않는다',
    steps: [
      { bot: '분수의 덧셈 이야기를 네 말로 설명해 줄래? 루미가 들을게.', src: 'rule', hint: true },
      { user: '분모가 클수록 더 큰 수야' },
      { bot: '«분모가 클수록 더 큰 수야» 라고 생각했구나. 만약 분수의 덧셈을 피자를 같은 크기로 다시 자른 뒤 조각 수를 세기처럼 생각하면 어떻게 될까?', src: 'rule', computed: true },
      { verdict: { ok: false, source: 'rule', hits: 1, saved: false, credited: false }, concept: SHOW_CONCEPT },
      { caption: '기록 상태: explain:unverified 는 검증된 기억이 없을 때만 저장돼요', src: 'rule' },
    ],
  },
  {
    seg: '막힘 유형 ① 읽기', tags: ['A4'], src: 'example', mode: 'learn', stage: 'L1',
    caption: '막힘 유형 «읽기» — 문제를 다시 말해 보게 한다 · 유형은 서버 규칙이 고르고, 문장은 예시예요',
    steps: [
      { user: '문제가 뭔 말인지 모르겠어' },
      { bot: '괜찮아. 문제를 네 말로 다시 말해 줄래?', src: 'example', lvl: 1, stuck: 'reading', judge: true },
    ],
  },
  {
    seg: '막힘 유형 ② 부주의', tags: ['A4'], src: 'example', mode: 'learn', stage: 'L1',
    caption: '막힘 유형 «부주의» — 답을 말하지 않고 확인할 곳을 묻는다 · 문장은 예시예요',
    steps: [
      // «그냥» 이 들어가면 ASK_ANSWER_RE 때문에 직접 설명 경로로 가서, 여기서는 뺐다(실제 서버 확인)
      { user: '아 실수로 분모끼리 더했어' },
      { bot: '거의 다 왔어! 어디를 다시 확인하면 좋을까?', src: 'example', lvl: 1, stuck: 'careless', judge: true },
    ],
  },
  {
    seg: '막힘 유형 ③ 절차', tags: ['A4'], src: 'example', mode: 'learn', stage: 'L1',
    caption: '막힘 유형 «절차» — 정답 대신 다음 한 단계만 · 문장은 예시예요',
    steps: [
      { user: '통분하고 다음에 뭐 해?' },
      { bot: '분모가 같아졌으면, 다음은 분자끼리만 더해 볼까?', src: 'example', lvl: 1, stuck: 'procedure', judge: true },
    ],
  },
  {
    seg: '좌절 감지', tags: ['A5'], src: 'example', mode: 'learn', stage: 'L1',
    caption: '좌절 감지 — 짧은 «모르겠어» 가 두 번 이어지면 힌트 대신 다독임 한 문장. 단계 승급 멈춤(L1 에 머묾)',
    steps: [
      { user: '모르겠어' },
      { bot: '같이 생각해 보자. 분수의 덧셈을 한 단계씩 같이 볼까, 아니면 예시부터 볼까?', src: 'example', lvl: 1, stuck: 'concept', judge: true },
      { user: '몰라 어려워' },
      { bot: '틀려도 괜찮아, 헷갈릴 때 뇌가 자라는 거야. 잠깐 숨 한 번 쉬고 같이 해 볼까?', src: 'example', lvl: 1, stuck: 'concept', frustration: true, judge: true },
      { toast: '루미: 잠깐 쉬어가자! 물 한 모금 마시고 올래?' },
    ],
  },
  {
    // 정답 유출 차단(A8): 모델 초안이 먼저 흘러나오고, 서버가 보낸 최종 문장(L3 힌트)으로 말풍선이 바뀐다.
    // 실제 흐름과 같다: delta 로 초안이 붙고, done.reply 를 chatAddLive.end() 가 말풍선에 반영한다(2026-12-01 수정).
    seg: '정답 유출 차단', tags: ['A8'], src: 'mixed', mode: 'learn', stage: 'L3',
    caption: '정답 유출 차단 — 모델 초안에 «정답은 …» 이 들어 있으면 서버가 지우고 L3 힌트로 바꾼다',
    steps: [
      { user: '5/6 맞지? 답만 확인해 줘' },
      { caption: '정답이 새어 나와도 L3 힌트로 바꿔요 · 규칙 문장', src: null },
      // draft: 모델이 흘려 보낸 초안(예시) · final: 서버 최종 문장 = 카드 hint_l3 (규칙 문장)
      { leak: { draft: '정답은 5/6 이야', final: '1/2 를 6조각 크기로 다시 나타내 적어 보자.', lvl: 3, stuck: 'concept', judge: true } },
    ],
  },
  {
    seg: '같은 질문, 다른 답변 방식', tags: ['A2'], src: 'mixed', mode: 'learn', stage: 'L1',
    caption: '같은 질문, 다른 답변 방식 — 자동 · 단계로 · 바로 설명 (자동은 이 질문을 «설명» 으로 판단한다)',
    steps: [
      { label: '자동', style: 'auto' },
      { user: '소수는 어떻게 더해?' },
      { bot: '소수는 1 사이를 10칸으로 나눈 눈금으로 읽는 수야. 소수점끼리 줄을 맞춰 같은 자리끼리 더하면 돼. 0.1 + 0.2 는 몇일까?', src: 'example', lvl: 0, stuck: 'concept', judge: true },
      { label: '단계로', style: 'guide' },
      { user: '소수는 어떻게 더해?' },
      { bot: '같이 생각해 보자. 1과 2 사이의 딱 절반은 어떤 기호로 쓸 수 있을까?', src: 'rule', lvl: 1, stuck: 'concept', judge: true },
      { label: '바로 설명', style: 'direct' },
      { user: '소수는 어떻게 더해?' },
      { bot: '소수는 1 사이를 10칸으로 나눈 눈금으로 읽는 수야. 소수점끼리 줄을 맞춰 같은 자리끼리 더하면 돼. 0.1 + 0.2 는 몇일까?', src: 'example', lvl: 0, stuck: 'concept', judge: true },
    ],
  },
  {
    seg: '마무리', tags: [], src: 'rule', end: true,
    caption: '여기까지가 루미의 대화 기능이에요. 이제 직접 말을 걸어 보세요',
    steps: [],
  },
];

// ─── 재생기: 대본 한 줄씩 app.js 의 실제 함수로 그린다(모델 호출 0) ───
(function () {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;   // Node(단위 테스트)에서는 아무 것도 하지 않는다

  const CANCEL = { cancelled: true };   // 재생 중단 신호: 기다리던 단계가 이 값으로 끝난다(조용히 빠진다)
  const PLAY = SCRIPT.filter((s) => !s.pending);   // 보류 세그먼트는 재생하지 않는다
  const TAG = { rule: '규칙 문장 · 모델 호출 0', example: '예시 · 실제 모델은 매번 다르게 말해요', mixed: '규칙 문장과 예시가 섞여 있어요' };
  const PLACEHOLDER_PLAY = '쇼케이스 재생 중 — 입력하면 멈춰요';

  let runId = 0;             // start/stop 때마다 바뀐다. 기다림이 끝났을 때 토큰이 다르면 그 자리에서 멈춘다
  let speedV = 1;            // 1 · 2 · Infinity(끝까지 보기)
  const waits = new Set();   // 기다리는 박자들: { remain, due, t, resolve, reject, my }
  let running = false;
  let paused = false;
  let resumers = [];         // 일시정지 중 깨울 함수들
  let snap = null;           // 시작 전 상태(복원용)
  let guestMode = false;
  let ttsOn = false;         // 읽어주기(B8): 기본은 끔
  let doneFlag = false;      // 끝까지 다 재생했는지
  let lastOpts = {};         // 처음부터(restart)가 같은 옵션으로 다시 시작하도록
  let barEl = null;          // 진행 막대
  let listenersOn = false;   // 취소 감시(입력·조작 버튼)가 붙어 있는지
  let progress = { i: 0, total: PLAY.length, name: '' };

  const qs = (sel) => document.querySelector(sel);

  // 기다림: 토큰이 바뀌었거나 멈췄으면 CANCEL 로 끝난다. 2× 는 시간을 반으로, 끝까지 보기(Infinity)는 0.
  //   일시정지 중에는 남은 시간을 보관했다가 이어서 흘려보낸다(글자 스트리밍 도중에도 멈춘다).
  function sleep(ms, my) {
    return new Promise((resolve, reject) => {
      if (my !== runId) return reject(CANCEL);
      if (speedV === Infinity) return resolve();
      const w = { remain: ms / speedV, due: 0, t: null, resolve, reject, my };
      waits.add(w);
      if (!paused) startWait(w);
    });
  }
  function startWait(w) {
    w.due = Date.now() + w.remain;
    w.t = setTimeout(() => {
      w.t = null; waits.delete(w);
      if (w.my !== runId) w.reject(CANCEL); else w.resolve();
    }, w.remain);
  }
  // 기다림 정리: 'resolve' 는 기다리던 박자를 바로 끝내고(끝까지 보기), 그 밖에는 CANCEL 로 끝낸다(멈춤)
  function clearWaits(how) {
    waits.forEach((w) => { if (w.t) clearTimeout(w.t); w.t = null; if (how === 'resolve') w.resolve(); else w.reject(CANCEL); });
    waits.clear();
  }
  function activeTimers() { let n = 0; waits.forEach((w) => { if (w.t) n++; }); return n; }
  // 일시정지: 다음 박자 앞에서 멈춘다(정지 중에는 타이머가 돌지 않는다)
  function gate(my) {
    if (my !== runId) return Promise.reject(CANCEL);
    if (!paused) return Promise.resolve();
    return new Promise((resolve, reject) => resumers.push(() => (my === runId ? resolve() : reject(CANCEL))));
  }

  // ─── 취소 감시(B6): 아이가 직접 만지면 재생을 멈추고 실제 대화를 돌려준다 ───
  //   신뢰된 입력(isTrusted)만 본다. 스크립트가 만든 이벤트로는 멈추지 않는다.
  const CANCEL_CONTROLS = '.chat-modes .chip, #chat-style .cs-btn, #chat-send, #chat-mic, #chat-chips button, #chat-present';
  function onTyping(e) { if (e.isTrusted) stop('typing'); }
  function onControl(e) {
    if (!e.isTrusted || !e.target || !e.target.closest) return;
    // 캡처 단계에서 먼저 멈춘다. 그 뒤 실제 클릭 처리가 그대로 일어난다
    if (e.target.closest(CANCEL_CONTROLS)) stop('control');
  }
  function attachCancel() {
    if (listenersOn) return;
    listenersOn = true;
    const input = qs('#chat-text');
    if (input) { input.addEventListener('keydown', onTyping); input.addEventListener('input', onTyping); }
    document.addEventListener('click', onControl, true);
  }
  function detachCancel() {
    if (!listenersOn) return;
    listenersOn = false;
    const input = qs('#chat-text');
    if (input) { input.removeEventListener('keydown', onTyping); input.removeEventListener('input', onTyping); }
    document.removeEventListener('click', onControl, true);
  }

  function setStyleButtons(style) {
    // 버튼 표시(.on)만 바꾼다. 클릭하지 않으므로 localStorage·state.answerStyle 은 건드리지 않는다
    document.querySelectorAll('#chat-style .cs-btn').forEach((b) => b.classList.toggle('on', b.dataset.style === style));
  }
  function scrollLog() { const log = qs('#chat-log'); if (log) log.scrollTop = log.scrollHeight; }

  function addCaption(text, src, cls) {
    const log = qs('#chat-log'); if (!log) return null;
    const d = document.createElement('div');
    d.className = 'msg-caption' + (cls ? ' ' + cls : '');
    const t = document.createElement('span'); t.textContent = text;
    d.appendChild(t);
    if (TAG[src]) { const tag = document.createElement('small'); tag.className = 'cap-tag'; tag.textContent = TAG[src]; d.appendChild(tag); }
    log.appendChild(d); scrollLog();
    return d;
  }

  function takeSnap() {
    const input = qs('#chat-text'), chips = qs('#chat-chips');
    return {
      chatMode: state.chatMode, tutorStage: state.tutorStage, explainMode: state.explainMode,
      placeholder: input ? input.placeholder : '', chipsHidden: chips ? chips.classList.contains('hidden') : false,
    };
  }
  function restore(s) {
    state.showcase = false;
    state.tutorStage = s.tutorStage;
    state.explainMode = s.explainMode;               // 쇼케이스는 설명 모드를 켜지 않는다(R7). 그래도 되돌린다
    const input = qs('#chat-text'); if (input) input.placeholder = s.placeholder;
    setStyleButtons(state.answerStyle || 'auto');
    chatModeSet(s.chatMode);                         // 칩·힌트·학습 줄을 실제 모드대로 다시 그린다(state.showcase 를 먼저 껐다)
    const chips = qs('#chat-chips'); if (chips) chips.classList.toggle('hidden', s.chipsHidden);
  }

  function beginSegment(seg) {
    if (seg.mode) chatModeSet(seg.mode);             // 실제 함수: 칩·모드 힌트·학습 시간(쇼케이스 중에는 안 잰다)
    state.tutorStage = seg.stage || null;
    renderLearnTrack();
    setStyleButtons(seg.style || 'auto');
  }

  // isLearn: 같이 공부 세그먼트인지(힌트 메타는 같이 공부에서만 붙는다 — 실제 chatStreamOnce 와 같은 조건)
  async function botStep(st, my, isLearn) {
    if (st.stream) {
      // 실제 스트리밍 경로와 같은 chatAddLive 를 쓰고, 한 글자씩 붙인다(A10)
      await sleep(700, my);
      const live = chatAddLive('assistant', false);
      for (const ch of Array.from(st.bot)) { live.push(ch); await sleep(35, my); }
      live.end(st.bot);
      if (ttsOn) speak(st.bot);
      return;
    }
    chatTyping(true);
    await sleep(700, my);
    chatTyping(false);
    chatAdd('assistant', st.bot, !!st.hint || (st.lvl || 0) > 1);   // 실제 규칙: L2 이상은 hint 스타일
    if (ttsOn) speak(st.bot);
    // 실제 함수로 힌트 메타·판단 줄을 붙인다. 버튼은 눌러도 보내지 않는다(inert)
    const r = { explain: { concept: SHOW_CONCEPT }, session: { stuckType: st.stuck || null }, frustration: !!st.frustration, solved: false };
    if (isLearn && st.lvl) { await sleep(250, my); renderHintMeta(qs('#chat-log'), st.lvl, r, { inert: true }); }
    if (st.judge) renderJudgeLine(qs('#chat-log'), st.lvl || 0, r);
    scrollLog();
  }

  // 정답 유출 차단(A8): 모델 초안이 먼저 한 글자씩 흘러나오고, 서버가 보낸 최종 문장으로 말풍선이 바뀐다.
  //   실제 흐름과 같다: delta 로 초안을 붙이고, done.reply 를 chatAddLive.end() 가 말풍선에 반영한다.
  async function leakStep(st, my, isLearn) {
    await sleep(700, my);
    const live = chatAddLive('assistant', false);
    for (const ch of Array.from(st.draft)) { live.push(ch); await sleep(35, my); }
    await sleep(600, my);
    live.end(st.final);                              // 말풍선을 서버 최종 문장으로 바꾼다(실제 클라이언트와 같은 경로)
    if (ttsOn) speak(st.final);
    const r = { explain: { concept: SHOW_CONCEPT }, session: { stuckType: st.stuck || null }, frustration: false, solved: false };
    if (isLearn && st.lvl) { await sleep(250, my); renderHintMeta(qs('#chat-log'), st.lvl, r, { inert: true }); }
    if (st.judge) renderJudgeLine(qs('#chat-log'), st.lvl || 0, r);
    scrollLog();
  }

  async function doStep(st, my, isLearn) {
    if ('leak' in st) { await leakStep(st.leak, my, isLearn); return; }
    if ('user' in st) { await sleep(600, my); chatAdd('user', st.user); return; }
    if ('bot' in st) { await botStep(st, my, isLearn); return; }
    if ('verdict' in st) { await sleep(250, my); renderExplainCard(st.verdict, st.concept); return; }
    if ('toast' in st) { toast(st.toast); await sleep(900, my); return; }
    if ('caption' in st) { addCaption(st.caption, st.src === undefined ? 'rule' : st.src); return; }
    if ('label' in st) { setStyleButtons(st.style); addCaption('답하는 방식: ' + st.label, null, 'mini'); await sleep(400, my); }
  }

  async function run(my) {
    try {
      for (let i = 0; i < PLAY.length; i++) {
        const seg = PLAY[i];
        progress = { i: i + 1, total: PLAY.length, name: seg.seg };
        updateStrip();
        await gate(my);
        beginSegment(seg);
        addCaption(seg.caption, seg.src);
        await sleep(700, my);
        for (const st of seg.steps) { await gate(my); await doStep(st, my, seg.mode === 'learn'); }
        await sleep(1100, my);
      }
      await gate(my);
      finished();
    } catch (e) {
      if (e !== CANCEL) console.error('[ChatShowcase]', e);
    }
  }
  function finished() { running = false; paused = false; doneFlag = true; endCard(); updateStrip(); }

  async function start(opts) {
    const o = opts || {};
    if (running || snap) stop('restart');           // 재생 중이거나 끝난 뒤 복원 전이면 먼저 원래 상태로 되돌린다
    lastOpts = o;
    guestMode = !!o.guest || !state.user;
    snap = takeSnap();
    state.showcase = true;
    speedV = 1; paused = false; resumers = []; ttsOn = false; doneFlag = false;
    try { window.speechSynthesis && window.speechSynthesis.cancel(); } catch (e) {}
    const tour = qs('#demo-tour'); if (tour) tour.classList.add('hidden');
    const panel = qs('#chat-panel');
    const my = ++runId;
    running = true;
    if (guestMode) {
      panel.classList.remove('hidden');             // 로그인 없이: 대화 API 를 부르지 않는다
    } else if (panel.classList.contains('hidden')) {
      await chatOpen();                             // 로그인 경로: 실제 대화 창을 연다(기록은 chatOpen 이 끝까지 읽는다)
    }
    if (my !== runId) return false;
    qs('#chat-log').innerHTML = '';
    const chips = qs('#chat-chips'); if (chips) chips.classList.add('hidden');
    const input = qs('#chat-text'); if (input) input.placeholder = PLACEHOLDER_PLAY;
    progress = { i: 0, total: PLAY.length, name: '' };
    buildStrip();
    attachCancel();
    run(my);
    return true;
  }

  // 멈춤: 토큰 무효화 → 타이머·대기 정리 → 음성 끄기 → 시작 전 상태로 되돌리기
  function stop(reason) {
    if (!running && !snap) return;                  // 실행 중이 아니면 아무 일도 없다(재진입 안전)
    detachCancel();
    runId++;
    clearWaits('reject');
    const rs = resumers; resumers = []; rs.forEach((f) => f());
    running = false; paused = false; doneFlag = false;
    try { window.speechSynthesis && window.speechSynthesis.cancel(); } catch (e) {}
    if (typeof stopBargeIn === 'function') stopBargeIn();
    chatTyping(false);
    removeStrip();
    const s = snap; snap = null;
    if (s) restore(s);
    const panelOpen = !qs('#chat-panel').classList.contains('hidden');
    if (reason === 'user') { chatClose(); return; }   // 닫기 버튼: 창을 닫는다(chatClose 의 훅은 곧바로 빠진다)
    // 실제 대화 기록을 다시 불러온다. 닫기(close)·다시 시작(restart)은 아니다: 곧 로그를 비우기 때문
    if (reason !== 'close' && reason !== 'restart' && !guestMode && panelOpen) loadChatHistory();
    // 게스트는 실제 대화가 없다: 입력하면 안내만 하고, 지금까지 본 재생 기록은 그대로 둔다
    if (reason === 'typing' && guestMode) toast('실제 대화는 로그인 후에 할 수 있어요');
  }
  function restart() { const o = lastOpts; stop('restart'); return start(o); }

  function pause() {
    if (!running || paused) return;
    paused = true;
    waits.forEach((w) => { if (w.t) { clearTimeout(w.t); w.t = null; w.remain = Math.max(0, w.due - Date.now()); } });   // 남은 시간 보관
    updateStrip();
  }
  function resume() {
    if (!paused) return;
    paused = false;
    waits.forEach((w) => { if (!w.t) startWait(w); });                                  // 남은 시간만큼 이어서
    const rs = resumers; resumers = []; rs.forEach((f) => f());
    updateStrip();
  }
  function setSpeed(v) { speedV = v; updateStrip(); }
  function finish() {
    if (!running) return;
    speedV = Infinity;
    clearWaits('resolve');                          // 기다리던 박자를 바로 깨운다
    resume();
    updateStrip();
  }
  function debug() { return { timers: activeTimers(), running, paused, speed: speedV, done: doneFlag, progress: { ...progress } }; }

  // ─── 진행 막대와 끝 카드(B2·B3) ───
  function removeStrip() { document.querySelectorAll('.chat-showcase-bar, .cs-end').forEach((n) => n.remove()); barEl = null; }
  function buildStrip() {
    removeStrip();
    const log = qs('#chat-log'); if (!log || !log.parentNode) return;
    const bar = document.createElement('div');
    bar.className = 'chat-showcase-bar';
    const name = document.createElement('span'); name.className = 'cs-name';
    const note = document.createElement('small'); note.className = 'cs-note';
    note.textContent = guestMode ? '로그인 없이 보는 쇼케이스 · 대본 재생 · 화면 요소는 실제 그대로' : '대본 재생 · 화면 요소는 실제 그대로';
    const tools = document.createElement('span'); tools.className = 'cs-tools';
    const mk = (cls, label, fn) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'cs-ctl ' + cls; b.textContent = label;
      b.onclick = fn; tools.appendChild(b); return b;
    };
    mk('cs-pause', '⏸ 일시정지', () => (paused ? resume() : pause()));
    mk('cs-restart', '⏮ 처음부터', () => restart());
    mk('cs-finish', '⏭ 끝까지 보기', () => finish());
    mk('cs-speed', '2×', () => setSpeed(speedV === 2 ? 1 : 2));
    mk('cs-tts', '🔈 읽어주기 끔', () => { ttsOn = !ttsOn; if (!ttsOn) { try { window.speechSynthesis.cancel(); } catch (e) {} } updateStrip(); });
    mk('cs-close', '✕ 닫기', () => stop('user'));
    bar.append(name, note, tools);
    log.parentNode.insertBefore(bar, log);
    barEl = bar;
    updateStrip();
  }
  function updateStrip() {
    if (!barEl) return;
    const set = (sel, text) => { const el = barEl.querySelector(sel); if (el) el.textContent = text; };
    set('.cs-name', `🎬 쇼케이스 · ${progress.name || '준비 중'} · ${progress.i} / ${progress.total}`);
    set('.cs-pause', paused ? '▶ 이어서' : '⏸ 일시정지');
    set('.cs-speed', speedV === 2 ? '1×' : '2×');
    set('.cs-tts', ttsOn ? '🔊 읽어주기 켬' : '🔈 읽어주기 끔');
    // 다 끝난 뒤에는 일시정지·끝까지 보기가 쓸모없다
    barEl.querySelectorAll('.cs-pause, .cs-finish').forEach((b) => { b.style.display = doneFlag ? 'none' : ''; });
  }
  function endCard() {
    const log = qs('#chat-log'); if (!log) return;
    const d = document.createElement('div'); d.className = 'cs-end';
    const msg = document.createElement('span'); msg.textContent = '쇼케이스가 끝났어요. 이제 직접 말을 걸어 보세요';
    const again = document.createElement('button'); again.type = 'button'; again.className = 'btn ghost small'; again.textContent = '처음부터';
    again.onclick = () => restart();
    const back = document.createElement('button'); back.type = 'button'; back.className = 'btn primary small'; back.textContent = '실제 대화로 돌아가기';
    back.onclick = () => stop('back');
    d.append(msg, again, back);
    log.appendChild(d); scrollLog();
  }

  window.ChatShowcase = { start, stop, restart, pause, resume, setSpeed, finish, debug };
})();

// 테스트·runner 가 쓰는 값(브라우저에서는 window.ChatShowcase 가 SCRIPT 를 쓴다)
if (typeof module !== 'undefined' && module.exports) module.exports = { SCRIPT, SHOW_CONCEPT };
