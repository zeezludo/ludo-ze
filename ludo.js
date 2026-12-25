'use strict';
/* Ludo ZE engine — pure, server-authoritative rules. No dependencies.
   Token progress per player: -1 = base, 0..50 = main loop (0 = own start square, 50 = home-entry arrow square),
   51..55 = home column, 56 = finished (exact roll required).
   Options: tokensPerPlayer 2|4 (quick mode: extra tokens pre-finished),
   teams (seats 0&2 vs 1&3, teammates never capture each other),
   goldenCells (landing on a golden square grants an extra roll),
   barriers (constitution: 2+ tokens of one colour on a square form a barrier —
   opponents cannot pass through it, land on it, or capture it; the owner breaks
   it by moving one token; a teammate's barrier is friendly/passable).
   Start squares are safe stars, so exiting onto an opponent there never captures
   (constitution art.16: safe square = no kill). Exiting onto your OWN token on
   the start square is illegal. No legal move = turn passes (no extra roll). */
const COLORS = ['red', 'green', 'yellow', 'blue'];
const START_OFFSET = { red: 0, green: 13, yellow: 26, blue: 39 };
const SAFE_CELLS = new Set([0, 8, 13, 21, 26, 34, 39, 47]); // start squares + star cells
const GOLDEN_CELLS = [4, 17, 30, 43]; // absolute cells, none of them safe
const FINISH = 56;

function absCell(color, progress) {
  if (progress < 0 || progress > 50) return null;
  return (START_OFFSET[color] + progress) % 52;
}
function isSafeAbs(abs) { return SAFE_CELLS.has(abs); }
function isGoldenAbs(abs) { return GOLDEN_CELLS.includes(abs); }

function createGame(seatCount, opts) {
  opts = opts || {};
  const tokensPerPlayer = opts.tokensPerPlayer === 2 ? 2 : 4;
  const teams = !!opts.teams;
  const goldenCells = !!opts.goldenCells;
  const barriers = opts.barriers !== false;
  // seat colors: 2P = red vs yellow (opposite), 3P = red/green/yellow, 4P = all
  const colorSets = { 2: ['red', 'yellow'], 3: ['red', 'green', 'yellow'], 4: COLORS.slice() };
  const colors = colorSets[seatCount] || COLORS.slice();
  return {
    seats: colors.map((color, i) => ({
      color,
      tokens: tokensPerPlayer === 2 ? [-1, -1, FINISH, FINISH] : [-1, -1, -1, -1],
      rank: null,
      forfeited: false,
      shield: false,
      team: teams ? i % 2 : null,
      nearFinishAnnounced: false,
    })),
    turn: 0, phase: 'roll', dice: null, sixCount: 0, legal: [], rollSeq: 0,
    sixBeforeRoll: 0, gemWindow: null, // 💎 gem reroll decision window (server-held)
    rankings: [], lastEvent: null, moveCount: 0, done: false,
    rankTop: 1, rankBottom: colors.length,
    tokensPerPlayer, teams, goldenCells, goldenCellList: GOLDEN_CELLS.slice(), barriers,
  };
}

function homeCount(seat) { return seat.tokens.filter(p => p === FINISH).length; }

/* Absolute cells holding an opponent barrier (2+ tokens of one colour).
   Teammates' stacks are friendly and never block. */
function barrierCells(state, seatIdx) {
  const set = new Set();
  if (state.barriers === false) return set;
  state.seats.forEach((other, oi) => {
    if (oi === seatIdx || other.forfeited || other.rank) return;
    if (sameTeam(state, seatIdx, oi)) return;
    const counts = {};
    other.tokens.forEach(p => {
      if (p >= 0 && p <= 50) { const a = absCell(other.color, p); counts[a] = (counts[a] || 0) + 1; }
    });
    Object.keys(counts).forEach(a => { if (counts[a] >= 2) set.add(Number(a)); });
  });
  return set;
}

