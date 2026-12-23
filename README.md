# Dardos: estadísticas y predicciones del Mundial PDC 2026/27

Web estática para GitHub Pages que analiza a los 128 jugadores del Mundial de dardos de la PDC (Alexandra Palace, 11 de diciembre de 2026 al 3 de enero de 2027), calcula un **índice de presión** para cada uno y predice todos los mercados de cada partido. El cuadro se actualiza solo durante el torneo.

- **Inicio:** próximo partido, partidos del día, favoritos al título y selecciones con valor según tus cuotas.
- **Mundial:** lo que va pasando en el torneo: cómo va el modelo (aciertos, Brier, si se cumplen las probabilidades), mayores sorpresas, líderes en media y 180s, tarde frente a noche y tabla de jugadores.
- **Cuadro:** el bracket completo; avanza con los resultados reales. Se puede ver por ronda o por día.
- **Primera ronda:** los 64 partidos del sorteo, ordenables y filtrables.
- **Jugadores** y **ficha de jugador:** estadísticas, índice de presión, evolución e historial en el Mundial.
- **Cara a cara:** dos jugadores cualesquiera en cualquier ronda.
- **Cómo funciona:** el modelo explicado, más el backtest.

Todo se calcula en el navegador o en GitHub Actions a partir de los JSON del repo. No hay servidor ni base de datos, y el navegador nunca llama a webs externas (solo carga las fuentes y Chart.js desde un CDN).

> Las probabilidades son estimaciones de un modelo, no garantías.

---

## Añadirla a la pantalla de inicio del móvil

La web funciona como una app: se abre a pantalla completa, con el icono de la diana y el nombre **Dardos**.
- **iPhone (Safari):** botón Compartir → «Añadir a pantalla de inicio».
- **Android (Chrome):** menú ⋮ → «Añadir a pantalla de inicio» o «Instalar app».

Los iconos están en `icons/` y se regeneran con `python scripts/make_icons.py`; el nombre y los colores, en `manifest.webmanifest`.

---

## Estructura

```
index.html               Página única (rutas con #/…)
manifest.webmanifest     Nombre «Dardos», icono y colores para la pantalla de inicio
icons/                   Iconos de la app (diana con dardo)
css/styles.css           Estilos, móvil primero, modo claro y oscuro
js/
  model.js               EL MODELO: leg → set → partido, Monte Carlo, torneo (lo usan la web y Node)
  markets.js             Mercados, cuota justa, valor esperado frente a odds.json
  rng.js                 Aleatorio con semilla (resultados reproducibles)
  app.js, ui.js          Arranque, router y componentes
  views/*.js             Una vista por página
data/
  config.json            Formato del torneo y parámetros del modelo (editable)
  draw.json              Cuadro (lo genera scripts/load_draw.py)
  results.json           Resultados del Mundial en curso (editable a mano)
  odds.json              Tus cuotas (a mano)
  players.json           Fichas + índice de presión (generado)
  matches.json           Histórico de partidos (generado)
  predictions.json       Predicciones precalculadas (generado)
  players_pre.json       Foto de los jugadores antes del Mundial (para evaluar el modelo sin trampas)
  tournament_stats.json  Evaluación del modelo partido a partido en este Mundial (generado)
  schedule.json          Horario de los próximos partidos leído de Flashscore (generado)
  h2h.json, backtest.json, meta.json, player_matches/*.json   (generados)
manual/
  draw_2026-27.csv       Sorteo en orden de cuadro
  players_meta.csv       País, ranking, apodo e identificador en fuentes externas
  player_stats.csv       Estadísticas cargadas a mano (rellenan huecos)
  matches/*.csv          Tus partidos históricos en CSV (plan B universal)
  plantillas/            Plantillas de CSV
  sources.json           Qué fuentes descargar
scripts/
  fetch_history.py       Histórico → matches.json
  build_players.py       Estadísticas + índice de presión → players.json
  load_draw.py           CSV del sorteo → draw.json
  update_results.py      Resultados del día → results.json
  compute_predictions.mjs  Predicciones → predictions.json (Node, mismo modelo que la web)
  backtest.py / .mjs     Backtest con Mundiales anteriores
  validate.py            Valida todo antes de publicar
  lib/, sources/         Descarga con caché y robots.txt; fuentes Wikipedia, tablas HTML y CSV
schemas/                 JSON Schema de cada archivo
.github/workflows/update.yml
```

