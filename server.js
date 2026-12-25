'use strict';
/* Ludo ZE — hosted server. Node 20+, zero dependencies.
   Preset phrases/emotes only (ids, never free text). No coin betting, ever. */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Ludo = require('./ludo.js');

const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data', 'db.json');
/* Persistent storage (optional): set SUPABASE_URL + SUPABASE_SERVICE_KEY in
   Render env vars and the whole db JSON is kept in Supabase table ludo_state
   (id=1), so accounts survive free-tier redeploys/restarts. Without them the
   server falls back to the local DATA_FILE exactly as before.
   The key is the Supabase secret key (sb_secret_...) or legacy service_role
   key — server-side only, never sent to browsers. */
const SUPABASE_URL = String(process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
const SUPABASE_KEY = String(process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '').trim();
const SUPABASE_ON = !!(SUPABASE_URL && SUPABASE_KEY);
const PUBLIC_DIR = path.join(__dirname, 'public');
const AVATARS = ['boy-blue', 'girl-pink', 'boy-yellow', 'princess', 'sunglasses', 'saudi-man', 'hijab-girl', 'grandpa', 'grandma', 'little-girl'];
const avatarUrl = id => '/assets/' + (AVATARS.includes(id) ? id : AVATARS[0]) + '.png';

/* ---------------- settings defaults ---------------- */
const DEFAULT_SETTINGS = {
  texts: {
    title: 'Ludo ZE',
    subtitle1: 'العب مع أصدقائك أو ضد الروبوتات',
    subtitle2: 'أول من يوصل القطعه الرابعة يفوز!',
    welcome: 'أهلاً بك في Ludo ZE!',
    supportText: 'ادعم الموقع ❤️',
    supportUrl: 'https://creators.sa/ze9z',
    phrases: ['أحسنت! 👏', 'حظك قوي! 🔥', 'انتظرني جايك 🏃', 'لا تأكل قطعتي! 😱', 'لعبة حلوة 🎲', 'بالتوفيق 🍀', 'يا سلام! 😎', 'لا تستسلم 💪', 'برافو عليك 🏆', 'دورك يا بطل ⭐', 'قربت أوصل! 🏠', 'العب زين يا وحش 🦁'],
    kidsPhrases: ['أحسنت يا بطل! 🌟', 'برافو عليك! 👏', 'أنت شاطر! 🎈', 'يلا كمل، تقدر! 💪', 'لعبة حلوة! 🎲', 'بالتوفيق يا صديقي 🍀', 'واو! رائع! ✨', 'لا تستسلم يا بطل 🌈'],
    emotes: ['😀', '😂', '😎', '😱', '🔥', '👏', '💪', '🍀', '🏆', '😜', '❤️', '🎲'],
    announcement: '',
    maintenance: false,
    maintenanceText: 'الموقع تحت الصيانة مؤقتاً',
  },
  theme: {
    bg: '#1b1035', bg2: '#2d1b69', accent: '#ffc107', card: '#ffffff',
    red: '#e53935', green: '#43a047', yellow: '#fdd835', blue: '#1e88e5',
    font: 'Almarai', logoFont: 'Titan One',
    boardSize: 100, tokenSize: 100, diceSize: 100, logoImage: null,
  },
  features: {
    chat: true, sounds: true, publicMatch: true, coins: true, photoUpload: true,
    captureFx: true, hide: true, extend: true, shield: true, punch: true,
    nearFinish: true, teams: true, tournament: true, missions: true, wheel: true,
    season: true, achievements: true, friends: true, spectate: true,
    commentator: true, training: true, kids: true, english: true, boardGifts: true,
    emotes: true, playerCard: true, friendAlerts: true, visitorCounter: true,
    showOnlineOnHome: false, leaderboard: true, winners: true, support: true, shine: true, goldenSquares: true,
    quickMode: true, challenge: true, privateRooms: true, winSnapshot: true, voiceChat: true, barriers: true, pitySix: true, gems: true, referral: true,
  },
  game: {
    turnSeconds: 30, extendSeconds: 10, startingCoins: 500, pitySixRounds: 2, winGems: 2, gemPerTurn: 1, gemPerMatch: 5, referralGems: 3, referralCap: 100,
    coinRewards: [200, 100, 50, 25], botDifficulty: 'medium', publicWaitSeconds: 8,
  },
  vip: { coinBonusPct: 50, xpBonusPct: 50 },
  gifts: [
    { id: 'rose', name: 'وردة', icon: '🌹', cost: 10, vipOnly: false },
    { id: 'coffee', name: 'قهوة', icon: '☕', cost: 25, vipOnly: false },
    { id: 'heart', name: 'قلب', icon: '❤️', cost: 50, vipOnly: false },
    { id: 'crown', name: 'تاج', icon: '👑', cost: 200, vipOnly: false },
    { id: 'diamond', name: 'ألماسة', icon: '💎', cost: 500, vipOnly: false },
    { id: 'car', name: 'سيارة فاخرة', icon: '🏎️', cost: 1000, vipOnly: false },
    { id: 'yacht', name: 'يخت VIP', icon: '🛥️', cost: 2000, vipOnly: true },
    { id: 'castle', name: 'قصر VIP', icon: '🏰', cost: 5000, vipOnly: true },
  ],
  wheel: {
    waitHours: 24, enabled: true,
    prizes: [
      { label: '50 عملة', coins: 50, xp: 0, weight: 30 },
      { label: '100 عملة', coins: 100, xp: 0, weight: 25 },
      { label: '20 خبرة', coins: 0, xp: 20, weight: 15 },
      { label: '200 عملة', coins: 200, xp: 0, weight: 12 },
      { label: '50 خبرة', coins: 0, xp: 50, weight: 8 },
      { label: '300 عملة', coins: 300, xp: 0, weight: 5 },
      { label: '500 عملة', coins: 500, xp: 0, weight: 3 },
      { label: '1000 عملة', coins: 1000, xp: 100, weight: 2 },
    ],
  },
  missions: [
    { id: 'play1', label: 'العب مباراة واحدة', target: 1, coins: 50, xp: 10 },
    { id: 'play3', label: 'العب 3 مباريات', target: 3, coins: 120, xp: 25 },
    { id: 'win1', label: 'افوز بمباراة واحدة', target: 1, coins: 150, xp: 30 },
    { id: 'capture5', label: 'اكل 5 قطع', target: 5, coins: 100, xp: 20 },
    { id: 'home4', label: 'وصّل 4 قطع للبيت', target: 4, coins: 100, xp: 20 },
  ],
  season: {
    tiers: [10, 25, 45, 70, 100, 140, 190, 250, 320, 400].map((points, i) => ({
      points, coins: 100 + i * 100, xp: 20 + i * 15,
    })),
  },
  achievements: [
    { id: 'firstWin', label: 'أول فوز', desc: 'افوز بأول مباراة لك', coins: 100 },
    { id: 'wins10', label: '10 انتصارات', desc: 'افوز بـ10 مباريات', coins: 300 },
    { id: 'wins50', label: '50 انتصاراً', desc: 'افوز بـ50 مباراة', coins: 1000 },
    { id: 'games25', label: 'لاعب نشيط', desc: 'العب 25 مباراة', coins: 250 },
    { id: 'captures50', label: 'صياد القطع', desc: 'اكل 50 قطعة', coins: 400 },
    { id: 'level5', label: 'المستوى 5', desc: 'اوصل للمستوى 5', coins: 200 },
    { id: 'level10', label: 'المستوى 10', desc: 'اوصل للمستوى 10', coins: 500 },
    { id: 'giftsSent5', label: 'كريم', desc: 'ارسل 5 هدايا', coins: 150 },
    { id: 'tournamentWin', label: 'بطل البطولة', desc: 'افوز ببطولة', coins: 800 },
    { id: 'challengeWin', label: 'قاهر التحدي', desc: 'افوز بمباراة تحدي', coins: 300 },
  ],
  progression: {
    xpPerGame: 20, xpWin: 60, xpSecond: 35, xpCapture: 8, xpHome: 10, xpFinishAll: 25,
    unlocks: {}, // admin overrides: { itemId: {level, coins, vipOnly} }
  },
  homeSectionOrder: ['friends', 'missions', 'wheel', 'season', 'achievements', 'leaderboard', 'winners'],
  customItems: [], // admin-added {id,type,name,icon,image,colors,level,coins,vipOnly}
  announcement: { // 📣 admin announcement: banner on top OR popup visitors close with ✕
    enabled: false, text: '', media: null, mediaType: null, // media: data URL (image/video)
    mode: 'banner', // 'banner' | 'popup'
    duration: 'permanent', // permanent|day|3days|week|month|custom
    startsAt: null, endsAt: null, updatedAt: 0,
  },
};
function isPlain(o) { return o && typeof o === 'object' && !Array.isArray(o); }
function deepMerge(base, over) {
  const out = structuredClone(base);
  if (!isPlain(over)) return out;
  for (const k of Object.keys(over)) {
    if (isPlain(out[k]) && isPlain(over[k])) out[k] = deepMerge(out[k], over[k]);
    else if (over[k] !== undefined) out[k] = structuredClone(over[k]);
  }
  return out;
}

/* ---------------- db ---------------- */
let db = freshDb();
function freshDb() {
  return {
    settings: structuredClone(DEFAULT_SETTINGS), players: {},
    stats: { gamesPlayed: 0, roomsCreated: 0 },
    reports: [], winners: [], visitorTokens: {}, nextPlayerNo: 1,
  };
}
function applyDb(parsed) {
  if (!parsed || typeof parsed !== 'object') return false;
  db = freshDb();
  db.settings = deepMerge(DEFAULT_SETTINGS, parsed.settings || {});
  db.players = isPlain(parsed.players) ? parsed.players : {};
  db.stats = { gamesPlayed: 0, roomsCreated: 0, ...(parsed.stats || {}) };
  db.reports = Array.isArray(parsed.reports) ? parsed.reports : [];
  db.winners = Array.isArray(parsed.winners) ? parsed.winners : [];
  db.visitorTokens = isPlain(parsed.visitorTokens) ? parsed.visitorTokens : {};
  db.nextPlayerNo = Number.isInteger(parsed.nextPlayerNo) && parsed.nextPlayerNo > 0 ? parsed.nextPlayerNo : 1;
  migratePlayerNos();
  return true;
}
function loadDbFile() {
  try { return applyDb(JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'))); }
  catch (e) { return false; /* fresh db */ }
}
function saveDbFile() {
  try {
    fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
    fs.writeFileSync(DATA_FILE, JSON.stringify(db));
  } catch (e) { console.error('save failed', e.message); }
}

/* ---- Supabase persistence (REST, zero dependencies) ---- */
let supaReady = false;   // true only after a confirmed load (row or empty table)
let supaDirty = false;
let supaSaving = false;
let supaTimer = null;
function supaHeaders(extra) {
  const h = { apikey: SUPABASE_KEY, 'Content-Type': 'application/json', ...(extra || {}) };
  // New secret keys (sb_secret_...) go on apikey only — as a Bearer token they
  // are rejected (not a JWT). Legacy service_role JWTs need both headers.
  if (!SUPABASE_KEY.startsWith('sb_')) h.Authorization = 'Bearer ' + SUPABASE_KEY;
  return h;
}
async function supaFetch(pathname, options) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 8000);
  try {
    return await fetch(SUPABASE_URL + pathname, { ...options, signal: ctl.signal });
  } finally { clearTimeout(t); }
}
async function loadDbSupabase() {
  // Returns 'row' (loaded), 'empty' (table exists, no row yet) or throws.
  const r = await supaFetch('/rest/v1/ludo_state?id=eq.1&select=data', { headers: supaHeaders() });
  if (!r.ok) throw new Error('supabase load HTTP ' + r.status);
  const rows = await r.json();
  if (Array.isArray(rows) && rows.length && applyDb(rows[0].data)) return 'row';
  return 'empty';
}
async function saveDbSupabaseNow() {
  if (!SUPABASE_ON || !supaReady || supaSaving) { if (supaSaving) supaDirty = true; return; }
  supaSaving = true; supaDirty = false;
  try {
    const r = await supaFetch('/rest/v1/ludo_state?on_conflict=id', {
      method: 'POST',
      headers: supaHeaders({ Prefer: 'resolution=merge-duplicates,return=minimal' }),
      body: JSON.stringify({ id: 1, data: db, updated_at: new Date().toISOString() }),
    });
    if (!r.ok) throw new Error('supabase save HTTP ' + r.status);
  } catch (e) {
    supaDirty = true;
    console.error('supabase save failed (will retry):', e.message);
    clearTimeout(supaTimer);
    supaTimer = setTimeout(() => { saveDbSupabaseNow(); }, 15000);
  } finally {
    supaSaving = false;
    if (supaDirty && supaReady) {
      clearTimeout(supaTimer);
      supaTimer = setTimeout(() => { saveDbSupabaseNow(); }, 1000);
    }
  }
}
function scheduleSupaSave() {
  if (!SUPABASE_ON || !supaReady) return;
  supaDirty = true;
  clearTimeout(supaTimer);
  supaTimer = setTimeout(() => { saveDbSupabaseNow(); }, 1000); // debounce bursts
}
let saveTimer = null;
function saveDb() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveDbFile, 200); // local cache / fallback
  scheduleSupaSave();                      // durable copy in Supabase
}
async function initDb() {
  if (!SUPABASE_ON) { loadDbFile(); return 'file'; }
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const state = await loadDbSupabase();
      supaReady = true;
      if (state === 'row') {
        console.log('✅ تم تحميل البيانات من Supabase — الحسابات محفوظة دائماً');
        saveDbFile();
      } else {
        // First run with Supabase: seed it from any local data so nothing is lost.
        loadDbFile();
        console.log('✅ Supabase متصل (أول مرة) — بنحفظ البيانات الحالية فيه');
        scheduleSupaSave();
      }
      return 'supabase';
    } catch (e) {
      console.error('supabase load attempt ' + attempt + ' failed:', e.message);
      if (attempt < 3) await new Promise(r => setTimeout(r, attempt * 1500));
    }
  }
  // Never overwrite the remote copy with a fresh/partial db when the load
  // failed: run on the local file and keep Supabase writes off this boot.
  console.error('⚠️ تعذر الاتصال بـ Supabase — شغال على الملف المحلي مؤقتاً، ولن نمسح بيانات Supabase');
  loadDbFile();
  return 'file-fallback';
}
// Flush the durable copy before Render stops us (redeploy / restart).
let shuttingDown = false;
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    try { saveDbFile(); if (supaDirty || supaSaving) await saveDbSupabaseNow(); } catch (e) { /* ignore */ }
    process.exit(0);
  });
}
const S = () => db.settings;
const visitorCount = () => Object.keys(db.visitorTokens).length;