function legalMoves(state, seatIdx, dice) {
  const seat = state.seats[seatIdx];
  if (!seat || seat.rank || seat.forfeited) return [];
  const barriers = barrierCells(state, seatIdx);
  const startAbs = absCell(seat.color, 0);
  const ownOnStart = seat.tokens.some(p => p === 0);
  const out = [];
  seat.tokens.forEach((p, i) => {
    if (p === FINISH) return;
    if (p === -1) {
      // exit only on six, never onto own token on start, never onto a barrier
      if (dice === 6 && !ownOnStart && !barriers.has(startAbs)) out.push(i);
      return;
    }
    if (p + dice > FINISH) return; // exact roll home; overshoot illegal
    // barrier: cannot pass through or land on an opponent barrier
    for (let step = 1; step <= dice; step++) {
      const prog = p + step;
      if (prog > 50) break;
      if (barriers.has(absCell(seat.color, prog))) return;
    }
    out.push(i);
  });
  return out;
}

function activeSeats(state) {
  return state.seats.map((s, i) => i).filter(i => !state.seats[i].rank && !state.seats[i].forfeited);
}
function nextTurn(state, from) {
  const n = state.seats.length;
  for (let k = 1; k <= n; k++) {
    const i = (from + k) % n;
    if (!state.seats[i].rank && !state.seats[i].forfeited) return i;
  }
  return from;
}
function checkEnd(state) {
  const active = activeSeats(state);
  if (active.length <= 1) {
    if (active.length === 1 && !state.seats[active[0]].rank) {
      state.seats[active[0]].rank = state.rankTop;
    }
    if (state.seats.every(s => s.rank)) {
      state.rankings = state.seats.map((s, i) => i).sort((a, b) => state.seats[a].rank - state.seats[b].rank);
    }
    state.done = true; state.phase = 'done'; state.legal = [];
    return true;
  }
  return false;
}
function sameTeam(state, a, b) {
  return !!(state.teams && state.seats[a] && state.seats[b] &&
    state.seats[a].team !== null && state.seats[a].team === state.seats[b].team);
}

/* Silent pass (turn timeout): skip roll/move, hand over to next active seat. */
function passTurn(state) {
  if (state.done) return { error: 'game_done' };
  const seatIdx = state.turn;
  state.sixCount = 0; state.legal = []; state.dice = null; state.phase = 'roll'; state.gemWindow = null;
  state.turn = nextTurn(state, seatIdx);
  state.lastEvent = { type: 'timeout', seat: seatIdx, captured: [], shieldBlocked: [], golden: false, punchEligible: false, nearFinish: null };
  return state.lastEvent;
}

/* Roll the dice for the current player. Returns event object. */
function applyRoll(state, dice) {
  if (state.done || state.phase !== 'roll') return { error: 'not_roll_phase' };
  state.sixBeforeRoll = state.sixCount || 0; // chain before this roll (💎 reroll replaces it)
  state.gemWindow = null;
  state.dice = dice;
  state.rollSeq = (state.rollSeq || 0) + 1; // every roll is a new dice, even 6 after 6
  const seatIdx = state.turn;
  if (dice === 6) state.sixCount++; else state.sixCount = 0;
  const base = { seat: seatIdx, dice, rollSeq: state.rollSeq, sixCount: state.sixCount, captured: [], shieldBlocked: [], golden: false, punchEligible: false, nearFinish: null, tokenHome: false, playerFinished: false };
  if (state.sixCount >= 3) {
    // three consecutive sixes: turn forfeited, no move
    state.sixCount = 0; state.legal = [];
    state.lastEvent = { ...base, type: 'three_sixes' };
    state.turn = nextTurn(state, seatIdx); state.phase = 'roll';
    return state.lastEvent;
  }
  state.legal = legalMoves(state, seatIdx, dice);
  if (state.legal.length === 0) {
    state.lastEvent = { ...base, type: 'no_move' };
    // constitution: no legal move -> turn passes (even on a six; no infinite rolls)
    state.turn = nextTurn(state, seatIdx); state.phase = 'roll'; state.sixCount = 0;
    return state.lastEvent;
  }
  state.phase = 'move';
  state.lastEvent = { ...base, type: 'rolled' };
  return state.lastEvent;
}

/* 💎 Gem reroll: AFTER seeing the roll and BEFORE moving, spend a gem to
   replace the dice with a fresh roll. The replaced roll does not count:
   the six-chain is recomputed from before the original roll, so a rerolled
   6 is a normal six (extra roll after the move) and a reroll into a third
   consecutive six still cancels the turn. Also valid from the held
   no-move / three-sixes window (phase 'move' with no legal tokens). */