---

## 1. Activar GitHub Pages y Actions

1. **Visibilidad del repo.** GitHub Pages en un repositorio **privado** solo funciona con un plan de pago (Pro, Team o Enterprise). Con la cuenta gratuita, hazlo público en *Settings → General → Danger Zone → Change visibility*.
2. **Pages.** En *Settings → Pages → Build and deployment → Source*, elige **GitHub Actions**. El propio workflow publica la web.
3. **Permisos del workflow.** En *Settings → Actions → General → Workflow permissions*, marca **Read and write permissions** y guarda. Sin esto el workflow no puede hacer commit de los datos.
4. **Primera publicación.** En la pestaña *Actions*, abre «Actualizar datos y publicar» y pulsa **Run workflow** (marca «Descargar también el histórico completo» la primera vez). Cuando termine, la web estará en `https://<tu-usuario>.github.io/<repo>/`.
5. Opcional: añade un secreto o variable `DARDOS_CONTACT` con tu email o la URL del repo, para que el User-Agent de las descargas sea identificable.

### Cuándo se ejecuta solo

| Cuándo | Hora UTC | Hora en España | Qué hace |
|---|---|---|---|
| 11–31 dic y 1–3 ene | 16:45 | 17:45 | Resultados tras la sesión de tarde |
| 11–31 dic y 1–3 ene | 23:50 | 00:50 | Resultados tras la sesión de noche |
| 12 dic – 4 ene | 07:15 | 08:15 | Repaso por si algo llegó tarde |
| Lunes y jueves | 04:00 | 05:00 | Histórico completo, estadísticas y backtest |
| Cada push a `main` | — | — | Recalcula predicciones y vuelve a publicar |

En cada ejecución: descarga, reconstruye las estadísticas, recalcula las predicciones, **valida** todo y solo hace commit si hay cambios. Si la validación falla, restaura los datos anteriores, no publica y el workflow sale en rojo para que te enteres.

---

## 2. Ejecutar en local

```bash
pip install -r scripts/requirements.txt          # Python 3.10+
cd scripts
python load_draw.py                              # cuadro (ya está generado)
python fetch_history.py                          # histórico (o --only csv para no usar la red)
python build_players.py                          # fichas + índice de presión
cd ..
node scripts/compute_predictions.mjs             # predicciones (Node 18+, sin dependencias)
python scripts/backtest.py                       # backtest
python scripts/validate.py
python -m http.server 8000                       # abre http://localhost:8000
```

Abrir `index.html` con doble clic no funciona: el navegador bloquea la lectura de los JSON desde el disco. Usa el servidor local.

---

## 3. Datos: de dónde salen y qué hacer si una fuente falla

| Fuente | Para qué | Estado |
|---|---|---|
| Wikipedia, páginas de cada torneo (`/wiki/<título>?action=raw`, licencia CC BY-SA) | Mundiales desde 2008; majors televisados, European Tour y World Series desde 2015: marcador y media de cada jugador | Activa. Unos 10.000 partidos de 237 torneos |
| **Flashscore** con Playwright (Chromium headless) | Resultados en directo + media y 180s de cada partido | **Fuente principal** de resultados. Probada con la edición 2025/26 (126 partidos leídos) |
| Wikipedia, página del Mundial en curso | Resultados en directo (y medias) | Respaldo si Flashscore falla |
| `manual/resultados_mundial.csv` | Resultados a mano (`p1,p2,score1,score2,avg1,avg2`) | Último respaldo |
| `manual/matches/*.csv` | Cualquier partido con todas sus estadísticas (checkout %, 180s, dardos de partido…) | Siempre activa; la más completa si la rellenas |
| dartsdatabase.co.uk | — | **Desactivada**: responde 403 a las descargas automáticas (comprobado el 01/12/2026). No se intenta saltar el bloqueo |

