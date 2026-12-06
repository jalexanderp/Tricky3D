/**
 * MultiplayerTests.gs
 * Pruebas automatizadas de Etapa M1 (MoveCodec, SheetStore, MultiplayerService)
 * y utilitario de verificación de conexión real con la hoja "Jugadas".
 *
 * Cómo usar en el editor de Google Apps Script:
 * 1. Ejecuta `runMultiplayerStageM1Tests` (usa hoja en memoria, NO ensucia tu hoja real).
 * 2. Ejecuta `testRealSheetConnectionAndAuthorize` una vez para otorgar el permiso OAuth
 *    a Google Sheets y verificar la conexión con la hoja "Jugadas".
 */

/**
 * Crea un adaptador de hoja en memoria con el mismo comportamiento que Google Sheets
 * para probar toda la lógica M1 sin modificar la hoja real.
 */
function _createInMemorySheetAdapter() {
  const rows = []; // índice 0 = fila 1 (encabezados), índice 1 = fila 2, etc.
  const TOTAL_COLS = SheetStore.COL.FIRST_MOVE + SheetStore.MAX_MOVES; // 63

  function padRow(arr) {
    const copy = arr.slice();
    while (copy.length < TOTAL_COLS) {
      copy.push('');
    }
    return copy;
  }

  return {
    _rows: rows,
    getLastRow: function () {
      return rows.length;
    },
    getMetaRows: function () {
      if (rows.length < 2) {
        return [];
      }
      const out = [];
      for (let i = 1; i < rows.length; i++) {
        out.push(rows[i].slice(0, 9));
      }
      return out;
    },
    getRow: function (rowNumber) {
      return padRow(rows[rowNumber - 1] || []);
    },
    ensureHeaders: function () {
      if (rows.length === 0) {
        const headers = SheetStore.buildHeaders();
        rows.push(padRow(headers));
        return { initialized: true, headersCount: headers.length };
      }
      return { initialized: false, lastRow: rows.length };
    },
    appendRow: function (rowValues) {
      rows.push(padRow(rowValues));
      return rows.length;
    },
    updateRange: function (rowNumber, startCol1Based, valuesArray) {
      const idx = rowNumber - 1;
      if (!rows[idx]) {
        rows[idx] = padRow([]);
      }
      for (let i = 0; i < valuesArray.length; i++) {
        rows[idx][startCol1Based - 1 + i] = valuesArray[i];
      }
    }
  };
}

/**
 * Conecta con la hoja real "Jugadas" para autorizar permisos OAuth de SpreadsheetApp
 * y comprobar que los encabezados están listos (no inserta filas de prueba).
 */
function testRealSheetConnectionAndAuthorize() {
  SheetStore.setTestAdapter(null);
  const info = SheetStore.verifySheetSetup();
  const msg =
    'Conexión verificada con Google Sheets -> ID: ' +
    info.spreadsheetId +
    ' | Hoja: ' +
    info.sheetName +
    ' | Encabezados inicializados ahora: ' +
    info.initializedHeaders +
    ' | Partidas registradas actualmente: ' +
    info.existingGamesCount;

  if (typeof Logger !== 'undefined' && Logger.log) {
    Logger.log(msg);
  } else if (typeof console !== 'undefined' && console.log) {
    console.log(msg);
  }
  return info;
}

/**
 * Suite completa de 10 pruebas automatizadas para la Etapa M1 (en memoria, sin ensuciar Sheets).
 */
