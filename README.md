# Tricky3D — Rubik Tic-Tac-Toe 3D

Videojuego web tridimensional de Triqui (Tic-Tac-Toe) sobre las 6 caras de un cubo estilo Rubik (**54 posiciones** en total), desarrollado con **Google Apps Script (V8)**, **HTML5/CSS3/JS** y **Three.js**.

---

## Modos de juego

1. **Local (1 dispositivo):** Dos jugadores humanos (`X` y `O`) turnándose en el mismo dispositivo. Tras cada jugada a partir del turno #2, el cubo rota automáticamente hacia la cara de la penúltima jugada.
2. **Multiplayer Online (2 dispositivos):** Dos participantes en dispositivos distintos sincronizados mediante Google Sheets (hoja `Jugadas`), con lobby multi-sala, pantalla de espera con timer cada **10 s**, reconexión idempotente y rotación automática aleatoria tras cada jugada.
3. **Jugador contra la Máquina (Nivel I y Nivel II):**
   * **Nivel I (Básico):** Elige una combinación libre `(cara, posición)` aleatoria.
   * **Nivel II (Táctico):** 1) Gana la cara si tiene 2 en línea → 2) Bloquea si el rival tiene 2 en línea → 3) Defensa aleatoria en la etapa inicial → 4) Controla por defecto la posición central (casilla 5) para cortar diagonales → 5) Respaldo aleatorio.
   * Las partidas contra la máquina se almacenan en caché temporal (`CacheService`) y **no** escriben en Google Sheets.

---

## Integración por URL (desde app externa de login)

La Web App es **idempotente** y puede invocarse directamente con parámetros por URL:

```text
https://script.google.com/macros/s/<DEPLOYMENT_ID>/exec?email=ana@gmail.com&alias=Ana
```

Parámetros soportados por `doGet(e)`:
* `email` *(alias: `correo`)* — Identificador único del participante.
* `alias` *(alias: `nombre`, `name`, `player`)* — Nombre corto visible en pantalla.
* `gameId` *(opcional; alias: `idJuego`, `id`)* — Reconecta a una partida específica si pertenece al jugador.

Si el usuario recarga la página, `apiMpCheckSession` detecta automáticamente si ya tiene una partida **`En curso`** o una sala propia **`No iniciado`** y lo reconecta sin crear duplicados.

### Control de acceso exclusivo por URL (hoja `config`)

En el mismo Google Sheet existe la pestaña **`config`** (creada automáticamente si no existe) con las columnas `Parametro | Valor | Descripcion`:

* **`SOLO_URL = 1`** *(por defecto)*: restringe el acceso exclusivamente a usuarios que lleguen mediante parámetros URL (oculta todos los formularios manuales y bloquea `apiCreateGame` en el backend).
* **`SOLO_URL = 0`** *(o distinto de `1`)*: habilita también el ingreso manual desde la interfaz (**Local**, **Contra la máquina** y **Online**).

---

## Efectos de sonido

Implementados en `src/SoundEngine.js.html` mediante **Web Audio API** nativa (sin archivos externos ni dependencias CORS), con botón de silenciar (`🔊 Sonido` / `🔇 Silencio`) en el encabezado:
* **Cambio de turno**
* **Conquista de cara**
* **Conquista del juego** *(y cadencia neutra en caso de empate)*

---

## Persistencia Multiplayer en Google Sheets

* **Hoja:** `Jugadas` (`63` columnas: `A..BK`)
* **Columnas:**
  * `A`: `Timestamp`
  * `B`: `Id Juego` (único por fecha, ej. `2026120601`)
  * `C`: `Jugador A Email` · `D`: `Jugador A Alias` · `E`: `Estado Jugador A`
  * `F`: `Jugador B Email` · `G`: `Jugador B Alias` · `H`: `Estado Jugador B`
  * `I`: `Estado Juego` (`No iniciado` | `En curso` | `Terminado` | `Cancelado`)
  * `J..BK`: `Jugada01` .. `Jugada54`
* **Formato de jugada (4 caracteres):** `<Jugador><Cara><Casilla>` (ej. `AFR5` = Jugador `A`, cara `FRONT`, casilla `5` centro).
  * Caras: `FR` (Front), `BA` (Back), `TO` (Top), `LE` (Left), `RI` (Right), `BT` (Bottom).
  * Casillas: `1..9` (donde `5` es el centro de la cuadrícula 3 × 3).

---

## Arquitectura del proyecto (`src/`)

| Archivo | Responsabilidad |
|---|---|
| `Code.gs` | `doGet(e)` con lectura de parámetros URL, configuración `config` e `include()` para plantillas HTML. |
| `ConfigStore.gs` | Lee/inicializa el parámetro `SOLO_URL` en la hoja `config` de Google Sheets. |
| `GameEngine.gs` | Motor lógico puro e independiente de GAS y Three.js (reglas, validaciones, 8 líneas ganadoras, victoria matemática anticipada). |
| `StateStore.gs` | Persistencia temporal (`CacheService`) para modo Local y modo vs. Máquina. |
| `AiEngine.gs` | Motor de inteligencia artificial desacoplado (Nivel I y Nivel II). |
| `GameService.gs` | Fachada `google.script.run` para Local y vs. Máquina (`apiCreateGame`, `apiCreateAiGame`, `apiMakeMove`, `apiRequestAiMove`, `apiResetGame`). |
| `MoveCodec.gs` | Traductor entre códigos compactos de Sheets (`AFR5`) y coordenadas del motor (`FRONT`, índice `4`). |
| `SheetStore.gs` | Persistencia *event-sourced* en la hoja `Jugadas` con `LockService` y espejo rápido en `CacheService`. |
| `MultiplayerService.gs` | Fachada `google.script.run` para lobby multi-sala y sincronización (`apiMp*`). |
| `SoundEngine.js.html` | Efectos de sonido sintetizados con Web Audio API (cambio de turno, conquista de cara y conquista del juego). |
| `Cube3D.js.html` | Módulo Three.js: cubo 3D de color base uniforme, 54 celdas por raycasting, símbolos 3D `X`/`O`, rotación manual por cuaterniones y `rotateCubeToFace()` con SLERP. |
| `Index.html`, `Styles.html`, `Game.js.html` | Interfaz web responsive y controlador unificado (Local, Multiplayer y vs. Máquina). |
| `GameEngineTests.gs`, `MultiplayerTests.gs`, `AiEngineTests.gs`, `ConfigTests.gs` | Suites de pruebas automatizadas (`35` pruebas en total) ejecutables en el editor de Apps Script. |

---

## Pruebas y despliegue con Clasp

* **Pruebas en Apps Script Editor:**
  * `runAllStage1Tests()` — 12 pruebas del motor lógico.
  * `runMultiplayerStageM1Tests()` — 10 pruebas en memoria de Sheets/Lobby (no modifica datos reales).
  * `runAiStageV2Tests()` — 8 pruebas de Nivel I y Nivel II.
  * `runConfigAndUrlModeTests()` — 5 pruebas de la hoja `config` y bloqueo `SOLO_URL`.
  * `testRealSheetConnectionAndAuthorize()` / `initializeRealConfigSheet()` — verifican conexión OAuth y encabezados en las hojas `Jugadas` y `config`.
* **Despliegue CLI:**
  ```bash
  clasp push --force
  clasp deploy -i <DEPLOYMENT_ID> -d "Descripción de versión"
  ```