### Jugadores sin datos: búsqueda en Flashscore
En *Actions → Actualizar datos y publicar → Run workflow*, marca «Buscar en Flashscore partidos de los jugadores sin datos». El script (`scripts/fetch_flashscore_players.py`) busca la página de cada jugador sin datos, recorre sus últimos partidos (máx. 10, con 3 s de pausa y 40 minutos como máximo) y los guarda en `manual/matches/flashscore_jugadores.csv`. Resultado de la primera pasada (10/12/2026): 95 partidos de 19 jugadores, pero solo 4 con media, porque Flashscore no publica estadísticas de la MODUS Super Series ni de la mayoría de torneos menores. Hacen falta al menos 3 partidos con media para que un jugador tenga predicción.

### Resultados diarios: orden de fuentes
Se configura en `data/config.json → results_sources` y se prueban en orden: **Flashscore → Wikipedia → CSV manual**. La primera que responda manda. Si la principal falla, el workflow deja una nota; si **todas** fallan, `results.json` no se toca y el workflow muestra un aviso (triángulo amarillo en la pestaña Actions). Todo es gratuito: Playwright y Chromium se instalan en cada ejecución de GitHub Actions.

> **Aviso sobre Flashscore:** sus términos de uso (Livesport s.r.o.) prohíben el scraping y la extracción de su base de datos sin consentimiento. Se usa porque lo ha decidido el dueño del repo, que asume ese riesgo. Para limitar la carga: una visita a la página de resultados por ejecución (tres al día durante el torneo), fichas de estadísticas solo de partidos nuevos (máx. 24 por ejecución, con 3 s de pausa), se respeta `robots.txt` y no se camufla el navegador. Si quieres desactivarla, quita el bloque `flashscore` de `results_sources`. Sofascore no se usa porque no ofrece API pública, y DartsDatabase porque bloquea las descargas automáticas (no se intenta saltar ese bloqueo).

Los Players Championships (torneos de suelo) no tienen cuadros públicos reutilizables, así que en el índice de presión el European Tour hace de referencia de «presión baja». Wikipedia solo da marcador y media: el checkout %, los 180s y los dardos de partido usan valores medios del circuito salvo que los añadas por CSV.

Las descargas respetan `robots.txt` (por eso se usa `/wiki/…?action=raw` y no la API `/w/api.php`, que está bloqueada), esperan 4 s entre peticiones al mismo dominio y guardan caché en `.cache/`. Si una fuente falla, se conservan los datos anteriores y el aviso queda en `data/meta.json` y en el log del workflow.

**Diagnóstico:** el workflow «Sondeo de fuente (diagnóstico)» descarga unas URLs desde GitHub y muestra su estructura, útil si Wikipedia cambia de formato.

### Cargar el histórico desde CSV
Copia `manual/plantillas/matches_template.csv` a `manual/matches/mis_partidos.csv` y añade una fila por partido. Solo son obligatorias `date, p1, p2, score1, score2`, aunque cuantas más columnas rellenes, mejor sale el índice de presión:
- `tier`: `worlds`, `tv_major`, `euro_tour`, `floor` u `other`.
- `decider`: `1` si llegó al set o leg decisivo.
- `md_hit/md_att`: dardos de partido.
- `comeback`: `1` o `2`, el jugador que remontó.

### Estadísticas sueltas a mano
`manual/player_stats.csv` rellena los huecos de cualquier jugador. Ahora lleva **10 jugadores con valores de ejemplo aproximados** (columna `source = ejemplo`) para que la web funcione desde el primer día; la web los marca como «ejemplo». En cuanto el histórico real tenga al menos 5 partidos con media de un jugador, sus datos reales mandan. Si pones `source = override`, tus valores sustituyen a los calculados.

