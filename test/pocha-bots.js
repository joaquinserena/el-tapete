// Pruebas de los bots de la pocha: juegan legal, no hacen trampas y cada nivel es mejor que el anterior
const assert = require('assert');
const { Pocha } = require('../src/pocha');
const { LEVELS, decide, infoFor, deduce, Sim, codeOf } = require('../src/pocha-bot');
const { shuffle } = require('../src/cards');

const bit = (c) => 1 << (c % 10);
const suitOf = (c) => Math.floor(c / 10);

// Cambia lo que el bot no puede ver: si su información cambia, estaría haciendo trampas
function checkHonest(g, seat) {
  const before = JSON.stringify(infoFor(g, seat));
  const real = g.hands;
  if (g.handType === 'indio') {
    const seen = new Set([...real.flat(), ...g.played.map((t) => t.card), g.trumpCard].map((c) => c.id));
    const hidden = ['oros-2', 'copas-3', 'bastos-4', 'espadas-5', 'oros-6', 'copas-7', 'bastos-10'].find((id) => !seen.has(id));
    const [s, r] = hidden.split('-');
    g.hands = real.map((h, i) => (i === seat && h.length ? [{ id: hidden, s, r: Number(r) }] : h));
  } else {
    const pool = shuffle(real.flatMap((h, i) => (i === seat ? [] : h)));
    g.hands = real.map((h, i) => (i === seat ? h : pool.splice(0, h.length)));
  }
  assert.strictEqual(JSON.stringify(infoFor(g, seat)), before, 'el bot ve cartas que no debería');
  g.hands = real;
}

// Lo que deduce el bot nunca contradice las manos de verdad
function checkDeductions(g, seat) {
  const allowed = deduce(infoFor(g, seat));
  g.hands.forEach((h, i) => {
    if (i !== seat) for (const c of h.map(codeOf)) assert(allowed[i * 4 + suitOf(c)] & bit(c), 'deducción equivocada');
  });
}

// La mesa simulada aplica las mismas normas que la de verdad
function checkRules(g, seat) {
  const sim = new Sim(g.n);
  sim.trump = infoFor(g, seat).trump;
  sim.resetTrick(g.trick.length ? g.trick[0].seat : seat);
  g.hands.forEach((h, i) => { sim.left[i] = h.length; h.map(codeOf).forEach((c) => { sim.H[i * 4 + suitOf(c)] |= bit(c); }); });
  for (const t of g.trick) sim.play(t.seat, suitOf(codeOf(t.card)), codeOf(t.card) % 10);
  const L = sim.legal(seat);
  const mine = g.hands[seat].map(codeOf).filter((c) => L[suitOf(c)] & bit(c)).sort();
  assert.deepStrictEqual(mine, g.legalCards(seat).map(codeOf).sort(), 'jugadas legales distintas');
}

function play(levels, { deals = 30, checks = false } = {}) {
  const g = new Pocha(levels.map((l, i) => ({ id: 'b' + i, name: l })));
  let steps = 0;
  while (!g.isFinished()) {
    if (++steps > 50000) throw new Error('bucle infinito con bots');
    if (g.phase === 'draw' || g.phase === 'trickDone') { g.tick(); continue; }
    if (g.phase === 'handEnd') { g.forceReady(levels.map((_, i) => i)); continue; }
    const s = g.turn;
    if (checks) {
      checkHonest(g, s);
      if (g.phase === 'playing' && g.handType !== 'indio') { checkDeductions(g, s); checkRules(g, s); }
    }
    g.act(s, decide(g, s, levels[s], deals)); // act lanza un error si la jugada no es legal
  }
  return g;
}

const t = Date.now();
for (let k = 0; k < 18; k++) {
  const n = 3 + (k % 3);
  play(Array.from({ length: n }, (_, i) => LEVELS[(i + k) % 3]), { checks: true, deals: 12 });
}
console.log(`Bots: 18 partidas completas sin jugadas ilegales ni trampas (${Date.now() - t} ms)`);

function duel(better, worse, games) {
  let diff = 0;
  for (let k = 0; k < games; k++) {
    const levels = Array.from({ length: 4 }, (_, i) => ((i + k) % 2 ? better : worse));
    play(levels).scores.forEach((p, i) => { diff += levels[i] === better ? p : -p; });
  }
  diff /= games * 2;
  console.log(`Bots: ${better} saca ${diff.toFixed(0)} puntos más que ${worse} por partida`);
  assert(diff > 10, `${better} debería ganar a ${worse}`);
}
duel('medio', 'facil', 60);
duel('dificil', 'medio', 40);
