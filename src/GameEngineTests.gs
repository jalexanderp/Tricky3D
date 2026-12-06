/**
 * GameEngineTests.gs
 * Suite de pruebas unitarias y de integración para la Etapa 1 (Motor lógico y GameService).
 *
 * Cómo ejecutar en Google Apps Script:
 * 1. Abre el proyecto en el editor de Apps Script.
 * 2. Selecciona la función `runAllStage1Tests` en la barra superior.
 * 3. Haz clic en "Ejecutar" y revisa el Registro de ejecución.
 */

function runAllStage1Tests() {
  const results = [];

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

  function logMessage(msg) {
    if (typeof Logger !== 'undefined' && Logger.log) {
      Logger.log(msg);
    } else if (typeof console !== 'undefined' && console.log) {
      console.log(msg);
    }
  }

  // Helper para ejecutar una secuencia de jugadas alternadas y verificar que todas son válidas
  function playSequence(initialState, moves) {
    let state = initialState;
    let lastResult = null;
    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      lastResult = GameEngine.makeMove(state, m.player, m.face, m.cell);
      assert(
        lastResult.ok,
        'Movimiento #' + (i + 1) + ' (' + m.player + ' en ' + m.face + ':' + m.cell + ') falló: ' + lastResult.error
      );
      state = lastResult.state;
    }
    return { state: state, lastResult: lastResult };
  }

  // Helper para que un jugador conquiste una cara en 5 jugadas alternadas
  // (el rival juega en una cara de sacrificio `dumpFace` con sus celdas libres)
  function winFaceForPlayerA(state, targetFace, dumpFace, dumpCells) {
    // Asegura que sea turno de A
    assertEqual(state.currentPlayer, 'A', 'Debe ser turno de A para winFaceForPlayerA');
    return playSequence(state, [
      { player: 'A', face: targetFace, cell: 0 },
      { player: 'B', face: dumpFace, cell: dumpCells[0] },
      { player: 'A', face: targetFace, cell: 1 },
      { player: 'B', face: dumpFace, cell: dumpCells[1] },
      { player: 'A', face: targetFace, cell: 2 }
    ]);
  }

  // -------------------------------------------------------------------------
  // 1. Creación de partida y validación de nombres
  // -------------------------------------------------------------------------
  runTest('1. Creación de partida y estado inicial válido', function () {
    const game = GameEngine.createGame('  Ana  ', 'Bruno');
    assert(typeof game.id === 'string' && game.id.length > 0, 'Debe generar un id');
    assertEqual(game.status, 'PLAYING', 'Estado inicial PLAYING');
    assertEqual(game.currentPlayer, 'A', 'Inicia Player A');
    assertEqual(game.players.A.name, 'Ana', 'Nombre A recortado');
    assertEqual(game.players.A.symbol, 'X', 'Player A usa X');
    assertEqual(game.players.A.score, 0, 'Score inicial A es 0');
    assertEqual(game.players.A.type, 'HUMAN', 'Player A es HUMAN');
    assertEqual(game.players.B.name, 'Bruno', 'Nombre B correcto');
    assertEqual(game.players.B.symbol, 'O', 'Player B usa O');
    assertEqual(game.players.B.score, 0, 'Score inicial B es 0');
    assertEqual(game.history.length, 0, 'Historial vacío');
    assertEqual(game.lastMove, null, 'lastMove inicial null');

    for (let i = 0; i < GameEngine.FACES.length; i++) {
      const f = GameEngine.FACES[i];
      assertEqual(game.faces[f].length, 9, 'Cara ' + f + ' tiene 9 celdas');
      assertEqual(game.faceStatus[f], 'AVAILABLE', 'Cara ' + f + ' disponible');
      assertEqual(game.faceWinners[f], null, 'Cara ' + f + ' sin ganador');
    }

    let threwEmpty = false;
    try {
      GameEngine.createGame('   ', 'Bruno');
    } catch (e) {
      threwEmpty = true;
    }
    assert(threwEmpty, 'Debe rechazar nombres vacíos');
  });

  // -------------------------------------------------------------------------
  // 2. Alternancia de turnos y libertad entre las 6 caras
  // -------------------------------------------------------------------------
  runTest('2. Alternancia de turnos y libertad de elegir cualquiera de las 6 caras', function () {
    const g0 = GameEngine.createGame('Ana', 'Bruno');
    const seq = playSequence(g0, [
      { player: 'A', face: 'FRONT', cell: 4 },
      { player: 'B', face: 'TOP', cell: 0 },
      { player: 'A', face: 'BACK', cell: 8 },
      { player: 'B', face: 'LEFT', cell: 2 },
      { player: 'A', face: 'RIGHT', cell: 6 },
      { player: 'B', face: 'BOTTOM', cell: 4 }
    ]);

    const s = seq.state;
    assertEqual(s.faces.FRONT[4], 'X', 'FRONT[4] = X');
    assertEqual(s.faces.TOP[0], 'O', 'TOP[0] = O');
    assertEqual(s.faces.BACK[8], 'X', 'BACK[8] = X');
    assertEqual(s.faces.LEFT[2], 'O', 'LEFT[2] = O');
    assertEqual(s.faces.RIGHT[6], 'X', 'RIGHT[6] = X');
    assertEqual(s.faces.BOTTOM[4], 'O', 'BOTTOM[4] = O');
    assertEqual(s.currentPlayer, 'A', 'Tras 6 jugadas vuelve el turno a A');
    assertEqual(s.history.length, 6, 'Historial con 6 movimientos');
  });

  // -------------------------------------------------------------------------
  // 3. Validaciones de movimientos inválidos sin mutar estado
  // -------------------------------------------------------------------------
  runTest('3. Validaciones de movimientos inválidos (sin mutar estado)', function () {
    const g0 = GameEngine.createGame('Ana', 'Bruno');
    const r1 = GameEngine.makeMove(g0, 'A', 'FRONT', 4);
    assert(r1.ok, 'Primera jugada válida');
    const s1 = r1.state;
    const snapshotBefore = JSON.stringify(s1);

    // Turno incorrecto (A intenta jugar dos veces seguidas)
    const badTurn = GameEngine.makeMove(s1, 'A', 'FRONT', 0);
    assertEqual(badTurn.ok, false, 'Debe rechazar turno incorrecto');
    assertEqual(badTurn.errorCode, 'NOT_YOUR_TURN', 'Código NOT_YOUR_TURN');

    // Posición ya ocupada
    const occupied = GameEngine.makeMove(s1, 'B', 'FRONT', 4);
    assertEqual(occupied.ok, false, 'Debe rechazar celda ocupada');
    assertEqual(occupied.errorCode, 'CELL_OCCUPIED', 'Código CELL_OCCUPIED');

    // Cara inexistente
    const badFace = GameEngine.makeMove(s1, 'B', 'DIAGONAL', 0);
    assertEqual(badFace.ok, false, 'Debe rechazar cara inválida');
    assertEqual(badFace.errorCode, 'INVALID_FACE', 'Código INVALID_FACE');

    // Índices inválidos
    const badCells = [-1, 9, 1.5, '0', null];
    for (let i = 0; i < badCells.length; i++) {
      const res = GameEngine.makeMove(s1, 'B', 'TOP', badCells[i]);
      assertEqual(res.ok, false, 'Debe rechazar celda ' + badCells[i]);
      assertEqual(res.errorCode, 'INVALID_CELL', 'Código INVALID_CELL');
    }

    assertEqual(JSON.stringify(s1), snapshotBefore, 'El estado original no debe mutar ante rechazos');
  });

  // -------------------------------------------------------------------------
  // 4. Detección de las 8 combinaciones ganadoras (X y O)
  // -------------------------------------------------------------------------
  runTest('4. Detección de las 8 combinaciones ganadoras para X y O', function () {
    const lines = GameEngine.WINNING_LINES;
    assertEqual(lines.length, 8, 'Deben existir 8 líneas ganadoras');

    const symbols = ['X', 'O'];
    for (let sIdx = 0; sIdx < symbols.length; sIdx++) {
      const sym = symbols[sIdx];
      for (let i = 0; i < lines.length; i++) {
        const board = Array(9).fill(null);
        board[lines[i][0]] = sym;
        board[lines[i][1]] = sym;
        board[lines[i][2]] = sym;
        assertEqual(
          GameEngine.checkFaceWinner(board),
          sym,
          'Debe detectar ganador ' + sym + ' en línea ' + JSON.stringify(lines[i])
        );
      }
    }

    // Tablero sin ganador
    const incomplete = ['X', 'O', 'X', null, 'O', null, null, null, null];
    assertEqual(GameEngine.checkFaceWinner(incomplete), null, 'Sin ganador en tablero incompleto');
  });

  // -------------------------------------------------------------------------
  // 5. Bloqueo de cara ganada y actualización de puntuación
  // -------------------------------------------------------------------------
  runTest('5. Conquista de cara, incremento de puntaje y bloqueo permanente', function () {
    const g0 = GameEngine.createGame('Ana', 'Bruno');
    const seq = playSequence(g0, [
      { player: 'A', face: 'FRONT', cell: 0 },
      { player: 'B', face: 'TOP', cell: 0 },
      { player: 'A', face: 'FRONT', cell: 4 },
      { player: 'B', face: 'TOP', cell: 1 },
      { player: 'A', face: 'FRONT', cell: 8 } // Diagonal principal: A gana FRONT
    ]);

    const s = seq.state;
    assertEqual(seq.lastResult.moveResult.faceOutcome, 'WON', 'Cara ganada');
    assertEqual(seq.lastResult.moveResult.faceWinner, 'A', 'Ganador de FRONT es A');
    assertEqual(s.faceStatus.FRONT, 'WON', 'FRONT en estado WON');
    assertEqual(s.faceWinners.FRONT, 'A', 'faceWinners.FRONT = A');
    assertEqual(JSON.stringify(s.faceWinningLines.FRONT), '[0,4,8]', 'faceWinningLines.FRONT = [0,4,8]');
    assertEqual(s.players.A.score, 1, 'Score A = 1');
    assertEqual(s.players.B.score, 0, 'Score B = 0');

    // Intentar jugar en celda vacía de la cara bloqueada FRONT
    const lockedAttempt = GameEngine.makeMove(s, 'B', 'FRONT', 1);
    assertEqual(lockedAttempt.ok, false, 'No se puede jugar en cara conquistada');
    assertEqual(lockedAttempt.errorCode, 'FACE_LOCKED', 'Código FACE_LOCKED');
  });

  // -------------------------------------------------------------------------
  // 6. Detección de empate en una cara (sin otorgar puntos y bloqueada)
  // -------------------------------------------------------------------------
  runTest('6. Empate en una cara (DRAW, 0 puntos, bloqueada)', function () {
    // Tablero empatado en FRONT:
    // X O X
    // X O O
    // O X X
    const g0 = GameEngine.createGame('Ana', 'Bruno');
    const seq = playSequence(g0, [
      { player: 'A', face: 'FRONT', cell: 0 }, // X
      { player: 'B', face: 'FRONT', cell: 1 }, // O
      { player: 'A', face: 'FRONT', cell: 2 }, // X
      { player: 'B', face: 'FRONT', cell: 4 }, // O
      { player: 'A', face: 'FRONT', cell: 3 }, // X
      { player: 'B', face: 'FRONT', cell: 5 }, // O
      { player: 'A', face: 'FRONT', cell: 7 }, // X
      { player: 'B', face: 'FRONT', cell: 6 }, // O
      { player: 'A', face: 'FRONT', cell: 8 }  // X -> empate
    ]);

    const s = seq.state;
    assertEqual(seq.lastResult.moveResult.faceOutcome, 'DRAW', 'Resultado de cara DRAW');
    assertEqual(s.faceStatus.FRONT, 'DRAW', 'FRONT bloqueada por empate');
    assertEqual(s.faceWinners.FRONT, null, 'Sin ganador en FRONT');
    assertEqual(s.players.A.score, 0, 'Score A sigue en 0');
    assertEqual(s.players.B.score, 0, 'Score B sigue en 0');

    const lockedAttempt = GameEngine.makeMove(s, 'B', 'FRONT', 0);
    assertEqual(lockedAttempt.ok, false, 'Cara empatada queda bloqueada');
    assertEqual(lockedAttempt.errorCode, 'FACE_LOCKED', 'Código FACE_LOCKED');
  });

  // -------------------------------------------------------------------------
  // 7. Regla especial de rotación automática (Jugada #1 sin giro; #2+ penúltima jugada)
  // -------------------------------------------------------------------------
  runTest('7. Objetivo de rotación automática (Turno 1 sin giro, Turno 2+ penúltima jugada)', function () {
    const g0 = GameEngine.createGame('Ana', 'Bruno');

    // Jugada #1: A juega en TOP -> sin rotación automática (null)
    const r1 = GameEngine.makeMove(g0, 'A', 'TOP', 4);
    assertEqual(r1.moveResult.autoRotateToFace, null, 'Jugada #1 no rota automáticamente');

    // Jugada #2: B juega en LEFT -> rota a TOP (penúltima jugada, donde jugó A)
    const r2 = GameEngine.makeMove(r1.state, 'B', 'LEFT', 2);
    assertEqual(r2.moveResult.autoRotateToFace, 'TOP', 'Jugada #2 rota hacia TOP (penúltima)');

    // Jugada #3: A juega en RIGHT -> rota a LEFT (penúltima jugada, donde jugó B)
    const r3 = GameEngine.makeMove(r2.state, 'A', 'RIGHT', 0);
    assertEqual(r3.moveResult.autoRotateToFace, 'LEFT', 'Jugada #3 rota hacia LEFT (penúltima)');

    // Jugada #4: B juega en la misma cara consecutiva (RIGHT) -> objetivo RIGHT
    const r4 = GameEngine.makeMove(r3.state, 'B', 'RIGHT', 1);
    assertEqual(r4.moveResult.autoRotateToFace, 'RIGHT', 'Misma cara consecutiva mantiene RIGHT');
  });

  // -------------------------------------------------------------------------
  // 8. Finalización por victoria matemática anticipada (4 caras ganadas)
  // -------------------------------------------------------------------------
  runTest('8. Victoria matemática anticipada al conquistar 4 caras (con 2 libres)', function () {
    let s = GameEngine.createGame('Ana', 'Bruno');

    // A gana FRONT, TOP, LEFT, RIGHT; B juega en BACK y BOTTOM sin completar líneas
    // Patrón seguro de hasta 6 celdas sin tres en línea: [0, 1, 3, 5, 7, 8]
    let res = winFaceForPlayerA(s, 'FRONT', 'BACK', [0, 1]);
    s = res.state;
    // Ahora es turno de B; B juega en BACK:3 para devolver turno a A
    res = GameEngine.makeMove(s, 'B', 'BACK', 3);
    s = res.state;

    res = winFaceForPlayerA(s, 'TOP', 'BACK', [5, 7]);
    s = res.state;
    res = GameEngine.makeMove(s, 'B', 'BACK', 8);
    s = res.state;

    res = winFaceForPlayerA(s, 'LEFT', 'BOTTOM', [0, 1]);
    s = res.state;
    assertEqual(s.status, 'PLAYING', 'Con 3-0 y 3 caras libres aún no termina (B puede empatar 3-3)');
    res = GameEngine.makeMove(s, 'B', 'BOTTOM', 3);
    s = res.state;

    res = winFaceForPlayerA(s, 'RIGHT', 'BOTTOM', [5, 7]);
    s = res.state;
    assertEqual(s.players.A.score, 4, 'Score A = 4');
    assertEqual(s.players.B.score, 0, 'Score B = 0');
    assertEqual(s.status, 'FINISHED', 'Partida termina inmediatamente con 4 caras ganadas');
    assertEqual(s.winner, 'A', 'Ganador global es A');
    assertEqual(s.gameOverReason, 'MATHEMATICAL_VICTORY', 'Razón MATHEMATICAL_VICTORY');
    assertEqual(res.lastResult.moveResult.autoRotateToFace, null, 'Al terminar la partida no rota');

    // No se permiten más jugadas tras finalizar
    const afterEnd = GameEngine.makeMove(s, 'B', 'BOTTOM', 2);
    assertEqual(afterEnd.ok, false, 'No permite jugar tras finalizar');
    assertEqual(afterEnd.errorCode, 'GAME_FINISHED', 'Código GAME_FINISHED');
  });

  // -------------------------------------------------------------------------
  // 9. Victoria matemática anticipada con empates (A=3, B=0, 2 empates, 1 libre)
  // -------------------------------------------------------------------------
  runTest('9. Victoria matemática anticipada con empates y verificación de no-cierre prematuro', function () {
    // Caso 1: A=2, B=1, 2 caras DRAW, 1 AVAILABLE -> B aún puede empatar 2-2 (sigue PLAYING)
    const openState = GameEngine.createGame('Ana', 'Bruno');
    openState.faceStatus.FRONT = 'WON'; openState.faceWinners.FRONT = 'A';
    openState.faceStatus.BACK = 'WON'; openState.faceWinners.BACK = 'A';
    openState.faceStatus.TOP = 'WON'; openState.faceWinners.TOP = 'B';
    openState.faceStatus.BOTTOM = 'DRAW';
    openState.faceStatus.LEFT = 'DRAW';
    GameEngine.updateScore(openState);

    const checkOpen = GameEngine.checkGameOver(openState);
    assertEqual(checkOpen.isOver, false, '2-1 con 1 disponible NO debe terminar (B puede empatar 2-2)');

    // Caso 2: A=3, B=0, 2 caras DRAW, 1 AVAILABLE -> B máximo llega a 1 (3 > 0 + 1) -> FINISHED
    const wonState = GameEngine.createGame('Ana', 'Bruno');
    wonState.faceStatus.FRONT = 'WON'; wonState.faceWinners.FRONT = 'A';
    wonState.faceStatus.BACK = 'WON'; wonState.faceWinners.BACK = 'A';
    wonState.faceStatus.TOP = 'WON'; wonState.faceWinners.TOP = 'A';
    wonState.faceStatus.BOTTOM = 'DRAW';
    wonState.faceStatus.LEFT = 'DRAW';
    GameEngine.updateScore(wonState);

    const checkWon = GameEngine.checkGameOver(wonState);
    assertEqual(checkWon.isOver, true, '3-0 con 2 empates y 1 disponible DEBE terminar');
    assertEqual(checkWon.winner, 'A', 'Ganador A por victoria matemática');
    assertEqual(checkWon.reason, 'MATHEMATICAL_VICTORY', 'Razón MATHEMATICAL_VICTORY');
  });

  // -------------------------------------------------------------------------
  // 10. Empate final con las 6 caras resueltas (3-3)
  // -------------------------------------------------------------------------
  runTest('10. Empate final al resolver las 6 caras (3-3)', function () {
    const drawState = GameEngine.createGame('Ana', 'Bruno');
    drawState.faceStatus.FRONT = 'WON'; drawState.faceWinners.FRONT = 'A';
    drawState.faceStatus.BACK = 'WON'; drawState.faceWinners.BACK = 'A';
    drawState.faceStatus.TOP = 'WON'; drawState.faceWinners.TOP = 'A';
    drawState.faceStatus.BOTTOM = 'WON'; drawState.faceWinners.BOTTOM = 'B';
    drawState.faceStatus.LEFT = 'WON'; drawState.faceWinners.LEFT = 'B';
    drawState.faceStatus.RIGHT = 'WON'; drawState.faceWinners.RIGHT = 'B';
    GameEngine.updateScore(drawState);

    const check = GameEngine.checkGameOver(drawState);
    assertEqual(check.isOver, true, 'Debe finalizar con 6 caras resueltas');
    assertEqual(check.winner, 'DRAW', 'Empate global 3-3');
    assertEqual(check.reason, 'ALL_FACES_RESOLVED', 'Razón ALL_FACES_RESOLVED');
  });

  // -------------------------------------------------------------------------
  // 11. Reinicio de partida (resetGame)
  // -------------------------------------------------------------------------
  runTest('11. Reinicio de partida limpia tableros y puntajes conservando jugadores', function () {
    const g0 = GameEngine.createGame('Ana', 'Bruno', { id: 'GAME_FIXED' });
    const r1 = GameEngine.makeMove(g0, 'A', 'FRONT', 0);
    const reset = GameEngine.resetGame(r1.state);

    assertEqual(reset.id, 'GAME_FIXED', 'Conserva el mismo gameId');
    assertEqual(reset.players.A.name, 'Ana', 'Conserva nombre A');
    assertEqual(reset.players.B.name, 'Bruno', 'Conserva nombre B');
    assertEqual(reset.players.A.score, 0, 'Score A reiniciado');
    assertEqual(reset.players.B.score, 0, 'Score B reiniciado');
    assertEqual(reset.currentPlayer, 'A', 'Turno reiniciado a A');
    assertEqual(reset.faces.FRONT[0], null, 'Tablero FRONT limpio');
    assertEqual(reset.history.length, 0, 'Historial limpio');
    assertEqual(reset.status, 'PLAYING', 'Estado PLAYING');
  });

  // -------------------------------------------------------------------------
  // 12. Integración de GameService + StateStore (apiCreateGame, apiMakeMove, apiResetGame)
  // -------------------------------------------------------------------------
  runTest('12. Integración completa de GameService y StateStore', function () {
    const created = apiCreateGame('Carlos', 'Diana');
    assertEqual(created.ok, true, 'apiCreateGame exitoso');
    const gameId = created.state.id;

    const loaded = apiGetGameState(gameId);
    assertEqual(loaded.ok, true, 'apiGetGameState recupera la partida');
    assertEqual(loaded.state.players.A.name, 'Carlos', 'Nombre persistido correctamente');

    const move1 = apiMakeMove(gameId, 'A', 'TOP', 4);
    assertEqual(move1.ok, true, 'apiMakeMove #1 exitoso');
    assertEqual(move1.moveResult.autoRotateToFace, null, 'Jugada #1 sin rotación automática');

    const move2 = apiMakeMove(gameId, 'B', 'LEFT', 0);
    assertEqual(move2.ok, true, 'apiMakeMove #2 exitoso');
    assertEqual(move2.moveResult.autoRotateToFace, 'TOP', 'Jugada #2 rota a TOP (penúltima)');

    // Jugada inválida vía servicio
    const badMove = apiMakeMove(gameId, 'A', 'LEFT', 0);
    assertEqual(badMove.ok, false, 'apiMakeMove rechaza celda ocupada');
    assertEqual(badMove.errorCode, 'CELL_OCCUPIED', 'Error CELL_OCCUPIED');

    // Reinicio vía servicio
    const reset = apiResetGame(gameId);
    assertEqual(reset.ok, true, 'apiResetGame exitoso');
    assertEqual(reset.state.history.length, 0, 'Historial limpio tras apiResetGame');

    // Partida inexistente
    const missing = apiGetGameState('GAME_INEXISTENTE');
    assertEqual(missing.ok, false, 'Debe rechazar gameId inexistente');
    assertEqual(missing.errorCode, 'GAME_NOT_FOUND', 'Código GAME_NOT_FOUND');

    // Limpieza de prueba
    StateStore.remove(gameId);
  });

  // Resumen final
  const passedCount = results.filter(function (r) { return r.passed; }).length;
  const failedCount = results.length - passedCount;
  const summary = 'RESUMEN ETAPA 1: ' + passedCount + '/' + results.length + ' pruebas aprobadas (' + failedCount + ' fallidas).';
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