/* ---------------- catalog ---------------- */
function mkItem(id, type, name, icon, level, coins, vipOnly, extra) {
  return { id, type, name, icon, level, coins, vipOnly: !!vipOnly, ...(extra || {}) };
}
function buildCatalog() {
  const out = [];
  const dice = [
    ['dice-sadu', 'نرد السدو السعودي', '🧶', ['#b71c1c', '#f5e6c8']],
    ['dice-indian', 'نرد هندي ماندالا', '🪷', ['#e65100', '#fff3e0']],
    ['dice-pharaoh', 'نرد فرعوني', '𓂀', ['#f9a825', '#263238']],
    ['dice-greek', 'نرد يوناني', '🏛️', ['#1565c0', '#ffffff']],
    ['dice-japanese', 'نرد ياباني', '🌸', ['#f8bbd0', '#880e4f']],
    ['dice-aztec', 'نرد أزتيك مكسيكي', '☀️', ['#00897b', '#ffecb3']],
    ['dice-african', 'نرد أفريقي', '🛡️', ['#6d4c41', '#ffcc80']],
    ['dice-chinese', 'نرد صيني تنين', '🐉', ['#c62828', '#ffd54f']],
    ['dice-viking', 'نرد فايكنغ نوردي', '🧭', ['#37474f', '#b0bec5']],
    ['dice-moroccan', 'نرد مغربي أندلسي', '🕌', ['#00695c', '#a7ffeb']],
    ['dice-heart', 'نرد القلوب', '❤️', ['#e91e63', '#ffffff']],
    ['dice-candy', 'نرد الحلوى', '🍬', ['#ab47bc', '#fce4ec']],
    ['dice-football', 'نرد كرة القدم', '⚽', ['#212121', '#ffffff']],
    ['dice-wood', 'نرد خشبي', '🪵', ['#8d6e63', '#efebe9']],
    ['dice-rose', 'نرد الورد', '🌹', ['#ad1457', '#f8bbd0']],
    ['dice-ice', 'نرد الثلج', '❄️', ['#4fc3f7', '#e1f5fe']],
    ['dice-fire', 'نرد النار', '🔥', ['#bf360c', '#ffcc80']],
    ['dice-rainbow', 'نرد قوس قزح', '🌈', ['#7b1fa2', '#ffecb3']],
    ['dice-marble', 'نرد الرخام', '🤍', ['#eceff1', '#607d8b']],
    ['dice-galaxy', 'نرد المجرة', '🌌', ['#311b92', '#b39ddb']],
    ['dice-diamond', 'نرد الألماس', '💎', ['#80deea', '#ffffff']],
    ['dice-neon', 'نرد النيون', '💡', ['#00e5ff', '#1a237e']],
    ['dice-robot', 'نرد الروبوت', '🤖', ['#90a4ae', '#eceff1']],
    ['dice-pirate', 'نرد القراصنة', '🏴‍☠️', ['#263238', '#ffd54f']],
    ['dice-lion', 'نرد الأسد', '🦁', ['#f9a825', '#4e342e']],
    ['dice-dragon', 'نرد التنين', '🐲', ['#2e7d32', '#ffd54f']],
  ];
  dice.forEach(([id, name, icon, colors], i) => {
    out.push(mkItem(id, 'dice', name, icon, i === 0 ? 1 : 2 + i, i === 0 ? 0 : 150 + i * 120, false, { colors }));
  });
  [['dice-gold-royal', 'نرد الذهب الملكي', '👑'], ['dice-falcon-gold', 'نرد الصقر الذهبي', '🦅'],
   ['dice-sadu-royal', 'نرد السدو الملكي', '🏵️'], ['dice-pharaoh-black', 'نرد الفرعون الأسود', '🖤']]
    .forEach(([id, name, icon]) => out.push(mkItem(id, 'dice', name, icon, 1, 0, true, { colors: ['#ffd700', '#3e2723'] })));

  const extraDice = [
    ['dice-strawberry','نرد الفراولة','🍓',50,1,0],
    ['dice-lemon','نرد الليمون','🍋',50,1,0],
    ['dice-orange','نرد البرتقال','🍊',60,1,0],
    ['dice-watermelon','نرد البطيخ','🍉',80,1,0],
    ['dice-grapes','نرد العنب','🍇',80,1,0],
    ['dice-pineapple','نرد الأناناس','🍍',100,1,0],
    ['dice-donut','نرد الدونات','🍩',70,1,0],
    ['dice-cupcake','نرد الكب كيك','🧁',90,1,0],
    ['dice-chocolate','نرد الشوكولاتة','🍫',100,1,0],
    ['dice-coffee','نرد القهوة','☕',80,1,0],
    ['dice-cat','نرد القط','🐱',100,1,0],
    ['dice-panda','نرد الباندا','🐼',120,1,0],
    ['dice-owl','نرد البومة','🦉',120,1,0],
    ['dice-butterfly','نرد الفراشة','🦋',100,1,0],
    ['dice-bee','نرد النحلة','🐝',90,1,0],
    ['dice-turtle','نرد السلحفاة','🐢',110,1,0],
    ['dice-basketball','نرد كرة السلة','🏀',90,1,0],
    ['dice-tennis','نرد التنس','🎾',80,1,0],
    ['dice-rocket','نرد الصاروخ','🚀',150,2,0],
    ['dice-planet','نرد الكوكب','🪐',180,2,0],
    ['dice-moon','نرد القمر','🌙',150,2,0],
    ['dice-emerald','نرد الزمرد','💚',200,3,0],
    ['dice-ruby','نرد الياقوت','♦️',220,3,0],
    ['dice-sapphire','نرد الياقوت الأزرق','🔷',220,3,0],
    ['dice-vip-onyx','نرد الأونيكس الملكي','🖤',0,1,1],
    ['dice-vip-aurora','نرد الشفق الملكي','🌌',0,1,1]
  ];

  const sheetDice = [
    ['dice-sheet01','نرد ملكي ذهبي','🎲',0],
    ['dice-sheet02','نرد فضي ألماسي','🎲',90],
    ['dice-sheet03','نرد تنين ناري','🎲',0],
    ['dice-sheet04','نرد جليدي','🎲',150],
    ['dice-sheet05','نرد برق بنفسجي','🎲',180],
    ['dice-sheet06','نرد حجر الأوراق','🎲',210],
    ['dice-sheet07','نرد مجرة','🎲',240],
    ['dice-sheet08','نرد ملكي كحلي','🎲',270],
    ['dice-sheet09','نرد زخرفة زرقاء','🎲',60],
    ['dice-sheet10','نرد نينجا برتقالي','🎲',90],
    ['dice-sheet11','نرد قبعة قش','🎲',120],
    ['dice-sheet12','نرد أكاتسوكي','🎲',150],
    ['dice-sheet13','نرد قط أنمي','🎲',180],
    ['dice-sheet14','نرد بيكاتشو','🎲',210],
    ['dice-sheet15','نرد بوكيمون','🎲',240],
    ['dice-sheet16','نرد دراغون','🎲',270],
    ['dice-sheet17','نرد غوكو','🎲',60],
    ['dice-sheet18','نرد قمر وردي','🎲',90],
    ['dice-sheet19','نرد باندا','🎲',120],
    ['dice-sheet20','نرد قطة','🎲',150],
    ['dice-sheet21','نرد شيبا','🎲',180],
    ['dice-sheet22','نرد أرنب','🎲',210],
    ['dice-sheet23','نرد بطريق','🎲',240],
    ['dice-sheet24','نرد ضفدع','🎲',270],
    ['dice-sheet25','نرد يونيكورن','🎲',60],
    ['dice-sheet26','نرد دب','🎲',90],
    ['dice-sheet27','نرد صوص','🎲',120],
    ['dice-sheet28','نرد بطيخ','🎲',150],
    ['dice-sheet29','نرد فراولة','🎲',180],
    ['dice-sheet30','نرد موز','🎲',210],
    ['dice-sheet31','نرد برتقال','🎲',240],
    ['dice-sheet32','نرد عنب','🎲',270],
    ['dice-sheet33','نرد جوز هند','🎲',60],
    ['dice-sheet34','نرد حلوى','🎲',90],
    ['dice-sheet35','نرد شوكولاتة','🎲',120],
    ['dice-sheet36','نرد كيكة','🎲',150],
    ['dice-sheet37','نرد نمر','🎲',180],
    ['dice-sheet38','نرد ذئب جليدي','🎲',210],
    ['dice-sheet39','نرد أسد','🎲',240],
    ['dice-sheet40','نرد تمساح','🎲',270],
    ['dice-sheet41','نرد ديناصور','🎲',60],
    ['dice-sheet42','نرد وحش جليدي','🎲',90],
    ['dice-sheet43','نرد أخطبوط','🎲',120],
    ['dice-sheet44','نرد جمجمة','🎲',150],
    ['dice-sheet45','نرد يقطين','🎲',180],
    ['dice-sheet46','نرد ساكورا','🎲',210],
    ['dice-sheet47','نرد وردة','🎲',240],
    ['dice-sheet48','نرد لوتس','🎲',270],
    ['dice-sheet49','نرد فراشة','🎲',60],
    ['dice-sheet50','نرد قوس قزح','🎲',90],
    ['dice-sheet51','نرد قمر ونجوم','🎲',120],
    ['dice-sheet52','نرد شمس','🎲',150],
    ['dice-sheet53','نرد فانوس رمضان','🎲',180],
    ['dice-sheet54','نرد مسجد','🎲',210],
    ['dice-sheet55','نرد فرعوني','🎲',0],
    ['dice-sheet56','نرد سيوف','🎲',270],
    ['dice-sheet57','نرد تنين ذهبي','🎲',60],
    ['dice-sheet58','نرد موجة','🎲',90],
    ['dice-sheet59','نرد أزتيك','🎲',120],
    ['dice-sheet60','نرد ريش','🎲',150],
    ['dice-sheet61','نرد عقدة خضراء','🎲',180],
    ['dice-sheet62','نرد قرصان','🎲',210],
    ['dice-sheet63','نرد درع فارس','🎲',240]
  ];
  sheetDice.forEach(([id, name, icon, coins]) => out.push(mkItem(id, 'dice', name, icon, 1, coins, coins === 0, { image: '/assets/' + id + '.webp' })));
  const zdDice = [
    ['dice-zd01','نرد الذهب الملكي','🎲',0],
    ['dice-zd02','نرد الألماس الأسود','🎲',0],
    ['dice-zd03','نرد زمرد السلطان','🎲',200],
    ['dice-zd04','نرد تنين النار','🎲',240],
    ['dice-zd05','نرد ملك الغابة','🎲',280],
    ['dice-zd06','نرد النمر','🎲',80],
    ['dice-zd07','نرد القرش','🎲',120],
    ['dice-zd08','نرد ساكورا','🎲',160],
    ['dice-zd09','نرد هالة البرق','🎲',200],
    ['dice-zd10','نرد النينجا','🎲',240],
    ['dice-zd11','نرد سحر النجوم','🎲',280],
    ['dice-zd12','نرد القط','🎲',80],
    ['dice-zd13','نرد الضفدع','🎲',120],
    ['dice-zd14','نرد وحش العيون','🎲',160],
    ['dice-zd15','نرد الدونات','🎲',200],
    ['dice-zd16','نرد البطيخ','🎲',240],
    ['dice-zd17','نرد البرتقال','🎲',280],
    ['dice-zd18','نرد الفراولة','🎲',80],
    ['dice-zd19','نرد الأناناس','🎲',120],
    ['dice-zd20','نرد الفضاء','🎲',160],
    ['dice-zd21','نرد الحلوى','🎲',200],
    ['dice-zd22','نرد كنز القرصان','🎲',240],
    ['dice-zd23','نرد السدو الفاخر','🎲',0],
    ['dice-zd24','نرد بلورة الجليد','🎲',80]
  ];
  zdDice.forEach(([id, name, icon, coins]) => out.push(mkItem(id, 'dice', name, icon, 1, coins, coins === 0, { image: '/assets/' + id + '-6.webp' })));


  extraDice.forEach(([id, name, icon, coins, level, vip]) => {
    out.push(mkItem(id, 'dice', name, icon, level, coins, !!vip, { colors: ['#ffffff', '#222222'] }));
  });

  const boards = [
    ['board-classic', 'لوح كلاسيكي', '🏁', false], ['board-emerald', 'لوح زمردي', '💚', false],
    ['board-sunset', 'لوح الغروب', '🌅', false], ['board-night', 'لوح ليلي', '🌙', false],
    ['board-royal', 'لوح ملكي ذهبي', '👑', false],
    ['board-wood', 'لوح خشبي', '🪵', true], ['board-cyberpunk', 'لوح سايبربانك', '🤖', true],
    ['board-space', 'لوح الفضاء', '🚀', true], ['board-pharaoh', 'لوح فرعوني', '𓂀', true],
    ['board-watercolor', 'لوح ألوان مائية', '🎨', true], ['board-nordic', 'لوح نوردي', '❄️', true],
    ['board-steampunk', 'لوح ستيمبانك', '⚙️', true], ['board-castle', 'لوح القلعة', '🏰', true],
    ['board-retro80', 'لوح ريترو 80', '📼', true], ['board-crystal', 'لوح الكريستال', '🔮', true],
    ['board-candy', 'لوح الحلوى', '🍭', true], ['board-mosaic', 'لوح الفسيفساء', '🧩', true],
    ['board-tropical', 'لوح استوائي', '🌴', true], ['board-ocean', 'لوح المحيط', '🌊', true],
    ['board-pixel', 'لوح بكسل', '👾', true], ['board-comics', 'لوح كوميكس', '💥', true],
    ['board-sakura', 'لوح الساكورا', '🌸', true], ['board-marble-gold', 'لوح رخام ذهبي', '✨', true],
    ['board-pirate', 'لوح القراصنة', '🏴‍☠️', true], ['board-zen', 'لوح الزن', '🧘', true],
    ['board-circus', 'لوح السيرك', '🎪', true], ['board-mandala', 'لوح الماندالا', '🪷', true],
    ['board-ice', 'لوح الجليد', '🧊', true], ['board-origami', 'لوح الأوريغامي', '🦢', true],
  ];
  boards.forEach(([id, name, icon, vip], i) => {
    out.push(mkItem(id, 'board', name, icon, vip ? 1 : (i === 0 ? 1 : 2 + i * 2), vip ? 0 : (i === 0 ? 0 : 300 + i * 250), vip));
  });

  const frames = [
    ['frame-none', 'بدون إطار', '⭕', false], ['frame-gold', 'إطار ذهبي', '🟡', false],
    ['frame-fire', 'إطار ناري', '🔥', false], ['frame-diamond', 'إطار ألماسي', '💎', false],
    ['frame-forest-beast', 'وحش الغابة', '🐺', false], ['frame-lion-king', 'ملك الأسود', '🦁', false],
    ['frame-moon-wolf', 'ذئب القمر', '🌕', false], ['frame-golden-tiger', 'النمر الذهبي', '🐯', false],
    ['frame-shark', 'القرش', '🦈', false], ['frame-emerald-snake', 'الثعبان الزمردي', '🐍', false],
    ['frame-ice-beast', 'وحش الجليد', '❄️', false], ['frame-phoenix', 'العنقاء', '🦅', false],
    ['frame-fire-dragon', 'تنين النار', '🐉', false], ['frame-dark-beast', 'الوحش المظلم', '🦇', false],
    ['frame-royal-throne', 'العرش الملكي', '👑', false], ['frame-champion', 'البطل', '🏆', false],
    ['frame-falcon-king', 'ملك الصقور', '🦅', true], ['frame-legendary-king', 'الملك الأسطوري', '⚜️', true],
    ['frame-dice-king', 'ملك النرد', '🎲', true],
  ];
  frames.forEach(([id, name, icon, vip], i) => {
    out.push(mkItem(id, 'frame', name, icon, vip ? 1 : (i === 0 ? 1 : 2 + i), vip ? 0 : (i === 0 ? 0 : 200 + i * 180), vip));
  });

  const imagePieces = [
    ['piece-glossy', 'قطع لامعة', '✨', 'glossy'], ['piece-monster', 'قطع الوحوش', '👹', 'monster'],
    ['piece-animal', 'قطع الحيوانات', '🦁', 'animal'], ['piece-ball3d', 'قطع الكرات', '⚽', 'ball3d'],
    ['piece-nightmare', 'قطع الكوابيس', '🌑', 'nightmare'], ['piece-skull', 'قطع الجماجم', '💀', 'skull'],
    ['piece-demon', 'قطع الشياطين', '😈', 'demon'], ['piece-princess', 'قطع الأميرات', '👸', 'princess'],
  ];
  imagePieces.forEach(([id, name, icon, set], i) => {
    const colors = set === 'princess' ? ['pink', 'purple', 'peach', 'blue'] : ['red', 'green', 'yellow', 'blue'];
    const images = {};
    colors.forEach(c => { images[c] = '/assets/' + set + '-' + c + '.png'; });
    if (set === 'princess') { images.red = images.pink; images.green = images.purple; images.yellow = images.peach; }
    out.push(mkItem(id, 'piece', name, icon, i === 0 ? 1 : 2 + i * 2, i === 0 ? 0 : 250 + i * 220, false,
      { imageSet: set, image: images[colors[0]], images, colors }));
  });
  const emojiPieces = [
    ['piece-hearts', 'قطع القلوب', '❤️', false], ['piece-football', 'قطع كرة القدم', '⚽', false],
    ['piece-roses', 'قطع الورد', '🌹', false], ['piece-butterflies', 'قطع الفراشات', '🦋', false],
    ['piece-bees', 'قطع النحل', '🐝', false], ['piece-donuts', 'قطع الدونات', '🍩', false],
    ['piece-coffee', 'قطع القهوة', '☕', false], ['piece-owls', 'قطع البوم', '🦉', false],
    ['piece-foxes', 'قطع الثعالب', '🦊', false], ['piece-cars', 'قطع السيارات', '🏎️', false],
    ['piece-planes', 'قطع الطائرات', '✈️', false], ['piece-ships', 'قطع السفن', '🚢', false],
    ['piece-rockets', 'قطع الصواريخ', '🚀', false], ['piece-robots', 'قطع الروبوتات', '🤖', false],
    ['piece-ninja', 'قطع النينجا', '🥷', false], ['piece-pirates', 'قطع القراصنة', '🏴‍☠️', false],
    ['piece-knights', 'قطع الفرسان', '⚔️', false], ['piece-wizards', 'قطع السحرة', '🧙', false],
    ['piece-lions', 'قطع الأسود', '🦁', false], ['piece-gems', 'قطع الجواهر', '💎', false],
    ['piece-pyramids', 'قطع الأهرامات', '🔺', false], ['piece-camels', 'قطع الجمال', '🐪', false],
    ['piece-golden-keys', 'قطع المفاتيح الذهبية', '🗝️', false],
    ['piece-crowns', 'قطع التيجان', '👑', true], ['piece-dragons', 'قطع التنانين', '🐉', true],
    ['piece-lamps', 'قطع المصابيح', '🪔', true], ['piece-falcons', 'قطع الصقور', '🦅', true],
    ['piece-sadu', 'قطع السدو', '🧶', true],
  ];
  emojiPieces.forEach(([id, name, icon, vip], i) => {
    out.push(mkItem(id, 'piece', name, icon, vip ? 1 : 3 + i, vip ? 0 : 300 + i * 150, vip, { emoji: icon }));
  });
  const extraPieces = [
    ['piece-strawberries','قطع الفراولة','🍓',50],
    ['piece-lemons','قطع الليمون','🍋',50],
    ['piece-oranges','قطع البرتقال','🍊',60],
    ['piece-watermelons','قطع البطيخ','🍉',80],
    ['piece-grapes','قطع العنب','🍇',80],
    ['piece-pineapples','قطع الأناناس','🍍',100],
    ['piece-cupcakes','قطع الكب كيك','🧁',90],
    ['piece-cats','قطع القطط','🐱',100],
    ['piece-pandas','قطع الباندا','🐼',120],
    ['piece-turtles','قطع السلاحف','🐢',110],
    ['piece-basketballs','قطع كرة السلة','🏀',90],
    ['piece-tennis','قطع التنس','🎾',80],
    ['piece-stars','قطع النجوم','⭐',60],
    ['piece-moons','قطع الأقمار','🌙',120],
    ['piece-suns','قطع الشموس','☀️',100],
    ['piece-rainbows','قطع قوس قزح','🌈',150],
    ['piece-music','قطع الموسيقى','🎵',90],
    ['piece-guitars','قطع القيثارة','🎸',140],
    ['piece-cameras','قطع الكاميرات','📷',130],
    ['piece-balloons','قطع البالونات','🎈',70],
    ['piece-gifts','قطع الهدايا','🎁',110],
    ['piece-icecream','قطع الآيس كريم','🍦',80],
    ['piece-pizzas','قطع البيتزا','🍕',90],
    ['piece-burgers','قطع البرجر','🍔',90],
    ['piece-vip-crystals','قطع الكريستال الملكية','🔮',0],
    ['piece-vip-phoenix','قطع العنقاء الملكية','🦚',0]
  ];
  extraPieces.forEach(([id, name, icon, coins]) => out.push(mkItem(id, 'piece', name, icon, coins ? 1 : 1, coins, coins === 0, { emoji: icon })));

  const extraBoards = [
    ['board-desert','لوح الصحراء','🏜️',150],
    ['board-oasis','لوح الواحة','🌴',200],
    ['board-sunset-beach','لوح غروب الشاطئ','🌅',200],
    ['board-lavender','لوح اللافندر','💜',180],
    ['board-mint','لوح النعناع','🌿',150],
    ['board-coral','لوح المرجان','🪸',220],
    ['board-royal-blue','لوح الأزرق الملكي','👑',250],
    ['board-emerald-night','لوح زمرد الليل','🌃',280],
    ['board-golden-sand','لوح الرمال الذهبية','✨',300],
    ['board-ice-palace','لوح قصر الجليد','🏰',300],
    ['board-volcano','لوح البركان','🌋',320],
    ['board-forest','لوح الغابة','🌲',200],
    ['board-candy-land','لوح أرض الحلوى','🍭',250],
    ['board-galaxy-2','لوح المجرة البنفسجية','🌌',350],
    ['board-sadu-night','لوح السدو الليلي','🧶',350],
    ['board-vip-diamond','لوح الألماس الملكي','💎',0],
    ['board-vip-onyx','لوح الأونيكس الملكي','🖤',0]
  ];
  extraBoards.forEach(([id, name, icon, coins]) => out.push(mkItem(id, 'board', name, icon, coins ? 1 : 1, coins, coins === 0, { emoji: icon })));
  const zeBoards = [
    ['board-ze01','لوح القصر الذهبي','🖼️',0],
    ['board-ze02','لوح الألماس الأسود','🖼️',0],
    ['board-ze03','لوح عرين التنين','🖼️',380],
    ['board-ze04','لوح ملوك الغابة','🖼️',440],
    ['board-ze05','لوح أعماق القرش','🖼️',500],
    ['board-ze06','لوح حديقة الساكورا','🖼️',200],
    ['board-ze07','لوح ساحة البرق','🖼️',260],
    ['board-ze08','لوح قرية النينجا','🖼️',320],
    ['board-ze09','لوح حفلة الوحوش','🖼️',380],
    ['board-ze10','لوح مملكة القطط','🖼️',440],
    ['board-ze11','لوح سلة الفواكه','🖼️',500],
    ['board-ze12','لوح أرض الحلوى','🖼️',200],
    ['board-ze13','لوح مغامرة الفضاء','🖼️',260],
    ['board-ze14','لوح التراث السعودي','🖼️',320],
    ['board-ze15','لوح مملكة الجليد','🖼️',380]
  ];
  zeBoards.forEach(([id, name, icon, coins]) => out.push(mkItem(id, 'board', name, icon, 1, coins, coins === 0, { image: '/assets/' + id + '.webp' })));


  const extraFrames = [
    ['frame-silver','إطار فضي','⚪',80],
    ['frame-bronze','إطار برونزي','🟤',90],
    ['frame-rose','إطار وردي','🌹',120],
    ['frame-ocean','إطار المحيط','🌊',130],
    ['frame-forest2','إطار الغابة','🌲',130],
    ['frame-sunset2','إطار الغروب','🌅',150],
    ['frame-lavender','إطار اللافندر','💜',140],
    ['frame-cat','إطار القط','🐱',160],
    ['frame-panda','إطار الباندا','🐼',170],
    ['frame-star2','إطار النجوم','⭐',150],
    ['frame-moon2','إطار القمر','🌙',180],
    ['frame-rocket2','إطار الصاروخ','🚀',200],
    ['frame-emerald2','إطار الزمرد','💚',220],
    ['frame-ruby2','إطار الياقوت','♦️',220],
    ['frame-sapphire2','إطار الياقوت الأزرق','🔷',220],
    ['frame-rainbow2','إطار قوس قزح','🌈',250],
    ['frame-vip-aurora','إطار الشفق الملكي','🌌',0],
    ['frame-vip-onyx','إطار الأونيكس الملكي','🖤',0]
  ];
  extraFrames.forEach(([id, name, icon, coins]) => out.push(mkItem(id, 'frame', name, icon, coins ? 1 : 1, coins, coins === 0, { emoji: icon })));
  const charFrames = [
    ['frame-cartoon-cat','إطار القط الكرتوني','🐱',150],
    ['frame-cartoon-panda','إطار الباندا الكرتوني','🐼',160],
    ['frame-cartoon-owl','إطار البومة الكرتونية','🦉',150],
    ['frame-cartoon-rabbit','إطار الأرنب الكرتوني','🐰',140],
    ['frame-cartoon-fox','إطار الثعلب الكرتوني','🦊',160],
    ['frame-cartoon-robot','إطار الروبوت اللطيف','🤖',170],
    ['frame-cartoon-frog','إطار الضفدع الكرتوني','🐸',140],
    ['frame-cartoon-chick','إطار الصوص الكرتوني','🐣',130],
    ['frame-beast-wolf','إطار الذئب الوحشي','🐺',220],
    ['frame-beast-dragon','إطار التنين الوحشي','🐉',260],
    ['frame-beast-demon','إطار الشيطان الوحشي','😈',240],
    ['frame-beast-skull','إطار الجمجمة الوحشية','💀',230],
    ['frame-beast-fire','إطار الوحش الناري','🔥',250],
    ['frame-beast-ice','إطار الوحش الجليدي','❄️',250],
    ['frame-beast-lion','إطار الأسد الوحشي','🦁',240],
    ['frame-vip-beast-king','إطار ملك الوحوش','👹',0]
  ];
  charFrames.forEach(([id, name, icon, coins]) => out.push(mkItem(id, 'frame', name, icon, 1, coins, coins === 0, { emoji: icon })));
  const zeFrames = [
    ['frame-ze01','إطار ملكي','🖼️',0],
    ['frame-ze02','إطار تنين ناري','🖼️',0],
    ['frame-ze03','إطار ملكي أجنحة','🖼️',0],
    ['frame-ze04','إطار ملكي بنفسجي','🖼️',300],
    ['frame-ze05','إطار جليدي','🖼️',350],
    ['frame-ze06','إطار لهيب التنين','🖼️',400],
    ['frame-ze07','إطار جمجمة','🖼️',100],
    ['frame-ze08','إطار شبح','🖼️',150],
    ['frame-ze09','إطار تنين ذهبي','🖼️',0],
    ['frame-ze10','إطار نمر','🖼️',250],
    ['frame-ze11','إطار ذئب','🖼️',300],
    ['frame-ze12','إطار أسد','🖼️',350],
    ['frame-ze13','إطار باندا','🖼️',400],
    ['frame-ze14','إطار قط كول','🖼️',100],
    ['frame-ze15','إطار سماعة ألعاب','🖼️',150],
    ['frame-ze16','إطار يد تحكم','🖼️',200],
    ['frame-ze17','إطار محارب','🖼️',250],
    ['frame-ze18','إطار أنمي نينجا','🖼️',300],
    ['frame-ze19','إطار قرصان أنمي','🖼️',350],
    ['frame-ze20','إطار بطل أنمي','🖼️',400],
    ['frame-ze21','إطار نينجا أنمي','🖼️',100],
    ['frame-ze22','إطار فتاة أنمي','🖼️',150],
    ['frame-ze23','إطار ولد كرتوني','🖼️',200],
    ['frame-ze24','إطار فتاة لطيفة','🖼️',250],
    ['frame-ze25','إطار قطة','🖼️',300],
    ['frame-ze26','إطار كتكوت','🖼️',350],
    ['frame-ze27','إطار موزة','🖼️',400],
    ['frame-ze28','إطار بطيخ','🖼️',100],
    ['frame-ze29','إطار أناناس','🖼️',150],
    ['frame-ze30','إطار فراولة','🖼️',200],
    ['frame-ze31','إطار برتقال','🖼️',250],
    ['frame-ze32','إطار ليمون','🖼️',300],
    ['frame-ze33','إطار عنب','🖼️',350],
    ['frame-ze34','إطار كرز','🖼️',400],
    ['frame-ze35','إطار بطيخ مرح','🖼️',100],
    ['frame-ze36','إطار جوز الهند','🖼️',150],
    ['frame-ze37','إطار فراشات','🖼️',200],
    ['frame-ze38','إطار زهور','🖼️',250],
    ['frame-ze39','إطار ثلج ملكي','🖼️',300],
    ['frame-ze40','إطار نجوم','🖼️',350],
    ['frame-ze41','إطار قلوب','🖼️',400],
    ['frame-ze42','إطار ورود سوداء','🖼️',100],
    ['frame-ze43','إطار نار بنفسجية','🖼️',150],
    ['frame-ze44','إطار قلعة مرعبة','🖼️',200],
    ['frame-ze45','إطار هالوين','🖼️',250],
    ['frame-ze46','إطار قرش','🖼️',300],
    ['frame-ze47','إطار بطة','🖼️',350],
    ['frame-ze48','إطار بقرة','🖼️',400],
    ['frame-ze49','إطار أرنب','🖼️',100],
    ['frame-ze50','إطار شخصية مرحة','🖼️',150],
    ['frame-ze51','إطار وحش عين','🖼️',200],
    ['frame-ze52','إطار طائر غاضب','🖼️',250],
    ['frame-ze53','إطار ديناصور','🖼️',300],
    ['frame-ze54','إطار فضائي','🖼️',350]
  ];
  zeFrames.forEach(([id, name, icon, coins]) => out.push(mkItem(id, 'frame', name, icon, 1, coins, coins === 0, { image: '/assets/' + id + '.webp' })));
  const zxFrames = [
    ['frame-zx08','إطار ساكورا','🖼️',200],
    ['frame-zx09','إطار هالة البرق','🖼️',250],
    ['frame-zx10','إطار النينجا','🖼️',300],
    ['frame-zx11','إطار ساحرة النجوم','🖼️',350],
    ['frame-zx04','إطار تنين النار','🖼️',300],
    ['frame-zx05','إطار ملك الأسود','🖼️',350],
    ['frame-zx06','إطار فك القرش','🖼️',100],
    ['frame-zx07','إطار ذئب الجليد','🖼️',150],
    ['frame-zx21','إطار الفضاء','🖼️',250],
    ['frame-zx22','إطار قوس قزح','🖼️',300],
    ['frame-zx23','إطار الحلوى','🖼️',350],
    ['frame-zx24','إطار القرصان','🖼️',100],
    ['frame-zx16','إطار البطيخ','🖼️',300],
    ['frame-zx17','إطار الحمضيات','🖼️',350],
    ['frame-zx18','إطار الفراولة','🖼️',100],
    ['frame-zx19','إطار الأناناس','🖼️',150],
    ['frame-zx20','إطار الكرز','🖼️',200],
    ['frame-zx12','إطار القط المشاغب','🖼️',100],
    ['frame-zx13','إطار الضفدع','🖼️',150],
    ['frame-zx14','إطار وحش العيون','🖼️',200],
    ['frame-zx15','إطار الدونات','🖼️',250],
    ['frame-zx01','إطار التاج الذهبي','🖼️',0],
    ['frame-zx02','إطار الألماس','🖼️',0],
    ['frame-zx03','إطار زمرد ملكي','🖼️',0]
  ];
  zxFrames.forEach(([id, name, icon, coins]) => out.push(mkItem(id, 'frame', name, icon, 1, coins, coins === 0, { image: '/assets/' + id + '.svg' })));




  /* تصاميم ZE الأصلية — مرسومة SVG داخل العميل، بدون ملفات صور */
  const zeOriginals = [
    ['ze-d-sadu-night', 'dice', 'نرد سدو ليلي', '🧶', 150, 0],
    ['ze-d-palm', 'dice', 'نرد نخلة', '🌴', 100, 0],
    ['ze-d-falcon', 'dice', 'نرد صقر', '🦅', 400, 0],
    ['ze-d-pearl', 'dice', 'نرد لؤلؤة', '🦪', 200, 0],
    ['ze-d-coffee', 'dice', 'نرد قهوة عربية', '☕', 100, 0],
    ['ze-d-moon', 'dice', 'نرد هلال', '🌙', 150, 0],
    ['ze-d-star', 'dice', 'نرد نجمة سهيل', '⭐', 200, 0],
    ['ze-d-camel', 'dice', 'نرد جمل', '🐪', 100, 0],
    ['ze-d-oasis', 'dice', 'نرد واحة', '🏝️', 150, 0],
    ['ze-d-ruby', 'dice', 'نرد ياقوت', '♦️', 500, 0],
    ['ze-d-goldze', 'dice', 'نرد ZE الذهبي', '👑', 0, 1],
    ['ze-d-galaxyze', 'dice', 'نرد مجرة ZE', '🌌', 0, 1],
    ['ze-p-falcon', 'piece', 'صقر', '🦅', 150, 0],
    ['ze-p-camel', 'piece', 'جمل', '🐪', 100, 0],
    ['ze-p-palm', 'piece', 'نخلة', '🌴', 100, 0],
    ['ze-p-dallah', 'piece', 'دلة', '🫖', 150, 0],
    ['ze-p-moon', 'piece', 'هلال', '🌙', 100, 0],
    ['ze-p-star', 'piece', 'نجمة', '⭐', 100, 0],
    ['ze-p-lion', 'piece', 'أسد', '🦁', 300, 0],
    ['ze-p-owl', 'piece', 'بومة', '🦉', 150, 0],
    ['ze-p-fox', 'piece', 'ثعلب', '🦊', 150, 0],
    ['ze-p-turtle', 'piece', 'سلحفاة', '🐢', 100, 0],
    ['ze-p-dragon', 'piece', 'تنين', '🐉', 0, 1],
    ['ze-p-king', 'piece', 'ملك', '🤴', 0, 1],
    ['ze-b-sadu', 'board', 'لوح سدو', '🧶', 300, 0],
    ['ze-b-desert', 'board', 'لوح صحراء', '🏜️', 200, 0],
    ['ze-b-oasis', 'board', 'لوح واحة', '🏝️', 250, 0],
    ['ze-b-night', 'board', 'لوح ليل الرياض', '🌃', 300, 0],
    ['ze-b-sea', 'board', 'لوح بحر', '🌊', 200, 0],
    ['ze-b-palms', 'board', 'لوح نخيل', '🌴', 200, 0],
    ['ze-b-heritage', 'board', 'لوح تراثي', '🏺', 350, 0],
    ['ze-b-candy', 'board', 'لوح حلوى', '🍭', 200, 0],
    ['ze-b-space', 'board', 'لوح فضاء', '🚀', 400, 0],
    ['ze-b-royal', 'board', 'لوح ملكي', '👑', 0, 1],
    ['ze-f-falcon', 'frame', 'إطار صقر فخم', '🦅', 400, 0],
    ['ze-f-lion', 'frame', 'إطار أسد ملكي', '🦁', 400, 0],
    ['ze-f-dragon', 'frame', 'إطار تنين', '🐉', 500, 0],
    ['ze-f-owl', 'frame', 'إطار بومة كرتونية', '🦉', 200, 0],
    ['ze-f-fox', 'frame', 'إطار ثعلب كرتوني', '🦊', 200, 0],
    ['ze-f-panda', 'frame', 'إطار باندا', '🐼', 200, 0],
    ['ze-f-crown', 'frame', 'إطار تاج ذهبي', '👑', 500, 0],
    ['ze-f-gems', 'frame', 'إطار جواهر', '💎', 450, 0],
    ['ze-f-wings', 'frame', 'إطار أجنحة', '🪽', 400, 0],
    ['ze-f-sadu', 'frame', 'إطار سدو', '🧶', 300, 0],
    ['ze-f-beast', 'frame', 'إطار وحش الظلام', '👹', 0, 1],
    ['ze-f-king', 'frame', 'إطار ملك ZE', '👑', 0, 1],
  ];
  zeOriginals.forEach(([id, type, name, icon, coins, vip]) =>
    out.push(mkItem(id, type, name, icon, 1, coins, !!vip, { zeOriginal: true })));
  return out;
}
const BASE_CATALOG = buildCatalog();
function catalog() {
  const over = (S().progression && S().progression.unlocks) || {};
  const custom = (Array.isArray(S().customItems) ? S().customItems : [])
    .filter(it => it && it.id && ['dice', 'board', 'frame', 'piece'].includes(it.type))
    .map(it => mkItem(String(it.id), it.type, it.name || String(it.id), it.icon || '⭐',
      it.level || 1, it.coins || 0, !!it.vipOnly,
      { image: it.image || null, colors: it.colors || null, custom: true }));
  const byId = new Map();
  BASE_CATALOG.concat(custom).forEach(it => byId.set(it.id, { ...it, ...(over[it.id] || {}) }));
  return [...byId.values()];
}
const START_ITEMS = ['dice-sadu', 'board-classic', 'frame-none', 'piece-glossy'];
const START_EQUIPPED = { dice: 'dice-sadu', board: 'board-classic', frame: 'frame-none', piece: 'piece-glossy' };

