// Bots de la pocha: fácil, medio y difícil.
//
// No hacen trampas: deciden solo con lo que vería una persona sentada en su sitio (infoFor):
// su mano, las cartas ya jugadas, el triunfo, lo que se ha pedido cada uno y las bazas que lleva.
//
// - fácil:   se pide a ojo (ases y triunfos altos), no recuerda lo jugado y a veces se despista.
// - medio:   valora la mano carta a carta (tabla pocha-pesos.json), cuenta las cartas que han salido y
//            juega con criterio: gana barato si necesita bazas y se quita las cartas altas si no.
// - difícil: imagina muchos repartos posibles que encajen con lo visto (quién ha fallado a qué, quién no
//            pudo montar, cuánto se pidió cada uno), juega cada opción hasta el final en todos ellos
//            y elige la que da más puntos de media.
//
// Las cartas se guardan como bits: por palo, un número de 10 bits (bit 0 = el dos, bit 9 = el as).
const { SUITS } = require('./cards');
const WEIGHTS = require('./pocha-pesos.json');

const LEVELS = ['facil', 'medio', 'dificil'];
const POW = { 1: 9, 12: 8, 11: 7, 10: 6, 7: 5, 6: 4, 5: 3, 4: 2, 3: 1, 2: 0 };
const RANK_OF = [2, 3, 4, 5, 6, 7, 10, 11, 12, 1];
const ALL = 1023;
const POPCOUNT = new Uint8Array(1024);
for (let i = 1; i < 1024; i++) POPCOUNT[i] = POPCOUNT[i >> 1] + (i & 1);
const hi = (m) => 31 - Math.clz32(m);
const lo = (m) => 31 - Math.clz32(m & -m);
const above = (p) => ALL & ~((2 << p) - 1);

const codeOf = (card) => SUITS.indexOf(card.s) * 10 + POW[card.r];
const idOf = (code) => `${SUITS[Math.floor(code / 10)]}-${RANK_OF[code % 10]}`;
const points = (bid, tricks) => (bid === tricks ? 10 + 5 * tricks : -5 * Math.abs(bid - tricks));
const rnd = Math.random;

// ---------- lo que sabe el bot ----------
function infoFor(g, seat) {
  const indio = g.handType === 'indio';
  return {
    seat,
    n: g.n,
    cards: g.cards,
    phase: g.phase,
    handType: g.handType,
    mano: g.mano,
    trump: g.trump ? SUITS.indexOf(g.trump) : -1,
    trumpCard: g.trumpCard && !g.trumpFromDealer ? codeOf(g.trumpCard) : -1,
    hand: indio ? null : g.hands[seat].map(codeOf),
    // En el indio se ven las cartas de los demás y no la propia
    others: indio ? g.hands.map((h, i) => (i === seat ? null : h.map(codeOf))) : null,
    played: g.played.map((t) => ({ seat: t.seat, card: codeOf(t.card) })),
    trick: g.trick.map((t) => ({ seat: t.seat, card: codeOf(t.card) })),
    handSizes: g.hands.map((h) => h.length),
    bids: g.bids.slice(),
    bidOrder: g.bidOrder.slice(),
    tricks: g.tricks.slice(),
    forbidden: g.phase === 'bidding' && seat === g.lastBidder() ? g.forbiddenBid() : null,
    legal: g.phase === 'playing' && !indio ? g.legalCards(seat).map(codeOf) : null,
    auctionOptions: g.phase === 'auction' ? g.auctionOptions() : null,
  };
}

// ---------- valoración de una mano (bazas que se esperan) ----------
// Pesos: 10 de triunfo, 10 de los demás palos, palos fallados con triunfo para fallar y constante
const FEATURES = 22;
function estimate(H, o, trump, w) {
  let e = w[21];
  const trumps = H[o + trump];
  for (let m = trumps; m; m &= m - 1) e += w[lo(m)];
  let voids = 0;
  for (let s = 0; s < 4; s++) {
    if (s === trump) continue;
    const m0 = H[o + s];
    if (!m0) voids++;
    for (let m = m0; m; m &= m - 1) e += w[10 + lo(m)];
  }
  return e + w[20] * Math.min(voids, POPCOUNT[trumps]);
}
const weightsFor = (n, cards) => WEIGHTS[`${n}-${cards}`];