function applyReroll(state, dice) {
  if (state.done || state.phase !== 'move') return { error: 'not_move_phase' };
  const seatIdx = state.turn;
  const prevDice = state.dice;
  state.dice = dice;
  state.rollSeq = (state.rollSeq || 0) + 1;
  state.gemWindow = null;
  state.sixCount = dice === 6 ? (state.sixBeforeRoll || 0) + 1 : 0;
  const base = { seat: seatIdx, dice, prevDice, gemReroll: true, rollSeq: state.rollSeq, sixCount: state.sixCount, captured: [], shieldBlocked: [], golden: false, punchEligible: false, nearFinish: null, tokenHome: false, playerFinished: false };
  if (state.sixCount >= 3) {
    state.sixCount = 0; state.legal = [];
    state.lastEvent = { ...base, type: 'three_sixes' };
    state.turn = nextTurn(state, seatIdx); state.phase = 'roll';
    return state.lastEvent;
  }
  state.legal = legalMoves(state, seatIdx, dice);
  if (state.legal.length === 0) {
    state.lastEvent = { ...base, type: 'no_move' };
    state.turn = nextTurn(state, seatIdx); state.phase = 'roll'; state.sixCount = 0;
    return state.lastEvent;
  }
  state.phase = 'move';
  state.lastEvent = { ...base, type: 'rolled' };
  return state.lastEvent;
}

/* Move token tokenIdx for current player using state.dice. */
function applyMove(state, tokenIdx) {
  tokenIdx = Number(tokenIdx);
  if (state.done || state.phase !== 'move') return { error: 'not_move_phase' };
  if (!state.legal.includes(tokenIdx)) return { error: 'illegal_move' };
  const seatIdx = state.turn, seat = state.seats[seatIdx], dice = state.dice;
  state.gemWindow = null;
  const from = seat.tokens[tokenIdx];
  const to = from === -1 ? 0 : from + dice;
  seat.tokens[tokenIdx] = to;
  state.moveCount++;
  const captured = [];
  const shieldBlocked = [];
  let punchEligible = false;
  const abs = absCell(seat.color, to);
  if (abs !== null && !isSafeAbs(abs)) {
    state.seats.forEach((other, oi) => {
      if (oi === seatIdx || other.forfeited || other.rank) return;
      if (sameTeam(state, seatIdx, oi)) return; // teammates never capture each other
      const victims = [];
      other.tokens.forEach((p, ti) => {
        if (p >= 0 && p <= 50 && absCell(other.color, p) === abs) victims.push({ ti, progress: p });
      });
      if (!victims.length) return;
      if (other.shield) {
        // shield absorbs the capture attempt once
        other.shield = false;
        shieldBlocked.push(oi);
        return;
      }
      victims.forEach(v => {
        other.tokens[v.ti] = -1;
        captured.push({ seat: oi, token: v.ti, progress: v.progress });
        if (v.progress >= 45 && v.progress <= 50) punchEligible = true;
      });
    });
  }
  const golden = !!(state.goldenCells && abs !== null && isGoldenAbs(abs) && !isSafeAbs(abs));
  const tokenHome = to === FINISH;
  let playerFinished = false;
  if (seat.tokens.every(p => p === FINISH) && !seat.rank) {
    seat.rank = state.rankTop++;
    if (!state.rankings.includes(seatIdx)) state.rankings.push(seatIdx);
    playerFinished = true;
  }
  let nearFinish = null;
  const need = (state.tokensPerPlayer || 4) - 1;
  if (!playerFinished && !seat.nearFinishAnnounced && homeCount(seat) >= need) {
    seat.nearFinishAnnounced = true;
    nearFinish = seatIdx;
  }
  const extraRoll = !playerFinished && (dice === 6 || captured.length > 0 || tokenHome || golden);
  const ev = {
    type: 'moved', seat: seatIdx, token: tokenIdx, from, to, dice,
    captured, shieldBlocked, golden, punchEligible, nearFinish,
    tokenHome, playerFinished, extraRoll, sixCount: state.sixCount,
    rollSeq: state.rollSeq || 0,
  };
  state.lastEvent = ev;
  state.legal = [];
  if (checkEnd(state)) return ev;
  const extra = extraRoll;
  if (extra) {
    state.phase = 'roll'; // same player rolls again (sixCount kept for sixes)
    if (dice !== 6) state.sixCount = 0;
  } else {
    state.sixCount = 0;
    state.turn = nextTurn(state, seatIdx);
    state.phase = 'roll';
  }
  return ev;
}