/* ---------------- players ---------------- */
const BOT_NAMES = ['فهد', 'سارة', 'خالد', 'نورة', 'عمر', 'ريم', 'يوسف', 'لينا', 'طارق', 'هند', 'زياد', 'منى', 'سلطان', 'دانة', 'فيصل', 'جود'];
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function randCode(len, taken) {
  let code;
  do { code = Array.from({ length: len }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join(''); }
  while (taken && taken.has(code));
  return code;
}
function levelOf(p) { return Math.floor(Math.sqrt((p.xp || 0) / 100)) + 1; }
function titleOf(level) {
  if (level >= 20) return 'أسطورة اللودو 👑';
  if (level >= 12) return 'بطل النرد 🏆';
  if (level >= 7) return 'نجم صاعد ⭐';
  if (level >= 4) return 'لاعب محترف 🎲';
  if (level >= 2) return 'لاعب نشيط 🔥';
  return 'مبتدئ 🌱';
}
function isVip(p) { return !!(p && p.vipUntil && p.vipUntil > Date.now()); }
function isBanned(p) { return !!(p && p.ban && (p.ban.until === null || p.ban.until > Date.now())); }
function xpGain(p, base) {
  const bonus = isVip(p) ? 1 + (S().vip.xpBonusPct || 0) / 100 : 1;
  p.xp = (p.xp || 0) + Math.round(base * bonus);
}
function validPhoto(s) {
  return typeof s === 'string' && s.length <= 190000 &&
    /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s);
}
function riyadhParts() {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit' });
  const day = fmt.format(new Date()); // YYYY-MM-DD
  const d = new Date(day + 'T12:00:00Z');
  const jan1 = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil((((d - jan1) / 86400000) + jan1.getUTCDay() + 1) / 7);
  return { day, month: day.slice(0, 7), week: d.getUTCFullYear() + '-W' + week };
}
const CARD_SHOW_KEYS = ['matches', 'wins', 'winPct', 'captures', 'coins', 'gifts', 'level', 'vip'];
function sanitizeCardShow(v, base) {
  const out = {};
  for (const k of CARD_SHOW_KEYS) out[k] = isPlain(v) && typeof v[k] === 'boolean' ? v[k] : (base ? base[k] !== false : true);
  return out;
}
/* Permanent guest number (#123): only unregistered players get/show one.
   Registered players are identified by username; a guest who later registers
   keeps the number internally but it is hidden everywhere. Numbers are
   sequential, persisted, and never reused (counter only moves forward). */
function assignPlayerNo(p) {
  if (!p || p.username) return p;
  if (Number.isInteger(p.playerNo) && p.playerNo > 0) {
    if (db.nextPlayerNo <= p.playerNo) db.nextPlayerNo = p.playerNo + 1;
    return p;
  }
  if (!Number.isInteger(db.nextPlayerNo) || db.nextPlayerNo < 1) db.nextPlayerNo = 1;
  p.playerNo = db.nextPlayerNo++;
  return p;
}
function shownPlayerNo(p) {
  return p && !p.username && Number.isInteger(p.playerNo) && p.playerNo > 0 ? p.playerNo : null;
}
function migratePlayerNos() {
  if (!Number.isInteger(db.nextPlayerNo) || db.nextPlayerNo < 1) db.nextPlayerNo = 1;
  const seen = new Set();
  const players = Object.values(db.players || {});
  // keep valid unique numbers first so the counter ends above all of them
  for (const p of players) {
    if (Number.isInteger(p.playerNo) && p.playerNo > 0 && !seen.has(p.playerNo)) {
      seen.add(p.playerNo);
      if (db.nextPlayerNo <= p.playerNo) db.nextPlayerNo = p.playerNo + 1;
    } else if (p.playerNo !== undefined && !p.username) p.playerNo = null;
  }
  // existing guests get numbers in account-age order
  players.filter(p => !p.username && !shownPlayerNo(p))
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
    .forEach(p => assignPlayerNo(p));
}
function ensurePlayerFields(p) {
  const now = Date.now();
  if (!p.code) {
    const taken = new Set(Object.values(db.players).map(x => x.code));
    p.code = randCode(6, taken);
  }
  if (p.username === undefined) p.username = null;
  assignPlayerNo(p);
  if (!p.name) p.name = 'لاعب';
  if (!AVATARS.includes(p.avatar)) p.avatar = AVATARS[0];
  if (p.photo === undefined) p.photo = null;
  if (p.adminPhoto === undefined) p.adminPhoto = null;
  if (p.canUploadPhoto === undefined) p.canUploadPhoto = false;
  if (!p.color) p.color = '#ffc107';
  if (typeof p.coins !== 'number') p.coins = S().game.startingCoins;
  p.gems = Number.isFinite(p.gems) ? Math.max(0, Math.floor(p.gems)) : 0; if(!p.username)p.gems=0; // 💎 registered only
  p.refCount=Number.isFinite(p.refCount)?Math.max(0,Math.floor(p.refCount)):0; p.refGems=Number.isFinite(p.refGems)?Math.max(0,Math.floor(p.refGems)):0; if(p.referredBy===undefined)p.referredBy=null;
  if (typeof p.wins !== 'number') p.wins = 0;
  if (typeof p.games !== 'number') p.games = 0;
  if (typeof p.xp !== 'number') p.xp = 0;
  if (!Array.isArray(p.owned)) p.owned = START_ITEMS.slice();
  START_ITEMS.forEach(id => { if (!p.owned.includes(id)) p.owned.push(id); });
  if (!isPlain(p.equipped)) p.equipped = { ...START_EQUIPPED };
  for (const k of Object.keys(START_EQUIPPED)) if (!p.equipped[k]) p.equipped[k] = START_EQUIPPED[k];
  if (p.vipUntil === undefined) p.vipUntil = 0;
  if (!p.vipColor) p.vipColor = '#ffd700';
  if (!isPlain(p.giftsReceived)) p.giftsReceived = {};
  if (typeof p.giftsSent !== 'number') p.giftsSent = 0;
  if (!Array.isArray(p.friends)) p.friends = [];
  if (!Array.isArray(p.friendRequests)) p.friendRequests = [];
  if (!Array.isArray(p.invites)) p.invites = [];
  if (!Array.isArray(p.muted)) p.muted = [];
  p.cardShow = sanitizeCardShow(p.cardShow);
  if (p.moderator === undefined) p.moderator = false;
  if (p.nameChanged === undefined) p.nameChanged = false; // one self rename for registered users
  if (p.ban === undefined) p.ban = null;
  if (!isPlain(p.stats)) p.stats = { captures: 0, homes: 0, tournamentWins: 0, challengeWins: 0 };
  for (const k of ['captures', 'homes', 'tournamentWins', 'challengeWins']) if (typeof p.stats[k] !== 'number') p.stats[k] = 0;
  if (!isPlain(p.missionProgress)) p.missionProgress = {};
  if (!Array.isArray(p.missionsClaimed)) p.missionsClaimed = [];
  if (p.wheelLast === undefined) p.wheelLast = 0;
  if (typeof p.seasonPoints !== 'number') p.seasonPoints = 0;
  if (!Array.isArray(p.seasonClaimed)) p.seasonClaimed = [];
  if (!Array.isArray(p.achievementsUnlocked)) p.achievementsUnlocked = [];
  if (typeof p.weeklyPoints !== 'number') p.weeklyPoints = 0;
  if (!p.createdAt) p.createdAt = now;
  if (!p.lastSeen) p.lastSeen = now;
  if (!p.onlineAt) p.onlineAt = 0;
  // period rollovers (Asia/Riyadh)
  const rp = riyadhParts();
  if (p.missionsDay !== rp.day) { p.missionsDay = rp.day; p.missionProgress = {}; p.missionsClaimed = []; }
  if (p.seasonMonth !== rp.month) { p.seasonMonth = rp.month; p.seasonPoints = 0; p.seasonClaimed = []; }
  if (p.weeklyWeek !== rp.week) { p.weeklyWeek = rp.week; p.weeklyPoints = 0; }
  p.invites = p.invites.filter(inv => now - (inv.at || 0) < 24 * 3600000);
  return p;
}
function getPlayer(token, profile) {
  if (!token || typeof token !== 'string' || token.length < 8 || token.length > 80) return null;
  let p = db.players[token];
  if (!p) {
    p = ensurePlayerFields({
      token, name: 'لاعب', avatar: AVATARS[0], coins: S().game.startingCoins,
      owned: START_ITEMS.slice(), equipped: { ...START_EQUIPPED }, createdAt: Date.now(),
    });
    db.players[token] = p;
  }
  ensurePlayerFields(p);
  if (profile && isPlain(profile)) {
    if (typeof profile.name === 'string' && profile.name.trim()) {
      const nm = profile.name.trim().slice(0, 24);
      if (p.username && profile.usernameSync) {
        // unified name/username: rename both when valid and free
        const clash = Object.values(db.players).some(x => x !== p && x.username &&
          x.username.toLowerCase() === nm.toLowerCase());
        if (nm === p.username) { p.name = nm; }
        else if (!p.nameChanged && validUsername(nm) && !clash) { p.username = nm; p.name = nm; p.nameChanged = true; }
        else p.name = p.username; // already used the one change: admin only
      } else if (!p.username) p.name = nm;
      else p.name = p.username; // keep display name = username
    }
    if (AVATARS.includes(profile.avatar)) p.avatar = profile.avatar;
    if (typeof profile.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(profile.color)) p.color = profile.color;
    if (typeof profile.vipColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(profile.vipColor) && isVip(p)) p.vipColor = profile.vipColor;
  }
  p.lastSeen = Date.now();
  p.onlineAt = Date.now();
  saveDb();
  return p;
}
function findByUsername(username) {
  const u = String(username || '').toLowerCase();
  return Object.values(db.players).find(p => p.username && p.username.toLowerCase() === u) || null;
}
function findByCode(code) {
  const c = String(code || '').toUpperCase().trim();
  return Object.values(db.players).find(p => p.code === c) || null;
}
function onlineCount() {
  const now = Date.now();
  return Object.values(db.players).filter(p => now - (p.onlineAt || 0) < 45000).length;
}
function checkAchievements(p) {
  if (!S().features.achievements) return [];
  ensurePlayerFields(p);
  const cond = {
    firstWin: p.wins >= 1, wins10: p.wins >= 10, wins50: p.wins >= 50,
    games25: p.games >= 25, captures50: p.stats.captures >= 50,
    level5: levelOf(p) >= 5, level10: levelOf(p) >= 10,
    giftsSent5: p.giftsSent >= 5,
    tournamentWin: p.stats.tournamentWins >= 1, challengeWin: p.stats.challengeWins >= 1,
  };
  const newly = [];
  for (const a of (S().achievements || [])) {
    if (cond[a.id] && !p.achievementsUnlocked.includes(a.id)) {
      p.achievementsUnlocked.push(a.id);
      if (S().features.coins) p.coins += a.coins || 0;
      newly.push(a.id);
    }
  }
  return newly;
}
function missionView(p) {
  return (S().missions || []).map(m => ({
    id: m.id, label: m.label, target: m.target, coins: m.coins, xp: m.xp,
    progress: Math.min(p.missionProgress[m.id] || 0, m.target),
    claimed: p.missionsClaimed.includes(m.id),
    complete: (p.missionProgress[m.id] || 0) >= m.target,
  }));
}
function friendView(p) {
  const now = Date.now();
  return {
    code: p.code, username: p.username || null, playerNo: shownPlayerNo(p), name: p.name, avatar: p.avatar,
    avatarUrl: avatarUrl(p.avatar), photo: p.adminPhoto || p.photo || null,
    frame: (p.equipped || {}).frame || 'frame-none', vip: isVip(p),
    vipColor: p.vipColor || '#ffd700', level: levelOf(p),
    online: now - (p.onlineAt || 0) < 45000,
  };
}
function publicPlayer(p, self) {
  ensurePlayerFields(p);
  const level = levelOf(p);
  const waitMs = (S().wheel.waitHours || 24) * 3600000;
  const wheelNext = p.wheelLast ? p.wheelLast + waitMs : 0;
  return {
    token: self ? p.token : undefined,
    code: p.code, username: p.username || null, playerNo: shownPlayerNo(p), name: p.name,
    avatar: p.avatar, avatarUrl: avatarUrl(p.avatar),
    photo: p.adminPhoto || p.photo || null,
    ownPhoto: p.photo || null, hasAdminPhoto: !!p.adminPhoto,
    canUploadPhoto: !!p.canUploadPhoto,
    color: p.color, coins: p.coins, gems: p.username?(p.gems||0):0, refCount:p.refCount||0, refGems:p.refGems||0, wins: p.wins, games: p.games,
    level, title: titleOf(level), xp: p.xp || 0,
    xpForLevel: 100 * (level - 1) * (level - 1), xpNextLevel: 100 * level * level,
    owned: p.owned || [], equipped: p.equipped || { ...START_EQUIPPED },
    vip: isVip(p), vipUntil: p.vipUntil || 0, vipColor: p.vipColor || '#ffd700',
    giftsReceived: p.giftsReceived || {}, giftsSent: p.giftsSent || 0,
    moderator: !!p.moderator, nameChanged: !!p.nameChanged, ban: isBanned(p) ? p.ban : null,
    cardShow: p.cardShow,
    stats: p.stats,
    friends: p.friends.map(t => db.players[t]).filter(Boolean).map(q => friendView(ensurePlayerFields(q))),
    friendRequests: p.friendRequests.map(r => {
      const q = db.players[r.from];
      return q ? { code: q.code, username: q.username || null, playerNo: shownPlayerNo(ensurePlayerFields(q)), name: q.name, avatar: q.avatar, avatarUrl: avatarUrl(q.avatar), photo: q.adminPhoto || q.photo || null, at: r.at } : null;
    }).filter(Boolean),
    invites: p.invites,
    muted: p.muted.map(t => (db.players[t] ? db.players[t].code : t)),
    missions: missionView(p),
    wheel: { nextAt: wheelNext > Date.now() ? wheelNext : null, canSpin: wheelNext <= Date.now() },
    season: {
      month: p.seasonMonth, points: p.seasonPoints,
      tiers: (S().season.tiers || []).map((t, i) => ({
        points: t.points, coins: t.coins, xp: t.xp,
        claimed: p.seasonClaimed.includes(i), reached: p.seasonPoints >= t.points,
      })),
      claimed: p.seasonClaimed,
    },
    achievements: (S().achievements || []).map(a => ({
      id: a.id, label: a.label, desc: a.desc, coins: a.coins,
      unlocked: p.achievementsUnlocked.includes(a.id),
    })),
    weeklyPoints: p.weeklyPoints,
    createdAt: p.createdAt, lastSeen: p.lastSeen,
    online: Date.now() - (p.onlineAt || 0) < 45000,
  };
}
function hashPassword(password, salt) {
  return crypto.scryptSync(String(password), salt, 32).toString('hex');
}
function validUsername(u) {
  return typeof u === 'string' && u.trim().length >= 2 && u.trim().length <= 24 &&
    /^[\p{L}\p{N}_]+$/u.test(u.trim());
}
function validPassword(pw) {
  // digits-only OR letters+digits, no symbols/spaces, min 4
  return typeof pw === 'string' && pw.length >= 4 && pw.length <= 64 &&
    (/^\d+$/.test(pw) || (/^[A-Za-z0-9]+$/.test(pw) && /[A-Za-z]/.test(pw) && /\d/.test(pw)));
}
function refreshSeats(player) {
  for (const room of rooms.values()) {
    const seat = room.seats.find(s => s.token === player.token && !s.takenOver);
    if (seat) {
      seat.name = player.name; seat.avatar = player.avatar;
      seat.photo = player.adminPhoto || player.photo || null;
      seat.color = player.color; seat.code = player.code; seat.playerNo = shownPlayerNo(player); seat.username = player.username || null;
      seat.diceSkin = player.equipped.dice; seat.frame = player.equipped.frame;
      seat.piece = player.equipped.piece; seat.board = player.equipped.board;
      seat.vip = isVip(player); seat.vipColor = player.vipColor;
      touch(room);
    }
  }
}

