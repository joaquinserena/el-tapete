# El Tapete — notas para Claude

Web para jugar al mus (4 jugadores, por parejas) y a la pocha (3, 4 o 5) con amigos.
El usuario escribe en español: responde en español.

## Despliegue
- Repo: github.com/joaquinserena/el-tapete, rama `main`.
- Render (plan Free) publica automáticamente cada cambio en `main`: https://el-tapete.onrender.com
- Estadísticas en Neon Postgres mediante la variable `DATABASE_URL`, configurada en Render.
  Es un secreto: nunca la pidas en el chat.
- Para publicar un cambio tiene que llegar a `main` (merge del PR, o hazlo tú si el usuario dice "publícalo").
  Un despliegue reinicia el servidor y corta las partidas en curso.

## Estructura
- `server.js`: salas (una por juego en espera, código de 4 letras), anfitrión = primero en entrar,
  reconexión por `playerId` guardado en localStorage, estadísticas al acabar la partida, limpieza de salas vacías.
- `src/mus.js`, `src/pocha.js`: motores con las normas de Fournier (nhfournier.es/como-jugar/mus y /pocha).
- `src/pocha-bot.js`: bots de la pocha (`Thinker`: `step(ms)` piensa a ratos, `best()` da la jugada). Solo reciben
  `infoFor`, lo que vería una persona en su sitio. `src/pocha-pesos.json` = bazas que vale cada carta; lo genera
  `node tools/entrenar-bots.js` (repetir si cambian las normas de la pocha).
- `src/storage.js`: `data/db.json` en local, o una fila JSONB en Postgres si hay `DATABASE_URL`.
- `public/`: cliente sin build (index.html, style.css, cards.js, app.js) e `img/baraja.webp` (hoja con las 40 cartas).
  Estética: tapete verde, cartas blancas, reverso rojo.

## Pruebas
- `npm test`: 600 partidas simuladas con jugadas al azar y pruebas de los bots (legalidad, sin trampas, niveles).
- `node tools/torneo-bots.js 100 dificil,medio,facil`: enfrenta niveles para medir cambios en los bots.
- `TAPETE_BOT_MS=30`: los bots del servidor juegan casi al instante (pruebas en local).
- `node test/bots.js <mus|pocha> <n> [url] [codigo]`: bots que se sientan y juegan.
  Con `BOT_AUTOSTART=1 BOT_DELAY=10` juegan una partida completa y muestran las estadísticas.
  No lances bots contra la web publicada: ensucian las estadísticas reales.

## Decisiones tomadas (reglas del grupo)
- Pocha, baraja entera con 3, 4 o 5 jugadores (máx. 13, 10 u 8 cartas). Manos: indio (1 carta, ves las de los
  demás y no la tuya), 1..max-1, tantas subastas como jugadores (se reparte todo; con 3 sobra una carta oculta),
  max-1..1 e indio. 3 jugadores = 29 manos, 4 = 24, 5 = 21.
- Pocha, subasta: mínimo = la mitad de las bazas (floor). Por turnos desde el mano se sube o se pasa (quien pasa
  queda fuera) hasta que solo queda uno. Si nadie puja: se reparte otra vez; si vuelve a pasar, baja el mínimo en 1
  y el primero que se pida ese mínimo se lo queda (no se puede pedir más). El ganador elige triunfo; luego los demás
  se piden como siempre y todos puntúan. Siempre sale el mano (derecha del que reparte).
- Pocha, orden de las cartas: 1, 3, 12, 11, 10, 7, 6, 5, 4, 2 (el tres, entre el rey y el as).
- Pocha: el último en pedirse no puede hacer que la suma iguale las bazas. Al asistir hay que montar si se puede.
- Pocha: el primer reparto se sortea tirando cartas desde alguien al azar hasta el primer rey (12). Reparte quien lo
  saca, empieza el de su derecha, y el reparto va rotando a la derecha.
- Pocha con bots (en el mus no: siempre 4 personas): el anfitrión elige 3, 4 o 5 y el nivel (fácil, medio, difícil,
  igual para todos). La mesa empieza llena de bots; quien entra ocupa el sitio de uno y, si se va, vuelve un bot.
  Las partidas que empiezan con algún bot no cuentan para las estadísticas.
- Pocha, pausa: solo si los demás son todos bots. Abandonar: si eras la única persona, la partida se acaba sin
  estadísticas; si quedan más, un bot difícil sigue en tu sitio con tus puntos y la partida
  cuenta para los que se quedan, pero no para quien abandona (ni victoria ni derrota).
- Al acabar cada mano de la pocha, la tabla va del que más puntos lleva al que menos.
- Si no queda nadie conectado en una mesa, la partida se para y sigue cuando vuelve alguien.
- Mus: sorteo de parejas con reyes (solo los 12): los dos primeros con rey van juntos (asientos 1 y 3), reparte la
  otra pareja (asiento 0) y el primero que sacó rey es mano. Sin señas. A 40 piedras, 3 juegos, 8 reyes por defecto.
- "Derecha" = asiento siguiente; en pantalla el siguiente se dibuja a tu derecha (sentido antihorario).
- Pruebas en local: `TAPETE_DEBUG_HAND=13` hace que la pocha empiece en esa mano (para ver subastas).
- Tiempo por decisión: 10 s; 15 s para pedirse o pujar en la pocha (25 s para "Siguiente mano"). Al acabarse, el servidor juega solo (`timerInfo`/`autoAct`
  en cada motor): pocha pasa, pide 0 o tira la carta más baja; mus corta el mus, tira la peor carta, pasa o no quiere.
- Mus: el primer envite es de mínimo 2 y para subir uno ajeno vale desde 1 (botones Envido/Subo con +1 y +5).
- Cartas: "Baraja española completa" de Basquetteur (Wikimedia Commons, CC BY-SA 3.0), elegida por el usuario. Hay que
  mantener el crédito (pie del menú e `img/LICENCIA.txt`). No usar las ilustraciones de Fournier (tienen derechos).
  Música y sonidos generados con Web Audio (public/sounds.js), sin archivos de audio.
- Mesa: en el centro solo el lance/ronda coloreado (mus) o el triunfo y la baza (pocha). Sin monedas ni amarracos.