function bidFromEstimate(e, cards, forbidden) {
  let v = Math.max(0, Math.min(cards, Math.round(e)));
  if (v === forbidden) {
    if (v === 0) v = 1;
    else if (v === cards) v = cards - 1;
    else v += e > v ? 1 : -1;
  }
  return v;
}

// ---------- mesa rápida para simular ----------
class Sim {
  constructor(n) {
    this.n = n;
    this.H = new Int32Array(n * 4);
    this.left = new Int32Array(n);
    this.bids = new Int32Array(n);
    this.won = new Int32Array(n);
    this.seen = new Int32Array(4); // cartas ya jugadas o a la vista
    this.L = new Int32Array(4);
  }

  resetTrick(turn) {
    this.turn = turn;
    this.count = 0;
    this.led = -1;
    this.winSeat = -1;
    this.winSuit = -1;
    this.winPow = -1;
  }

  // Mismas normas que Pocha.legalCards: asistir y montar, fallar y montar
  legal(p) {
    const { H, L, led, trump, winSuit, winPow } = this;
    const o = p * 4;
    if (this.count === 0) {
      for (let s = 0; s < 4; s++) L[s] = H[o + s];
      return L;
    }
    L[0] = 0; L[1] = 0; L[2] = 0; L[3] = 0;
    const follow = H[o + led];
    if (follow) {
      const higher = winSuit === led ? follow & above(winPow) : 0;
      L[led] = higher || follow;
      return L;
    }
    const tr = H[o + trump];
    if (tr) {
      if (winSuit !== trump) { L[trump] = tr; return L; }
      const higher = tr & above(winPow);
      if (higher) { L[trump] = higher; return L; }
    }
    for (let s = 0; s < 4; s++) L[s] = H[o + s];
    return L;
  }

  play(p, s, pow) {
    this.H[p * 4 + s] &= ~(1 << pow);
    this.left[p]--;
    this.seen[s] |= 1 << pow;
    if (this.count === 0) this.led = s;
    if (this.count === 0 || (s === this.winSuit ? pow > this.winPow : s === this.trump)) {
      this.winSeat = p;
      this.winSuit = s;
      this.winPow = pow;
    }
    if (++this.count === this.n) {
      this.won[this.winSeat]++;
      this.resetTrick(this.winSeat);
    } else {
      this.turn = (p + 1) % this.n;
    }
  }