/* ---------------- rooms ---------------- */
const rooms = new Map();       // code -> room
const queue = [];              // {token, size, since}
const queueResults = new Map();// token -> {code, at}
const tournaments = new Map(); // code -> tournament
let botCounter = 0;
function makeRoomCode() {
  let code;
  do { code = randCode(5); } while (rooms.has(code) || tournaments.has(code));
  return code;
}
const BOT_DICE = ['dice-sadu', 'dice-indian', 'dice-pharaoh', 'dice-greek', 'dice-japanese', 'dice-fire', 'dice-galaxy', 'dice-heart', 'dice-ice', 'dice-dragon'];
const BOT_FRAMES = ['frame-none', 'frame-gold', 'frame-fire', 'frame-diamond', 'frame-lion-king', 'frame-moon-wolf', 'frame-golden-tiger', 'frame-phoenix', 'frame-fire-dragon', 'frame-dark-beast'];
const BOT_PIECES = ['piece-glossy', 'piece-monster', 'piece-animal', 'piece-ball3d', 'piece-owls', 'piece-foxes', 'piece-lions', 'piece-robots'];
function makeBotSeat() {
  botCounter++;
  const name = BOT_NAMES[(botCounter * 7 + Math.floor(Math.random() * 5)) % BOT_NAMES.length];
  return {
    token: 'bot-' + botCounter + '-' + crypto.randomBytes(3).toString('hex'),
    code: null, playerNo: null, username: null, name: name + ' 🤖', avatar: AVATARS[botCounter % AVATARS.length],
    photo: null, color: '#90a4ae', isBot: true, takenOver: false, host: false,
    lastSeen: Date.now(),
    diceSkin: BOT_DICE[botCounter % BOT_DICE.length],
    frame: BOT_FRAMES[botCounter % BOT_FRAMES.length],
    piece: BOT_PIECES[botCounter % BOT_PIECES.length],
    board: 'board-classic', vip: false, vipColor: '#ffd700',
    powersUsed: { hide: false, extend: false, shield: false },
    gemsUsedMatch: 0, gemUsedThisTurn: 0, gemArmed: false,
    hidden: false, hiddenSnapshot: null, hiddenTurnEnded: false,
    timeouts: 0, consecutiveTimeouts: 0, boardGiftAt: 0,
  };
}
function makeHumanSeat(player, host) {
  ensurePlayerFields(player);
  return {
    token: player.token, code: player.code, name: player.name, avatar: player.avatar,
    playerNo: shownPlayerNo(player), username: player.username || null,
    photo: player.adminPhoto || player.photo || null, color: player.color,
    isBot: false, takenOver: false, host: !!host, lastSeen: Date.now(),
    diceSkin: player.equipped.dice || 'dice-sadu', frame: player.equipped.frame || 'frame-none',
    piece: player.equipped.piece || 'piece-glossy', board: player.equipped.board || 'board-classic',
    vip: isVip(player), vipColor: player.vipColor || '#ffd700',
    powersUsed: { hide: false, extend: false, shield: false },
    gemsUsedMatch: 0, gemUsedThisTurn: 0, gemArmed: false,
    hidden: false, hiddenSnapshot: null, hiddenTurnEnded: false,
    timeouts: 0, consecutiveTimeouts: 0, boardGiftAt: 0,
  };
}
function createRoom(opts) {
  const code = makeRoomCode();
  const room = {
    code, mode: opts.mode, size: opts.size, fillBots: !!opts.fillBots,
    status: 'lobby', seats: [], spectators: new Map(),
    game: null, chat: [], gifts: [], boardGifts: [], punches: [], punchWindow: null,
    voice: { presence: {}, signals: [], seq: 0 },
    rematchVotes: new Set(), rewards: null, rewardsGiven: false,
    createdAt: Date.now(), lastActivity: Date.now(), version: 1,
    turnDeadline: null, botActAt: 0,
    password: opts.password || null, private: !!opts.password || !!opts.private, locked: false,
    botDifficulty: opts.botDifficulty || S().game.botDifficulty || 'medium',
    kids: opts.mode === 'kids', training: opts.mode === 'training',
    teams: opts.mode === 'teams', quick: opts.mode === 'quick',
    tournamentRef: opts.tournamentRef || null,
  };
  if (room.kids) room.botDifficulty = 'easy';
  if (room.mode === 'challenge') room.botDifficulty = 'hard';
  rooms.set(code, room);
  db.stats.roomsCreated++; saveDb();
  return room;
}
function touch(room) { room.version++; room.lastActivity = Date.now(); }
function setTurnDeadline(room) {
  if (room.kids) room.turnDeadline = null;
  else room.turnDeadline = Date.now() + (S().game.turnSeconds || 30) * 1000;
  room.botActAt = Date.now() + 900 + Math.random() * 700;
}
function startGame(room) {
  while (room.seats.length < room.size && room.fillBots) room.seats.push(makeBotSeat());
  room.size = room.seats.length;
  room.seats.forEach(s => {
    s.powersUsed = { hide: false, extend: false, shield: false };
    s.hidden = false; s.hiddenSnapshot = null; s.hiddenTurnEnded = false;
    s.timeouts = 0; s.consecutiveTimeouts = 0; s.baseStuckTurns = 0;
    s.gemsUsedMatch = 0; s.gemUsedThisTurn = 0; s.gemArmed = false;
  });
  room.game = Ludo.createGame(room.size, {
    tokensPerPlayer: room.quick ? 2 : 4,
    teams: room.teams,
    goldenCells: !!S().features.goldenSquares,
    barriers: S().features.barriers !== false,
  });
  room.status = 'playing';
  room.rewardsGiven = false; room.rewards = null; room.gemRewards = null;
  room.rematchVotes = new Set();
  room.punchWindow = null;
  setTurnDeadline(room);
  touch(room);
}
function trainingHint(room, forToken) {
  if (!room.training || !room.game || room.game.done || room.game.phase !== 'move') return null;
  const idx = room.seats.findIndex(s => s.token === forToken && !s.isBot);
  if (idx < 0 || room.game.turn !== idx) return null;
  const ti = Ludo.chooseBotMove(room.game, idx, room.game.dice, 'hard');
  if (ti === null) return null;
  const seat = room.game.seats[idx];
  const from = seat.tokens[ti];
  const to = from === -1 ? 0 : from + room.game.dice;
  const abs = Ludo.absCell(seat.color, to);
  let reason = 'advance';
  if (from === -1) reason = 'leaveBase';
  else if (to === Ludo.FINISH) reason = 'home';
  else if (abs !== null && !Ludo.isSafeAbs(abs) && room.game.seats.some((o, oi) =>
    oi !== idx && o.tokens.some(p => p >= 0 && p <= 51 && Ludo.absCell(o.color, p) === abs))) reason = 'capture';
  else if (abs !== null && Ludo.isSafeAbs(abs)) reason = 'safe';
  else if (to >= 52) reason = 'homeColumn';
  return { tokenIdx: ti, reason };
}
/* ----- voice chat signaling (WebRTC mesh; audio is peer-to-peer,
   the server only relays offer/answer/ICE between human seats) ----- */
function voiceEnabled(room) { return !!(S().features.voiceChat && !room.kids); }
function voicePrune(room) {
  if (!room.voice) room.voice = { presence: {}, signals: [], seq: 0 };
  const now = Date.now();
  for (const tok of Object.keys(room.voice.presence)) {
    const seat = room.seats.find(x => x.token === tok);
    if (!seat || seat.isBot || seat.takenOver || now - room.voice.presence[tok].at > 20000)
      delete room.voice.presence[tok];
  }
  room.voice.signals = room.voice.signals.filter(sg => now - sg.at < 60000).slice(-300);
}
function voicePeers(room, forToken) {
  voicePrune(room);
  const viewer = db.players[forToken];
  const muted = viewer ? (viewer.muted || []) : [];
  return room.seats.map((seat, i) => {
    const pr = room.voice.presence[seat.token];
    if (!pr || seat.isBot || muted.includes(seat.token)) return null;
    return { seat: i, muted: !!pr.muted };
  }).filter(Boolean);
}
function roomState(room, forToken) {
  const now = Date.now();
  const viewer = db.players[forToken];
  const mutedTokens = viewer ? (viewer.muted || []) : [];
  const myIdx = room.seats.findIndex(s => s.token === forToken);
  const hiddenFor = i => room.seats[i].hidden && i !== myIdx;
  let game = null;
  if (room.game) {
    const g = room.game;
    let lastEvent = g.lastEvent;
    if (lastEvent && typeof lastEvent.seat === 'number' && hiddenFor(lastEvent.seat)) {
      lastEvent = { type: 'hidden', seat: lastEvent.seat };
    }
    const turnHidden = hiddenFor(g.turn);
    game = {
      seats: g.seats.map((s, i) => ({
        color: s.color,
        tokens: hiddenFor(i) && room.seats[i].hiddenSnapshot
          ? room.seats[i].hiddenSnapshot.slice() : s.tokens.slice(),
        rank: s.rank, forfeited: s.forfeited, shield: !!s.shield, team: s.team,
      })),
      turn: g.turn, phase: g.phase,
      dice: turnHidden ? null : g.dice,
      legal: turnHidden ? [] : g.legal.slice(),
      sixCount: g.sixCount || 0, rollSeq: g.rollSeq || 0,
      gemWindow: turnHidden ? null : (g.gemWindow || null),
      rankings: g.rankings.slice(), done: g.done,
      lastEvent, moveCount: g.moveCount,
      tokensPerPlayer: g.tokensPerPlayer, teams: g.teams,
      goldenCells: g.goldenCells, goldenCellList: g.goldenCellList, barriers: g.barriers !== false,
    };
  }
  return {
    code: room.code, mode: room.mode, size: room.size, fillBots: room.fillBots,
    status: room.status, version: room.version, turnDeadline: room.turnDeadline,
    serverNow: now, kids: room.kids, training: room.training, teams: room.teams,
    quick: room.quick, private: room.private, locked: !!room.locked, hasPassword: !!room.password, botDifficulty: room.botDifficulty,
    spectators: room.spectators.size,
    isSpectator: room.spectators.has(forToken),
    seats: room.seats.map((s, i) => {
      const pubTokens = game ? game.seats[i].tokens : null;
      return {
        idx: i, name: s.name, avatar: s.avatar, avatarUrl: avatarUrl(s.avatar),
        photo: s.photo || null, color: s.color, code: s.code || null, playerNo: s.isBot ? null : (s.playerNo || null), username: s.username || null,
        isBot: s.isBot, takenOver: !!s.takenOver, host: s.host,
        vip: !!s.vip, vipColor: s.vipColor || '#ffd700',
        diceSkin: s.diceSkin || 'dice-sadu', frame: s.frame || 'frame-none',
        piece: s.piece || 'piece-glossy', board: s.board || 'board-classic',
        connected: s.isBot || now - s.lastSeen < 12000,
        isMe: s.token === forToken,
        gameColor: room.game ? room.game.seats[i].color : null,
        homeCount: pubTokens ? pubTokens.filter(p => p === Ludo.FINISH).length : 0,
        powersUsed: { ...s.powersUsed },
        gems: s.isBot || !db.players[s.token] ? null : (ensurePlayerFields(db.players[s.token]).gems || 0),
        gemsUsedMatch: s.gemsUsedMatch || 0, gemUsedThisTurn: s.gemUsedThisTurn || 0, gemArmed: !!s.gemArmed,
        hidden: !!s.hidden,
        shield: room.game ? !!room.game.seats[i].shield : false,
        team: room.teams ? i % 2 : null,
      };
    }),
    game,
    chat: room.chat.filter(c => !c.token || !mutedTokens.includes(c.token)).slice(-40)
      .map(c => ({ seat: c.seat, name: c.name, text: c.text, at: c.at, kind: c.kind })),
    gifts: room.gifts.slice(-20),
    boardGifts: room.boardGifts.slice(-20),
    punches: room.punches.slice(-20),
    punchWindow: room.punchWindow && room.punchWindow.until > now ? room.punchWindow : null,
    rematchVotes: room.seats.map((s, i) => room.rematchVotes.has(s.token) ? i : -1).filter(i => i >= 0),
    voice: { enabled: voiceEnabled(room), peers: voiceEnabled(room) ? voicePeers(room, forToken) : [] },
    rewards: room.rewards || null, gemRewards: room.gemRewards || null,
    hint: trainingHint(room, forToken),
  };
}
function bumpMission(p, id, by) {
  if (!S().features.missions) return;
  ensurePlayerFields(p);
  p.missionProgress[id] = (p.missionProgress[id] || 0) + (by || 1);
}
/* 💎 gems: win gift + REROLL after seeing the dice (ZE 2026-12-26).
   Server-authoritative balance and limits (default: +2 on win, max 1 per
   own turn, max 5 per match, registered players only). The gem is chosen
   AFTER rolling and BEFORE moving: tapping it beside the dice spends 1 gem
   and replaces the rolled number with a fresh roll hoping for a better one.
   Once a token has moved the gem is unavailable for that turn. If the roll
   has no legal move (or is a third six) the turn is HELD in a gem window
   (phase 'move', no legal tokens) so the player can reroll or pass.
   The replaced roll does not count in the six-chain: a rerolled 6 is a
   normal six (extra roll after moving); rerolling into a third consecutive
   six still cancels the turn. Bots never use gems. */
