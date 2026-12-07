/**
 * SheetStore.gs
 * Capa de persistencia multiplayer sobre Google Sheets (hoja "Jugadas")
 * con concurrencia controlada (LockService) y espejo rápido en caché (CacheService).
 *
 * Estructura de columnas (63 columnas: A..BK):
 *  1 (A): Timestamp
 *  2 (B): Id Juego
 *  3 (C): Jugador A Email
 *  4 (D): Jugador A Alias
 *  5 (E): Estado Jugador A
 *  6 (F): Jugador B Email
 *  7 (G): Jugador B Alias
 *  8 (H): Estado Jugador B
 *  9 (I): Estado Juego
 * 10..63 (J..BK): Jugada01 .. Jugada54
 *
 * Event Sourcing: el estado lógico de cada partida se reconstruye fielmente
 * reproduciendo Jugada01..Jugada54 a través de GameEngine.makeMove().
 */

const SheetStore = (function () {
  'use strict';

  const SPREADSHEET_ID = '1cu3X0QDoNiDJ9_LhHqnXbWIwgBHKoDPdTLlHGov3BeY';
  const SHEET_NAME = 'Jugadas';
  const MAX_MOVES = 54;
  const META_COL_COUNT = 9;
  const TOTAL_COL_COUNT = META_COL_COUNT + MAX_MOVES; // 63

  const COL = Object.freeze({
    TIMESTAMP: 0,
    GAME_ID: 1,
    PLAYER_A_EMAIL: 2,
    PLAYER_A_ALIAS: 3,
    PLAYER_A_STATUS: 4,
    PLAYER_B_EMAIL: 5,
    PLAYER_B_ALIAS: 6,
    PLAYER_B_STATUS: 7,
    GAME_STATUS: 8,
    FIRST_MOVE: 9
  });

  const GAME_SHEET_STATUS = Object.freeze({
    WAITING: 'No iniciado',
    IN_PROGRESS: 'En curso',
    FINISHED: 'Terminado',
    CANCELLED: 'Cancelado'
  });

  const PLAYER_SHEET_STATUS = Object.freeze({
    WAITING_OPPONENT: 'Esperando Contrincante',
    IN_TURN: 'En turno',
    WAITING_TURN: 'Esperando turno',
    WINNER: 'Ganador',
    LOSER: 'Perdedor',
    DRAW: 'Empate',
    CANCELLED: 'Cancelado'
  });

  const CACHE_PREFIX = 'TRICKY3D_MP_MATCH_';
  const CACHE_TTL_SECONDS = 300; // 5 minutos (invalidado/actualizado en cada escritura)
  const LOCK_TIMEOUT_MS = 15000;

  // Inyección opcional de adaptador en memoria exclusivamente para pruebas unitarias.
  let customAdapter = null;

  function buildHeaders() {
    const headers = [
      'Timestamp',
      'Id Juego',
      'Jugador A Email',
      'Jugador A Alias',
      'Estado Jugador A',
      'Jugador B Email',
      'Jugador B Alias',
      'Estado Jugador B',
      'Estado Juego'
    ];
    for (let i = 1; i <= MAX_MOVES; i++) {
      headers.push('Jugada' + (i < 10 ? '0' + i : String(i)));
    }
    return headers;
  }

  function normalizeEmail(email) {
    if (typeof email !== 'string') {
      return '';
    }
    return email.trim().toLowerCase();
  }

  function formatTimestamp(dateObj) {
    const d = dateObj || new Date();
    if (typeof Utilities !== 'undefined' && Utilities.formatDate) {
      return Utilities.formatDate(d, 'America/Bogota', 'yyyy-MM-dd HH:mm:ss');
    }
    const pad = function (n) { return n < 10 ? '0' + n : String(n); };
    return (
      d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' +
      pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds())
    );
  }

  function formatDatePrefix(dateObj) {
    const d = dateObj || new Date();
    if (typeof Utilities !== 'undefined' && Utilities.formatDate) {
      return Utilities.formatDate(d, 'America/Bogota', 'yyyyMMdd');
    }
    const pad = function (n) { return n < 10 ? '0' + n : String(n); };
    return String(d.getFullYear()) + pad(d.getMonth() + 1) + pad(d.getDate());
  }

  function formatCellTimestamp(value) {
    if (value instanceof Date) {
      return formatTimestamp(value);
    }
    return value !== null && value !== undefined ? String(value) : '';
  }

  /**
   * Ejecuta una sección crítica bajo LockService.getScriptLock().
   * @param {Function} fn
   * @returns {any}
   */
  function withLock(fn) {
    if (customAdapter || typeof LockService === 'undefined' || !LockService.getScriptLock) {
      return fn();
    }

    const lock = LockService.getScriptLock();
    const acquired = lock.tryLock(LOCK_TIMEOUT_MS);
    if (!acquired) {
      throw new Error('El servidor está ocupado procesando otra jugada. Intenta nuevamente en un momento.');
    }

    try {
      return fn();
    } finally {
      try {
        lock.releaseLock();
      } catch (e) {
        // Ignorar si ya fue liberado
      }
    }
  }

  function getCache() {
    if (customAdapter) {
      return null;
    }
    if (typeof CacheService !== 'undefined' && CacheService.getScriptCache) {
      return CacheService.getScriptCache();
    }
    return null;
  }

  function cacheGetMatch(gameId) {
    const cache = getCache();
    if (!cache) {
      return null;
    }
    const raw = cache.get(CACHE_PREFIX + String(gameId));
    if (!raw) {
      return null;
    }
    try {
      return JSON.parse(raw);
    } catch (e) {
      return null;
    }
  }

  function cachePutMatch(matchObj) {
    const cache = getCache();
    if (!cache || !matchObj || !matchObj.gameId) {
      return;
    }
    try {
      cache.put(CACHE_PREFIX + String(matchObj.gameId), JSON.stringify(matchObj), CACHE_TTL_SECONDS);
    } catch (e) {
      // No fallar si el caché no puede guardar; Google Sheets ya tiene el dato persistido
    }
  }

  function cacheRemoveMatch(gameId) {
    const cache = getCache();
    if (!cache || !gameId) {
      return;
    }
    try {
      cache.remove(CACHE_PREFIX + String(gameId));
    } catch (e) {
      // Ignorar
    }
  }

  /**
   * Adaptador real de Google Sheets sobre SpreadsheetApp.
   */
  function getRealSheetAdapter() {
    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    const sheet = ss.getSheetByName(SHEET_NAME);
    if (!sheet) {
      throw new Error('No se encontró la hoja "' + SHEET_NAME + '" en el archivo de Google Sheets.');
    }

    return {
      getLastRow: function () {
        return sheet.getLastRow();
      },
      getMetaRows: function () {
        const lastRow = sheet.getLastRow();
        if (lastRow < 2) {
          return [];
        }
        return sheet.getRange(2, 1, lastRow - 1, META_COL_COUNT).getValues();
      },
      getRow: function (rowNumber) {
        const maxCols = Math.max(sheet.getLastColumn(), TOTAL_COL_COUNT);
        const colsToRead = Math.min(maxCols, TOTAL_COL_COUNT);
        const vals = sheet.getRange(rowNumber, 1, 1, colsToRead).getValues()[0];
        while (vals.length < TOTAL_COL_COUNT) {
          vals.push('');
        }
        return vals;
      },
      ensureHeaders: function () {
        if (sheet.getLastRow() === 0) {
          const headers = buildHeaders();
          sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
          return { initialized: true, headersCount: headers.length };
        }
        return { initialized: false, lastRow: sheet.getLastRow() };
      },
      appendRow: function (rowValues) {
        const padded = rowValues.slice();
        while (padded.length < TOTAL_COL_COUNT) {
          padded.push('');
        }
        const nextRow = Math.max(sheet.getLastRow() + 1, 2);
        sheet.getRange(nextRow, 1, 1, padded.length).setValues([padded]);
        return nextRow;
      },
      updateRange: function (rowNumber, startCol1Based, valuesArray) {
        sheet.getRange(rowNumber, startCol1Based, 1, valuesArray.length).setValues([valuesArray]);
      }
    };
  }

  function getAdapter() {
    return customAdapter || getRealSheetAdapter();
  }

  /**
   * Construye el objeto de metadatos de una fila (columnas A..I).
   * @param {number} rowNumber - Fila 1-based en la hoja.
   * @param {Array<any>} row
   */
  function parseMetaRow(rowNumber, row) {
    return {
      rowNumber: rowNumber,
      timestamp: formatCellTimestamp(row[COL.TIMESTAMP]),
      gameId: String(row[COL.GAME_ID] || '').trim(),
      playerAEmail: normalizeEmail(String(row[COL.PLAYER_A_EMAIL] || '')),
      playerAAlias: String(row[COL.PLAYER_A_ALIAS] || '').trim(),
      playerAStatus: String(row[COL.PLAYER_A_STATUS] || '').trim(),
      playerBEmail: normalizeEmail(String(row[COL.PLAYER_B_EMAIL] || '')),
      playerBAlias: String(row[COL.PLAYER_B_ALIAS] || '').trim(),
      playerBStatus: String(row[COL.PLAYER_B_STATUS] || '').trim(),
      sheetStatus: String(row[COL.GAME_STATUS] || '').trim()
    };
  }

  /**
   * Reconstruye el estado completo de la partida a partir de una fila completa de la hoja Jugadas.
   * Reproduce cada jugada (Jugada01..Jugada54) mediante GameEngine.makeMove().
   *
   * @param {number} rowNumber
   * @param {Array<any>} fullRow
   * @returns {Object}
   */
  function reconstructMatchFromRow(rowNumber, fullRow) {
    const meta = parseMetaRow(rowNumber, fullRow);
    const decodedMoves = MoveCodec.extractMovesFromRow(fullRow, COL.FIRST_MOVE);

    const aliasA = meta.playerAAlias || 'Jugador A';
    const aliasB = meta.playerBAlias || 'Esperando...';

    let state = GameEngine.createGame(aliasA, aliasB, { id: meta.gameId });
    state.players.A.email = meta.playerAEmail;
    state.players.B.email = meta.playerBEmail;

    let lastMoveCode = null;
    for (let i = 0; i < decodedMoves.length; i++) {
      const m = decodedMoves[i];
      const res = GameEngine.makeMove(state, m.player, m.face, m.cell);
      if (!res.ok) {
        throw new Error(
          'Inconsistencia al reconstruir partida ' + meta.gameId +
          ' en jugada #' + (i + 1) + ' (' + m.code + '): ' + res.error
        );
      }
      state = res.state;
      state.players.A.email = meta.playerAEmail;
      state.players.B.email = meta.playerBEmail;
      lastMoveCode = m.code;
    }

    return {
      gameId: meta.gameId,
      rowNumber: rowNumber,
      timestamp: meta.timestamp,
      sheetStatus: meta.sheetStatus,
      playerAEmail: meta.playerAEmail,
      playerAAlias: meta.playerAAlias,
      playerAStatus: meta.playerAStatus,
      playerBEmail: meta.playerBEmail,
      playerBAlias: meta.playerBAlias,
      playerBStatus: meta.playerBStatus,
      moveCount: decodedMoves.length,
      lastMoveCode: lastMoveCode,
      state: state
    };
  }

  /**
   * Genera un Id Juego único con formato YYYYMMDDNN (ej. 2026120601).
   * @param {Array<Array<any>>} metaRows
   * @returns {string}
   */
  function generateUniqueGameId(metaRows) {
    const prefix = formatDatePrefix(new Date());
    let maxSeq = 0;

    for (let i = 0; i < metaRows.length; i++) {
      const existingId = String(metaRows[i][COL.GAME_ID] || '').trim();
      if (existingId.indexOf(prefix) === 0 && existingId.length > prefix.length) {
        const suffix = existingId.slice(prefix.length);
        if (/^\d+$/.test(suffix)) {
          const seq = parseInt(suffix, 10);
          if (seq > maxSeq) {
            maxSeq = seq;
          }
        }
      }
    }

    const nextSeq = maxSeq + 1;
    const padded = nextSeq < 10 ? '0' + nextSeq : String(nextSeq);
    return prefix + padded;
  }

  /**
   * Busca el número de fila (1-based) de una partida por su gameId.
   * @param {Object} adapter
   * @param {string} gameId
   * @returns {number} -1 si no existe.
   */
  function findRowNumberByGameId(adapter, gameId) {
    const target = String(gameId || '').trim();
    if (!target) {
      return -1;
    }
    const metaRows = adapter.getMetaRows();
    for (let i = metaRows.length - 1; i >= 0; i--) {
      if (String(metaRows[i][COL.GAME_ID] || '').trim() === target) {
        return i + 2;
      }
    }
    return -1;
  }

  /**
   * Inicializa encabezados si la hoja Jugadas está vacía y devuelve información de conexión.
   */
  function verifySheetSetup() {
    const adapter = getAdapter();
    const headerStatus = adapter.ensureHeaders();
    const metaRows = adapter.getMetaRows();
    return {
      spreadsheetId: SPREADSHEET_ID,
      sheetName: SHEET_NAME,
      initializedHeaders: headerStatus.initialized,
      existingGamesCount: metaRows.length
    };
  }

  /**
   * Lista todas las partidas en estado "No iniciado" disponibles en el selector.
   * @param {string} [excludeEmail] - Email del jugador actual para no mostrarse su propia sala.
   * @returns {Array<Object>}
   */
  function listWaitingGames(excludeEmail) {
    const adapter = getAdapter();
    adapter.ensureHeaders();
    const metaRows = adapter.getMetaRows();
    const normalizedExclude = normalizeEmail(excludeEmail || '');
    const waiting = [];

    for (let i = metaRows.length - 1; i >= 0; i--) {
      const meta = parseMetaRow(i + 2, metaRows[i]);
      if (meta.sheetStatus === GAME_SHEET_STATUS.WAITING && !meta.playerBEmail) {
        if (normalizedExclude && meta.playerAEmail === normalizedExclude) {
          continue;
        }
        waiting.push({
          gameId: meta.gameId,
          timestamp: meta.timestamp,
          playerAEmail: meta.playerAEmail,
          playerAAlias: meta.playerAAlias,
          playerAStatus: meta.playerAStatus
        });
      }
    }

    return waiting;
  }

  /**
   * Busca si un email ya tiene una partida "En curso" o una sala propia "No iniciado".
   * Prioriza "En curso" sobre "No iniciado" (recorre desde la más reciente).
   * @param {string} email
   * @returns {{activeMatch: Object|null, waitingOwnMatch: Object|null}}
   */
  function findSessionByEmail(email) {
    const adapter = getAdapter();
    adapter.ensureHeaders();
    const targetEmail = normalizeEmail(email);
    const metaRows = adapter.getMetaRows();

    let activeRowNum = -1;
    let waitingOwnRowNum = -1;

    for (let i = metaRows.length - 1; i >= 0; i--) {
      const meta = parseMetaRow(i + 2, metaRows[i]);
      if (
        activeRowNum === -1 &&
        meta.sheetStatus === GAME_SHEET_STATUS.IN_PROGRESS &&
        (meta.playerAEmail === targetEmail || meta.playerBEmail === targetEmail)
      ) {
        activeRowNum = meta.rowNumber;
      }
      if (
        waitingOwnRowNum === -1 &&
        meta.sheetStatus === GAME_SHEET_STATUS.WAITING &&
        meta.playerAEmail === targetEmail
      ) {
        waitingOwnRowNum = meta.rowNumber;
      }
      if (activeRowNum !== -1 && waitingOwnRowNum !== -1) {
        break;
      }
    }

    const activeMatch =
      activeRowNum !== -1 ? reconstructMatchFromRow(activeRowNum, adapter.getRow(activeRowNum)) : null;
    const waitingOwnMatch =
      waitingOwnRowNum !== -1
        ? reconstructMatchFromRow(waitingOwnRowNum, adapter.getRow(waitingOwnRowNum))
        : null;

    if (activeMatch) {
      cachePutMatch(activeMatch);
    }

    return {
      activeMatch: activeMatch,
      waitingOwnMatch: waitingOwnMatch
    };
  }

  /**
   * Obtiene una partida por Id Juego. Usa caché rápido si bypassCache no es true.
   * @param {string} gameId
   * @param {boolean} [bypassCache]
   * @returns {Object|null}
   */
  function getMatchById(gameId, bypassCache) {
    const id = String(gameId || '').trim();
    if (!id) {
      return null;
    }

    if (!bypassCache) {
      const cached = cacheGetMatch(id);
      if (cached) {
        return cached;
      }
    }

    const adapter = getAdapter();
    adapter.ensureHeaders();
    const rowNum = findRowNumberByGameId(adapter, id);
    if (rowNum === -1) {
      return null;
    }

    const match = reconstructMatchFromRow(rowNum, adapter.getRow(rowNum));
    cachePutMatch(match);
    return match;
  }

  /**
   * Crea una nueva sala de espera (Jugador A) en la hoja Jugadas.
   * Idempotente: si el usuario ya tiene partida activa o espera propia, devuelve esa existente.
   *
   * @param {string} email
   * @param {string} alias
   * @returns {{action: string, match: Object}}
   */
  function createWaitingGame(email, alias) {
    return withLock(function () {
      const adapter = getAdapter();
      adapter.ensureHeaders();

      const session = findSessionByEmail(email);
      if (session.activeMatch) {
        return { action: 'RESUME_MATCH', match: session.activeMatch };
      }
      if (session.waitingOwnMatch) {
        return { action: 'WAITING_OWN', match: session.waitingOwnMatch };
      }

      const metaRows = adapter.getMetaRows();
      const gameId = generateUniqueGameId(metaRows);
      const timestamp = formatTimestamp(new Date());
      const normalizedEmail = normalizeEmail(email);

      const newRow = [
        timestamp,
        gameId,
        normalizedEmail,
        alias,
        PLAYER_SHEET_STATUS.WAITING_OPPONENT,
        '',
        '',
        '',
        GAME_SHEET_STATUS.WAITING
      ];

      const rowNumber = adapter.appendRow(newRow);
      const match = reconstructMatchFromRow(rowNumber, adapter.getRow(rowNumber));
      cachePutMatch(match);

      return { action: 'WAITING_OWN', match: match };
    });
  }

  /**
   * Une al Jugador B a una partida específica en estado "No iniciado".
   * Valida concurrencia dentro de LockService.
   *
   * @param {string} gameId
   * @param {string} email
   * @param {string} alias
   * @returns {{ok: boolean, errorCode?: string, error?: string, match?: Object}}
   */
  function joinGame(gameId, email, alias) {
    return withLock(function () {
      const adapter = getAdapter();
      adapter.ensureHeaders();

      const normalizedEmail = normalizeEmail(email);
      const session = findSessionByEmail(normalizedEmail);
      if (session.activeMatch) {
        return {
          ok: false,
          errorCode: 'ALREADY_IN_MATCH',
          error: 'Ya tienes una partida en curso (' + session.activeMatch.gameId + ').',
          match: session.activeMatch
        };
      }

      const rowNumber = findRowNumberByGameId(adapter, gameId);
      if (rowNumber === -1) {
        return {
          ok: false,
          errorCode: 'GAME_NOT_FOUND',
          error: 'La partida seleccionada no existe.'
        };
      }

      const fullRow = adapter.getRow(rowNumber);
      const meta = parseMetaRow(rowNumber, fullRow);

      if (meta.sheetStatus !== GAME_SHEET_STATUS.WAITING || meta.playerBEmail) {
        return {
          ok: false,
          errorCode: 'GAME_NOT_AVAILABLE',
          error: 'Esta partida ya fue tomada o ya no está disponible.'
        };
      }

      if (meta.playerAEmail === normalizedEmail) {
        return {
          ok: false,
          errorCode: 'CANNOT_JOIN_OWN_GAME',
          error: 'No puedes unirte como contrincante a tu propia partida.'
        };
      }

      // Actualizar columnas E..I (5..9):
      // E: Estado Jugador A = "En turno"
      // F: Jugador B Email
      // G: Jugador B Alias
      // H: Estado Jugador B = "Esperando turno"
      // I: Estado Juego = "En curso"
      adapter.updateRange(rowNumber, COL.PLAYER_A_STATUS + 1, [
        PLAYER_SHEET_STATUS.IN_TURN,
        normalizedEmail,
        alias,
        PLAYER_SHEET_STATUS.WAITING_TURN,
        GAME_SHEET_STATUS.IN_PROGRESS
      ]);

      // Si Jugador B tenía una sala propia en espera, cancelarla automáticamente para evitar salas huérfanas
      if (session.waitingOwnMatch && session.waitingOwnMatch.gameId !== gameId) {
        adapter.updateRange(session.waitingOwnMatch.rowNumber, COL.PLAYER_A_STATUS + 1, [
          PLAYER_SHEET_STATUS.CANCELLED
        ]);
        adapter.updateRange(session.waitingOwnMatch.rowNumber, COL.GAME_STATUS + 1, [
          GAME_SHEET_STATUS.CANCELLED
        ]);
        cacheRemoveMatch(session.waitingOwnMatch.gameId);
      }

      const updatedMatch = reconstructMatchFromRow(rowNumber, adapter.getRow(rowNumber));
      cachePutMatch(updatedMatch);

      return {
        ok: true,
        match: updatedMatch
      };
    });
  }

  /**
   * Cancela una sala en espera perteneciente al Jugador A.
   * @param {string} gameId
   * @param {string} email
   */
  function cancelWaitingGame(gameId, email) {
    return withLock(function () {
      const adapter = getAdapter();
      adapter.ensureHeaders();

      const normalizedEmail = normalizeEmail(email);
      const rowNumber = findRowNumberByGameId(adapter, gameId);
      if (rowNumber === -1) {
        return {
          ok: false,
          errorCode: 'GAME_NOT_FOUND',
          error: 'La partida no existe.'
        };
      }

      const meta = parseMetaRow(rowNumber, adapter.getRow(rowNumber));
      if (meta.playerAEmail !== normalizedEmail) {
        return {
          ok: false,
          errorCode: 'NOT_OWNER',
          error: 'Solo el creador de la sala puede cancelar la espera.'
        };
      }

      if (meta.sheetStatus !== GAME_SHEET_STATUS.WAITING) {
        return {
          ok: false,
          errorCode: 'ALREADY_STARTED',
          error: 'La partida ya inició o ya finalizó y no puede cancelarse.'
        };
      }

      adapter.updateRange(rowNumber, COL.PLAYER_A_STATUS + 1, [PLAYER_SHEET_STATUS.CANCELLED]);
      adapter.updateRange(rowNumber, COL.GAME_STATUS + 1, [GAME_SHEET_STATUS.CANCELLED]);
      cacheRemoveMatch(meta.gameId);

      return {
        ok: true,
        gameId: meta.gameId
      };
    });
  }

  /**
   * Registra una jugada validada por GameEngine en la columna JugadaNN correspondiente
   * y actualiza Estado Jugador A, Estado Jugador B y Estado Juego en la hoja Jugadas.
   *
   * @param {string} gameId
   * @param {string} email
   * @param {string} faceId
   * @param {number} cellIndex
   * @returns {Object}
   */
  function recordMove(gameId, email, faceId, cellIndex) {
    return withLock(function () {
      const adapter = getAdapter();
      adapter.ensureHeaders();

      const normalizedEmail = normalizeEmail(email);
      const rowNumber = findRowNumberByGameId(adapter, gameId);
      if (rowNumber === -1) {
        return {
          ok: false,
          errorCode: 'GAME_NOT_FOUND',
          error: 'La partida no existe en Google Sheets.'
        };
      }

      const match = reconstructMatchFromRow(rowNumber, adapter.getRow(rowNumber));

      if (match.sheetStatus !== GAME_SHEET_STATUS.IN_PROGRESS) {
        return {
          ok: false,
          errorCode: 'GAME_NOT_IN_PROGRESS',
          error: 'La partida no está en curso (estado actual: ' + match.sheetStatus + ').',
          match: match
        };
      }

      let playerRole = null;
      if (match.playerAEmail === normalizedEmail) {
        playerRole = 'A';
      } else if (match.playerBEmail === normalizedEmail) {
        playerRole = 'B';
      } else {
        return {
          ok: false,
          errorCode: 'UNAUTHORIZED_PLAYER',
          error: 'Tu cuenta no pertenece a esta partida.'
        };
      }

      const engineRes = GameEngine.makeMove(match.state, playerRole, faceId, cellIndex);
      if (!engineRes.ok) {
        return {
          ok: false,
          errorCode: engineRes.errorCode,
          error: engineRes.error,
          match: match
        };
      }

      const nextState = engineRes.state;
      const moveNumber = nextState.history.length; // 1..54
      const moveCode = MoveCodec.encodeMove(playerRole, faceId, cellIndex);
      const moveCol1Based = COL.FIRST_MOVE + moveNumber; // Jugada01 => col 10 (J)

      // Determinar nuevos estados para la fila en Sheets
      let statusA = PLAYER_SHEET_STATUS.WAITING_TURN;
      let statusB = PLAYER_SHEET_STATUS.WAITING_TURN;
      let gameSheetStatus = GAME_SHEET_STATUS.IN_PROGRESS;

      if (nextState.status === GameEngine.GAME_STATUS.FINISHED) {
        gameSheetStatus = GAME_SHEET_STATUS.FINISHED;
        if (nextState.winner === 'A') {
          statusA = PLAYER_SHEET_STATUS.WINNER;
          statusB = PLAYER_SHEET_STATUS.LOSER;
        } else if (nextState.winner === 'B') {
          statusA = PLAYER_SHEET_STATUS.LOSER;
          statusB = PLAYER_SHEET_STATUS.WINNER;
        } else {
          statusA = PLAYER_SHEET_STATUS.DRAW;
          statusB = PLAYER_SHEET_STATUS.DRAW;
        }
      } else {
        statusA =
          nextState.currentPlayer === 'A'
            ? PLAYER_SHEET_STATUS.IN_TURN
            : PLAYER_SHEET_STATUS.WAITING_TURN;
        statusB =
          nextState.currentPlayer === 'B'
            ? PLAYER_SHEET_STATUS.IN_TURN
            : PLAYER_SHEET_STATUS.WAITING_TURN;
      }

      // Escribir la jugada en su celda exacta JugadaNN
      adapter.updateRange(rowNumber, moveCol1Based, [moveCode]);

      // Actualizar Estado Jugador A (E), Estado Jugador B (H) y Estado Juego (I)
      adapter.updateRange(rowNumber, COL.PLAYER_A_STATUS + 1, [statusA]);
      adapter.updateRange(rowNumber, COL.PLAYER_B_STATUS + 1, [statusB, gameSheetStatus]);

      const updatedMatch = reconstructMatchFromRow(rowNumber, adapter.getRow(rowNumber));
      cachePutMatch(updatedMatch);

      return {
        ok: true,
        playerRole: playerRole,
        moveCode: moveCode,
        moveResult: engineRes.moveResult,
        state: updatedMatch.state,
        match: updatedMatch
      };
    });
  }

  /**
   * Permite inyectar un adaptador en memoria solo durante pruebas automatizadas.
   * Pasar null restaura el acceso real a Google Sheets.
   */
  function setTestAdapter(mockAdapter) {
    customAdapter = mockAdapter || null;
  }

  return Object.freeze({
    SPREADSHEET_ID: SPREADSHEET_ID,
    SHEET_NAME: SHEET_NAME,
    MAX_MOVES: MAX_MOVES,
    COL: COL,
    GAME_SHEET_STATUS: GAME_SHEET_STATUS,
    PLAYER_SHEET_STATUS: PLAYER_SHEET_STATUS,
    buildHeaders: buildHeaders,
    normalizeEmail: normalizeEmail,
    verifySheetSetup: verifySheetSetup,
    listWaitingGames: listWaitingGames,
    findSessionByEmail: findSessionByEmail,
    getMatchById: getMatchById,
    createWaitingGame: createWaitingGame,
    joinGame: joinGame,
    cancelWaitingGame: cancelWaitingGame,
    recordMove: recordMove,
    setTestAdapter: setTestAdapter
  });
})();