  // Jugada con criterio usando solo la mano propia y lo que ya se ha visto
  choose(p) {
    const L = this.legal(p);
    const { H, seen, trump } = this;
    const o = p * 4;
    const need = this.bids[p] - this.won[p];
    const want = need > 0;
    const last = this.count === this.n - 1;
    const unseen = (s) => ALL & ~(seen[s] | H[o + s]);

    if (this.count === 0) {
      let best = -1;
      let bestV = -1e9;
      const trumpsOut = POPCOUNT[unseen(trump)];
      for (let s = 0; s < 4; s++) {
        const out = unseen(s);
        const len = POPCOUNT[L[s]];
        for (let m = L[s]; m; m &= m - 1) {
          const pow = lo(m);
          const higher = POPCOUNT[out & above(pow)];
          let v;
          if (want) {
            // Cartas firmes primero (las de palo antes de que las fallen); si no hay, una baja para no gastar
            if (higher === 0) v = 100 + (s === trump ? (need >= len ? 6 : 0) : 10 - (trumpsOut ? len : 0));
            else if (need >= this.left[p]) v = 50 + pow - higher;
            else v = 20 - pow - (s === trump ? 10 : 0);
          } else {
            // Quiero perderla: la que más cartas por encima tenga fuera
            v = higher * 4 - pow + (s === trump ? -4 : trumpsOut ? 2 : 0) - (len > 3 ? 1 : 0);
          }
          if (v > bestV) { bestV = v; best = s * 10 + pow; }
        }
      }
      return best;
    }

    let winS = -1; // las que ganan ahora mismo son todas del mismo palo
    let winM = 0;
    let loseLow = -1; let loseLowV = 1e9;
    let loseHigh = -1; let loseHighV = -1e9;
    for (let s = 0; s < 4; s++) {
      let m = L[s];
      if (!m) continue;
      const w = s === this.winSuit ? m & above(this.winPow) : s === trump ? m : 0;
      if (w) { winS = s; winM = w; }
      m &= ~w;
      if (!m) continue;
      const len = POPCOUNT[H[o + s]];
      const t = s === trump ? 12 : 0;
      const a = lo(m) + t;
      if (a < loseLowV) { loseLowV = a; loseLow = s * 10 + lo(m); }
      const b = hi(m) + t - len * 0.3;
      if (b > loseHighV) { loseHighV = b; loseHigh = s * 10 + hi(m); }
    }
    if (want) {
      if (winM) {
        if (last) return winS * 10 + lo(winM);
        const top = hi(winM);
        const boss = (unseen(winS) & above(top)) === 0;
        return winS * 10 + (boss ? top : lo(winM));
      }
      return loseLow;
    }
    if (loseHigh >= 0) return loseHigh;
    return winS * 10 + (last ? hi(winM) : lo(winM));
  }

  run() {
    while (this.count > 0 || this.left[this.turn] > 0) {
      const p = this.turn;
      const c = this.choose(p);
      this.play(p, (c / 10) | 0, c % 10);
    }
  }
}

// Deja la mesa como la ve el bot (las manos ajenas quedan vacías)
function loadSim(sim, info) {
  sim.trump = info.trump;
  sim.H.fill(0);
  sim.seen.fill(0);
  if (info.trumpCard >= 0) sim.seen[(info.trumpCard / 10) | 0] |= 1 << (info.trumpCard % 10);
  for (const t of info.played) sim.seen[(t.card / 10) | 0] |= 1 << (t.card % 10);
  for (const c of info.hand) sim.H[info.seat * 4 + ((c / 10) | 0)] |= 1 << (c % 10);
  for (let i = 0; i < info.n; i++) {
    sim.left[i] = info.handSizes[i];
    sim.bids[i] = info.bids[i] ?? 0;
    sim.won[i] = info.tricks[i];
  }
  sim.resetTrick(info.trick.length ? info.trick[0].seat : info.phase === 'playing' ? info.seat : info.mano);
  if (info.trick.length) {
    sim.led = (info.trick[0].card / 10) | 0;
    for (const t of info.trick) {
      const s = (t.card / 10) | 0;
      const pow = t.card % 10;
      if (sim.count === 0 || (s === sim.winSuit ? pow > sim.winPow : s === sim.trump)) {
        sim.winSeat = t.seat; sim.winSuit = s; sim.winPow = pow;
      }
      sim.count++;
    }
    sim.turn = info.seat;
  }
}

// Qué cartas puede tener todavía cada uno, según lo que ha ido jugando
function deduce(info) {
  const allowed = new Int32Array(info.n * 4).fill(ALL);
  const T = info.trump;
  for (let i = 0; i < info.played.length; i += info.n) {
    let led = -1; let ws = -1; let wp = -1;
    for (const t of info.played.slice(i, i + info.n)) {
      const s = (t.card / 10) | 0;
      const p = t.card % 10;
      const o = t.seat * 4;
      if (led < 0) { led = s; ws = s; wp = p; continue; }
      const beats = s === ws ? p > wp : s === T;
      if (s === led) {
        if (ws === led && !beats) allowed[o + led] &= ~above(wp); // no pudo montar
      } else {
        allowed[o + led] = 0; // no asistió
        if (!beats && led !== T) {
          if (ws === T) allowed[o + T] &= ~above(wp); // no pudo montar el triunfo
          else allowed[o + T] = 0; // no pudo fallar
        }
      }
      if (beats) { ws = s; wp = p; }
    }
  }
  return allowed;
}

