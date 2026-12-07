/**
 * AiEngineTests.gs
 * Suite de pruebas automatizadas para la Versión 2 — Jugador contra la Máquina (Nivel I y Nivel II).
 *
 * Cómo ejecutar en Google Apps Script:
 * Selecciona `runAiStageV2Tests` y haz clic en "Ejecutar".
 * No escribe ni modifica la hoja de Google Sheets.
 */

function runAiStageV2Tests() {
  const results = [];

  function logMessage(msg) {
    if (typeof Logger !== 'undefined' && Logger.log) {
      Logger.log(msg);
    } else if (typeof console !== 'undefined' && console.log) {
      console.log(msg);
    }
  }

  function assert(condition, message) {
    if (!condition) {
      throw new Error('Assertion failed: ' + message);
    }
  }

  function assertEqual(actual, expected, message) {
    if (actual !== expected) {
      throw new Error(
        'Assertion failed: ' + message +
        ' (esperado=' + JSON.stringify(expected) + ', actual=' + JSON.stringify(actual) + ')'
      );
    }
  }

  function runTest(name, fn) {
    try {
      fn();
      results.push({ name: name, passed: true });
      logMessage('[PASS] ' + name);
    } catch (err) {
      results.push({ name: name, passed: false, error: err.message });
      logMessage('[FAIL] ' + name + ' -> ' + err.message);
    }
  }

  // 1. Nivel I: solo elige combinaciones libres en caras disponibles
  runTest('1. Nivel I elige únicamente combinaciones libres en caras disponibles', function () {
    const g = GameEngine.createGame('Ana', 'Máquina (Nivel I)', {
      playerAType: 'HUMAN',
      playerBType: 'AI'
    });
    // Bloqueamos 5 caras y dejamos solo 1 casilla vacía (RIGHT:7)
    g.faceStatus.FRONT = 'WON'; g.faceWinners.FRONT = 'A';
    g.faceStatus.BACK = 'DRAW';
    g.faceStatus.TOP = 'WON'; g.faceWinners.TOP = 'B';
    g.faceStatus.BOTTOM = 'DRAW';
    g.faceStatus.LEFT = 'DRAW';
    g.faces.RIGHT = ['X', 'O', 'X', 'O', 'X', 'O', 'O', null, 'X'];
    g.currentPlayer = 'B';

    const decision = AiEngine.chooseMove(g, 'B', AiEngine.LEVELS.LEVEL_1);
    assertEqual(decision.face, 'RIGHT', 'Debe elegir la única cara disponible RIGHT');
    assertEqual(decision.cell, 7, 'Debe elegir la única celda libre 7');
    assertEqual(decision.strategy, 'LEVEL_1_RANDOM', 'Estrategia LEVEL_1_RANDOM');
  });

  // 2. Nivel II — Etapa inicial: primer movimiento aleatorio válido cuando no hay amenaza
  runTest('2. Nivel II usa posición aleatoria válida en la etapa inicial (primera jugada)', function () {
    let g = GameEngine.createGame('Ana', 'Máquina (Nivel II)', {
      playerAType: 'HUMAN',
      playerBType: 'AI'
    });
    // Humano hace primera jugada en FRONT:0
    g = GameEngine.makeMove(g, 'A', 'FRONT', 0).state;

    const decision = AiEngine.chooseMove(g, 'B', AiEngine.LEVELS.LEVEL_2, function () { return 0.5; });
    assertEqual(decision.strategy, 'LEVEL_2_INITIAL_RANDOM', 'Primera jugada sin amenazas debe ser aleatoria');
    const moveRes = GameEngine.makeMove(g, 'B', decision.face, decision.cell);
    assertEqual(moveRes.ok, true, 'La jugada inicial aleatoria debe ser válida en GameEngine');
  });

  // 3. Nivel II — Prioridad 1: ganar cara cuando la máquina tiene 2 en línea (incluso si humano amenaza en otra cara)
  runTest('3. Nivel II prioriza ganar cara (2 en línea propia) sobre bloquear al rival', function () {
    const g = GameEngine.createGame('Ana', 'Máquina (Nivel II)', {
      playerAType: 'HUMAN',
      playerBType: 'AI'
    });
    // Humano amenaza con 2 en línea en FRONT (0, 1 -> falta 2)
    g.faces.FRONT[0] = 'X';
    g.faces.FRONT[1] = 'X';
    // Máquina tiene 2 en línea diagonal en TOP (0, 4 -> falta 8)
    g.faces.TOP[0] = 'O';
    g.faces.TOP[4] = 'O';
    g.history = [
      { turn: 1, player: 'A', symbol: 'X', face: 'FRONT', cell: 0 },
      { turn: 2, player: 'B', symbol: 'O', face: 'TOP', cell: 0 },
      { turn: 3, player: 'A', symbol: 'X', face: 'FRONT', cell: 1 },
      { turn: 4, player: 'B', symbol: 'O', face: 'TOP', cell: 4 },
      { turn: 5, player: 'A', symbol: 'X', face: 'LEFT', cell: 3 }
    ];
    g.currentPlayer = 'B';

    const decision = AiEngine.chooseMove(g, 'B', AiEngine.LEVELS.LEVEL_2);
    assertEqual(decision.face, 'TOP', 'Debe elegir TOP para ganar');
    assertEqual(decision.cell, 8, 'Debe completar la diagonal en celda 8');
    assertEqual(decision.strategy, 'LEVEL_2_WIN_FACE', 'Estrategia LEVEL_2_WIN_FACE');

    const res = GameEngine.makeMove(g, 'B', decision.face, decision.cell);
    assertEqual(res.ok, true, 'Jugada ganadora aceptada');
    assertEqual(res.state.faceWinners.TOP, 'B', 'Máquina conquista TOP');
    assertEqual(res.state.players.B.score, 1, 'Máquina suma +1 punto');
  });

  // 4. Nivel II — Prioridad 2: bloquear 2 en línea del humano
  runTest('4. Nivel II bloquea la tercera casilla cuando el humano tiene 2 en línea', function () {
    const g = GameEngine.createGame('Ana', 'Máquina (Nivel II)', {
      playerAType: 'HUMAN',
      playerBType: 'AI'
    });
    // Humano tiene 2 en línea vertical en LEFT (2, 5 -> falta 8)
    g.faces.LEFT[2] = 'X';
    g.faces.LEFT[5] = 'X';
    g.faces.BACK[4] = 'O';
    g.history = [
      { turn: 1, player: 'A', symbol: 'X', face: 'LEFT', cell: 2 },
      { turn: 2, player: 'B', symbol: 'O', face: 'BACK', cell: 4 },
      { turn: 3, player: 'A', symbol: 'X', face: 'LEFT', cell: 5 }
    ];
    g.currentPlayer = 'B';

    const decision = AiEngine.chooseMove(g, 'B', AiEngine.LEVELS.LEVEL_2);
    assertEqual(decision.face, 'LEFT', 'Debe acudir a la cara amenazada LEFT');
    assertEqual(decision.cell, 8, 'Debe bloquear en celda 8');
    assertEqual(decision.strategy, 'LEVEL_2_BLOCK_OPPONENT', 'Estrategia LEVEL_2_BLOCK_OPPONENT');
  });

  // 5. Nivel II — Prioridad por defecto: jugar posición central (casilla 5 / índice 4)
  runTest('5. Nivel II ocupa por defecto el centro (casilla 5 / índice 4) priorizando caras del rival', function () {
    const g = GameEngine.createGame('Ana', 'Máquina (Nivel II)', {
      playerAType: 'HUMAN',
      playerBType: 'AI'
    });
    // Ya pasó la etapa inicial (máquina ya jugó 1 vez), sin 2 en línea
    g.faces.BOTTOM[0] = 'X'; // Humano marcó una esquina en BOTTOM (centro 4 libre)
    g.faces.FRONT[4] = 'O';  // Centro de FRONT ya ocupado
    g.history = [
      { turn: 1, player: 'A', symbol: 'X', face: 'BOTTOM', cell: 0 },
      { turn: 2, player: 'B', symbol: 'O', face: 'FRONT', cell: 4 },
      { turn: 3, player: 'A', symbol: 'X', face: 'TOP', cell: 4 } // Centro de TOP ocupado por X
    ];
    g.faces.TOP[4] = 'X';
    g.currentPlayer = 'B';

    const decision = AiEngine.chooseMove(g, 'B', AiEngine.LEVELS.LEVEL_2);
    assertEqual(decision.face, 'BOTTOM', 'Prioriza centro de cara donde el humano ya tiene marca');
    assertEqual(decision.cell, 4, 'Posición central índice 4 (casilla 5)');
    assertEqual(decision.strategy, 'LEVEL_2_CENTER_DEFENSE', 'Estrategia LEVEL_2_CENTER_DEFENSE');
  });

  // 6. Nivel II — Centro por defecto en cara vacía cuando ninguna cara del rival tiene centro libre
  runTest('6. Nivel II ocupa centro (índice 4) de otra cara libre si las caras del rival ya tienen centro ocupado', function () {
    const g = GameEngine.createGame('Ana', 'Máquina (Nivel II)', {
      playerAType: 'HUMAN',
      playerBType: 'AI'
    });
    g.faces.FRONT[4] = 'X';
    g.faces.BACK[4] = 'O';
    g.faces.TOP[4] = 'X';
    g.faces.BOTTOM[4] = 'O';
    g.faces.LEFT[4] = 'X';
    // Solo RIGHT tiene el centro (4) libre
    g.history = [
      { turn: 1, player: 'A', symbol: 'X', face: 'FRONT', cell: 4 },
      { turn: 2, player: 'B', symbol: 'O', face: 'BACK', cell: 4 },
      { turn: 3, player: 'A', symbol: 'X', face: 'TOP', cell: 4 },
      { turn: 4, player: 'B', symbol: 'O', face: 'BOTTOM', cell: 4 },
      { turn: 5, player: 'A', symbol: 'X', face: 'LEFT', cell: 4 }
    ];
    g.currentPlayer = 'B';

    const decision = AiEngine.chooseMove(g, 'B', AiEngine.LEVELS.LEVEL_2);
    assertEqual(decision.face, 'RIGHT', 'Debe elegir la única cara con centro libre RIGHT');
    assertEqual(decision.cell, 4, 'Debe ocupar el centro índice 4');
    assertEqual(decision.strategy, 'LEVEL_2_CENTER_DEFAULT', 'Estrategia LEVEL_2_CENTER_DEFAULT');
  });

  // 7. Nivel II — Respaldo aleatorio cuando los 6 centros ya están ocupados
  runTest('7. Nivel II usa respaldo aleatorio cuando todos los centros disponibles están ocupados', function () {
    const g = GameEngine.createGame('Ana', 'Máquina (Nivel II)', {
      playerAType: 'HUMAN',
      playerBType: 'AI'
    });
    const faces = GameEngine.FACES;
    for (let i = 0; i < faces.length; i++) {
      g.faces[faces[i]][4] = i % 2 === 0 ? 'X' : 'O';
    }
    g.history = [
      { turn: 1, player: 'A', symbol: 'X', face: 'FRONT', cell: 4 },
      { turn: 2, player: 'B', symbol: 'O', face: 'BACK', cell: 4 },
      { turn: 3, player: 'A', symbol: 'X', face: 'TOP', cell: 4 }
    ];
    g.currentPlayer = 'B';

    const decision = AiEngine.chooseMove(g, 'B', AiEngine.LEVELS.LEVEL_2);
    assertEqual(decision.strategy, 'LEVEL_2_RANDOM_FALLBACK', 'Estrategia LEVEL_2_RANDOM_FALLBACK');
    assert(decision.cell !== 4, 'No puede elegir centro ya ocupado');
    const moveRes = GameEngine.makeMove(g, 'B', decision.face, decision.cell);
    assertEqual(moveRes.ok, true, 'Movimiento de respaldo es legal');
  });

  // 8. Integración completa con GameService (apiCreateAiGame -> apiMakeMove -> apiRequestAiMove -> apiResetGame)
  runTest('8. Integración completa de GameService con AiEngine (Nivel I y Nivel II)', function () {
    const created = apiCreateAiGame('Ana', 'LEVEL_2');
    assertEqual(created.ok, true, 'apiCreateAiGame exitoso');
    assertEqual(created.state.players.A.type, 'HUMAN', 'Player A es HUMAN');
    assertEqual(created.state.players.B.type, 'AI', 'Player B es AI');
    assertEqual(created.state.players.B.name, 'Máquina (Nivel II)', 'Nombre visible Nivel II');
    assertEqual(created.state.aiLevel, 'LEVEL_2', 'Nivel guardado LEVEL_2');

    const gameId = created.state.id;

    // Si se intenta pedir jugada IA en turno del humano -> rechaza NOT_AI_TURN
    const wrongTurnAi = apiRequestAiMove(gameId);
    assertEqual(wrongTurnAi.ok, false, 'Rechaza IA en turno del humano');
    assertEqual(wrongTurnAi.errorCode, 'NOT_AI_TURN', 'Código NOT_AI_TURN');

    // Humano juega -> turno pasa a B (AI)
    const humanMove = apiMakeMove(gameId, 'A', 'FRONT', 0);
    assertEqual(humanMove.ok, true, 'Jugada humana válida');
    assertEqual(humanMove.state.currentPlayer, 'B', 'Turno pasa a la máquina');

    // Máquina responde
    const aiMove = apiRequestAiMove(gameId);
    assertEqual(aiMove.ok, true, 'apiRequestAiMove exitoso');
    assertEqual(aiMove.state.currentPlayer, 'A', 'Turno regresa al humano');
    assertEqual(aiMove.state.history.length, 2, 'Historial tiene 2 jugadas');
    assertEqual(aiMove.aiDecision.level, 'LEVEL_2', 'Nivel reportado LEVEL_2');

    // Reinicio conserva el modo IA y su nivel
    const reset = apiResetGame(gameId);
    assertEqual(reset.ok, true, 'apiResetGame conserva configuración IA');
    assertEqual(reset.state.players.B.type, 'AI', 'Player B sigue siendo AI');
    assertEqual(reset.state.aiLevel, 'LEVEL_2', 'Nivel sigue siendo LEVEL_2');
    assertEqual(reset.state.history.length, 0, 'Historial reiniciado');

    // Limpieza en StateStore
    StateStore.remove(gameId);
  });

  const passedCount = results.filter(function (r) { return r.passed; }).length;
  const failedCount = results.length - passedCount;
  const summary =
    'RESUMEN ETAPA V2 (IA): ' +
    passedCount +
    '/' +
    results.length +
    ' pruebas aprobadas (' +
    failedCount +
    ' fallidas).';

  logMessage('------------------------------------------------------------');
  logMessage(summary);

  if (failedCount > 0) {
    throw new Error(summary);
  }

  return {
    total: results.length,
    passed: passedCount,
    failed: failedCount,
    results: results
  };
}
