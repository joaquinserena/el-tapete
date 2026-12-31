// Calcula src/pocha-pesos.json: cuántas bazas vale cada carta según jugadores y cartas repartidas.
// Uso: node tools/entrenar-bots.js   (solo hace falta si cambian las normas de la pocha)
//
// Reparte muchas manos al azar, las juega con el criterio del bot medio y ajusta por mínimos cuadrados
// las bazas hechas según las cartas que se tenían. Se repite varias veces, pidiéndose lo ya aprendido.
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'src', 'pocha-pesos.json');
if (!fs.existsSync(OUT)) fs.writeFileSync(OUT, '{}');
const { Sim, estimate, bidFromEstimate, FEATURES } = require('../src/pocha-bot');
const { shuffle } = require('../src/cards');

const DECK = Array.from({ length: 40 }, (_, i) => i);
const count = (m) => { let k = 0; for (; m; m &= m - 1) k++; return k; };

function features(H, o, trump) {
  const x = new Float64Array(FEATURES);
  let voids = 0;
  for (let s = 0; s < 4; s++) {
    if (s !== trump && !H[o + s]) voids++;
    for (let p = 0; p < 10; p++) if (H[o + s] & (1 << p)) x[(s === trump ? 0 : 10) + p] = 1;
  }
  // En los palos que no son triunfo puede haber varias cartas del mismo valor
  for (let p = 0; p < 10; p++) x[10 + p] = [0, 1, 2, 3].filter((s) => s !== trump && H[o + s] & (1 << p)).length;
  x[20] = Math.min(voids, count(H[o + trump]));
  x[21] = 1;
  return x;
}

function solve(A, b) {
  const n = b.length;
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
    [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
    for (let r = i + 1; r < n; r++) {
      const f = A[r][i] / A[i][i];
      for (let c = i; c < n; c++) A[r][c] -= f * A[i][c];
      b[r] -= f * b[i];
    }
  }
  for (let i = n - 1; i >= 0; i--) {
    for (let c = i + 1; c < n; c++) b[i] -= A[i][c] * b[c];
    b[i] /= A[i][i];
  }
  return b;
}

function train(n, cards, deals, rounds) {
  let w = null;
  let err = 0;
  const sim = new Sim(n);
  const isMax = cards === Math.floor(40 / n);
  for (let r = 0; r < rounds; r++) {
    const A = Array.from({ length: FEATURES }, (_, i) => { const a = new Float64Array(FEATURES); a[i] = 5; return a; });
    const b = new Float64Array(FEATURES);
    let se = 0;
    for (let d = 0; d < deals; d++) {
      const deck = shuffle(DECK);
      sim.H.fill(0); sim.seen.fill(0); sim.won.fill(0); sim.left.fill(cards);
      for (let i = 0; i < n * cards; i++) sim.H[(i % n) * 4 + ((deck[i] / 10) | 0)] |= 1 << (deck[i] % 10);
      const up = deck[n * cards];
      if (isMax) {
        // Subasta: alguien elige su mejor palo
        sim.trump = Math.floor(Math.random() * 4);
        if (w) {
          let best = -1;
          for (let p = 0; p < n; p++) for (let s = 0; s < 4; s++) {
            const e = estimate(sim.H, p * 4, s, w);
            if (e > best) { best = e; sim.trump = s; }
          }
        }
      } else {
        sim.trump = (up / 10) | 0;
        sim.seen[sim.trump] |= 1 << (up % 10);
      }
      for (let p = 0; p < n; p++) sim.bids[p] = w ? bidFromEstimate(estimate(sim.H, p * 4, sim.trump, w), cards, null) : cards;
      const xs = Array.from({ length: n }, (_, p) => features(sim.H, p * 4, sim.trump));
      const es = w ? xs.map((_, p) => estimate(sim.H, p * 4, sim.trump, w)) : null;
      sim.resetTrick(0);
      sim.run();
      xs.forEach((x, p) => {
        const y = sim.won[p];
        if (es) se += (es[p] - y) ** 2;
        for (let i = 0; i < FEATURES; i++) {
          if (!x[i]) continue;
          b[i] += x[i] * y;
          for (let j = 0; j < FEATURES; j++) A[i][j] += x[i] * x[j];
        }
      });
    }
    w = [...solve(A, b)];
    err = Math.sqrt(se / deals / n);
  }
  return { w, err };
}

const out = {};
for (const n of [3, 4, 5]) {
  const max = Math.floor(40 / n);
  for (let c = 1; c <= max; c++) {
    const { w, err } = train(n, c, 12000, 4);
    out[`${n}-${c}`] = w.map((x) => Math.round(x * 1000) / 1000);
    console.log(`${n} jugadores, ${c} cartas: error medio ${err.toFixed(2)} bazas`);
  }
}
fs.writeFileSync(OUT, `{\n${Object.entries(out).map(([k, v]) => `"${k}": ${JSON.stringify(v)}`).join(',\n')}\n}\n`);