// ---------- indio ----------
// Probabilidad de que la carta oculta de `me` gane, viendo las de los demás
function winnerOfOne(cards, mano, trump) {
  const n = cards.length;
  let best = mano;
  for (let i = 1; i < n; i++) {
    const s = (mano + i) % n;
    const a = (cards[s] / 10) | 0;
    const b = (cards[best] / 10) | 0;
    if (a === b ? cards[s] > cards[best] : a === trump) best = s;
  }
  return best;
}
function indioWinProb(cards, me, info, weightOf) {
  const used = new Set(cards.filter((c, i) => i !== me));
  used.add(info.trumpCard);
  const test = cards.slice();
  let win = 0;
  let total = 0;
  for (let c = 0; c < 40; c++) {
    if (used.has(c)) continue;
    test[me] = c;
    const w = weightOf ? weightOf(test) : 1;
    total += w;
    if (winnerOfOne(test, info.mano, info.trump) === me) win += w;
  }
  return total ? win / total : 0;
}
// Pedir 1 da 15 o -5; pedir 0 da 10 o -5: compensa pedir 1 a partir de 3/7
const ONE_THRESHOLD = 3 / 7;
function bidIndio(info, level) {
  const cards = info.others.map((h) => (h ? h[0] : -1));
  let p;
  if (level === 'facil') {
    const top = cards.some((c) => c >= 0 && (((c / 10) | 0) === info.trump || c % 10 >= 8));
    p = top ? 0.1 : 0.9;
    if (rnd() < 0.2) p = 1 - p;
  } else if (level === 'medio') {
    p = indioWinProb(cards, info.seat, info);
  } else {
    // Lo que ya se han pedido los demás (que sí ven mi carta) da pistas sobre ella
    const spoken = info.bidOrder.slice(0, info.bidOrder.indexOf(info.seat));
    p = indioWinProb(cards, info.seat, info, (test) => {
      let w = 1;
      for (const s of spoken) {
        const q = indioWinProb(test, s, info);
        const says1 = 1 / (1 + Math.exp(-12 * (q - ONE_THRESHOLD)));
        w *= 0.1 + 0.8 * (info.bids[s] === 1 ? says1 : 1 - says1);
      }
      return w;
    });
  }
  const v = p > ONE_THRESHOLD ? 1 : 0;
  return v === info.forbidden ? 1 - v : v;
}

// ---------- pensar ----------
const pick = (a) => a[Math.floor(rnd() * a.length)];
const DEFENSE_VALUE = { 3: 2, 4: 2, 5: 2 }; // lo que se saca de media dejando la subasta a otro (utilidad)
const RIVAL = 0.5; // cuánto importa que los rivales no puntúen

class Thinker {
  // Piensa poco a poco: step(ms) avanza y best() da la mejor jugada hasta el momento
  constructor(info, level = 'medio', maxDeals = 400) {
    this.info = info;
    this.level = level;
    this.deals = 0;
    this.maxDeals = maxDeals;
    this.answer = null;
    this.cands = null;
    const { phase } = info;
    if (info.handType === 'indio') {
      this.answer = phase === 'bidding' ? { type: 'bid', value: bidIndio(info, level) } : { type: 'play', card: 'hidden' };
    } else if (level === 'facil') {
      this.answer = this.easy();
    } else if (level === 'medio') {
      this.answer = this.medium();
    } else {
      this.prepare();
    }
  }

  get done() { return this.answer !== null || this.deals >= this.maxDeals; }