function gemCfg() {
  const g = S().game || {};
  const clampInt = (v, d, lo, hi) => Math.max(lo, Math.min(hi, Number.isFinite(+v) ? Math.floor(+v) : d));
  return {
    enabled: S().features.gems !== false,
    winGems: clampInt(g.winGems, 2, 0, 100),
    perTurn: clampInt(g.gemPerTurn, 1, 1, 5),
    perMatch: clampInt(g.gemPerMatch, 5, 1, 50),
  };
}
function refundGem(room, seatIdx) {
  const seat = room && room.seats[seatIdx];
  if (!seat || !seat.gemArmed) return false;
  seat.gemArmed = false;
  seat.gemsUsedMatch = Math.max(0, (seat.gemsUsedMatch || 0) - 1);
  seat.gemUsedThisTurn = Math.max(0, (seat.gemUsedThisTurn || 0) - 1);
  const p = db.players[seat.token];
  if (p && !String(seat.token).startsWith('bot-')) { ensurePlayerFields(p); p.gems = (p.gems || 0) + 1; saveDb(); }
  return true;
}
function gemEligible(room, seatIdx) {
  const cfg = gemCfg();
  const seat = room && room.seats[seatIdx];
  if (!cfg.enabled || !seat || seat.isBot || seat.takenOver) return false;
  const p = db.players[seat.token];
  if (!p || !p.username) return false; // 💎 registered only
  ensurePlayerFields(p);
  return (p.gems || 0) >= 1 &&
    (seat.gemUsedThisTurn || 0) < cfg.perTurn &&
    (seat.gemsUsedMatch || 0) < cfg.perMatch;
}
/* dice value with pity-six priority (random, growing chance when stuck) */
function rollDiceValue(room, seat, gs) {
  if (seat && seat.baseStuckTurns == null) seat.baseStuckTurns = 0;
  const pityOn = S().features.pitySix !== false;
  const pityRounds = Math.max(1, Math.min(10, Number(S().game.pitySixRounds) || 2));
  const stuck = seat ? (seat.baseStuckTurns || 0) : 0;
  const pityChance = pityOn && allInBase(gs) && stuck >= pityRounds
    ? Math.min(0.9, 0.5 + (stuck - pityRounds) * 0.15) : 0;
  const guaranteed = pityChance > 0 && Math.random() < pityChance;
  return { dice: guaranteed ? 6 : 1 + Math.floor(Math.random() * 6), guaranteed };
}
function finishGame(room) {
  room.status = 'done';
  room.turnDeadline = null;
  room.punchWindow = null;
  room.seats.forEach(s => { s.hidden = false; s.hiddenSnapshot = null; });
  if (room.rewardsGiven) return;
  room.rewardsGiven = true;
  db.stats.gamesPlayed++;
  room.rewards = {}; room.gemRewards = {};
  const rewards = S().game.coinRewards || [200, 100, 50, 25];
  const weeklyPts = [10, 6, 3, 1], seasonPts = [30, 20, 10, 5];
  let winnerName = null, winnerPlayerNo = null;
  room.game.seats.forEach((gs, i) => {
    const seat = room.seats[i];
    const rank = gs.rank || room.size;
    if (rank === 1) { winnerName = seat.name; winnerPlayerNo = seat.isBot ? null : (seat.playerNo || null); }
    let coins = S().features.coins ? (rewards[rank - 1] || 10) : 0;
    const p = seat.code || !String(seat.token).startsWith('bot-') ? db.players[seat.token] : null;
    // 💎 win gift: +2 gems to the human winner (not in training)
    const gemGift = rank === 1 && p && p.username && !seat.isBot && !room.training && gemCfg().enabled ? gemCfg().winGems : 0;
    room.gemRewards[i] = gemGift;
    if (p && isVip(p)) coins = Math.round(coins * (1 + (S().vip.coinBonusPct || 0) / 100));
    room.rewards[i] = coins;
    if (p) {
      ensurePlayerFields(p);
      p.games++; p.coins += coins; if (gemGift) p.gems = (p.gems || 0) + gemGift;
      if (rank === 1) {
        p.wins++;
        if (room.mode === 'challenge') p.stats.challengeWins++;
      }
      xpGain(p, rank === 1 ? S().progression.xpWin : rank === 2 ? S().progression.xpSecond : S().progression.xpPerGame);
      p.weeklyPoints += weeklyPts[rank - 1] || 1;
      if (S().features.season) p.seasonPoints += seasonPts[rank - 1] || 5;
      bumpMission(p, 'play1'); bumpMission(p, 'play3');
      if (rank === 1) bumpMission(p, 'win1');
      checkAchievements(p);
    }
  });
  if (winnerName) {
    db.winners.unshift({ name: winnerName, playerNo: winnerPlayerNo, at: Date.now(), mode: room.mode });
    db.winners = db.winners.slice(0, 20);
  }
  saveDb();
  if (room.tournamentRef) onTournamentRoomDone(room);
}
function afterAction(room) {
  if (room.game) {
    // hidden seat: reveal once its next turn starts
    room.seats.forEach((s, i) => {
      if (s.hidden && room.game.turn !== i) s.hiddenTurnEnded = true;
      else if (s.hidden && room.game.turn === i && s.hiddenTurnEnded && room.game.phase === 'roll') {
        s.hidden = false; s.hiddenSnapshot = null; s.hiddenTurnEnded = false;
      }
    });
  }
  if (room.game && room.game.done && room.status === 'playing') finishGame(room);
  else if (room.status === 'playing') setTurnDeadline(room);
  touch(room);
}
function allInBase(gs) {
  return gs && gs.tokens.some(p => p === -1) && gs.tokens.every(p => p === -1 || p >= 56);
}
function doRoll(room) {
  const seatIdx = room.game ? room.game.turn : -1;
  const gs = room.game && room.game.seats[seatIdx];
  const seat = room.seats[seatIdx];
  const canGem = gemEligible(room, seatIdx);
  const { dice, guaranteed } = rollDiceValue(room, seat, gs);
  const ev = Ludo.applyRoll(room.game, dice);
  if (seat && !ev.error && (ev.type === 'no_move' || ev.type === 'three_sixes') &&
      canGem && !room.game.done) {
    // 💎 hold the turn: player may spend a gem to reroll this number, or pass
    room.game.turn = seatIdx; room.game.phase = 'move'; room.game.legal = [];
    room.game.gemWindow = ev.type;
    if (ev.type === 'three_sixes') room.game.sixCount = 3;
    ev.gemWindow = true;
  }
  if (seat && !ev.error && room.game.turn !== seatIdx) seat.gemUsedThisTurn = 0;
  if (seat && !ev.error) {
    if (allInBase(gs) && dice !== 6) seat.baseStuckTurns = (seat.baseStuckTurns || 0) + 1;
    else if (!allInBase(gs)) seat.baseStuckTurns = 0;
    // dice 6 but still all in base (exit blocked): keep counter so priority repeats
    if (guaranteed) ev.pitySix = true;
  }
  afterAction(room);
  return ev;
}
/* 💎 spend 1 gem AFTER the roll, BEFORE moving: reroll replacing the number */
function doGemReroll(room, seatIdx, player) {
  const seat = room.seats[seatIdx];
  const gs = room.game.seats[seatIdx];
  const prevDice = room.game.dice;
  player.gems -= 1;
  seat.gemArmed = false;
  seat.gemUsedThisTurn = (seat.gemUsedThisTurn || 0) + 1;
  seat.gemsUsedMatch = (seat.gemsUsedMatch || 0) + 1;
  const { dice, guaranteed } = rollDiceValue(room, seat, gs);
  const ev = Ludo.applyReroll(room.game, dice);
  if (!ev.error) {
    // stuck-in-base counter counts once per turn, not per reroll
    if (allInBase(gs) && dice !== 6 && prevDice === 6)
      seat.baseStuckTurns = (seat.baseStuckTurns || 0) + 1;
    else if (!allInBase(gs)) seat.baseStuckTurns = 0;
    if (guaranteed) ev.pitySix = true;
    if (room.game.turn !== seatIdx) seat.gemUsedThisTurn = 0;
  }
  saveDb();
  afterAction(room);
  return ev;
}
/* decline the gem window (no legal move / third six): pass the turn */
function doPassGemWindow(room, seatIdx) {
  const kind = room.game.gemWindow;
  const dice = room.game.dice, rollSeq = room.game.rollSeq || 0;
  room.game.gemWindow = null;
  const ev = Ludo.passTurn(room.game);
  room.game.lastEvent = { type: kind || 'no_move', seat: seatIdx, dice, rollSeq,
    captured: [], shieldBlocked: [], golden: false, punchEligible: false, nearFinish: null };
  const seat = room.seats[seatIdx];
  if (seat) seat.gemUsedThisTurn = 0;
  afterAction(room);
  return room.game.lastEvent;
}
function doMove(room, tokenIdx) {
  const ev = Ludo.applyMove(room.game, tokenIdx);
  if (ev.error) return ev;
  // 💎 gem is a pre-move reroll only; once moved it is gone for this turn.
  // gemUsedThisTurn survives extra rolls and resets when the turn passes.
  const gemSeat = room.seats[ev.seat];
  if (gemSeat && room.game.turn !== ev.seat) gemSeat.gemUsedThisTurn = 0;
  if (room.seats[ev.seat] && !allInBase(room.game.seats[ev.seat])) room.seats[ev.seat].baseStuckTurns = 0;
  const seat = room.seats[ev.seat];
  const p = db.players[seat.token];
  if (p && !String(seat.token).startsWith('bot-')) {
    ensurePlayerFields(p);
    const pr = S().progression;
    if (ev.captured && ev.captured.length) {
      xpGain(p, pr.xpCapture * ev.captured.length);
      p.stats.captures += ev.captured.length;
      bumpMission(p, 'capture5', ev.captured.length);
    }
    if (ev.tokenHome) { xpGain(p, pr.xpHome); p.stats.homes++; bumpMission(p, 'home4'); }
    if (ev.playerFinished) xpGain(p, pr.xpFinishAll);
    checkAchievements(p);
    saveDb();
  }
  if (ev.punchEligible && S().features.punch && ev.captured && ev.captured.length) {
    room.punchWindow = { seat: ev.seat, to: ev.captured[0].seat, until: Date.now() + 12000 };
  }
  afterAction(room);
  return ev;
}
function botTakeover(room, seatIdx) {
  const seat = room.seats[seatIdx];
  if (!seat || seat.isBot) return;
  refundGem(room, seatIdx); // armed gem returns to the human; bots use none
  seat.isBot = true;
  seat.takenOver = true; // original token kept so the human can reclaim
  touch(room);
}

/* ---------------- tournament ---------------- */
function tournamentState(t, forToken) {
  return {
    code: t.code, size: t.size, status: t.status,
    host: t.hostToken === forToken,
    players: t.players.map(p => ({
      name: p.name, playerNo: p.isBot ? null : shownPlayerNo(db.players[p.token] ? ensurePlayerFields(db.players[p.token]) : null),
      username: !p.isBot && db.players[p.token] ? (db.players[p.token].username || null) : null,
      code: p.code || null, avatar: p.avatar, avatarUrl: avatarUrl(p.avatar),
      photo: p.photo || null, isBot: p.isBot, isMe: p.token === forToken, withdrawn: !!p.withdrawn,
    })),
    rounds: t.rounds.map(round => round.map(m => ({
      a: m.a, b: m.b, winner: m.winner, roomCode: m.roomCode || null,
      aName: m.a !== null && t.players[m.a] ? t.players[m.a].name : null,
      bName: m.b !== null && t.players[m.b] ? t.players[m.b].name : null,
      myRoom: !!(m.roomCode && rooms.has(m.roomCode) &&
        rooms.get(m.roomCode).seats.some(s => s.token === forToken)),
    }))),
    champion: t.champion !== null && t.players[t.champion]
      ? { idx: t.champion, name: t.players[t.champion].name,
        playerNo: t.players[t.champion].isBot ? null : shownPlayerNo(db.players[t.players[t.champion].token] || null) } : null,
  };
}
function tournamentSeatFor(t, playerIdx) {
  const p = t.players[playerIdx];
  if (p.isBot) {
    const seat = makeBotSeat();
    seat.name = p.name; seat.avatar = p.avatar; seat.token = p.token;
    return seat;
  }
  const pl = db.players[p.token];
  return pl ? makeHumanSeat(pl, false) : makeBotSeat();
}
function createTournamentRound(t, entrants) {
  const round = [];
  for (let i = 0; i < entrants.length; i += 2) {
    const a = entrants[i], b = i + 1 < entrants.length ? entrants[i + 1] : null;
    const m = { a, b, winner: null, roomCode: null, resolveAt: 0 };
    if (b === null) m.winner = a;
    else if (t.players[a].isBot && t.players[b].isBot) m.resolveAt = Date.now() + 3000 + Math.random() * 4000;
    else {
      const room = createRoom({
        mode: 'friends', size: 2, fillBots: false, private: true,
        tournamentRef: { code: t.code, round: t.rounds.length, match: round.length },
      });
      room.seats.push(tournamentSeatFor(t, a), tournamentSeatFor(t, b));
      m.roomCode = room.code;
      startGame(room);
    }
    round.push(m);
  }
  t.rounds.push(round);
}
function advanceTournament(t) {
  if (t.status !== 'playing') return;
  const round = t.rounds[t.rounds.length - 1];
  if (!round || round.some(m => m.winner === null)) return;
  const winners = round.map(m => m.winner);
  if (winners.length === 1) {
    t.status = 'done';
    t.champion = winners[0];
    const champ = t.players[t.champion];
    if (champ && !champ.isBot && db.players[champ.token]) {
      const p = ensurePlayerFields(db.players[champ.token]);
      p.stats.tournamentWins++;
      xpGain(p, 100);
      checkAchievements(p);
      saveDb();
    }
    return;
  }
  createTournamentRound(t, winners);
}
function onTournamentRoomDone(room) {
  const ref = room.tournamentRef;
  const t = tournaments.get(ref.code);
  if (!t) return;
  const m = t.rounds[ref.round] && t.rounds[ref.round][ref.match];
  if (!m || m.winner !== null) return;
  const winnerSeatIdx = room.game.seats.findIndex(s => s.rank === 1);
  const winnerToken = winnerSeatIdx >= 0 ? room.seats[winnerSeatIdx].token : null;
  m.winner = winnerToken === t.players[m.a].token ? m.a : m.b;
  advanceTournament(t);
}

/* ---------------- ticker: bots, timeouts, queue, tournaments ---------------- */
setInterval(() => {
  const now = Date.now();
  // public queue matching
  if (S().features.publicMatch && queue.length) {
    const bySize = {};
    queue.forEach(q => { (bySize[q.size] = bySize[q.size] || []).push(q); });
    for (const sizeStr of Object.keys(bySize)) {
      const size = +sizeStr, group = bySize[sizeStr];
      const waited = now - Math.min(...group.map(q => q.since));
      if (group.length >= size || waited > (S().game.publicWaitSeconds || 8) * 1000) {
        const members = group.slice(0, size);
        members.forEach(m => { const i = queue.indexOf(m); if (i >= 0) queue.splice(i, 1); });
        const host = db.players[members[0].token];
        if (!host) continue;
        const room = createRoom({ mode: 'public', size, fillBots: true });
        room.seats.push(makeHumanSeat(host, true));
        members.slice(1).forEach(m => {
          const p = db.players[m.token];
          if (p) room.seats.push(makeHumanSeat(p, false));
        });
        members.forEach(m => queueResults.set(m.token, { code: room.code, at: now }));
        startGame(room);
      }
    }
  }
  for (const room of rooms.values()) {
    if (room.punchWindow && room.punchWindow.until <= now) { room.punchWindow = null; touch(room); }
    if (room.status !== 'playing' || !room.game || room.game.done) continue;
    const turnSeat = room.seats[room.game.turn];
    if (!turnSeat) continue;
    if (turnSeat.isBot && now >= room.botActAt) {
      if (room.game.phase === 'roll') doRoll(room);
      else if (room.game.phase === 'move') {
        const ti = Ludo.chooseBotMove(room.game, room.game.turn, room.game.dice, room.botDifficulty);
        if (ti !== null) doMove(room, ti);
        else { Ludo.passTurn(room.game); afterAction(room); } // 💎 gem window taken over by bot
      }
    } else if (!turnSeat.isBot && room.turnDeadline && now > room.turnDeadline) {
      // silent timeout: pass the turn, never auto roll/move for a human
      const seatIdx = room.game.turn;
      turnSeat.timeouts++;
      turnSeat.consecutiveTimeouts++;
      refundGem(room, seatIdx);
      turnSeat.gemUsedThisTurn = 0;
      Ludo.passTurn(room.game);
      if (turnSeat.consecutiveTimeouts >= 2) botTakeover(room, seatIdx);
      afterAction(room);
    }
  }
  // tournament bot-vs-bot matches + advancement
  for (const t of tournaments.values()) {
    if (t.status !== 'playing') continue;
    const round = t.rounds[t.rounds.length - 1];
    if (round) {
      round.forEach(m => {
        if (m.winner === null && m.resolveAt && now >= m.resolveAt) {
          m.winner = Math.random() < 0.5 ? m.a : m.b;
        }
      });
    }
    advanceTournament(t);
  }
  // cleanup old rooms / queue results / tournaments
  for (const [code, room] of rooms) {
    // never delete a match still in progress (e.g. kids mode has no turn
    // timer, so a slow game can look inactive); only stale lobbies/finished
    if (room.status === 'playing' && room.game && !room.game.done) continue;
    if (now - room.lastActivity > 2 * 60 * 60 * 1000) rooms.delete(code);
  }
  for (const [token, r] of queueResults) if (now - r.at > 5 * 60 * 1000) queueResults.delete(token);
  for (const [code, t] of tournaments) {
    if (now - t.createdAt > 4 * 60 * 60 * 1000) tournaments.delete(code);
  }
}, 400);