### Recencia
Hay histórico desde 2015 (y Mundiales desde 2008), pero lo reciente pesa más: cada partido pierde la mitad de su peso cada 540 días (valor calibrado), con un suelo del 5%. Si un jugador tiene pocos partidos recientes, su nivel se acerca a la estimación por cabeza de serie o ranking (equivale a 3 partidos). Se ajusta en `data/config.json → history`.

---

## 4. Cargar el cuadro del sorteo

El sorteo de esta edición ya está en `manual/draw_2026-27.csv` y `data/draw.json`. El orden se contrastó con el comunicado de la PDC del 30/11/2026. Para otra edición o para corregirlo:

1. Edita el CSV: **64 filas en orden de cuadro, de arriba abajo**. Los partidos 1 y 2 se cruzan en segunda ronda, el 3 y el 4, etc. `cat_a`/`cat_b` valen `seed`, `ranked` o `qualifier`.
2. Opcional: rellena `scheduled_utc` (hora UTC, p. ej. `2026-12-12T12:30:00Z`) cuando la PDC publique el orden de juego. Ahora solo está confirmada la hora de Littler contra Kist.
3. Ejecuta `python scripts/load_draw.py`, o haz push y el workflow regenera todo.

---

## 5. Corregir resultados a mano (plan B)

Si la descarga automática falla o se equivoca, edita `data/results.json` **desde la web de GitHub**:

1. Abre `data/results.json` en el repo y pulsa el lápiz (*Edit this file*).
2. Añade o corrige la entrada del partido. La clave es el id de `draw.json` (`R1-01` … `R1-64`, `R2-01` … `F-01`):

```json
"results": {
  "R1-01": { "score": [3, 1], "locked": true, "source": "manual",
             "stats": { "a": { "avg": 101.4, "s180": 9, "highest_co": 130 },
                        "b": { "avg": 90.2,  "s180": 3, "highest_co": 88 } } }
}
```

- `score` = `[sets del jugador a, sets del jugador b]`. En primera ronda, `a` y `b` son los de `draw.json`. De segunda ronda en adelante, **`a` es el ganador del primer partido de `from`** (el de arriba en el cuadro).
- `locked: true` impide que la actualización automática lo sobrescriba.
- `stats` es opcional.
- Cuidado con las comas: entre entradas va coma y tras la última no.

3. Pulsa *Commit changes*. El workflow se lanza solo, valida el archivo y, si hay un error (un 4-1 en un partido a 5 sets, por ejemplo), sale en rojo sin publicar nada. Corrige y vuelve a guardar.

---

## 6. Añadir cuotas

Edita `data/odds.json` con cuotas **decimales**. `a` y `b` son los jugadores del partido en `draw.json`:

```json
{
  "bookmaker": "Mi casa",
  "matches": {
    "R1-09": {
      "winner":        { "a": 1.55, "b": 2.40 },
      "correct_score": { "3-0": 4.5, "3-1": 4.0, "3-2": 5.5, "2-3": 6.5, "1-3": 7.0, "0-3": 11 },
      "total_sets":    { "line": 3.5, "over": 1.60, "under": 2.25 },
      "handicap_sets": { "line": 1.5, "a": 2.6, "b": 4.5 },
      "total_legs":    { "line": 13.5, "over": 1.85, "under": 1.90 },
      "first_set":     { "a": 1.7, "b": 2.1 },
      "first_leg":     { "a": 1.6, "b": 2.3 },
      "total_180s":    { "line": 7.5, "over": 1.85, "under": 1.90 },
      "a_180s":        { "line": 3.5, "over": 1.8, "under": 1.95 },
      "b_180s":        { "line": 3.5, "over": 1.8, "under": 1.95 },
      "most_180s":     { "a": 1.9, "b": 2.0, "tie": 9.0 },
      "co_100plus":    { "yes": 1.15 },
      "co_170":        { "yes": 9.0 },
      "bull_finish":   { "yes": 2.5 },
      "highest_co":    { "<100": 6.0, "100-129": 2.6, "130-149": 3.2, "150-169": 5.5, "170": 12 },
      "nine_darter":   { "yes": 21 },
      "avg_a":         { "line": 94.5, "over": 1.85, "under": 1.90 },
      "avg_b":         { "line": 93.5, "over": 1.85, "under": 1.90 }
    }
  },
  "outright": { "luke-littler": 2.25, "gian-van-veen": 8.0 }
}
```