  handMasks() {
    const H = new Int32Array(4);
    for (const c of this.info.hand) H[(c / 10) | 0] |= 1 << (c % 10);
    return H;
  }

  // ----- fácil -----
  easy() {
    const I = this.info;
    const H = this.handMasks();
    const bySize = [0, 1, 2, 3].sort((a, b) => POPCOUNT[H[b]] - POPCOUNT[H[a]]);
    // A ojo: cada as, cada rey con cartas cortas y los triunfos de sota para arriba
    const rough = (T) => {
      let e = 0;
      for (const c of I.hand) {
        const s = (c / 10) | 0;
        const p = c % 10;
        if (s === T) e += p >= 6 ? 1 : 0.6;
        else if (p === 9) e += 0.8;
        else if (p === 8) e += 0.4;
      }
      return e;
    };
    if (I.phase === 'auction') {
      const min = I.auctionOptions[0];
      const max = I.auctionOptions[I.auctionOptions.length - 1];
      const e = Math.round(rough(bySize[0]) + rnd() * 2 - 1);
      if (e >= min) return { type: 'auctionBid', value: Math.min(e, max) };
      return { type: 'auctionPass' };
    }
    if (I.phase === 'chooseTrump') return { type: 'trump', suit: SUITS[bySize[0]] };
    if (I.phase === 'bidding') {
      return { type: 'bid', value: bidFromEstimate(rough(I.trump) + (rnd() - 0.5) * 1.6, I.cards, I.forbidden) };
    }
    if (rnd() < 0.15) return { type: 'play', card: idOf(pick(I.legal)) };
    const want = I.bids[I.seat] > I.tricks[I.seat];
    const value = (c) => (c % 10) + (((c / 10) | 0) === I.trump ? 10 : 0);
    const sorted = I.legal.slice().sort((a, b) => value(a) - value(b));
    return { type: 'play', card: idOf(want ? sorted[sorted.length - 1] : sorted[0]) };
  }

  // ----- medio -----
  medium() {
    const I = this.info;
    const H = this.handMasks();
    const w = weightsFor(I.n, I.cards);
    if (I.phase === 'auction' || I.phase === 'chooseTrump') {
      const ests = [0, 1, 2, 3].map((s) => ({ s, e: estimate(H, 0, s, w) })).sort((a, b) => b.e - a.e);
      if (I.phase === 'chooseTrump') return { type: 'trump', suit: SUITS[ests[0].s] };
      const min = I.auctionOptions[0];
      if (ests[0].e < min) return { type: 'auctionPass' };
      return { type: 'auctionBid', value: Math.max(min, Math.min(I.auctionOptions[I.auctionOptions.length - 1], Math.round(ests[0].e))) };
    }
    if (I.phase === 'bidding') {
      return { type: 'bid', value: bidFromEstimate(estimate(H, 0, I.trump, w), I.cards, I.forbidden) };
    }
    const sim = new Sim(I.n);
    loadSim(sim, I);
    return { type: 'play', card: idOf(sim.choose(I.seat)) };
  }