/* ---------------- http helpers ---------------- */
function sendJson(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}
const err = (res, status, error, extra) => sendJson(res, status, { error, ...(extra || {}) });
const ANN_DURATIONS = { day: 86400000, '3days': 3 * 86400000, week: 7 * 86400000, month: 30 * 86400000 };
function sanitizeAnnouncement(a) {
  const out = { enabled: false, text: '', media: null, mediaType: null, mode: 'banner', duration: 'permanent', startsAt: null, endsAt: null, updatedAt: 0 };
  if (!isPlain(a)) return out;
  out.enabled = !!a.enabled;
  out.text = typeof a.text === 'string' ? a.text.slice(0, 500) : '';
  if (typeof a.media === 'string') {
    const m = a.media.match(/^data:(image\/(?:jpeg|png|webp|gif)|video\/(?:mp4|webm|quicktime));base64,[A-Za-z0-9+/=]+$/);
    const isVideo = m && m[1].startsWith('video/');
    if (m && a.media.length <= (isVideo ? 17 * 1024 * 1024 : 6 * 1024 * 1024)) { // video up to ~12MB
      out.media = a.media; out.mediaType = isVideo ? 'video' : 'image';
    }
  }
  out.mode = a.mode === 'popup' ? 'popup' : 'banner';
  out.duration = ['permanent', 'day', '3days', 'week', 'month', 'custom'].includes(a.duration) ? a.duration : 'permanent';
  out.startsAt = typeof a.startsAt === 'number' && a.startsAt > 0 ? a.startsAt : null;
  out.endsAt = typeof a.endsAt === 'number' && a.endsAt > 0 ? a.endsAt : null;
  out.updatedAt = typeof a.updatedAt === 'number' ? a.updatedAt : 0;
  return out;
}
function announcementView() {
  const a = sanitizeAnnouncement(S().announcement);
  const legacy = (S().texts && S().texts.announcement) || '';
  if (!a.enabled && !legacy) return null;
  if (!a.enabled && legacy) return { enabled: true, text: legacy, mediaType: null, mediaUrl: null, mode: 'banner', updatedAt: 0 };
  const now = Date.now();
  const start = a.startsAt || a.updatedAt || 0;
  if (start && now < start) return null;
  let end = null;
  if (a.duration === 'custom') end = a.endsAt;
  else if (ANN_DURATIONS[a.duration]) end = (a.startsAt || a.updatedAt || now) + ANN_DURATIONS[a.duration];
  else end = a.endsAt;
  if (end && now > end) return null;
  if (!a.text && !a.media) return null;
  return { enabled: true, text: a.text, mediaType: a.mediaType, mode: a.mode, updatedAt: a.updatedAt,
    mediaUrl: a.media ? '/api/announcement-media?v=' + a.updatedAt : null };
}
function readBody(req, maxBytes) {
  const limit = maxBytes || 600 * 1024;
  return new Promise((resolve, reject) => {
    let data = '', size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('too_large'), { status: 413 })); req.destroy(); return; }
      data += c;
    });
    req.on('end', () => { try { resolve(JSON.parse(data || '{}')); } catch (e) { resolve({}); } });
    req.on('error', () => resolve({}));
  });
}
const adminSessions = new Set();
function isAdmin(req) {
  const t = req.headers['x-admin-token'];
  return !!(t && adminSessions.has(t));
}
const MIME = {
  '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.svg': 'image/svg+xml',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav', '.woff2': 'font/woff2',
};
function serveStatic(res, relPath) {
  let decoded;
  try { decoded = decodeURIComponent(relPath); } catch (e) { res.writeHead(400); return res.end('bad path'); }
  const filePath = path.normalize(path.join(PUBLIC_DIR, decoded));
  if (filePath !== PUBLIC_DIR && !filePath.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403); return res.end('forbidden');
  }
  fs.readFile(filePath, (e, content) => {
    if (e) { res.writeHead(404); return res.end('not found'); }
    const ext = path.extname(filePath).toLowerCase();
    const type = MIME[ext] || 'application/octet-stream';
    const cache = ext === '.html' ? 'no-cache' : 'public, max-age=86400';
    res.writeHead(200, { 'Content-Type': type + (type.startsWith('text/') ? '; charset=utf-8' : ''), 'Cache-Control': cache });
    res.end(content);
  });
}
function bannedReply(res, p) {
  return err(res, 403, 'banned', { reason: p.ban.reason || '', until: p.ban.until });
}
function phraseText(room, id) {
  const m = String(id || '').match(/^([pe])(\d{1,2})$/);
  if (!m) return null;
  let list;
  if (m[1] === 'e') list = S().texts.emotes;
  else list = room && room.kids ? S().texts.kidsPhrases : S().texts.phrases;
  const text = (list || [])[parseInt(m[2], 10)];
  return text ? { text, kind: m[1] === 'e' ? 'emote' : 'phrase' } : null;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  try {
    if (p === '/healthz') return sendJson(res, 200, { ok: true, storage: SUPABASE_ON ? (supaReady ? 'supabase' : 'supabase-unreachable') : 'file' });
    if (p === '/' || p === '/index.html') return serveStatic(res, 'index.html');
    if (p === '/admin' || p === '/admin.html') return serveStatic(res, 'admin.html');
    if (req.method === 'GET' && p.startsWith('/assets/')) return serveStatic(res, p.slice(1));
    if (req.method === 'GET' && !p.startsWith('/api/') && /\.(css|js|png|jpg|jpeg|gif|svg|webp|ico|mp3|wav|woff2)$/i.test(p)) {
      return serveStatic(res, p.slice(1));
    }
    if (!p.startsWith('/api/')) return err(res, 404, 'not_found');

    if (p === '/api/announcement-media' && req.method === 'GET') {
      const a = sanitizeAnnouncement(S().announcement);
      const m = a.media && a.media.match(/^data:([^;]+);base64,(.+)$/);
      if (!m) return err(res, 404, 'no_media');
      const buf = Buffer.from(m[2], 'base64');
      res.writeHead(200, { 'Content-Type': m[1], 'Content-Length': buf.length, 'Cache-Control': 'public, max-age=86400' });
      return res.end(buf);
    }
    if (p === '/api/config' && req.method === 'GET') {
      const settings = { ...S(), announcement: announcementView() };
      return sendJson(res, 200, {
        settings, catalog: catalog(), avatars: AVATARS,
        visitorCount: visitorCount(),
        onlineCount: S().features.showOnlineOnHome ? onlineCount() : null,
      });
    }
    // maintenance gate: everything except config + admin
    if (S().texts.maintenance && !p.startsWith('/api/admin/')) {
      return err(res, 503, 'maintenance', { text: S().texts.maintenanceText });
    }

    if (p === '/api/visit' && req.method === 'POST') {
      const body = await readBody(req);
      if (body.token && typeof body.token === 'string' && body.token.length <= 80 &&
          !db.visitorTokens[body.token]) {
        db.visitorTokens[body.token] = Date.now();
        saveDb();
      }
      return sendJson(res, 200, { visitorCount: visitorCount() });
    }
    if (p === '/api/heartbeat' && req.method === 'POST') {
      const body = await readBody(req);
      const player = getPlayer(body.token);
      if (!player) return err(res, 400, 'bad_token');
      const now = Date.now();
      return sendJson(res, 200, {
        ok: true,
        onlineCount: S().features.showOnlineOnHome ? onlineCount() : null,
        friendRequests: player.friendRequests.length,
        invites: (player.invites = player.invites.filter(inv => { const r = rooms.get(inv.roomCode); return r && r.status !== 'done'; })),
        friendsOnline: player.friends.map(t => db.players[t])
          .filter(q => q && now - (q.onlineAt || 0) < 45000).map(q => q.code),
      });
    }
    if (p === '/api/profile' && req.method === 'POST') {
      const body = await readBody(req);
      const player = getPlayer(body.token, body.profile);
      if (!player) return err(res, 400, 'bad_token');
      if (isBanned(player)) return bannedReply(res, player);
      refreshSeats(player);
      return sendJson(res, 200, { player: publicPlayer(player, true) });
    }
    if (p === '/api/auth/register' && req.method === 'POST') {
      const body = await readBody(req);
      const username = String(body.username || '').trim();
      if (!validUsername(username)) return err(res, 400, 'bad_username');
      if (!validPassword(body.password)) return err(res, 400, 'bad_password');
      if (findByUsername(username)) return err(res, 409, 'username_taken');
      let player = null;
      if (body.guestToken && db.players[body.guestToken]) {
        player = db.players[body.guestToken];
        ensurePlayerFields(player);
        if (player.username) return err(res, 409, 'already_registered');
        if (isBanned(player)) return bannedReply(res, player);
      } else {
        const token = crypto.randomBytes(24).toString('hex');
        player = ensurePlayerFields({
          token, username, name: username, avatar: AVATARS[0], coins: S().game.startingCoins,
          owned: START_ITEMS.slice(), equipped: { ...START_EQUIPPED }, createdAt: Date.now(),
        });
        db.players[token] = player;
      }
      player.username = username;
      player.passSalt = crypto.randomBytes(16).toString('hex');
      player.passHash = hashPassword(body.password, player.passSalt);
      player.name = username; // unified: display name = username
      if (AVATARS.includes(body.avatar)) player.avatar = body.avatar;
      player.onlineAt = Date.now(); player.lastSeen = Date.now();
      // 💎 referral: new registered account via ?ref=CODE gives referrer +3 once
      try{ const rc=String(body.ref||'').trim().toUpperCase();
        if(rc && S().features.referral!==false && S().features.gems!==false && !player.referredBy){
          const ref=Object.values(db.players).find(x=>x.code&&x.code.toUpperCase()===rc);
          const cap=Math.max(0,parseInt(S().game.referralCap,10)||100);
          if(ref && ref!==player && ref.username && ref.token!==player.token && (ref.refCount||0)<cap){
            ensurePlayerFields(ref); const amt=Math.max(0,parseInt(S().game.referralGems,10)||3);
            ref.gems=(ref.gems||0)+amt; ref.refCount=(ref.refCount||0)+1; ref.refGems=(ref.refGems||0)+amt;
            player.referredBy=ref.code;
          }
        } }catch(e){}
      saveDb();
      return sendJson(res, 200, { token: player.token, player: publicPlayer(player, true) });
    }
    if (p === '/api/auth/login' && req.method === 'POST') {
      const body = await readBody(req);
      const player = findByUsername(body.username);
      if (!player || !player.passHash) return err(res, 401, 'bad_credentials');
      const hash = hashPassword(body.password || '', player.passSalt || '');
      const ok = hash.length === player.passHash.length &&
        crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(player.passHash));
      if (!ok) return err(res, 401, 'bad_credentials');
      ensurePlayerFields(player);
      if (isBanned(player)) return bannedReply(res, player);
      player.onlineAt = Date.now(); player.lastSeen = Date.now();
      saveDb();
      return sendJson(res, 200, { token: player.token, player: publicPlayer(player, true) });
    }
    if (p === '/api/auth/change-password' && req.method === 'POST') {
      const body = await readBody(req);
      const player = getPlayer(body.token);
      if (!player) return err(res, 400, 'bad_token');
      if (isBanned(player)) return bannedReply(res, player);
      if (!player.username || !player.passHash) return err(res, 400, 'not_registered');
      const curHash = hashPassword(body.currentPassword || '', player.passSalt || '');
      const curOk = curHash.length === player.passHash.length &&
        crypto.timingSafeEqual(Buffer.from(curHash), Buffer.from(player.passHash));
      if (!curOk) return err(res, 401, 'wrong_current_password');
      if (!validPassword(body.newPassword)) return err(res, 400, 'bad_password');
      if (String(body.newPassword) === String(body.currentPassword)) return err(res, 400, 'same_password');
      player.passSalt = crypto.randomBytes(16).toString('hex');
      player.passHash = hashPassword(body.newPassword, player.passSalt);
      player.onlineAt = Date.now(); player.lastSeen = Date.now();
      saveDb();
      return sendJson(res, 200, { ok: true, player: publicPlayer(player, true) });
    }
    if (p === '/api/photo' && req.method === 'POST') {
      const body = await readBody(req);
      const player = getPlayer(body.token);
      if (!player) return err(res, 400, 'bad_token');
      if (isBanned(player)) return bannedReply(res, player);
      if (body.photo === null) {
        player.photo = null; // own photo only; adminPhoto untouched
      } else {
        if (!S().features.photoUpload) return err(res, 403, 'photo_disabled');
        if (!player.canUploadPhoto) return err(res, 403, 'photo_not_allowed');
        if (!validPhoto(body.photo)) return err(res, 400, 'bad_photo');
        player.photo = body.photo;
      }
      saveDb(); refreshSeats(player);
      return sendJson(res, 200, { player: publicPlayer(player, true) });
    }
    if (p === '/api/player-card' && req.method === 'POST') {
      const body = await readBody(req);
      const player = getPlayer(body.token);
      if (!player) return err(res, 400, 'bad_token');
      if (isBanned(player)) return bannedReply(res, player);
      player.cardShow = sanitizeCardShow(body.cardShow, player.cardShow);
      saveDb();
      return sendJson(res, 200, { player: publicPlayer(player, true) });
    }
    if (p === '/api/inventory' && req.method === 'POST') {
      const body = await readBody(req);
      const player = getPlayer(body.token);
      if (!player) return err(res, 400, 'bad_token');
      if (isBanned(player)) return bannedReply(res, player);
      const item = catalog().find(i => i.id === body.itemId);
      if (!item) return err(res, 404, 'item_not_found');
      if (body.action === 'claim' || body.action === 'buy') {
        if (player.owned.includes(item.id)) return err(res, 409, 'already_owned');
        if (item.vipOnly && !isVip(player)) return err(res, 403, 'vip_only');
        if (levelOf(player) < item.level) return err(res, 403, 'level_locked', { needLevel: item.level });
        if (body.action === 'buy') {
          if (!S().features.coins) return err(res, 403, 'coins_disabled');
          if (player.coins < item.coins) return err(res, 403, 'not_enough_coins');
          player.coins -= item.coins;
        } else if (item.coins > 0) {
          return err(res, 403, 'needs_coins', { coins: item.coins });
        }
        player.owned.push(item.id);
      } else if (body.action === 'equip') {
        if (!player.owned.includes(item.id)) return err(res, 403, 'not_owned');
        if (item.vipOnly && !isVip(player)) return err(res, 403, 'vip_only');
        player.equipped[item.type] = item.id;
      } else return err(res, 400, 'bad_action');
      saveDb(); refreshSeats(player);
      return sendJson(res, 200, { player: publicPlayer(player, true) });
    }
    if (p === '/api/home' && req.method === 'GET') {
      const token = url.searchParams.get('token') || '';
      const player = token && db.players[token] ? ensurePlayerFields(db.players[token]) : null;
      if (player) { player.onlineAt = Date.now(); }
      const leaderboard = Object.values(db.players).map(q => ensurePlayerFields(q))
        .sort((a, b) => (b.weeklyPoints - a.weeklyPoints) || (b.wins - a.wins))
        .slice(0, 10)
        .map(q => ({
          name: q.name, username: q.username || null, playerNo: shownPlayerNo(q), code: q.code, avatar: q.avatar, avatarUrl: avatarUrl(q.avatar),
          photo: q.adminPhoto || q.photo || null, frame: q.equipped.frame,
          vip: isVip(q), vipColor: q.vipColor, level: levelOf(q),
          weeklyPoints: q.weeklyPoints, wins: q.wins,
        }));
      return sendJson(res, 200, {
        player: player ? publicPlayer(player, true) : null,
        leaderboard,
        winners: db.winners.slice(0, 20),
        visitorCount: visitorCount(),
        onlineCount: S().features.showOnlineOnHome ? onlineCount() : null,
      });
    }

    /* ----- friends / invite ----- */
    if (p.startsWith('/api/friends/') || p === '/api/invite' || p === '/api/invite/decline' || p === '/api/room/check') {
      if (!S().features.friends) return err(res, 403, 'friends_disabled');
      const body = await readBody(req);
      const player = getPlayer(body.token);
      if (!player) return err(res, 400, 'bad_token');
      if (isBanned(player)) return bannedReply(res, player);
      if (p === '/api/friends/request') {
        const target = findByCode(body.target) || findByUsername(body.target);
        if (!target) return err(res, 404, 'not_found');
        ensurePlayerFields(target);
        if (target.token === player.token) return err(res, 400, 'self');
        if (player.friends.includes(target.token)) return err(res, 409, 'already_friends');
        if (target.friendRequests.some(r => r.from === player.token)) return err(res, 409, 'pending');
        // reverse request exists -> accept it
        const rev = player.friendRequests.findIndex(r => r.from === target.token);
        if (rev >= 0) {
          player.friendRequests.splice(rev, 1);
          player.friends.push(target.token);
          if (!target.friends.includes(player.token)) target.friends.push(player.token);
          saveDb();
          return sendJson(res, 200, { ok: true, accepted: true, player: publicPlayer(player, true) });
        }
        target.friendRequests.push({ from: player.token, at: Date.now() });
        saveDb();
        return sendJson(res, 200, { ok: true, player: publicPlayer(player, true) });
      }
      if (p === '/api/friends/respond') {
        const other = findByCode(body.code) || findByUsername(body.code);
        if (!other) return err(res, 404, 'not_found');
        ensurePlayerFields(other);
        const i = player.friendRequests.findIndex(r => r.from === other.token);
        if (i < 0) return err(res, 404, 'no_request');
        player.friendRequests.splice(i, 1);
        if (body.accept) {
          if (!player.friends.includes(other.token)) player.friends.push(other.token);
          if (!other.friends.includes(player.token)) other.friends.push(player.token);
        }
        saveDb();
        return sendJson(res, 200, { ok: true, player: publicPlayer(player, true) });
      }
      if (p === '/api/friends/remove') {
        const other = findByCode(body.code) || findByUsername(body.code);
        if (!other) return err(res, 404, 'not_found');
        ensurePlayerFields(other);
        player.friends = player.friends.filter(t => t !== other.token);
        other.friends = other.friends.filter(t => t !== player.token);
        saveDb();
        return sendJson(res, 200, { ok: true, player: publicPlayer(player, true) });
      }
      if (p === '/api/invite/decline') {
        const rc = String(body.roomCode || '').toUpperCase().trim();
        player.invites = player.invites.filter(inv => inv.roomCode !== rc);
        saveDb();
        return sendJson(res, 200, { ok: true });
      }
      if (p === '/api/room/check') {
        const rc = String(body.roomCode || '').toUpperCase().trim();
        const r = rooms.get(rc);
        if (!r || r.status === 'done') {
          player.invites = player.invites.filter(inv => inv.roomCode !== rc);
          saveDb();
          return err(res, 404, 'room_not_found');
        }
        return sendJson(res, 200, { ok: true, status: r.status });
      }
      if (p === '/api/invite') {
        const other = findByCode(body.code) || findByUsername(body.code);
        if (!other) return err(res, 404, 'not_found');
        ensurePlayerFields(other);
        if (!player.friends.includes(other.token)) return err(res, 403, 'not_friend');
        const roomCode = String(body.roomCode || '').toUpperCase().trim();
        if (!rooms.has(roomCode)) return err(res, 404, 'room_not_found');
        other.invites = other.invites.filter(inv => !(inv.roomCode === roomCode && inv.fromCode === player.code));
        other.invites.unshift({ fromName: player.name, fromCode: player.code, roomCode, at: Date.now() });
        other.invites = other.invites.slice(0, 20);
        saveDb();
        return sendJson(res, 200, { ok: true });
      }
    }

    /* ----- wheel / missions / season ----- */
    if (p === '/api/wheel/spin' && req.method === 'POST') {
      const body = await readBody(req);
      const player = getPlayer(body.token);
      if (!player) return err(res, 400, 'bad_token');
      if (isBanned(player)) return bannedReply(res, player);
      if (!S().features.wheel || !S().wheel.enabled) return err(res, 403, 'wheel_disabled');
      const waitMs = (S().wheel.waitHours || 24) * 3600000;
      if (player.wheelLast && Date.now() < player.wheelLast + waitMs) {
        return err(res, 429, 'wheel_wait', { nextAt: player.wheelLast + waitMs });
      }
      const prizes = S().wheel.prizes || [];
      const total = prizes.reduce((a, x) => a + (x.weight || 1), 0);
      let roll = Math.random() * total, prize = prizes[0];
      for (const x of prizes) { roll -= (x.weight || 1); if (roll <= 0) { prize = x; break; } }
      player.wheelLast = Date.now();
      if (prize) {
        if (S().features.coins) player.coins += prize.coins || 0;
        if (prize.xp) xpGain(player, prize.xp);
      }
      checkAchievements(player);
      saveDb();
      return sendJson(res, 200, { prize, player: publicPlayer(player, true) });
    }
    if (p === '/api/mission/claim' && req.method === 'POST') {
      const body = await readBody(req);
      const player = getPlayer(body.token);
      if (!player) return err(res, 400, 'bad_token');
      if (!S().features.missions) return err(res, 403, 'missions_disabled');
      const m = (S().missions || []).find(x => x.id === body.missionId);
      if (!m) return err(res, 404, 'mission_not_found');
      if (player.missionsClaimed.includes(m.id)) return err(res, 409, 'already_claimed');
      if ((player.missionProgress[m.id] || 0) < m.target) return err(res, 403, 'not_complete');
      player.missionsClaimed.push(m.id);
      if (S().features.coins) player.coins += m.coins || 0;
      if (m.xp) xpGain(player, m.xp);
      checkAchievements(player);
      saveDb();
      return sendJson(res, 200, { ok: true, player: publicPlayer(player, true) });
    }
    if (p === '/api/season/claim' && req.method === 'POST') {
      const body = await readBody(req);
      const player = getPlayer(body.token);
      if (!player) return err(res, 400, 'bad_token');
      if (!S().features.season) return err(res, 403, 'season_disabled');
      const tierIdx = parseInt(body.tier, 10);
      const tier = (S().season.tiers || [])[tierIdx];
      if (!tier) return err(res, 404, 'tier_not_found');
      if (player.seasonClaimed.includes(tierIdx)) return err(res, 409, 'already_claimed');
      if (player.seasonPoints < tier.points) return err(res, 403, 'not_reached');
      player.seasonClaimed.push(tierIdx);
      if (S().features.coins) player.coins += tier.coins || 0;
      if (tier.xp) xpGain(player, tier.xp);
      checkAchievements(player);
      saveDb();
      return sendJson(res, 200, { ok: true, player: publicPlayer(player, true) });
    }

    /* ----- room create / join / spectate / queue ----- */
    if (p === '/api/room/create' && req.method === 'POST') {
      const body = await readBody(req);
      const player = getPlayer(body.token, body.profile);
      if (!player) return err(res, 400, 'bad_token');
      if (isBanned(player)) return bannedReply(res, player);
      const modes = ['bots', 'friends', 'teams', 'quick', 'kids', 'training', 'challenge'];
      const mode = modes.includes(body.mode) ? body.mode : 'friends';
      if (mode === 'teams' && !S().features.teams) return err(res, 403, 'teams_disabled');
      if (mode === 'quick' && !S().features.quickMode) return err(res, 403, 'quick_disabled');
      if (mode === 'kids' && !S().features.kids) return err(res, 403, 'kids_disabled');
      if (mode === 'training' && !S().features.training) return err(res, 403, 'training_disabled');
      if (mode === 'challenge' && !S().features.challenge) return err(res, 403, 'challenge_disabled');
      if (body.password && !S().features.privateRooms) return err(res, 403, 'private_disabled');
      let size = [2, 3, 4].includes(body.size) ? body.size : 4;
      if (mode === 'teams') size = 4;
      /* challenge vs a friend must stay in lobby until the friend joins;
         only auto-start when bots were explicitly requested */
      const immediate = ['bots', 'training'].includes(mode) ||
        ((mode === 'kids' || mode === 'quick' || mode === 'challenge') && body.fillBots);
      const room = createRoom({
        mode, size,
        fillBots: immediate ? true : !!body.fillBots,
        password: body.password ? String(body.password).slice(0, 32) : null,
        botDifficulty: ['easy', 'medium', 'normal', 'hard'].includes(body.botDifficulty)
          ? (body.botDifficulty === 'normal' ? 'medium' : body.botDifficulty) : null,
      });
      room.seats.push(makeHumanSeat(player, true));
      if (immediate) startGame(room);
      return sendJson(res, 200, { room: roomState(room, player.token) });
    }
    if ((p === '/api/room/join' || p === '/api/room/spectate') && req.method === 'POST') {
      const body = await readBody(req);
      const player = getPlayer(body.token, body.profile);
      if (!player) return err(res, 400, 'bad_token');
      if (isBanned(player)) return bannedReply(res, player);
      const room = rooms.get(String(body.code || '').toUpperCase().trim());
      if (!room) return err(res, 404, 'room_not_found');
      const existing = room.seats.find(s => s.token === player.token);
      if (p === '/api/room/join' && existing) {
        // reconnect: reclaim the seat from bot takeover
        existing.isBot = false; existing.takenOver = false;
        existing.consecutiveTimeouts = 0; existing.lastSeen = Date.now();
        existing.name = player.name; existing.avatar = player.avatar;
        existing.photo = player.adminPhoto || player.photo || null;
        room.spectators.delete(player.token);
        touch(room);
        return sendJson(res, 200, { room: roomState(room, player.token) });
      }
      if (p === '/api/room/join' && room.locked) return err(res, 403, 'room_locked');
      const spectatePrivileged = p === '/api/room/spectate' &&
        ((body.adminToken && adminSessions.has(body.adminToken)) || player.moderator);
      if (!spectatePrivileged && room.password && String(body.password || '') !== room.password) {
        return err(res, 403, 'wrong_password');
      }
      if (p === '/api/room/spectate') {
        if (!S().features.spectate) return err(res, 403, 'spectate_disabled');
        if (!existing) {
          room.spectators.set(player.token, {
            token: player.token, name: player.name, avatar: player.avatar,
            photo: player.adminPhoto || player.photo || null, lastSeen: Date.now(),
          });
        }
        touch(room);
        return sendJson(res, 200, { room: roomState(room, player.token) });
      }
      if (room.tournamentRef) return err(res, 409, 'tournament_room');
      if (room.status !== 'lobby') return err(res, 409, 'already_started');
      if (room.seats.length >= room.size) return err(res, 409, 'room_full');
      room.seats.push(makeHumanSeat(player, false));
      touch(room);
      return sendJson(res, 200, { room: roomState(room, player.token) });
    }
    if (p === '/api/queue/join' && req.method === 'POST') {
      if (!S().features.publicMatch) return err(res, 403, 'public_disabled');
      const body = await readBody(req);
      const player = getPlayer(body.token, body.profile);
      if (!player) return err(res, 400, 'bad_token');
      if (isBanned(player)) return bannedReply(res, player);
      queueResults.delete(player.token);
      if (!queue.find(q => q.token === player.token)) {
        queue.push({ token: player.token, size: [2, 3, 4].includes(body.size) ? body.size : 4, since: Date.now() });
      }
      return sendJson(res, 200, { ok: true, waiting: queue.length });
    }
    if (p === '/api/queue/status' && req.method === 'GET') {
      const token = url.searchParams.get('token') || '';
      const r = queueResults.get(token);
      if (r && rooms.has(r.code)) return sendJson(res, 200, { matched: true, room: roomState(rooms.get(r.code), token) });
      return sendJson(res, 200, { matched: false, waiting: queue.length });
    }
    if (p === '/api/queue/leave' && req.method === 'POST') {
      const body = await readBody(req);
      const i = queue.findIndex(q => q.token === body.token);
      if (i >= 0) queue.splice(i, 1);
      return sendJson(res, 200, { ok: true });
    }

    /* ----- room actions ----- */
    const roomMatch = p.match(/^\/api\/room\/([A-Z0-9]{5})\/([a-z]+)$/);
    if (roomMatch) {
      const room = rooms.get(roomMatch[1]);
      if (!room) return err(res, 404, 'room_not_found');
      const action = roomMatch[2];
      if (action === 'state' && req.method === 'GET') {
        const token = url.searchParams.get('token') || '';
        const seat = room.seats.find(s => s.token === token);
        if (seat && !seat.takenOver) seat.lastSeen = Date.now();
        const spec = room.spectators.get(token);
        if (spec) spec.lastSeen = Date.now();
        const pl = db.players[token];
        if (pl) pl.onlineAt = Date.now();
        return sendJson(res, 200, { room: roomState(room, token) });
      }
      const body = await readBody(req);
      const player = db.players[body.token] ? ensurePlayerFields(db.players[body.token]) : null;
      if (player && isBanned(player)) return bannedReply(res, player);
      const seatIdx = room.seats.findIndex(s => s.token === body.token);
      const seat = seatIdx >= 0 ? room.seats[seatIdx] : null;
      const spectator = room.spectators.get(body.token);
      if (seat && !seat.takenOver) seat.lastSeen = Date.now();
      if (spectator) spectator.lastSeen = Date.now();
      const needSeat = () => {
        if (!seat) { err(res, 403, 'not_in_room'); return false; }
        if (seat.takenOver) { err(res, 409, 'bot_takeover', { reclaim: true }); return false; }
        return true;
      };
      const reply = extra => sendJson(res, 200, { room: roomState(room, body.token), ...(extra || {}) });

      if (action === 'cheer') {
        if (!spectator && !seat) return err(res, 403, 'not_in_room');
        if (!S().features.chat) return err(res, 403, 'chat_disabled');
        const ph = phraseText(room, body.phraseId || body.emoteId);
        if (!ph) return err(res, 400, 'bad_phrase');
        const who = spectator || seat;
        room.chat.push({ seat: seat ? seatIdx : null, token: body.token, name: who.name, text: ph.text, at: Date.now(), kind: 'cheer' });
        if (room.chat.length > 80) room.chat.shift();
        touch(room);
        return reply();
      }
      if (action === 'leave') {
        if (room.voice) delete room.voice.presence[body.token];
        if (spectator && !seat) { room.spectators.delete(body.token); touch(room); return sendJson(res, 200, { ok: true }); }
        if (!seat) return err(res, 403, 'not_in_room');
        room.spectators.delete(body.token);
        if (room.status === 'lobby') {
          const wasHost = seat.host;
          room.seats.splice(seatIdx, 1);
          if (room.seats.length === 0) { rooms.delete(room.code); return sendJson(res, 200, { ok: true, closed: true }); }
          if (wasHost) {
            const nextHuman = room.seats.find(s => !s.isBot) || room.seats[0];
            nextHuman.host = true;
          }
          touch(room);
        } else if (room.status === 'playing') {
          botTakeover(room, seatIdx); // bot plays the seat; returning human reclaims
          if (room.game && room.game.turn === seatIdx) room.botActAt = Date.now() + 600;
          touch(room);
        }
        return sendJson(res, 200, { ok: true });
      }
      if (!needSeat()) return;

      if (action === 'voice') {
        if (!S().features.voiceChat) return err(res, 403, 'voice_disabled');
        if (room.kids) return err(res, 403, 'not_for_kids');
        voicePrune(room);
        const sub = String(body.sub || 'poll');
        if (sub === 'leave') {
          delete room.voice.presence[body.token];
        } else {
          room.voice.presence[body.token] = { muted: !!body.muted, at: Date.now() };
        }
        if (sub === 'signal') {
          const to = parseInt(body.toSeat, 10);
          const target = room.seats[to];
          const kind = String(body.kind || '');
          if (!target || target.isBot || target.takenOver || to === seatIdx ||
              !['offer', 'answer', 'ice', 'bye'].includes(kind))
            return err(res, 400, 'bad_voice_signal');
          const dataStr = JSON.stringify(body.data == null ? null : body.data);
          if (!dataStr || dataStr.length > 24000) return err(res, 400, 'bad_voice_signal');
          const tp = db.players[target.token];
          const mutedEither = (player && (player.muted || []).includes(target.token)) ||
            (tp && (tp.muted || []).includes(body.token));
          if (!mutedEither) {
            room.voice.signals.push({ id: ++room.voice.seq, from: body.token, to: target.token,
              kind, data: body.data == null ? null : body.data, at: Date.now() });
            if (room.voice.signals.length > 300) room.voice.signals.splice(0, room.voice.signals.length - 300);
          }
        }
        const since = parseInt(body.since, 10) || 0;
        const signals = room.voice.signals
          .filter(sg => sg.to === body.token && sg.id > since)
          .map(sg => ({ id: sg.id, from: room.seats.findIndex(x => x.token === sg.from),
            kind: sg.kind, data: sg.data }))
          .filter(sg => sg.from >= 0);
        return sendJson(res, 200, { ok: true, voice: {
          enabled: true, peers: voicePeers(room, body.token), signals,
          seq: room.voice.seq } });
      }
      if (action === 'start') {
        if (!seat.host) return err(res, 403, 'host_only');
        if (room.status !== 'lobby') return err(res, 409, 'already_started');
        if (typeof body.fillBots === 'boolean') room.fillBots = body.fillBots;
        if (room.seats.length < 2 && !room.fillBots) return err(res, 409, 'need_players');
        startGame(room);
      } else if (action === 'roll') {
        if (room.status !== 'playing' || room.game.turn !== seatIdx || room.game.phase !== 'roll') {
          return err(res, 409, 'not_your_roll');
        }
        seat.consecutiveTimeouts = 0;
        doRoll(room);
      } else if (action === 'move') {
        if (room.status !== 'playing' || room.game.turn !== seatIdx || room.game.phase !== 'move') {
          return err(res, 409, 'not_your_move');
        }
        const ev = doMove(room, Number(body.tokenIdx));
        if (ev.error) return err(res, 409, ev.error);
        seat.consecutiveTimeouts = 0;
      } else if (action === 'gem') {
        // 💎 after rolling, before moving: spend 1 gem to reroll the number
        const cfg = gemCfg();
        if (!cfg.enabled) return err(res, 403, 'gems_disabled');
        if (!player || !player.username) return err(res, 403, 'gems_registered_only');
        if (room.status !== 'playing' || !room.game || room.game.done || room.game.turn !== seatIdx)
          return err(res, 409, 'not_your_turn');
        if (room.game.phase !== 'move') return err(res, 409, 'gem_after_roll_only');
        if (seat.isBot) return err(res, 403, 'no_profile');
        if ((seat.gemUsedThisTurn || 0) >= cfg.perTurn) return err(res, 409, 'gem_turn_limit');
        if ((seat.gemsUsedMatch || 0) >= cfg.perMatch) return err(res, 409, 'gem_match_limit');
        ensurePlayerFields(player);
        if ((player.gems || 0) < 1) return err(res, 403, 'no_gems');
        seat.consecutiveTimeouts = 0;
        const gev = doGemReroll(room, seatIdx, player);
        if (gev.error) return err(res, 409, gev.error);
        return reply({ gems: player.gems, player: publicPlayer(player, true) });
      } else if (action === 'pass') {
        // 💎 decline the gem window when the roll has no legal move
        if (room.status !== 'playing' || !room.game || room.game.done ||
            room.game.turn !== seatIdx || room.game.phase !== 'move' ||
            !room.game.gemWindow || (room.game.legal || []).length)
          return err(res, 409, 'not_your_turn');
        seat.consecutiveTimeouts = 0;
        doPassGemWindow(room, seatIdx);
      } else if (action === 'phrase' || action === 'emote') {
        if (!S().features.chat) return err(res, 403, 'chat_disabled');
        if (action === 'emote' && !S().features.emotes) return err(res, 403, 'emotes_disabled');
        const ph = phraseText(room, action === 'emote' ? (body.emoteId || body.phraseId) : body.phraseId);
        if (!ph) return err(res, 400, 'bad_phrase');
        room.chat.push({ seat: seatIdx, token: seat.token, name: seat.name, text: ph.text, at: Date.now(), kind: ph.kind });
        if (room.chat.length > 80) room.chat.shift();
        touch(room);
      } else if (action === 'boardgift') {
        if (!S().features.boardGifts) return err(res, 403, 'board_gifts_disabled');
        const kinds = ['rose', 'tomato', 'heart', 'star', 'taser'];
        if (!kinds.includes(body.gift)) return err(res, 400, 'bad_gift');
        if (room.kids && (body.gift === 'tomato' || body.gift === 'taser')) return err(res, 403, 'not_for_kids');
        const to = parseInt(body.toSeat, 10);
        if (!room.seats[to] || to === seatIdx) return err(res, 400, 'bad_target');
        if (Date.now() - seat.boardGiftAt < 3000) return err(res, 429, 'rate_limited');
        seat.boardGiftAt = Date.now();
        room.boardGifts.push({
          id: Date.now() + '-' + Math.random().toString(36).slice(2, 7),
          from: seatIdx, to, kind: body.gift, at: Date.now(),
        });
        touch(room);
      } else if (action === 'gift') {
        const gift = (S().gifts || []).find(g => g.id === body.giftId);
        const to = parseInt(body.toSeat, 10);
        const toSeat = room.seats[to];
        if (!gift || !toSeat || to === seatIdx) return err(res, 400, 'bad_gift');
        if (!player) return err(res, 403, 'no_profile');
        if (gift.vipOnly && !isVip(player)) return err(res, 403, 'vip_only');
        if (player.coins < gift.cost) return err(res, 403, 'not_enough_coins');
        player.coins -= gift.cost;
        player.giftsSent++;
        const rp = db.players[toSeat.token];
        if (rp && !String(toSeat.token).startsWith('bot-')) {
          ensurePlayerFields(rp);
          rp.giftsReceived[gift.id] = (rp.giftsReceived[gift.id] || 0) + 1;
        }
        room.gifts.push({
          id: Date.now() + '-' + Math.random().toString(36).slice(2, 7),
          from: seatIdx, to, giftId: gift.id, name: gift.name, icon: gift.icon, at: Date.now(),
        });
        checkAchievements(player);
        saveDb(); touch(room);
        return reply({ coins: player.coins, player: publicPlayer(player, true) });
      } else if (action === 'hide') {
        if (!S().features.hide) return err(res, 403, 'hide_disabled');
        if (room.status !== 'playing' || room.game.turn !== seatIdx || room.game.phase !== 'roll') {
          return err(res, 409, 'hide_own_turn_before_roll');
        }
        if (seat.powersUsed.hide) return err(res, 409, 'already_used');
        seat.powersUsed.hide = true;
        seat.hidden = true;
        seat.hiddenTurnEnded = false;
        seat.hiddenSnapshot = room.game.seats[seatIdx].tokens.slice();
        touch(room);
      } else if (action === 'extend') {
        if (!S().features.extend) return err(res, 403, 'extend_disabled');
        if (room.status !== 'playing' || room.game.turn !== seatIdx || !room.turnDeadline) {
          return err(res, 409, 'not_your_turn');
        }
        if (seat.powersUsed.extend) return err(res, 409, 'already_used');
        seat.powersUsed.extend = true;
        room.turnDeadline += (S().game.extendSeconds || 10) * 1000;
        touch(room);
      } else if (action === 'shield') {
        if (!S().features.shield) return err(res, 403, 'shield_disabled');
        if (room.status !== 'playing') return err(res, 409, 'not_playing');
        if (seat.powersUsed.shield) return err(res, 409, 'already_used');
        seat.powersUsed.shield = true;
        room.game.seats[seatIdx].shield = true;
        touch(room);
      } else if (action === 'punch') {
        if (!S().features.punch) return err(res, 403, 'punch_disabled');
        const w = room.punchWindow;
        if (!w || w.seat !== seatIdx || w.until <= Date.now()) return err(res, 409, 'no_punch_window');
        room.punches.push({
          id: Date.now() + '-' + Math.random().toString(36).slice(2, 7),
          from: seatIdx, to: w.to, at: Date.now(),
        });
        room.punchWindow = null;
        touch(room);
      } else if (action === 'mute') {
        if (!player) return err(res, 403, 'no_profile');
        const other = findByCode(body.code);
        if (!other) return err(res, 404, 'not_found');
        if (player.muted.includes(other.token)) player.muted = player.muted.filter(t => t !== other.token);
        else player.muted.push(other.token);
        saveDb();
        return reply({ muted: player.muted.map(t => (db.players[t] ? db.players[t].code : t)) });
      } else if (action === 'report') {
        const to = parseInt(body.seatIdx, 10);
        const target = room.seats[to];
        if (!target || to === seatIdx) return err(res, 400, 'bad_target');
        const reasons = ['annoying', 'phrases', 'cheating', 'other'];
        const reason = reasons.includes(body.reason) ? body.reason : 'other';
        db.reports.unshift({
          id: 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
          reporter: seat.name, reporterPlayerNo: seat.isBot ? null : (seat.playerNo || null), reporterCode: seat.code, reporterToken: seat.token,
          reported: target.name, reportedPlayerNo: target.isBot ? null : (target.playerNo || null), reportedCode: target.code, reportedToken: target.token,
          roomCode: room.code, reason, at: Date.now(), status: 'open',
        });
        db.reports = db.reports.slice(0, 500);
        saveDb();
        return reply({ reported: true });
      } else if (action === 'kick') {
        if (!seat.host) return err(res, 403, 'host_only');
        if (room.status !== 'lobby' && !room.private) return err(res, 403, 'host_only_lobby_or_private');
        const to = parseInt(body.seatIdx, 10);
        const target = room.seats[to];
        if (!target || to === seatIdx) return err(res, 400, 'bad_target');
        if (room.status === 'lobby') room.seats.splice(to, 1);
        else { refundGem(room, to); target.isBot = true; target.takenOver = false; target.token = 'bot-kicked-' + crypto.randomBytes(3).toString('hex'); target.code = null; }
        touch(room);
      } else if (action === 'manage') {
        // ⚙️ host room management (lobby only): kick handled above; here
        // password set/remove, lock/unlock joining, size, transfer host, close
        if (!seat.host) return err(res, 403, 'host_only');
        if (room.status !== 'lobby') return err(res, 409, 'already_started');
        const sub = String(body.sub || '');
        if (sub === 'password') {
          const pw = String(body.password || '').slice(0, 32);
          room.password = pw || null;
          room.private = !!pw;
        } else if (sub === 'lock') {
          room.locked = !!body.locked;
        } else if (sub === 'size') {
          const size = parseInt(body.size, 10);
          if (![2, 3, 4].includes(size) || room.teams) return err(res, 400, 'invalid_size');
          if (size < room.seats.length) return err(res, 409, 'room_full');
          room.size = size;
        } else if (sub === 'transfer') {
          const to = parseInt(body.seatIdx, 10);
          const target = room.seats[to];
          if (!target || target.isBot || to === seatIdx) return err(res, 400, 'bad_target');
          seat.host = false; target.host = true; room.hostToken = target.token;
        } else if (sub === 'close') {
          rooms.delete(room.code);
          return sendJson(res, 200, { ok: true, closed: true });
        } else return err(res, 400, 'bad_action');
        touch(room);
      } else if (action === 'rematch') {
        if (room.status !== 'done') return err(res, 409, 'not_done');
        room.rematchVotes.add(seat.token);
        touch(room);
        const humans = room.seats.filter(s => !s.isBot);
        if (humans.length && humans.every(s => room.rematchVotes.has(s.token))) {
          startGame(room);
        }
      } else {
        return err(res, 404, 'unknown_action');
      }
      return reply();
    }

    /* ----- tournament ----- */
    if (p.startsWith('/api/tournament/')) {
      if (!S().features.tournament) return err(res, 403, 'tournament_disabled');
      if (p === '/api/tournament/state' && req.method === 'GET') {
        const t = tournaments.get(String(url.searchParams.get('code') || '').toUpperCase());
        if (!t) return err(res, 404, 'tournament_not_found');
        return sendJson(res, 200, { tournament: tournamentState(t, url.searchParams.get('token') || '') });
      }
      const body = await readBody(req);
      const player = getPlayer(body.token, body.profile);
      if (!player) return err(res, 400, 'bad_token');
      if (isBanned(player)) return bannedReply(res, player);
      if (p === '/api/tournament/create') {
        const size = [4, 8, 16].includes(body.size) ? body.size : 4;
        let code;
        do { code = randCode(5); } while (tournaments.has(code) || rooms.has(code));
        const t = {
          code, size, status: 'lobby', hostToken: player.token, createdAt: Date.now(),
          players: [{
            token: player.token, code: player.code, name: player.name, avatar: player.avatar,
            photo: player.adminPhoto || player.photo || null, isBot: false, withdrawn: false,
          }],
          rounds: [], champion: null,
        };
        tournaments.set(code, t);
        return sendJson(res, 200, { tournament: tournamentState(t, player.token) });
      }
      const t = tournaments.get(String(body.code || '').toUpperCase().trim());
      if (!t) return err(res, 404, 'tournament_not_found');
      if (p === '/api/tournament/join') {
        if (t.status !== 'lobby') return err(res, 409, 'already_started');
        if (t.players.some(x => x.token === player.token)) {
          return sendJson(res, 200, { tournament: tournamentState(t, player.token) });
        }
        if (t.players.length >= t.size) return err(res, 409, 'tournament_full');
        t.players.push({
          token: player.token, code: player.code, name: player.name, avatar: player.avatar,
          photo: player.adminPhoto || player.photo || null, isBot: false, withdrawn: false,
        });
        return sendJson(res, 200, { tournament: tournamentState(t, player.token) });
      }
      if (p === '/api/tournament/start') {
        if (t.hostToken !== player.token) return err(res, 403, 'host_only');
        if (t.status !== 'lobby') return err(res, 409, 'already_started');
        while (t.players.length < t.size) {
          botCounter++;
          t.players.push({
            token: 'bot-t-' + botCounter + '-' + crypto.randomBytes(3).toString('hex'),
            code: null, name: BOT_NAMES[botCounter % BOT_NAMES.length] + ' 🤖',
            avatar: AVATARS[botCounter % AVATARS.length], photo: null, isBot: true, withdrawn: false,
          });
        }
        t.status = 'playing';
        createTournamentRound(t, t.players.map((x, i) => i));
        advanceTournament(t);
        return sendJson(res, 200, { tournament: tournamentState(t, player.token) });
      }
      if (p === '/api/tournament/withdraw') {
        const idx = t.players.findIndex(x => x.token === player.token);
        if (idx < 0) return err(res, 403, 'not_in_tournament');
        if (t.status === 'lobby') {
          t.players.splice(idx, 1);
          if (!t.players.some(x => !x.isBot)) tournaments.delete(t.code);
          else if (t.hostToken === player.token) t.hostToken = t.players.find(x => !x.isBot).token;
          return sendJson(res, 200, { ok: true });
        }
        if (t.status === 'playing') {
          t.players[idx].withdrawn = true;
          const round = t.rounds[t.rounds.length - 1] || [];
          const m = round.find(x => x.winner === null && (x.a === idx || x.b === idx));
          if (m) {
            // in a match: forfeit it, opponent advances
            m.winner = m.a === idx ? m.b : m.a;
            if (m.roomCode && rooms.has(m.roomCode)) rooms.delete(m.roomCode);
            advanceTournament(t);
          } else {
            // waiting between rounds: a bot replaces the player
            botCounter++;
            t.players[idx] = {
              token: 'bot-t-' + botCounter + '-' + crypto.randomBytes(3).toString('hex'),
              code: null, name: BOT_NAMES[botCounter % BOT_NAMES.length] + ' 🤖',
              avatar: AVATARS[botCounter % AVATARS.length], photo: null, isBot: true, withdrawn: false,
            };
          }
        }
        return sendJson(res, 200, { ok: true, tournament: tournamentState(t, player.token) });
      }
      return err(res, 404, 'not_found');
    }

    const roomAdminView = r => ({
      code: r.code, mode: r.mode, status: r.status, size: r.size,
      players: r.seats.map(x => x.name), private: r.private, createdAt: r.createdAt,
      spectators: r.spectators.size, tournamentRef: r.tournamentRef || null,
      locked: !!r.locked, hasPassword: !!r.password, lastActivity: r.lastActivity,
      seats: r.seats.map(x => ({
        name: x.name, isBot: !!x.isBot, host: !!x.host,
        playerNo: x.isBot ? null : (x.playerNo || null),
        username: x.isBot ? null : (x.username || null),
      })),
    });
    const cancelTournament = code => {
      const t = tournaments.get(String(code || '').toUpperCase().trim());
      if (!t) return false;
      tournaments.delete(t.code);
      for (const [rc, r] of [...rooms.entries()]) if (r.tournamentRef === t.code) rooms.delete(rc);
      return true;
    };
    /* ----- admin ----- */
    if (p === '/api/admin/login' && req.method === 'POST') {
      const body = await readBody(req);
      if (!ADMIN_PASSWORD) return err(res, 503, 'admin_not_configured');
      if (body.password !== ADMIN_PASSWORD) return err(res, 401, 'wrong_password');
      const token = crypto.randomBytes(24).toString('hex');
      adminSessions.add(token);
      return sendJson(res, 200, { token });
    }
    if (p.startsWith('/api/admin/')) {
      if (!isAdmin(req)) return err(res, 401, 'unauthorized');
      const adminPlayers = () => Object.values(db.players).map(pl => {
        ensurePlayerFields(pl);
        return {
          token: pl.token, code: pl.code, username: pl.username || null, name: pl.name,
          playerNo: shownPlayerNo(pl), avatar: pl.avatar, avatarUrl: avatarUrl(pl.avatar),
          hasPhoto: !!pl.photo, hasAdminPhoto: !!pl.adminPhoto, canUploadPhoto: !!pl.canUploadPhoto,
          photo: pl.adminPhoto || pl.photo || null,
          coins: pl.coins, gems: pl.gems || 0, wins: pl.wins, games: pl.games, level: levelOf(pl), xp: pl.xp || 0,
          owned: pl.owned || [], equipped: pl.equipped, frame: (pl.equipped && pl.equipped.frame) || null, vip: isVip(pl), vipUntil: pl.vipUntil || 0, vipColor: pl.vipColor || '#ffd700',
          moderator: !!pl.moderator, nameChanged: !!pl.nameChanged, ban: isBanned(pl) ? pl.ban : null,
          giftsReceived: pl.giftsReceived || {}, giftsSent: pl.giftsSent || 0,
          lastSeen: pl.lastSeen, online: Date.now() - (pl.onlineAt || 0) < 45000,
        };
      }).sort((a, b) => b.lastSeen - a.lastSeen);
      const adminRooms = () => [...rooms.values()].map(roomAdminView);
      if (p === '/api/admin/state' && req.method === 'GET') {
        return sendJson(res, 200, {
          settings: S(), catalog: catalog(),
          stats: {
            ...db.stats, visitorCount: visitorCount(), onlineCount: onlineCount(),
            players: Object.keys(db.players).length, rooms: rooms.size,
          },
          players: adminPlayers(), rooms: adminRooms(),
          reports: db.reports.slice(0, 200),
          tournaments: [...tournaments.values()].map(t => tournamentState(t, '')),
          winners: db.winners,
        });
      }
      if (p === '/api/admin/backup' && req.method === 'GET') {
        return sendJson(res, 200, {
          backup: {
            settings: db.settings, players: db.players, stats: db.stats,
            reports: db.reports, winners: db.winners, visitorTokens: db.visitorTokens, nextPlayerNo: db.nextPlayerNo,
            exportedAt: Date.now(),
          },
        });
      }
      const body = await readBody(req, 20 * 1024 * 1024); // announcement video up to ~12MB
      if (p === '/api/admin/settings') {
        if (!isPlain(body.settings)) return err(res, 400, 'bad_settings');
        if (isPlain(body.settings.announcement)) {
          body.settings.announcement = sanitizeAnnouncement(body.settings.announcement);
          body.settings.announcement.updatedAt = Date.now();
        }
        db.settings = deepMerge(db.settings, body.settings);
        saveDb();
        return sendJson(res, 200, { settings: S() });
      }
      if (p === '/api/admin/player') {
        const pl = db.players[body.token];
        if (!pl) return err(res, 404, 'player_not_found');
        ensurePlayerFields(pl);
        const amt = parseInt(body.amount, 10) || 0;
        switch (body.action) {
          case 'coins': pl.coins = Math.max(0, pl.coins + amt); break;
          case 'setCoins': pl.coins = Math.max(0, amt); break;
          case 'gems': if(!pl.username) return err(res,400,'gems_registered_only'); pl.gems = Math.max(0, (pl.gems || 0) + amt); break;
          case 'setGems': if(!pl.username) return err(res,400,'gems_registered_only'); pl.gems = Math.max(0, amt); break;
          case 'grantXp': pl.xp = Math.max(0, (pl.xp || 0) + amt); break;
          case 'setLevel': { const lv = Math.max(1, amt || 1); pl.xp = 100 * (lv - 1) * (lv - 1); break; }
          case 'reset':
            pl.coins = S().game.startingCoins; pl.gems = 0; pl.wins = 0; pl.games = 0; pl.xp = 0;
            pl.stats = { captures: 0, homes: 0, tournamentWins: 0, challengeWins: 0 };
            pl.weeklyPoints = 0; pl.seasonPoints = 0;
            break;
          case 'clearPhoto': pl.photo = null; refreshSeats(pl); break;
          case 'setPhoto':
            if (!validPhoto(body.photo)) return err(res, 400, 'bad_photo');
            pl.adminPhoto = body.photo; refreshSeats(pl); break;
          case 'deleteAdminPhoto': pl.adminPhoto = null; refreshSeats(pl); break;
          case 'grantUpload': pl.canUploadPhoto = true; break;
          case 'revokeUpload':
            pl.canUploadPhoto = false;
            if (body.deletePhoto) { pl.photo = null; refreshSeats(pl); }
            break;
          case 'grantItem':
            if (catalog().some(i => i.id === body.itemId) && !pl.owned.includes(body.itemId)) pl.owned.push(body.itemId);
            break;
          case 'grantVip': {
            const days = parseInt(body.days, 10);
            pl.vipUntil = Math.max(Date.now(), pl.vipUntil || 0) + (days > 0 ? days : 3650) * 86400000;
            refreshSeats(pl); break;
          }
          case 'revokeVip': pl.vipUntil = 0; refreshSeats(pl); break;
          case 'ban':
            pl.ban = {
              until: body.permanent ? null : Date.now() + Math.max(1, parseInt(body.hours, 10) || 24) * 3600000,
              reason: String(body.reason || '').slice(0, 200),
            };
            break;
          case 'unban': pl.ban = null; break;
          case 'delete': delete db.players[body.token]; break;
          case 'resetPassword':
            if (!pl.username) return err(res, 400, 'not_registered');
            if (!validPassword(body.password)) return err(res, 400, 'bad_password');
            pl.passSalt = crypto.randomBytes(16).toString('hex');
            pl.passHash = hashPassword(body.password, pl.passSalt);
            break;
          case 'rename': {
            const nm = String(body.name || '').trim().slice(0, 24);
            if (pl.username) {
              if (!validUsername(nm)) return err(res, 400, 'bad_username');
              const clash = Object.values(db.players).some(x => x !== pl && x.username &&
                x.username.toLowerCase() === nm.toLowerCase());
              if (clash) return err(res, 409, 'username_taken');
              pl.username = nm; pl.name = nm; // admin change: nameChanged stays as-is (locked if used)
            } else {
              if (nm.length < 2) return err(res, 400, 'bad_username');
              pl.name = nm;
            }
            refreshSeats(pl); break;
          }
          case 'makeModerator': pl.moderator = true; break;
          case 'revokeModerator': pl.moderator = false; break;
          default: return err(res, 400, 'bad_action');
        }
        saveDb();
        return sendJson(res, 200, { ok: true });
      }
      if (p === '/api/admin/gift') {
        let targets;
        if (body.target === 'all') targets = Object.values(db.players);
        else if (body.target === 'allVip') targets = Object.values(db.players).filter(pl => isVip(pl));
        else targets = db.players[body.target] ? [db.players[body.target]] : [];
        if (!targets.length) return err(res, 404, 'no_targets');
        const gift = (S().gifts || []).find(g => g.id === body.giftId);
        targets.forEach(pl => {
          ensurePlayerFields(pl);
          if (body.coins) pl.coins = Math.max(0, pl.coins + (parseInt(body.coins, 10) || 0));
          if (body.gems && pl.username) pl.gems = Math.max(0, (pl.gems || 0) + (parseInt(body.gems, 10) || 0));
          if (body.xp) xpGain(pl, Math.max(0, parseInt(body.xp, 10) || 0));
          if (gift) pl.giftsReceived[gift.id] = (pl.giftsReceived[gift.id] || 0) + 1;
          if (body.itemId && catalog().some(i => i.id === body.itemId) && !pl.owned.includes(body.itemId)) {
            pl.owned.push(body.itemId);
          }
        });
        saveDb();
        return sendJson(res, 200, { ok: true, count: targets.length });
      }
      if (p === '/api/admin/room/close') {
        rooms.delete(String(body.code || '').toUpperCase());
        return sendJson(res, 200, { ok: true });
      }
      if (p === '/api/admin/room/kick') {
        const room = rooms.get(String(body.code || '').toUpperCase());
        if (!room) return err(res, 404, 'room_not_found');
        const to = parseInt(body.seatIdx, 10);
        if (!room.seats[to]) return err(res, 400, 'bad_target');
        if (room.status === 'lobby') room.seats.splice(to, 1);
        else {
          const target = room.seats[to];
          refundGem(room, to);
          target.isBot = true; target.takenOver = false;
          target.token = 'bot-kicked-' + crypto.randomBytes(3).toString('hex'); target.code = null;
        }
        touch(room);
        return sendJson(res, 200, { ok: true });
      }
      if (p === '/api/admin/tournament/cancel') {
        if (!cancelTournament(body.code)) return err(res, 404, 'tournament_not_found');
        return sendJson(res, 200, { ok: true });
      }
      if (p === '/api/admin/report') {
        const report = db.reports.find(r => r.id === body.id);
        if (!report) return err(res, 404, 'report_not_found');
        if (body.action === 'warn') {
          const pl = db.players[report.reportedToken];
          if (pl) { ensurePlayerFields(pl); pl.warnings = (pl.warnings || 0) + 1; }
          report.status = 'warned';
        } else if (body.action === 'ban') {
          const pl = db.players[report.reportedToken];
          if (pl) {
            ensurePlayerFields(pl);
            pl.ban = { until: Date.now() + Math.max(1, parseInt(body.hours, 10) || 24) * 3600000, reason: 'بلاغ: ' + report.reason };
          }
          report.status = 'banned';
        } else report.status = 'ignored';
        saveDb();
        return sendJson(res, 200, { ok: true });
      }
      if (p === '/api/admin/customItem') {
        const item = body.item;
        if (!isPlain(item) || !item.id || !['dice', 'board', 'frame', 'piece'].includes(item.type)) {
          return err(res, 400, 'bad_item');
        }
        const clean = {
          id: String(item.id).slice(0, 60), type: item.type,
          name: String(item.name || item.id).slice(0, 60), icon: String(item.icon || '⭐').slice(0, 8),
          image: typeof item.image === 'string' && item.image.length <= 190000 ? item.image : null,
          colors: Array.isArray(item.colors) ? item.colors.slice(0, 6) : null,
          level: Math.max(1, parseInt(item.level, 10) || 1),
          coins: Math.max(0, parseInt(item.coins, 10) || 0),
          vipOnly: !!item.vipOnly,
        };
        const list = S().customItems || (S().customItems = []);
        const i = list.findIndex(x => x.id === clean.id);
        if (i >= 0) list[i] = clean; else list.push(clean);
        saveDb();
        return sendJson(res, 200, { ok: true, catalog: catalog() });
      }
      if (p === '/api/admin/customItem/delete') {
        S().customItems = (S().customItems || []).filter(x => x.id !== body.id);
        saveDb();
        return sendJson(res, 200, { ok: true, catalog: catalog() });
      }
      if (p === '/api/admin/restore') {
        const b = body.backup;
        if (!isPlain(b)) return err(res, 400, 'bad_backup');
        db.settings = deepMerge(DEFAULT_SETTINGS, b.settings || {});
        db.players = isPlain(b.players) ? b.players : {};
        db.stats = { gamesPlayed: 0, roomsCreated: 0, ...(b.stats || {}) };
        db.reports = Array.isArray(b.reports) ? b.reports : [];
        db.winners = Array.isArray(b.winners) ? b.winners : [];
        db.visitorTokens = isPlain(b.visitorTokens) ? b.visitorTokens : {};
        db.nextPlayerNo = Number.isInteger(b.nextPlayerNo) && b.nextPlayerNo > 0 ? b.nextPlayerNo : 1;
        migratePlayerNos();
        saveDb();
        return sendJson(res, 200, { ok: true });
      }
      if (p === '/api/admin/reset') {
        db = freshDb();
        rooms.clear(); queue.length = 0; queueResults.clear(); tournaments.clear();
        saveDb();
        return sendJson(res, 200, { ok: true });
      }
      if (p === '/api/admin/weekly/reset') {
        const rp = riyadhParts();
        Object.values(db.players).forEach(pl => { ensurePlayerFields(pl); pl.weeklyPoints = 0; pl.weeklyWeek = rp.week; });
        saveDb();
        return sendJson(res, 200, { ok: true });
      }
      if (p === '/api/admin/season/reset') {
        const rp = riyadhParts();
        Object.values(db.players).forEach(pl => {
          ensurePlayerFields(pl); pl.seasonPoints = 0; pl.seasonClaimed = []; pl.seasonMonth = rp.month;
        });
        saveDb();
        return sendJson(res, 200, { ok: true });
      }
      return err(res, 404, 'not_found');
    }

    /* ----- moderator (مشرف) ----- */
    if (p.startsWith('/api/mod/')) {
      const body = await readBody(req);
      const mod = db.players[body.token] ? ensurePlayerFields(db.players[body.token]) : null;
      if (!mod || !mod.moderator) return err(res, 403, 'moderator_only');
      if (isBanned(mod)) return bannedReply(res, mod);
      if (p === '/api/mod/state') {
        return sendJson(res, 200, {
          players: Object.values(db.players).map(pl => {
            ensurePlayerFields(pl);
            return {
              token: pl.token, code: pl.code, username: pl.username || null, name: pl.name,
              playerNo: shownPlayerNo(pl), avatar: pl.avatar, avatarUrl: avatarUrl(pl.avatar), photo: pl.adminPhoto || pl.photo || null, hasPhoto: !!(pl.adminPhoto || pl.photo), frame: (pl.equipped && pl.equipped.frame) || null, equipped: pl.equipped, vipColor: pl.vipColor || '#ffd700',
              coins: pl.coins, gems: pl.gems || 0, wins: pl.wins, games: pl.games, level: levelOf(pl),
              vip: isVip(pl), moderator: !!pl.moderator, ban: isBanned(pl) ? pl.ban : null,
              lastSeen: pl.lastSeen, online: Date.now() - (pl.onlineAt || 0) < 45000,
            };
          }).sort((a, b) => b.lastSeen - a.lastSeen),
          rooms: [...rooms.values()].map(roomAdminView),
          tournaments: [...tournaments.values()].map(t => tournamentState(t, '')),
          reports: db.reports.slice(0, 200),
        });
      }
      if (p === '/api/mod/ban') {
        const pl = db.players[body.targetToken] || findByCode(body.targetToken);
        if (!pl) return err(res, 404, 'player_not_found');
        ensurePlayerFields(pl);
        if (pl.moderator) return err(res, 403, 'cannot_ban_moderator');
        const hours = Math.min(168, Math.max(1, parseInt(body.hours, 10) || 24));
        pl.ban = { until: Date.now() + hours * 3600000, reason: String(body.reason || '').slice(0, 200) };
        saveDb();
        return sendJson(res, 200, { ok: true });
      }
      if (p === '/api/mod/unban') {
        const pl = db.players[body.targetToken] || findByCode(body.targetToken);
        if (!pl) return err(res, 404, 'player_not_found');
        ensurePlayerFields(pl);
        pl.ban = null;
        saveDb();
        return sendJson(res, 200, { ok: true });
      }
      if (p === '/api/mod/room/close') {
        rooms.delete(String(body.code || '').toUpperCase());
        return sendJson(res, 200, { ok: true });
      }
      if (p === '/api/mod/room/kick') {
        const room = rooms.get(String(body.code || '').toUpperCase());
        if (!room) return err(res, 404, 'room_not_found');
        const to = parseInt(body.seatIdx, 10);
        if (!room.seats[to]) return err(res, 400, 'bad_target');
        if (room.status === 'lobby') room.seats.splice(to, 1);
        else {
          const target = room.seats[to];
          refundGem(room, to);
          target.isBot = true; target.takenOver = false;
          target.token = 'bot-kicked-' + crypto.randomBytes(3).toString('hex'); target.code = null;
        }
        touch(room);
        return sendJson(res, 200, { ok: true });
      }
      if (p === '/api/mod/tournament/cancel') {
        if (!cancelTournament(body.code)) return err(res, 404, 'tournament_not_found');
        return sendJson(res, 200, { ok: true });
      }
      if (p === '/api/mod/report') {
        const report = db.reports.find(r => r.id === body.id);
        if (!report) return err(res, 404, 'report_not_found');
        if (body.action === 'warn') {
          const pl = db.players[report.reportedToken];
          if (pl) { ensurePlayerFields(pl); pl.warnings = (pl.warnings || 0) + 1; }
          report.status = 'warned';
        } else if (body.action === 'ban') {
          const pl = db.players[report.reportedToken];
          if (pl && !ensurePlayerFields(pl).moderator) {
            const hours = Math.min(168, Math.max(1, parseInt(body.hours, 10) || 24));
            pl.ban = { until: Date.now() + hours * 3600000, reason: 'بلاغ: ' + report.reason };
          }
          report.status = 'banned';
        } else report.status = 'ignored';
        saveDb();
        return sendJson(res, 200, { ok: true });
      }
      return err(res, 404, 'not_found');
    }

    return err(res, 404, 'not_found');
  } catch (e) {
    if (e && e.status === 413) return err(res, 413, 'too_large');
    console.error(e);
    return err(res, 500, 'server_error');
  }
});
initDb().then(() => {
  server.listen(PORT, () => console.log('Ludo ZE يعمل على المنفذ ' + PORT));
});