function runMultiplayerStageM1Tests() {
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
    const mock = _createInMemorySheetAdapter();
    SheetStore.setTestAdapter(mock);
    try {
      fn(mock);
      results.push({ name: name, passed: true });
      logMessage('[PASS] ' + name);
    } catch (err) {
      results.push({ name: name, passed: false, error: err.message });
      logMessage('[FAIL] ' + name + ' -> ' + err.message);
    } finally {
      SheetStore.setTestAdapter(null);
    }
  }

  // 1. MoveCodec: codificación y decodificación de las 54 posiciones
  runTest('1. MoveCodec codifica y decodifica las 6 caras x 9 casillas (1..9 <-> 0..8)', function () {
    assertEqual(MoveCodec.encodeMove('A', 'FRONT', 4), 'AFR5', 'Centro de FRONT es AFR5');
    assertEqual(MoveCodec.encodeMove('B', 'BOTTOM', 8), 'BBT9', 'Esquina inferior derecha BOTTOM es BBT9');
    assertEqual(MoveCodec.encodeMove('A', 'TOP', 0), 'ATO1', 'Esquina superior izquierda TOP es ATO1');

    const faces = GameEngine.FACES;
    for (let f = 0; f < faces.length; f++) {
      for (let c = 0; c < 9; c++) {
        const player = (f + c) % 2 === 0 ? 'A' : 'B';
        const code = MoveCodec.encodeMove(player, faces[f], c);
        const decoded = MoveCodec.decodeMove(code);
        assertEqual(decoded.player, player, 'Jugador coincide para ' + code);
        assertEqual(decoded.face, faces[f], 'Cara coincide para ' + code);
        assertEqual(decoded.cell, c, 'Índice 0..8 coincide para ' + code);
        assertEqual(decoded.sheetCell, c + 1, 'Casilla 1..9 coincide para ' + code);
      }
    }

    const invalidCodes = ['', 'AFR0', 'AFR10', 'CFR5', 'AXX5', 'AB1'];
    for (let i = 0; i < invalidCodes.length; i++) {
      let threw = false;
      try {
        MoveCodec.decodeMove(invalidCodes[i]);
      } catch (e) {
        threw = true;
      }
      assert(threw, 'Debe rechazar código inválido: ' + invalidCodes[i]);
    }
  });

  // 2. Encabezados exactos de la hoja (63 columnas: A..I + Jugada01..Jugada54)
  runTest('2. Generación de encabezados exactos (63 columnas hasta Jugada54)', function () {
    const headers = SheetStore.buildHeaders();
    assertEqual(headers.length, 63, 'Debe tener 63 columnas (9 meta + 54 jugadas)');
    assertEqual(headers[0], 'Timestamp', 'Columna 1');
    assertEqual(headers[1], 'Id Juego', 'Columna 2');
    assertEqual(headers[8], 'Estado Juego', 'Columna 9');
    assertEqual(headers[9], 'Jugada01', 'Columna 10');
    assertEqual(headers[62], 'Jugada54', 'Columna 63');
  });

  // 3. Creación idempotente de sala de espera e IDs únicos para múltiples salas
  runTest('3. Creación idempotente de sala de espera e IDs únicos simultáneos', function (mock) {
    const r1 = apiMpCreateWaitingGame('ana@gmail.com', 'Ana');
    assertEqual(r1.ok, true, 'Ana crea sala');
    assertEqual(r1.action, 'WAITING_OWN', 'Acción WAITING_OWN');
    assertEqual(r1.match.sheetStatus, 'No iniciado', 'Estado No iniciado');
    assertEqual(r1.match.playerAStatus, 'Esperando Contrincante', 'Estado A Esperando Contrincante');

    // Si Ana recarga o vuelve a llamar apiMpCreateWaitingGame -> idempotente (no crea fila duplicada)
    const r1Dup = apiMpCreateWaitingGame('ANA@gmail.com', 'Ana');
    assertEqual(r1Dup.ok, true, 'Llamada repetida exitosa');
    assertEqual(r1Dup.match.gameId, r1.match.gameId, 'Reutiliza el mismo Id Juego');
    assertEqual(mock.getLastRow(), 2, 'Solo 1 fila de partida + encabezados');

    // Carlos crea una segunda sala simultánea -> ID único diferente
    const r2 = apiMpCreateWaitingGame('carlos@gmail.com', 'Carlos');
    assertEqual(r2.ok, true, 'Carlos crea segunda sala');
    assert(r2.match.gameId !== r1.match.gameId, 'Los Id Juego deben ser únicos');
    assertEqual(mock.getLastRow(), 3, 'Ahora hay 2 filas de partidas');
  });

  // 4. Selector de múltiples partidas para Jugador B
  runTest('4. Selector muestra múltiples partidas en espera con Alias e Id Juego', function () {
    const anaRoom = apiMpCreateWaitingGame('ana@gmail.com', 'Ana');
    const carlosRoom = apiMpCreateWaitingGame('carlos@gmail.com', 'Carlos');

    const sessionB = apiMpCheckSession('juan@gmail.com', 'JuanM');
    assertEqual(sessionB.ok, true, 'Sesión de Juan exitosa');
    assertEqual(sessionB.action, 'LOBBY', 'Juan entra al LOBBY');
    assertEqual(sessionB.waitingGames.length, 2, 'Selector muestra 2 partidas en espera');

    const ids = sessionB.waitingGames.map(function (g) { return g.gameId; });
    assert(ids.indexOf(anaRoom.match.gameId) !== -1, 'Incluye partida de Ana');
    assert(ids.indexOf(carlosRoom.match.gameId) !== -1, 'Incluye partida de Carlos');

    // Ana no debe verse a sí misma en apiMpListWaitingGames
    const listForAna = apiMpListWaitingGames('ana@gmail.com');
    assertEqual(listForAna.waitingGames.length, 1, 'Ana solo ve la sala de Carlos');
    assertEqual(listForAna.waitingGames[0].playerAAlias, 'Carlos', 'Alias visible Carlos');
  });

  // 5. Unión de Jugador B a partida específica y protección contra doble unión / auto-unión
  runTest('5. Jugador B selecciona partida, inicia En curso y bloquea uniones duplicadas', function () {
    const anaRoom = apiMpCreateWaitingGame('ana@gmail.com', 'Ana');
    const gameId = anaRoom.match.gameId;

    // Auto-unión bloqueada
    const selfJoin = apiMpJoinGame(gameId, 'ana@gmail.com', 'Ana');
    assertEqual(selfJoin.ok, false, 'Ana no puede unirse a su propia sala');
    assertEqual(selfJoin.errorCode, 'CANNOT_JOIN_OWN_GAME', 'Código CANNOT_JOIN_OWN_GAME');

    // Juan se une correctamente
    const joinB = apiMpJoinGame(gameId, 'juan@gmail.com', 'JuanM');
    assertEqual(joinB.ok, true, 'Juan se une a la sala de Ana');
    assertEqual(joinB.playerRole, 'B', 'Rol asignado B');
    assertEqual(joinB.match.sheetStatus, 'En curso', 'Estado Juego = En curso');
    assertEqual(joinB.match.playerAStatus, 'En turno', 'Estado Jugador A = En turno');
    assertEqual(joinB.match.playerBStatus, 'Esperando turno', 'Estado Jugador B = Esperando turno');

    // Un tercer jugador intentando tomar la misma partida es rechazado
    const joinC = apiMpJoinGame(gameId, 'pedro@gmail.com', 'Pedro');
    assertEqual(joinC.ok, false, 'Pedro no puede tomar una partida ya iniciada');
    assertEqual(joinC.errorCode, 'GAME_NOT_AVAILABLE', 'Código GAME_NOT_AVAILABLE');
  });

  // 6. Reconexión idempotente (recarga de página en espera o en curso)
  runTest('6. Idempotencia: apiMpCheckSession reconecta a espera o partida en curso', function () {
    const anaRoom = apiMpCreateWaitingGame('ana@gmail.com', 'Ana');
    const checkWaiting = apiMpCheckSession('ana@gmail.com', 'Ana');
    assertEqual(checkWaiting.action, 'RESUME_WAITING', 'Reconecta a espera de Ana');
    assertEqual(checkWaiting.match.gameId, anaRoom.match.gameId, 'Mismo Id Juego');

    apiMpJoinGame(anaRoom.match.gameId, 'juan@gmail.com', 'JuanM');

    const checkA = apiMpCheckSession('ana@gmail.com', 'Ana');
    assertEqual(checkA.action, 'RESUME_MATCH', 'Ana reconecta a partida En curso');
    assertEqual(checkA.playerRole, 'A', 'Rol A preservado');

    const checkB = apiMpCheckSession('juan@gmail.com', 'JuanM');
    assertEqual(checkB.action, 'RESUME_MATCH', 'Juan reconecta a partida En curso');
    assertEqual(checkB.playerRole, 'B', 'Rol B preservado');
  });

  // 7. Registro de jugadas en columnas Jugada01..NN, validación por email y event sourcing
  runTest('7. Registro de jugadas AFR5/BTO1 en la fila y validación estricta de turno por email', function (mock) {
    const room = apiMpCreateWaitingGame('ana@gmail.com', 'Ana');
    const gameId = room.match.gameId;
    apiMpJoinGame(gameId, 'juan@gmail.com', 'JuanM');

    // Juan intenta jugar antes de su turno
    const earlyB = apiMpMakeMove(gameId, 'juan@gmail.com', 'FRONT', 4);
    assertEqual(earlyB.ok, false, 'Rechaza jugada de B fuera de turno');
    assertEqual(earlyB.errorCode, 'NOT_YOUR_TURN', 'Código NOT_YOUR_TURN');

    // Un externo intenta jugar
    const intruder = apiMpMakeMove(gameId, 'intruso@gmail.com', 'FRONT', 4);
    assertEqual(intruder.ok, false, 'Rechaza email externo');
    assertEqual(intruder.errorCode, 'UNAUTHORIZED_PLAYER', 'Código UNAUTHORIZED_PLAYER');

    // Ana juega FRONT centro (4 -> AFR5)
    const m1 = apiMpMakeMove(gameId, 'ana@gmail.com', 'FRONT', 4);
    assertEqual(m1.ok, true, 'Jugada 1 de Ana válida');
    assertEqual(m1.moveCode, 'AFR5', 'Código AFR5');
    assertEqual(m1.match.playerAStatus, 'Esperando turno', 'A pasa a Esperando turno');
    assertEqual(m1.match.playerBStatus, 'En turno', 'B pasa a En turno');

    // Juan juega TOP esquina 0 (0 -> BTO1)
    const m2 = apiMpMakeMove(gameId, 'juan@gmail.com', 'TOP', 0);
    assertEqual(m2.ok, true, 'Jugada 2 de Juan válida');
    assertEqual(m2.moveCode, 'BTO1', 'Código BTO1');

    // Verificar directamente las celdas en la fila de la hoja
    const rawRow = mock.getRow(2);
    assertEqual(rawRow[9], 'AFR5', 'Columna Jugada01 contiene AFR5');
    assertEqual(rawRow[10], 'BTO1', 'Columna Jugada02 contiene BTO1');

    // Verificar que apiMpGetMatchState reconstruye todo el estado desde la fila
    const syncA = apiMpGetMatchState(gameId, 'ana@gmail.com');
    assertEqual(syncA.ok, true, 'Polling exitoso para Ana');
    assertEqual(syncA.match.moveCount, 2, '2 jugadas reconstruidas');
    assertEqual(syncA.match.state.faces.FRONT[4], 'X', 'FRONT[4] reconstruido como X');
    assertEqual(syncA.match.state.faces.TOP[0], 'O', 'TOP[0] reconstruido como O');
    assertEqual(syncA.match.state.currentPlayer, 'A', 'Turno actual A');
  });

  // 8. Finalización de partida escribe Terminado / Ganador / Perdedor en la hoja
  runTest('8. Fin de partida actualiza Estado Juego=Terminado, Ganador y Perdedor', function (mock) {
    const room = apiMpCreateWaitingGame('ana@gmail.com', 'Ana');
    const gameId = room.match.gameId;
    apiMpJoinGame(gameId, 'juan@gmail.com', 'JuanM');

    // Secuencia para que Ana gane 4 caras (FRONT, TOP, LEFT, RIGHT) y Juan juegue sin ganar en BACK/BOTTOM
    const moves = [
      // FRONT (A gana 0,1,2)
      ['ana@gmail.com', 'FRONT', 0], ['juan@gmail.com', 'BACK', 0],
      ['ana@gmail.com', 'FRONT', 1], ['juan@gmail.com', 'BACK', 1],
      ['ana@gmail.com', 'FRONT', 2], ['juan@gmail.com', 'BACK', 3],
      // TOP (A gana 0,1,2)
      ['ana@gmail.com', 'TOP', 0], ['juan@gmail.com', 'BACK', 5],
      ['ana@gmail.com', 'TOP', 1], ['juan@gmail.com', 'BACK', 7],
      ['ana@gmail.com', 'TOP', 2], ['juan@gmail.com', 'BACK', 8],
      // LEFT (A gana 0,1,2)
      ['ana@gmail.com', 'LEFT', 0], ['juan@gmail.com', 'BOTTOM', 0],
      ['ana@gmail.com', 'LEFT', 1], ['juan@gmail.com', 'BOTTOM', 1],
      ['ana@gmail.com', 'LEFT', 2], ['juan@gmail.com', 'BOTTOM', 3],
      // RIGHT (A gana 0,1,2 -> 4 caras ganadas -> victoria matemática anticipada)
      ['ana@gmail.com', 'RIGHT', 0], ['juan@gmail.com', 'BOTTOM', 5],
      ['ana@gmail.com', 'RIGHT', 1], ['juan@gmail.com', 'BOTTOM', 7],
      ['ana@gmail.com', 'RIGHT', 2]
    ];

    let lastRes = null;
    for (let i = 0; i < moves.length; i++) {
      lastRes = apiMpMakeMove(gameId, moves[i][0], moves[i][1], moves[i][2]);
      assert(lastRes.ok, 'Jugada #' + (i + 1) + ' falló: ' + lastRes.error);
    }

    assertEqual(lastRes.state.status, 'FINISHED', 'Motor marca FINISHED');
    assertEqual(lastRes.state.winner, 'A', 'Ganador es A');
    assertEqual(lastRes.match.sheetStatus, 'Terminado', 'Estado Juego = Terminado');
    assertEqual(lastRes.match.playerAStatus, 'Ganador', 'Estado Jugador A = Ganador');
    assertEqual(lastRes.match.playerBStatus, 'Perdedor', 'Estado Jugador B = Perdedor');

    const rawRow = mock.getRow(2);
    assertEqual(rawRow[4], 'Ganador', 'Columna E = Ganador');
    assertEqual(rawRow[7], 'Perdedor', 'Columna H = Perdedor');
    assertEqual(rawRow[8], 'Terminado', 'Columna I = Terminado');
    assertEqual(rawRow[9 + moves.length - 1], 'ARI3', 'Última jugada ARI3 escrita en su columna');
  });

  // 9. Cancelación de sala de espera
  runTest('9. Cancelación de sala en espera la retira del selector y protege autoría', function () {
    const room = apiMpCreateWaitingGame('ana@gmail.com', 'Ana');
    const gameId = room.match.gameId;

    const badCancel = apiMpCancelWaitingGame(gameId, 'juan@gmail.com');
    assertEqual(badCancel.ok, false, 'Otro usuario no puede cancelar la sala de Ana');
    assertEqual(badCancel.errorCode, 'NOT_OWNER', 'Código NOT_OWNER');

    const okCancel = apiMpCancelWaitingGame(gameId, 'ana@gmail.com');
    assertEqual(okCancel.ok, true, 'Ana cancela su sala');

    const list = apiMpListWaitingGames('juan@gmail.com');
    assertEqual(list.waitingGames.length, 0, 'La sala cancelada desaparece del selector');
  });

  // 10. Si Jugador B tenía una sala propia en espera y se une a la de Ana, su sala huérfana se cancela
  runTest('10. Unirse a otra partida cancela automáticamente sala propia en espera', function () {
    const anaRoom = apiMpCreateWaitingGame('ana@gmail.com', 'Ana');
    const juanRoom = apiMpCreateWaitingGame('juan@gmail.com', 'JuanM');

    const joinRes = apiMpJoinGame(anaRoom.match.gameId, 'juan@gmail.com', 'JuanM');
    assertEqual(joinRes.ok, true, 'Juan se une a la partida de Ana');

    const oldJuanRoom = SheetStore.getMatchById(juanRoom.match.gameId, true);
    assertEqual(oldJuanRoom.sheetStatus, 'Cancelado', 'La sala huérfana de Juan quedó Cancelada');
  });

  const passedCount = results.filter(function (r) { return r.passed; }).length;
  const failedCount = results.length - passedCount;
  const summary =
    'RESUMEN ETAPA M1: ' +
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