  // ----- difícil -----
  prepare() {
    const I = this.info;
    const n = I.n;
    this.sim = new Sim(n);
    this.base = new Sim(n);
    this.w = weightsFor(n, I.cards);
    loadSim(this.base, I);
    this.allowed = deduce(I);
    const H = this.handMasks();
    // Cartas que no he visto
    this.unseen = [];
    for (let c = 0; c < 40; c++) {
      const s = (c / 10) | 0;
      if (!((this.base.seen[s] | H[s]) & (1 << (c % 10)))) this.unseen.push(c);
    }
    this.playedBy = new Int32Array(n * 4);
    for (const t of I.played) this.playedBy[t.seat * 4 + ((t.card / 10) | 0)] |= 1 << (t.card % 10);
    this.deal = new Int32Array(n * 4);
    this.trial = new Int32Array(n * 4);
    this.full = new Int32Array(4);

    const cands = [];
    if (I.phase === 'playing') {
      // Las cartas seguidas del mismo palo (sin ninguna por salir entre medias) valen lo mismo
      let prev = -1;
      for (const c of I.legal.slice().sort((a, b) => a - b)) {
        const s = (c / 10) | 0;
        const same = prev >= 0 && ((prev / 10) | 0) === s
          && !this.unseen.some((u) => u > prev && u < c);
        if (!same) cands.push({ play: c, action: { type: 'play', card: idOf(c) } });
        prev = c;
      }
    } else if (I.phase === 'bidding') {
      const e = estimate(H, 0, I.trump, this.w);
      for (let v = 0; v <= I.cards; v++) {
        if (v !== I.forbidden && Math.abs(v - e) <= 2.6) cands.push({ bid: v, action: { type: 'bid', value: v } });
      }
      if (!cands.length) cands.push({ bid: 0, action: { type: 'bid', value: bidFromEstimate(e, I.cards, I.forbidden) } });
    } else {
      const ests = [0, 1, 2, 3].map((s) => ({ s, e: estimate(H, 0, s, this.w) })).sort((a, b) => b.e - a.e);
      if (I.phase === 'chooseTrump') {
        for (const { s } of ests) cands.push({ trump: s, bid: I.bids[I.seat], action: { type: 'trump', suit: SUITS[s] } });
      } else {
        for (const { s, e } of ests.slice(0, 2)) {
          for (const v of I.auctionOptions) {
            if (Math.abs(v - e) <= 2) cands.push({ trump: s, bid: v, action: { type: 'auctionBid', value: v } });
          }
        }
        if (!cands.length) { this.answer = { type: 'auctionPass' }; return; }
      }
    }
    for (const c of cands) { c.sum = 0; c.n = 0; }
    this.cands = cands;
    if (cands.length === 1 && I.phase !== 'auction') this.answer = cands[0].action;
  }

  // Reparte lo que no se ve respetando lo deducido. Devuelve false si no sale
  dealOnce(out) {
    const I = this.info;
    const { n, seat } = I;
    out.fill(0);
    for (let s = 0; s < 4; s++) out[seat * 4 + s] = this.base.H[seat * 4 + s];
    const cap = this.cap ||= new Int32Array(n + 1);
    let need = 0;
    for (let i = 0; i < n; i++) { cap[i] = i === seat ? 0 : I.handSizes[i]; need += cap[i]; }
    cap[n] = this.unseen.length - need; // las que se quedan en el mazo
    // Primero las cartas que menos gente puede tener
    const order = this.unseen.map((c) => {
      const s = (c / 10) | 0;
      let k = 0;
      for (let i = 0; i < n; i++) if (cap[i] && this.allowed[i * 4 + s] & (1 << (c % 10))) k++;
      return { c, key: k + rnd() };
    }).sort((a, b) => a.key - b.key);
    for (const { c } of order) {
      const s = (c / 10) | 0;
      const bit = 1 << (c % 10);
      let total = cap[n];
      for (let i = 0; i < n; i++) if (this.allowed[i * 4 + s] & bit) total += cap[i];
      if (total <= 0) return false;
      let r = rnd() * total;
      let who = n;
      for (let i = 0; i < n; i++) {
        if (!(this.allowed[i * 4 + s] & bit)) continue;
        r -= cap[i];
        if (r < 0) { who = i; break; }
      }
      if (who === n && cap[n] <= 0) return false;
      cap[who]--;
      if (who < n) out[who * 4 + s] |= bit;
    }
    return true;
  }