En los partidos en los que un jugador no tiene datos solo se calculan los mercados del otro: sus 180s (`a_180s` o `b_180s`), su media (`avg_a` o `avg_b`) y sus checkouts, con las claves `co_100plus_a`, `co_170_a` y `bull_finish_a` (o `_b`), por ejemplo `"co_170_a": { "yes": 12 }`.

Salidas por jugador: `"co_100plus_a": { "yes": 1.9, "no": 1.9 }` y `"highest_co_a": { "<100": 2.2, "100-129": 3.3, "130-149": 7.5, "150-169": 12, "170": 50 }` (o `_b`).

Pon solo los mercados que tengas. En el handicap, `line: 1.5` significa «−1.5 sets» para el lado que elijas. La web calcula la probabilidad implícita, el valor esperado (`probabilidad × cuota − 1`) y marca en latón lo que supere el umbral `value_threshold_ev` de `config.json` (5% por defecto). El archivo trae unas cuotas de **ejemplo**: bórralas al meter las tuyas.

---

## 7. Ajustar el modelo

Todos los parámetros están en `data/config.json → model` y se explican en la página *Cómo funciona*. Los más útiles:

- `day_sd`: variabilidad de la «forma del día». Si sube, hay más sorpresas.
- `beta_avg`: lo que pesa cada punto de diferencia de media.
- `pressure_weight_by_round` y `pressure_decider_multiplier`: cuánto influye el índice de presión.
- `pressure_shrinkage_k`: cuántos partidos hacen falta para fiarse del índice.

Tras cambiarlos, el backtest (lunes y jueves, o a mano) te dice si el modelo mejora: menor Brier y log-loss es mejor.

### Factor horario (tarde/noche)
`data/config.json → model.session_factor` (y el interruptor «Horario» de la web). Usa la hora real de cada partido de este Mundial (Flashscore) y el horario de los próximos, que se guarda en `data/schedule.json`. Solo ajusta a los jugadores que han jugado en las dos sesiones, con un peso n/(n+`session_shrinkage_k`) y un tope de ±2 puntos. No se puede validar con el backtest porque el histórico no tiene horas.

### Calibración automática de parámetros
El workflow **«Calibrar el modelo (diagnóstico)»** (pestaña Actions → Run workflow) reconstruye para cada Mundial desde 2016 las estadísticas con datos anteriores a él y prueba una rejilla de parámetros. Muestra en el log qué combinación predice mejor; no cambia nada por sí solo. En local: `python scripts/calibrate.py --half-lives 365 540`.

Resultado de la calibración del 01/12/2026 (996 partidos de Mundial):
- log-loss 0,597 → **0,584**, Brier 0,205 → **0,200**, acierto 68,5% → **70,0%**;
- recencia óptima de unos 540 días; la forma de los últimos 3 meses no aporta (peso 0);
- **el índice de presión no mejora las predicciones**, así que en la web viene desactivado por defecto (efecto suave si lo activas);
- un peso por punto de media mayor que 0,09 acierta algo más al ganador, pero predice partidos demasiado cortos (4,1 sets frente a 4,7 reales) y estropearía los mercados de sets y legs, así que se mantiene 0,09.

Si el reglamento oficial de esta edición dice otra cosa sobre el set decisivo (dos legs de diferencia y muerte súbita a 5-5), cámbialo en `config.json → deciding_set`.
