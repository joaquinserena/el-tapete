// Cartas: img/baraja.webp, una hoja con las 40 cartas (10 columnas: 1-7, sota, caballo y rey; 4 filas: palos).
// Es "Baraja española completa", de Basquetteur (Wikimedia Commons, CC BY-SA 3.0): ver img/LICENCIA.txt.
// Los iconos de palo y el reverso son dibujo propio.
(function () {
  const INK = '#2b1d12';
  const SUIT_COLOR = { oros: '#a8700a', copas: '#b8281c', espadas: '#1f4f96', bastos: '#2f6b1a' };
  const FIG = { 10: 'Sota', 11: 'Caballo', 12: 'Rey' };
  const RANKS = [1, 2, 3, 4, 5, 6, 7, 10, 11, 12];
  const SUITS = ['oros', 'copas', 'espadas', 'bastos'];
  new Image().src = 'img/baraja.webp'; // que esté cargada antes de repartir

  // ---- Símbolos de palo ----
  // Oros y copas en caja 24x24; espadas y bastos alargados en caja 12x60 (centro 6,30)
  const ORO = `
    <circle cx="12" cy="12" r="11" fill="#f2c335" stroke="${INK}" stroke-width="1"/>
    <circle cx="12" cy="12" r="8.6" fill="#f7d660" stroke="#b07812" stroke-width=".8"/>
    <g stroke="#b07812" stroke-width=".9">
      <path d="M12 3.6v3M12 17.4v3M3.6 12h3M17.4 12h3M6 6l2.1 2.1M15.9 15.9L18 18M18 6l-2.1 2.1M8.1 15.9L6 18"/>
    </g>
    <circle cx="12" cy="12" r="4.6" fill="#e9a720" stroke="${INK}" stroke-width=".8"/>
    <circle cx="12" cy="12" r="2.2" fill="#c0392b"/>`;
  const COPA = `
    <path d="M3.5 2.2h17c.2 6.3-3.3 10.3-8.5 10.8C6.8 12.5 3.3 8.5 3.5 2.2z" fill="#c8331f" stroke="${INK}" stroke-width=".9"/>
    <path d="M3.6 2.2h16.8v2.1H3.6z" fill="#f2c335" stroke="${INK}" stroke-width=".7"/>
    <path d="M7 6.5c1.5 2.5 3 3.4 5 3.6" fill="none" stroke="#f7d660" stroke-width=".9"/>
    <circle cx="12" cy="7.4" r="1.3" fill="#2c5aa0" stroke="${INK}" stroke-width=".5"/>
    <path d="M10.6 12.9h2.8l-.3 2.2.9.8-.9.8.4 2.4h-3l.4-2.4-.9-.8.9-.8z" fill="#f2c335" stroke="${INK}" stroke-width=".7"/>
    <path d="M6 22.6c.4-2.4 2.9-3.6 6-3.6s5.6 1.2 6 3.6z" fill="#f2c335" stroke="${INK}" stroke-width=".8"/>
    <path d="M8.5 21.2h7" stroke="#c8331f" stroke-width=".8"/>`;
  const ESPADA = `
    <path d="M6 0.6l2.3 3.2V43H3.7V3.8z" fill="#9cc3ef" stroke="${INK}" stroke-width=".8"/>
    <path d="M6 3v40" stroke="#4f7fbf" stroke-width="1"/>
    <path d="M0.6 42.6c1.8-1.4 3.6-1.2 5.4 0 1.8-1.2 3.6-1.4 5.4 0v2.4c-1.8-1.1-3.6-.9-5.4.2-1.8-1.1-3.6-1.3-5.4-.2z" fill="#f2c335" stroke="${INK}" stroke-width=".7"/>
    <rect x="4.4" y="45" width="3.2" height="10" rx="1" fill="#c8331f" stroke="${INK}" stroke-width=".7"/>
    <path d="M4.4 48h3.2M4.4 51h3.2" stroke="#f2c335" stroke-width=".7"/>
    <circle cx="6" cy="57.4" r="2.2" fill="#f2c335" stroke="${INK}" stroke-width=".7"/>`;
  const BASTO = `
    <path d="M3.4 59.2L2.2 10C2 3.5 4 .8 6.2.8S10.4 3.5 10 10l-1.2 49.2c-1.8.8-3.6.8-5.4 0z" fill="#5d9c2e" stroke="${INK}" stroke-width=".9"/>
    <path d="M5 3.5c-.9 2.5-1 6-.9 10" fill="none" stroke="#a9d36d" stroke-width="1.1" stroke-linecap="round"/>
    <path d="M2.4 15.5l-2-1.4M9.8 22l2-1.5M2.7 30l-2-1.2M9.4 38l2-1.3M3 46l-1.9-1" stroke="${INK}" stroke-width="1.1" stroke-linecap="round"/>
    <path d="M2.4 15.5l-1.6-1.1M9.8 22l1.6-1.2M2.7 30l-1.6-1M9.4 38l1.6-1M3 46l-1.5-.8" stroke="#c8331f" stroke-width=".6" stroke-linecap="round"/>
    <path d="M3.5 56.5h5" stroke="#c8331f" stroke-width="1.2"/>`;
  const SYMBOL = { oros: ORO, copas: COPA, espadas: ESPADA, bastos: BASTO };
  const LONG = { espadas: true, bastos: true };

  const long = (def, x, y, len, angle) => `<g transform="translate(${x} ${y}) rotate(${angle}) scale(${len / 60}) translate(-6 -30)">${def}</g>`;

  function suitIcon(s, size) {
    if (LONG[s]) {
      return `<svg class="suit-ico" viewBox="0 0 24 24" width="${size}" height="${size}">${long(SYMBOL[s], 12, 12, 26, s === 'espadas' ? 0 : 20)}</svg>`;
    }
    return `<svg class="suit-ico" viewBox="0 0 24 24" width="${size}" height="${size}">${SYMBOL[s]}</svg>`;
  }

  window.Cards = {
    suitIcon,
    SUIT_COLOR,
    face(card, extraClass = '') {
      const el = document.createElement('div');
      el.className = `card face suit-${card.s} ${extraClass}`;
      el.dataset.id = card.id;
      const x = RANKS.indexOf(card.r) * (100 / 9);
      const y = SUITS.indexOf(card.s) * (100 / 3);
      el.innerHTML = `<div class="cardimg" style="background-position:${x}% ${y}%"></div>`;
      el.title = `${FIG[card.r] || card.r} de ${card.s}`;
      return el;
    },
    back(extraClass = '') {
      const el = document.createElement('div');
      el.className = `card back ${extraClass}`;
      el.innerHTML = '<div class="back-inner"><span>✦</span></div>';
      return el;
    },
    name(card) { return `${FIG[card.r] || card.r} de ${card.s}`; },
  };
})();