  // Entre varios repartos posibles, prefiere los que explican lo que se ha pedido cada uno
  sampleDeal() {
    const I = this.info;
    const known = [];
    for (let i = 0; i < I.n; i++) if (i !== I.seat && I.bids[i] !== null && I.trump >= 0) known.push(i);
    const tries = known.length ? 5 : 1;
    let total = 0;
    let ok = false;
    for (let k = 0; k < tries; k++) {
      let good = false;
      for (let a = 0; a < 12 && !good; a++) good = this.dealOnce(this.trial);
      if (!good) continue;
      let err = 0;
      for (const i of known) {
        for (let s = 0; s < 4; s++) this.full[s] = this.trial[i * 4 + s] | this.playedBy[i * 4 + s];
        const d = estimate(this.full, 0, I.trump, this.w) - I.bids[i];
        err += d * d;
      }
      const w = Math.exp(-err / 1.2) + 1e-9;
      total += w;
      if (!ok || rnd() * total < w) this.deal.set(this.trial);
      ok = true;
    }
    if (!ok) {
      // No debería pasar: se olvida de lo deducido antes que quedarse sin jugar
      this.allowed.fill(ALL);
      this.dealOnce(this.deal);
    }
  }

  simulate(cand) {
    const I = this.info;
    const { sim, base } = this;
    sim.H.set(this.deal);
    sim.left.set(base.left);
    sim.bids.set(base.bids);
    sim.won.set(base.won);
    sim.seen.set(base.seen);
    sim.trump = cand.trump ?? base.trump;
    sim.turn = base.turn; sim.count = base.count; sim.led = base.led;
    sim.winSeat = base.winSeat; sim.winSuit = base.winSuit; sim.winPow = base.winPow;
    if (cand.bid !== undefined) {
      // Los que aún no han hablado se piden lo que vale su mano
      sim.bids[I.seat] = cand.bid;
      const pending = [];
      if (I.phase === 'bidding') pending.push(...I.bidOrder.slice(I.bidOrder.indexOf(I.seat) + 1));
      else for (let i = 0; i < I.n; i++) { const s = (I.mano + i) % I.n; if (s !== I.seat) pending.push(s); }
      pending.forEach((s, k) => {
        let forb = null;
        if (k === pending.length - 1) {
          forb = I.cards;
          for (let i = 0; i < I.n; i++) if (i !== s) forb -= sim.bids[i];
        }
        sim.bids[s] = bidFromEstimate(estimate(sim.H, s * 4, sim.trump, this.w), I.cards, forb);
      });
    } else {
      sim.play(I.seat, (cand.play / 10) | 0, cand.play % 10);
    }
    sim.run();
    let rivals = 0;
    for (let i = 0; i < I.n; i++) if (i !== I.seat) rivals += points(sim.bids[i], sim.won[i]);
    return points(sim.bids[I.seat], sim.won[I.seat]) - (RIVAL * rivals) / (I.n - 1);
  }

  step(ms = Infinity) {
    const end = Date.now() + ms;
    while (!this.done) {
      this.sampleDeal();
      for (const c of this.cands) { c.sum += this.simulate(c); c.n++; }
      this.deals++;
      // Se descarta lo que claramente no compensa para afinar entre las buenas
      if (this.cands.length > 2 && this.deals % 25 === 0) {
        const top = Math.max(...this.cands.map((c) => c.sum / c.n));
        const margin = 60 / Math.sqrt(this.deals);
        this.cands = this.cands.filter((c) => c.sum / c.n >= top - margin);
      }
      if (Date.now() >= end) break;
    }
    return this.done;
  }

  best() {
    if (this.answer) return this.answer;
    if (!this.deals) { this.step(0); }
    const top = this.cands.reduce((a, b) => (b.sum / b.n > a.sum / a.n ? b : a));
    if (this.info.phase === 'auction' && top.sum / top.n < DEFENSE_VALUE[this.info.n]) return { type: 'auctionPass' };
    return top.action;
  }
}

// Decide de una vez (pruebas y simulaciones)
function decide(g, seat, level, maxDeals) {
  const t = new Thinker(infoFor(g, seat), level, maxDeals);
  t.step();
  return t.best();
}

module.exports = { LEVELS, Thinker, infoFor, decide, Sim, estimate, bidFromEstimate, deduce, FEATURES, codeOf };