function forfeit(state, seatIdx) {
  const seat = state.seats[seatIdx];
  if (!seat || seat.rank || seat.forfeited || state.done) return { error: 'cannot_forfeit' };
  seat.forfeited = true;
  seat.tokens = seat.tokens.map(p => (p === FINISH ? p : -1));
  state.lastEvent = { type: 'forfeit', seat: seatIdx, captured: [], shieldBlocked: [], golden: false, punchEligible: false, nearFinish: null };
  seat.rank = state.rankBottom--; // last among those not yet ranked
  if (checkEnd(state)) {
    state.rankings = state.seats.map((s, i) => i).sort((a, b) => state.seats[a].rank - state.seats[b].rank);
    return state.lastEvent;
  }
  if (state.turn === seatIdx) {
    state.turn = nextTurn(state, seatIdx); state.phase = 'roll'; state.legal = []; state.sixCount = 0; state.dice = null;
  }
  return state.lastEvent;
}

/* Bot move choice. difficulty: 'easy' | 'medium' ('normal') | 'hard' */
function chooseBotMove(state, seatIdx, dice, difficulty, rng) {
  const legal = legalMoves(state, seatIdx, dice);
  if (!legal.length) return null;
  if (difficulty === 'normal') difficulty = 'medium';
  if (!['easy', 'medium', 'hard'].includes(difficulty)) difficulty = 'medium';
  const rand = rng || Math.random;
  if (difficulty === 'easy' && rand() < 0.6) return legal[Math.floor(rand() * legal.length)];
  const seat = state.seats[seatIdx];
  let best = legal[0], bestScore = -Infinity;
  for (const ti of legal) {
    const from = seat.tokens[ti];
    const to = from === -1 ? 0 : from + dice;
    let score = rand() * (difficulty === 'hard' ? 2 : 8);
    if (from === -1) score += 30;                       // leave base
    if (to === FINISH) score += 45;                     // finish a token
    if (to >= 51 && to < FINISH) score += 18;           // enter home column (safe)
    const abs = absCell(seat.color, to);
    if (abs !== null) {
      if (isSafeAbs(abs)) score += 16;                  // land on safety
      if (state.goldenCells && isGoldenAbs(abs)) score += 20; // extra roll
      // capture? (never a teammate; a shielded seat blocks it)
      if (!isSafeAbs(abs)) {
        state.seats.forEach((other, oi) => {
          if (oi === seatIdx || sameTeam(state, seatIdx, oi)) return;
          other.tokens.forEach(p => {
            if (p >= 0 && p <= 50 && absCell(other.color, p) === abs) {
              score += other.shield ? -10 : 55;
            }
          });
        });
      }
      // danger: opponent within 6 behind landing cell (non-safe)
      if (!isSafeAbs(abs) && difficulty !== 'easy') {
        state.seats.forEach((other, oi) => {
          if (oi === seatIdx || sameTeam(state, seatIdx, oi)) return;
          other.tokens.forEach(p => {
            if (p >= 0 && p <= 50) {
              const d = (abs - absCell(other.color, p) + 52) % 52;
              if (d >= 1 && d <= 6) score -= difficulty === 'hard' ? 22 : 12;
            }
          });
        });
      }
    }
    // move a token that is currently in danger
    if (from >= 0 && from <= 50 && difficulty !== 'easy') {
      const curAbs = absCell(seat.color, from);
      if (!isSafeAbs(curAbs)) {
        state.seats.forEach((other, oi) => {
          if (oi === seatIdx || sameTeam(state, seatIdx, oi)) return;
          other.tokens.forEach(p => {
            if (p >= 0 && p <= 50) {
              const d = (curAbs - absCell(other.color, p) + 52) % 52;
              if (d >= 1 && d <= 6) score += 14;
            }
          });
        });
      }
    }
    score += to * 0.15; // slight preference for advanced tokens
    if (score > bestScore) { bestScore = score; best = ti; }
  }
  return best;
}

module.exports = {
  COLORS, START_OFFSET, SAFE_CELLS, GOLDEN_CELLS, FINISH,
  absCell, isSafeAbs, isGoldenAbs, createGame, legalMoves, barrierCells,
  applyRoll, applyReroll, applyMove, passTurn, forfeit, chooseBotMove, activeSeats, homeCount,
};
