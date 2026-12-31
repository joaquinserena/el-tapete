// Enfrenta a los bots entre sí para medir si cada nivel es mejor que el anterior.
// Uso: node tools/torneo-bots.js <partidas> <nivel1,nivel2,...> [repartos que imagina el difícil]
// Ej.: node tools/torneo-bots.js 40 dificil,medio,medio,medio
const { Pocha } = require('../src/pocha');
const { decide } = require('../src/pocha-bot');

const [games = '20', lineup = 'dificil,medio,facil', deals = '80'] = process.argv.slice(2);
const L = lineup.split(',');
const n = L.length;
const res = {};
let think = 0; let moves = 0; let worst = 0;
for (const l of L) res[l] ||= { asientos: 0, victorias: 0, puntos: 0, aciertos: 0, manos: 0, subastas: 0, cumplidas: 0, defensa: 0, nDef: 0 };
for (let k = 0; k < Number(games); k++) {
  const who = L.map((_, i) => L[(i + k) % n]); // rotan los sitios
  const g = new Pocha(who.map((l, i) => ({ id: String(i), name: l })));
  while (!g.isFinished()) {
    if (g.phase === 'draw' || g.phase === 'trickDone') g.tick();
    else if (g.phase === 'handEnd') g.forceReady(who.map((_, i) => i));
    else {
      const s = g.turn;
      const t = process.hrtime.bigint();
      g.act(s, decide(g, s, who[s], Number(deals)));
      const ms = Number(process.hrtime.bigint() - t) / 1e6;
      if (who[s] === 'dificil') { think += ms; moves++; worst = Math.max(worst, ms); }
    }
  }
  const sum = g.summary();
  for (const h of g.history) if (h.type === 'subasta') h.points.forEach((p, s) => { if (s !== h.auctionWinner) { res[who[s]].defensa += p; res[who[s]].nDef++; } });
  who.forEach((l, s) => {
    const r = res[l]; const p = sum.perSeat[s];
    r.asientos++; r.victorias += sum.winners.includes(s) ? 1 : 0; r.puntos += p.puntos;
    r.aciertos += p.aciertos; r.manos += p.manos; r.subastas += p.subastas; r.cumplidas += p.subastasCumplidas;
  });
}
console.log(`${games} partidas: ${lineup}`);
for (const [l, r] of Object.entries(res)) {
  console.log(`  ${l.padEnd(8)} gana ${(100 * r.victorias / r.asientos).toFixed(0)}% por asiento (azar ${(100 / n).toFixed(0)}%) · ${(r.puntos / r.asientos).toFixed(0)} pts · clava ${(100 * r.aciertos / r.manos).toFixed(0)}% · subastas ${r.cumplidas}/${r.subastas} · defensa ${(r.defensa / r.nDef).toFixed(1)}`);
}
if (moves) console.log(`  difícil: ${(think / moves).toFixed(1)} ms por jugada, peor ${worst.toFixed(0)} ms`);
