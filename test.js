'use strict';
/* اختبارات Ludo ZE — بدون أي مكتبات: محرك القوانين + سيرفر حقيقي.
   التشغيل: node test.js   (يخرج بكود غير صفري عند أي فشل) */
const assert = require('assert');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Ludo = require('./ludo.js');

let pass = 0, fail = 0; const failures = [];
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✅ ' + name); }
  else { fail++; failures.push(name + (extra ? ' — ' + extra : '')); console.log('  ❌ ' + name + (extra ? ' — ' + extra : '')); }
}
async function test(name, fn) {
  try { await fn(); ok(name, true); }
  catch (e) { ok(name, false, e.message); }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const rnd = n => Math.random().toString(36).slice(2, 2 + n);

/* ================= محرك اللعبة ================= */
function engineTests() {
  console.log('\n🎲 محرك اللعبة (ludo.js)');
  const { createGame, applyRoll, applyMove, legalMoves, chooseBotMove, absCell } = Ludo;
  const FINISH = Ludo.FINISH ?? 57;

  // إنشاء لعبة
  let g = createGame(4);
  ok('create: 4 مقاعد × 4 قطع في القاعدة', g.seats.length === 4 && g.seats.every(s => s.tokens.length === 4 && s.tokens.every(t => t === -1)));
  ok('create: لاعبان متقابلان', createGame(2).seats.length === 2);

  // لا خروج من القاعدة إلا بستة
  g = createGame(2);
  let ev = applyRoll(g, 3);
  ok('roll: بدون ستة لا حركة من القاعدة', (g.legal || []).length === 0 && g.seats[0].tokens.every(t => t === -1));
  g = createGame(2);
  applyRoll(g, 6);
  ok('roll six: الخروج من القاعدة متاح', (g.legal || []).length === 4);
  ev = applyMove(g, 0);
  ok('roll six: القطعة تخرج لمربع البداية', g.seats[0].tokens[0] === 0, JSON.stringify(ev));

  // الأسر
  g = createGame(4);
  g.seats[0].tokens = [10, -1, -1, -1];                    // أحمر عند abs 10
  const victimProgress = (10 - Ludo.START_OFFSET[g.seats[1].color] + 52) % 52;
  g.seats[1].tokens = [victimProgress, -1, -1, -1];        // أخضر على نفس الخلية
  g.turn = 0; g.phase = 'roll';
  applyRoll(g, 2); // 10 -> 12 ... نضبط: نريد الهبوط على 10 بالضبط
  g = createGame(4);
  g.seats[0].tokens = [8, -1, -1, -1];
  g.seats[1].tokens = [victimProgress, -1, -1, -1];
  g.turn = 0; g.phase = 'roll';
  applyRoll(g, 2);
  ev = applyMove(g, 0);
  ok('capture: أسر قطعة الخصم وإرجاعها للقاعدة', g.seats[1].tokens[0] === -1 && (ev.captured || []).length >= 1, JSON.stringify(ev));

  // خلية آمنة: لا أسر على مربع بداية/نجمة
  g = createGame(4);
  const safeAbs = [...(Ludo.SAFE_CELLS || [0])][0]; // 0
  g.seats[0].tokens = [safeAbs - 2 < 0 ? 50 : safeAbs - 2, -1, -1, -1];
  const v2 = (safeAbs - Ludo.START_OFFSET[g.seats[1].color] + 52) % 52;
  g.seats[1].tokens = [v2, -1, -1, -1];
  g.turn = 0; g.phase = 'roll';
  applyRoll(g, 2);
  if ((g.legal || []).includes(0)) applyMove(g, 0);
  ok('safe cell: لا أسر على الخلية الآمنة', g.seats[1].tokens[0] === v2, `victim=${g.seats[1].tokens[0]} expected=${v2}`);

  // ثلاث ستات متتالية = خسارة الدور
  g = createGame(2);
  g.seats[0].tokens = [5, -1, -1, -1];
  g.turn = 0; g.phase = 'roll';
  applyRoll(g, 6); applyMove(g, 0);
  applyRoll(g, 6); if ((g.legal || []).length) applyMove(g, (g.legal || [0])[0]);
  ev = applyRoll(g, 6);
  ok('three sixes: خسارة الدور عند الستة الثالثة', g.turn !== 0 || ev.type === 'three_sixes', JSON.stringify(ev) + ' turn=' + g.turn);

  // إنهاء دقيق: لا تجاوز للنهاية
  g = createGame(2);
  g.seats[0].tokens = [FINISH - 2, FINISH, FINISH, FINISH];
  ok('exact finish: رمية أكبر من اللازم غير قانونية', !legalMoves(g, 0, 5).includes(0) && legalMoves(g, 0, 2).includes(0));
  g.turn = 0; g.phase = 'roll'; applyRoll(g, 2); ev = applyMove(g, 0);
  ok('exact finish: الوصول الدقيق ينهي اللاعب', g.seats[0].tokens[0] === FINISH && (g.seats[0].rank === 1 || g.done));

  // الوضع السريع: قطعتان
  let quick = null;
  for (const opts of [{ tokensPerPlayer: 2 }, { quick: true }, { tokens: 2 }, { mode: 'quick' }]) {
    try {
      const q = createGame(2, opts);
      const inPlay = q.seats[0].tokens.filter(t => t !== FINISH).length;
      if (q.tokensPerPlayer === 2 || q.seats[0].tokens.length === 2 || inPlay === 2) { quick = q; break; }
    } catch (e) { /* جرّب التالي */ }
  }
  ok('quick: الوضع السريع بقطعتين لكل لاعب', !!quick, 'createGame لا يقبل خيار قطعتين (tokensPerPlayer:2)');

  // الفرق: لا أسر للزميل
  let teamOk = false, teamNote = 'لا وضع فرق في المحرك';
  for (const opts of [{ teams: true }, { mode: 'teams' }, { teamMode: true }]) {
    try {
      const t = createGame(4, opts);
      if (!(t.teams || t.teamMode || t.mode === 'teams' || t.seats.some(s => s.team !== undefined))) continue;
      // جرّب كل مقعد آخر كزميل محتمل: الزميل لا يُؤسر، والخصم يُؤسر
      const results = [];
      for (let other = 1; other < 4; other++) {
        const tt = createGame(4, opts);
        tt.seats[0].tokens = [8, -1, -1, -1];
        const vp = (10 - Ludo.START_OFFSET[tt.seats[other].color] + 52) % 52;
        tt.seats[other].tokens = [vp, -1, -1, -1];
        tt.turn = 0; tt.phase = 'roll'; applyRoll(tt, 2); applyMove(tt, 0);
        results.push(tt.seats[other].tokens[0] !== -1); // true = لم يُؤسر (زميل)
      }
      teamOk = results.some(Boolean) && results.some(r => !r);
      teamNote = 'نتائج الأسر حسب المقعد: ' + results.join(',');
      break;
    } catch (e) { teamNote = e.message; }
  }
  ok('teams: لا أسر لقطعة الزميل (والخصم يُؤسر)', teamOk, teamNote);

  // الدرع يصد الأسر
  let shieldOk = false, shieldNote = 'لا درع في المحرك';
  try {
    const s = createGame(4, { shield: true });
    s.seats[0].tokens = [8, -1, -1, -1];
    const vp = (10 - Ludo.START_OFFSET[s.seats[1].color] + 52) % 52;
    s.seats[1].tokens = [vp, -1, -1, -1];
    // فعّل الدرع بأي شكل يدعمه المحرك
    s.seats[1].shield = true; s.seats[1].shielded = true;
    if (Array.isArray(s.seats[1].shields)) s.seats[1].shields[0] = true;
    if (s.shields) s.shields[1] = true;
    s.turn = 0; s.phase = 'roll'; applyRoll(s, 2);
    const evs = applyMove(s, 0);
    shieldOk = s.seats[1].tokens[0] === vp;
    shieldNote = 'victim=' + s.seats[1].tokens[0] + ' ev=' + JSON.stringify(evs);
  } catch (e) { shieldNote = e.message; }
  ok('shield: الدرع يصد الأسر', shieldOk, shieldNote);

  // المربعات الذهبية
  let goldenOk = false, goldenNote = 'لا مربعات ذهبية في المحرك';
  try {
    const golden = Ludo.GOLDEN_CELLS || Ludo.GOLDEN || null;
    const s = createGame(4, { goldenCells: true, goldenSquares: true, golden: true });
    const cells = golden ? [...golden] : (s.goldenCells || s.goldenSquares || s.golden || null);
    if (cells && cells.length) {
      const target = cells.find(c => c >= 2 && c <= 51 && !(Ludo.SAFE_CELLS || new Set()).has(c)) ?? cells[0];
      s.seats[0].tokens = [target - 2, -1, -1, -1];
      s.turn = 0; s.phase = 'roll'; applyRoll(s, 2);
      const evg = applyMove(s, 0);
      goldenOk = !!(evg.golden || evg.bonus || evg.type === 'golden' || s.turn === 0);
      goldenNote = 'target=' + target + ' ev=' + JSON.stringify(evg);
    }
  } catch (e) { goldenNote = e.message; }
  ok('golden: الهبوط على مربع ذهبي يعطي مكافأة/دوراً إضافياً', goldenOk, goldenNote);

  // حركة البوت قانونية دائماً
  let botOk = true;
  for (let i = 0; i < 200 && botOk; i++) {
    const b = createGame(4);
    b.seats.forEach(s => { s.tokens = s.tokens.map(() => Math.random() < 0.4 ? -1 : Math.floor(Math.random() * 57)); });
    const dice = 1 + Math.floor(Math.random() * 6);
    const legal = legalMoves(b, 0, dice);
    const choice = chooseBotMove(b, 0, dice, ['easy', 'normal', 'hard'][i % 3]);
    if (legal.length === 0 ? choice !== null && choice !== undefined : !legal.includes(choice)) botOk = false;
  }
  ok('bot: حركة البوت قانونية دائماً (200 حالة عشوائية)', botOk);
}

/* ================= السيرفر ================= */
const PORT = 3461, BASE = `http://127.0.0.1:${PORT}`;
async function req(method, p, body, headers) {
  const r = await fetch(BASE + p, {
    method, headers: { 'Content-Type': 'application/json', ...(headers || {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(6000),
  });
  const data = await r.json().catch(() => ({}));
  return { status: r.status, data };
}
/* جرّب مسارات مرشحة لنفس العملية (العقد يسمّي العملية لا كل مسار) */
async function tryReq(candidates) {
  let last = null;
  for (const [method, p, body, headers] of candidates) {
    try { const r = await req(method, p, body, headers); last = r; if (r.status !== 404) return { ...r, path: p }; }
    catch (e) { last = { status: 0, data: { error: e.message } }; }
  }
  return { ...last, path: candidates[0][1] };
}
const tokenOf = d => d.token || (d.player && d.player.token) || null;

async function serverTests() {
  console.log('\n🌐 السيرفر (تكامل)');
  const dataFile = path.join(os.tmpdir(), 'ludo-ze-test-' + Date.now() + '.json');
  const child = spawn(process.execPath, [path.join(__dirname, 'server.js')], {
    env: { ...process.env, PORT: String(PORT), DATA_FILE: dataFile, ADMIN_PASSWORD: 'test123' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let serverLog = '';
  child.stdout.on('data', d => serverLog += d); child.stderr.on('data', d => serverLog += d);
  try {
    // انتظار الصحة
    let healthy = false;
    for (let i = 0; i < 50 && !healthy; i++) {
      try { const r = await req('GET', '/healthz'); healthy = r.status === 200; } catch (e) { /* لسا */ }
      if (!healthy) await sleep(200);
    }
    ok('healthz: السيرفر يعمل', healthy, serverLog.slice(-300));
    if (!healthy) return;

    await test('config: إعدادات اللعبة تُرجع', async () => {
      const r = await req('GET', '/api/config');
      assert.strictEqual(r.status, 200); assert.ok(r.data.settings, 'لا settings');
    });

    await test('visit: تسجيل زيارة', async () => {
      const r = await tryReq([['POST', '/api/visit', {}], ['POST', '/api/visitors', {}], ['GET', '/api/visit']]);
      assert.ok(r.status < 400, r.path + ' -> ' + r.status + ' ' + JSON.stringify(r.data));
    });

    const guestToken = 'guest-' + rnd(10);
    await test('profile: ملف ضيف يُنشأ', async () => {
      const r = await req('POST', '/api/profile', { token: guestToken, profile: { name: 'ضيف الاختبار' } });
      assert.strictEqual(r.status, 200, JSON.stringify(r.data)); assert.ok(r.data.player);
    });

    /* التسجيل: قواعد اسم المستخدم وكلمة المرور */
    const register = (username, password) => tryReq([
      ['POST', '/api/auth/register', { username, password, name: username }],
      ['POST', '/api/register', { username, password, name: username }],
    ]);
    const u2 = rnd(2).replace(/[^a-z]/g, 'z');
    let userA = null, tokenA = null;
    await test('register: اسم مستخدم من حرفين مقبول', async () => {
      const r = await register(u2, 'abc123');
      assert.ok(r.status < 400, r.status + ' ' + JSON.stringify(r.data));
      tokenA = tokenOf(r.data); userA = u2; assert.ok(tokenA, 'لا token في الرد');
    });
    await test('register: اسم مستخدم من حرف واحد مرفوض', async () => {
      const r = await register(rnd(1).replace(/[^a-z]/g, 'q'), 'abc123');
      assert.ok(r.status >= 400, 'قُبل خطأً: ' + r.status);
    });
    await test('register: رموز في كلمة المرور مرفوضة', async () => {
      const r = await register('sym' + rnd(4), 'ab!@#123');
      assert.ok(r.status >= 400, 'قُبلت خطأً: ' + r.status);
    });
    await test('register: أرقام فقط مقبولة', async () => {
      const r = await register(String(10000 + Math.floor(Math.random() * 89999)), '123456');
      assert.ok(r.status < 400, r.status + ' ' + JSON.stringify(r.data));
    });
    const uB = 'b' + rnd(5);
    let tokenB = null;
    await test('register: أحرف + أرقام مقبولة', async () => {
      const r = await register(uB, 'pass123');
      assert.ok(r.status < 400, r.status + ' ' + JSON.stringify(r.data));
      tokenB = tokenOf(r.data); assert.ok(tokenB);
    });

    await test('login: كلمة مرور خاطئة مرفوضة والصحيحة مقبولة', async () => {
      const bad = await tryReq([['POST', '/api/auth/login', { username: uB, password: 'wrong999' }], ['POST', '/api/login', { username: uB, password: 'wrong999' }]]);
      assert.ok(bad.status >= 400, 'دخل بكلمة خاطئة');
      const good = await tryReq([['POST', '/api/auth/login', { username: uB, password: 'pass123' }], ['POST', '/api/login', { username: uB, password: 'pass123' }]]);
      assert.ok(good.status < 400 && tokenOf(good.data), good.status + ' ' + JSON.stringify(good.data));
      tokenB = tokenOf(good.data) || tokenB;
    });

    /* غرفة بوتات + لعب بضع أدوار */
    let roomCode = null;
    await test('room: إنشاء غرفة بوتات وبدء اللعب', async () => {
      const r = await req('POST', '/api/room/create', { token: tokenA, mode: 'bots', size: 4 });
      assert.strictEqual(r.status, 200, JSON.stringify(r.data));
      roomCode = r.data.room.code;
      if (r.data.room.status === 'lobby') {
        const s = await req('POST', `/api/room/${roomCode}/start`, { token: tokenA, fillBots: true });
        assert.ok(s.status < 400, JSON.stringify(s.data));
      }
    });
    await test('room: رمي وتحريك بضع أدوار (والبوتات تتحرك)', async () => {
      assert.ok(roomCode, 'لا غرفة');
      let myMoves = 0, myRolls = 0, sawBotTurn = false, lastMoveCount = 0;
      const deadline = Date.now() + 35000;
      while (Date.now() < deadline && myMoves < 3) {
        const st = await req('GET', `/api/room/${roomCode}/state?token=${encodeURIComponent(tokenA)}`);
        const room = st.data.room; if (!room || !room.game) break;
        const mySeat = room.seats.findIndex(s => s.token === tokenA || s.isMe || s.me);
        if (room.game.turn !== mySeat && mySeat >= 0) sawBotTurn = true;
        if (room.status === 'done') break;
        lastMoveCount = room.game.moveCount || lastMoveCount;
        if (mySeat >= 0 && room.game.turn === mySeat) {
          if (room.game.phase === 'roll') {
            const rl = await req('POST', `/api/room/${roomCode}/roll`, { token: tokenA });
            if (rl.status < 400) myRolls++;
          } else if (room.game.phase === 'move' && (room.game.legal || []).length) {
            const mv = await req('POST', `/api/room/${roomCode}/move`, { token: tokenA, tokenIdx: room.game.legal[0] });
            if (mv.status < 400) myMoves++;
          }
        }
        await sleep(250);
      }
      // قد لا تأتي ستة للخروج من القاعدة؛ المهم أن رمياتي قُبلت واللعبة تتقدم بأدوار البوتات
      assert.ok(myRolls >= 1 && lastMoveCount >= 1,
        'لا تقدم (myRolls=' + myRolls + ' myMoves=' + myMoves + ' moveCount=' + lastMoveCount + ')');
      console.log('       (رمياتي: ' + myRolls + '، حركاتي: ' + myMoves + '، دور بوت شوهد: ' + sawBotTurn + ')');
    });

    /* العبارات الجاهزة فقط */
    await test('phrase: عبارة برقم مقبولة ونص حر مرفوض', async () => {
      const good = await tryReq([
        ['POST', `/api/room/${roomCode}/phrase`, { token: tokenA, phraseId: 'p0' }],
        ['POST', `/api/room/${roomCode}/chat`, { token: tokenA, phraseId: 'p0' }],
      ]);
      assert.ok(good.status < 400, 'phraseId رُفض: ' + good.status + ' ' + JSON.stringify(good.data));
      const bad = await req('POST', `/api/room/${roomCode}/phrase`, { token: tokenA, text: 'نص حر ممنوع' });
      assert.ok(bad.status >= 400, 'النص الحر قُبل خطأً');
    });

    /* الأصدقاء */
    await test('friends: طلب صداقة وقبوله', async () => {
      const r = await tryReq([
        ['POST', '/api/friends/request', { token: tokenA, target: uB }],
        ['POST', '/api/friends/request', { token: tokenA, username: uB }],
      ]);
      assert.ok(r.status < 400, r.path + ' -> ' + r.status + ' ' + JSON.stringify(r.data));
      const resp = await tryReq([
        ['POST', '/api/friends/respond', { token: tokenB, code: userA, accept: true }],
        ['POST', '/api/friends/respond', { token: tokenB, username: userA, from: userA, accept: true }],
      ]);
      assert.ok(resp.status < 400, resp.path + ' -> ' + resp.status + ' ' + JSON.stringify(resp.data));
    });

    /* عجلة الحظ */
    await test('wheel: لفة مقبولة والثانية مرفوضة (الانتظار)', async () => {
      const spin = () => tryReq([['POST', '/api/wheel/spin', { token: tokenA }], ['POST', '/api/wheel', { token: tokenA }]]);
      const first = await spin();
      assert.ok(first.status < 400, first.path + ' -> ' + first.status + ' ' + JSON.stringify(first.data));
      const second = await spin();
      assert.ok(second.status >= 400 || second.data.error || second.data.ok === false,
        'اللفة الثانية قُبلت خطأً: ' + JSON.stringify(second.data));
    });

    /* الإدارة */
    let adminToken = null;
    await test('admin: دخول خاطئ مرفوض والصحيح مقبول', async () => {
      const bad = await req('POST', '/api/admin/login', { password: 'nope' });
      assert.ok(bad.status >= 400);
      const good = await req('POST', '/api/admin/login', { password: 'test123' });
      assert.strictEqual(good.status, 200, JSON.stringify(good.data));
      adminToken = good.data.token; assert.ok(adminToken);
    });
    const AH = () => ({ 'x-admin-token': adminToken });
    await test('admin state: إعدادات ولاعبون وإحصائيات', async () => {
      const r = await req('GET', '/api/admin/state', undefined, AH());
      assert.strictEqual(r.status, 200, JSON.stringify(r.data));
      assert.ok(r.data.settings && Array.isArray(r.data.players) && r.data.stats, 'شكل الحالة ناقص');
      assert.ok(r.data.players.some(p => p.token === tokenB), 'اللاعب المسجل غير ظاهر للإدارة');
    });

    await test('admin ban: الحظر يمنع الدخول ورفعه يعيده', async () => {
      const ban = await req('POST', '/api/admin/player', { token: tokenB, action: 'ban', hours: 1, reason: 'اختبار' }, AH());
      assert.ok(ban.status < 400, JSON.stringify(ban.data));
      const prof = await req('POST', '/api/profile', { token: tokenB });
      assert.ok(prof.status >= 400 || prof.data.error, 'المحظور دخل خطأً: ' + prof.status);
      const unban = await req('POST', '/api/admin/player', { token: tokenB, action: 'unban' }, AH());
      assert.ok(unban.status < 400, JSON.stringify(unban.data));
      const prof2 = await req('POST', '/api/profile', { token: tokenB });
      assert.ok(prof2.status < 400, 'لم يعد بعد رفع الحظر: ' + prof2.status);
    });

    await test('moderator: تعيين مشرف وحالة المشرف', async () => {
      const mk = await req('POST', '/api/admin/player', { token: tokenB, action: 'makeModerator' }, AH());
      assert.ok(mk.status < 400, JSON.stringify(mk.data));
      const st = await tryReq([
        ['POST', '/api/mod/state', { token: tokenB }],
        ['GET', '/api/mod/state?token=' + encodeURIComponent(tokenB)],
      ]);
      assert.ok(st.status < 400, st.path + ' -> ' + st.status + ' ' + JSON.stringify(st.data));
      await req('POST', '/api/admin/player', { token: tokenB, action: 'revokeModerator' }, AH());
    });

    /* البطولة */
    await test('tournament: إنشاء ٤ وبدء وانسحاب', async () => {
      const create = await tryReq([
        ['POST', '/api/tournament/create', { token: tokenA, size: 4 }],
        ['POST', '/api/tournaments/create', { token: tokenA, size: 4 }],
      ]);
      assert.ok(create.status < 400, create.path + ' -> ' + create.status + ' ' + JSON.stringify(create.data));
      const t = create.data.tournament || create.data;
      const id = t.id || t.code;
      // املأ المقاعد إن لزم بلاعبين آخرين
      const others = [tokenB, guestToken];
      for (const tk of others) {
        await tryReq([
          ['POST', '/api/tournament/join', { token: tk, id, code: id }],
          ['POST', '/api/tournaments/join', { token: tk, id, code: id }],
        ]);
      }
      const start = await tryReq([
        ['POST', '/api/tournament/start', { token: tokenA, id, code: id, fillBots: true }],
        ['POST', '/api/tournaments/start', { token: tokenA, id, code: id, fillBots: true }],
      ]);
      assert.ok(start.status < 400, 'start -> ' + start.status + ' ' + JSON.stringify(start.data));
      const wd = await tryReq([
        ['POST', '/api/tournament/withdraw', { token: tokenA, id, code: id }],
        ['POST', '/api/tournament/leave', { token: tokenA, id, code: id }],
        ['POST', '/api/tournaments/withdraw', { token: tokenA, id, code: id }],
      ]);
      assert.ok(wd.status < 400, 'withdraw -> ' + wd.status + ' ' + JSON.stringify(wd.data));
    });

    /* غرفة خاصة بكلمة مرور */
    await test('private room: كلمة مرور خاطئة مرفوضة والصحيحة مقبولة', async () => {
      const create = await req('POST', '/api/room/create', { token: tokenA, mode: 'friends', size: 2, private: true, password: '1234' });
      assert.strictEqual(create.status, 200, JSON.stringify(create.data));
      const code = create.data.room.code;
      const wrong = await req('POST', '/api/room/join', { token: tokenB, code, password: '9999' });
      assert.ok(wrong.status >= 400, 'دخل بكلمة خاطئة');
      const right = await req('POST', '/api/room/join', { token: tokenB, code, password: '1234' });
      assert.ok(right.status < 400, 'الكلمة الصحيحة رُفضت: ' + JSON.stringify(right.data));
    });

    await test('player-card: حفظ إظهار/إخفاء عناصر البطاقة', async () => {
      const r = await req('POST', '/api/player-card', { token: tokenA, cardShow: { wins: false, coins: false, bogus: true } });
      assert.strictEqual(r.status, 200, JSON.stringify(r.data));
      assert.strictEqual(r.data.player.cardShow.wins, false);
      assert.strictEqual(r.data.player.cardShow.coins, false);
      assert.strictEqual(r.data.player.cardShow.matches, true);
      assert.strictEqual(r.data.player.cardShow.bogus, undefined);
    });

    await test('announcement: إعلان منبثق بصورة يظهر في config والوسائط تُخدم', async () => {
      const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=';
      const save = await req('POST', '/api/admin/settings', { settings: { announcement: {
        enabled: true, text: 'مسابقة اختبار', media: png, mediaType: 'image',
        mode: 'popup', duration: 'week', startsAt: null, endsAt: null } } }, AH());
      assert.strictEqual(save.status, 200, JSON.stringify(save.data).slice(0, 200));
      const cfg = await req('GET', '/api/config');
      const a = cfg.data.settings.announcement;
      assert.ok(a && a.enabled && a.mode === 'popup' && a.text === 'مسابقة اختبار', JSON.stringify(a));
      assert.ok(a.mediaUrl && !a.media, 'الوسائط يجب أن تُخدم برابط لا داخل config');
      const media = await fetch(BASE + a.mediaUrl);
      assert.strictEqual(media.status, 200);
      assert.ok((media.headers.get('content-type') || '').includes('image/png'));
      await media.arrayBuffer();
    });

    await test('announcement: إعلان منتهي المدة لا يظهر', async () => {
      const save = await req('POST', '/api/admin/settings', { settings: { announcement: {
        enabled: true, text: 'قديم', media: null, mediaType: null, mode: 'banner',
        duration: 'custom', startsAt: Date.now() - 86400000, endsAt: Date.now() - 1000 } } }, AH());
      assert.strictEqual(save.status, 200, JSON.stringify(save.data).slice(0, 200));
      const cfg = await req('GET', '/api/config');
      assert.strictEqual(cfg.data.settings.announcement, null);
    });

    await test('backup: نسخة احتياطية من الإدارة', async () => {
      const r = await req('GET', '/api/admin/backup', undefined, AH());
      assert.strictEqual(r.status, 200, JSON.stringify(r.data));
      const b = r.data.backup || r.data;
      assert.ok(b.settings && b.players, 'النسخة ناقصة');
    });
  } finally {
    child.kill('SIGKILL');
    try { fs.unlinkSync(dataFile); } catch (e) { /* تجاهل */ }
  }
}

(async () => {
  const t0 = Date.now();
  engineTests();
  await serverTests();
  console.log(`\n📊 النتيجة: ${pass} ناجح، ${fail} فاشل (${Math.round((Date.now() - t0) / 1000)} ثانية)`);
  if (failures.length) { console.log('الفاشلة:'); failures.forEach(f => console.log('  - ' + f)); }
  process.exit(fail ? 1 : 0);
})();
