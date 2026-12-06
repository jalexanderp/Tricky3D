/**
 * AiEngine.gs
 * Módulo independiente de inteligencia semiautomática para Rubik Tic-Tac-Toe 3D (Versión 2).
 *
 * - Completamente separado de GameEngine.gs y Three.js.
 * - Solo lee el estado lógico y propone { face, cell, level, strategy }.
 * - Todos los movimientos elegidos deben ejecutarse siempre a través de GameEngine.makeMove().
 *
 * Niveles soportados:
 * - LEVEL_1 (Nivel I): elige una combinación (cara disponible, casilla libre) al azar.
 * - LEVEL_2 (Nivel II):
 *     1. Si la máquina tiene 2 en línea en alguna cara disponible -> completa la 3ª casilla y gana la cara.
 *     2. Si el contrincante tiene 2 en línea en alguna cara disponible -> bloquea la 3ª casilla.
 *     3. Etapa inicial del juego (primera jugada de la máquina sin amenazas) -> cara y posición aleatoria.
 *     4. Por defecto -> ocupa la posición central (casilla 5 / índice 4) en caras disponibles
 *        (priorizando caras donde el humano ya marcó para neutralizar diagonales).
 *     5. Respaldo -> si ya no hay centros libres en caras disponibles, elige una casilla libre aleatoria.
 */

const AiEngine = (function () {
  'use strict';

  const LEVELS = Object.freeze({
    LEVEL_1: 'LEVEL_1',
    LEVEL_2: 'LEVEL_2'
  });

  const LEVEL_LABELS = Object.freeze({
    LEVEL_1: 'Máquina (Nivel I)',
    LEVEL_2: 'Máquina (Nivel II)'
  });

  const CENTER_CELL_INDEX = 4; // Posición central (5 en numeración 1..9)

  /**
   * Normaliza el nivel solicitado, lanzando error si es desconocido.
   * @param {string} rawLevel
   * @returns {'LEVEL_1'|'LEVEL_2'}
   */
  function normalizeLevel(rawLevel) {
    if (rawLevel === LEVELS.LEVEL_1 || rawLevel === '1' || rawLevel === 1) {
      return LEVELS.LEVEL_1;
    }
    if (rawLevel === LEVELS.LEVEL_2 || rawLevel === '2' || rawLevel === 2) {
      return LEVELS.LEVEL_2;
    }
    throw new Error('Nivel de máquina inválido: ' + rawLevel + '. Usa LEVEL_1 o LEVEL_2.');
  }

  /**
   * Devuelve el nombre visible de la máquina para el nivel indicado.
   * @param {string} level
   * @returns {string}
   */
  function getDisplayName(level) {
    const normalized = normalizeLevel(level);
    return LEVEL_LABELS[normalized];
  }

  /**
   * Selecciona un elemento aleatorio de una lista usando rngFn (inyectable en pruebas).
   * @param {Array<any>} list
   * @param {Function} [rngFn]
   * @returns {any}
   */
  function pickRandom(list, rngFn) {
    if (!Array.isArray(list) || list.length === 0) {
      return null;
    }
    const rand = typeof rngFn === 'function' ? rngFn() : Math.random();
    const clamped = Math.min(Math.max(rand, 0), 0.9999999);
    const idx = Math.floor(clamped * list.length);
    return list[idx];
  }

  /**
   * Obtiene todas las combinaciones (cara, celda) actualmente válidas en caras AVAILABLE.
   * @param {Object} state
   * @returns {Array<{face: string, cell: number}>}
   */
  function getAvailableMoves(state) {
    const moves = [];
    const faces = GameEngine.FACES;

    for (let f = 0; f < faces.length; f++) {
      const faceId = faces[f];
      if (state.faceStatus[faceId] !== GameEngine.FACE_STATUS.AVAILABLE) {
        continue;
      }
      const board = state.faces[faceId];
      for (let cell = 0; cell < 9; cell++) {
        if (board[cell] === null) {
          moves.push({ face: faceId, cell: cell });
        }
      }
    }

    return moves;
  }

  /**
   * Busca en todas las caras disponibles cualquier jugada que complete 3 en línea
   * (exactamente 2 casillas con targetSymbol y 1 casilla vacía).
   *
   * @param {Object} state
   * @param {'X'|'O'} targetSymbol
   * @returns {Array<{face: string, cell: number, line: Array<number>}>}
   */
  function findTwoInARowMoves(state, targetSymbol) {
    const candidates = [];
    const seenKeys = {};
    const faces = GameEngine.FACES;
    const lines = GameEngine.WINNING_LINES;

    for (let f = 0; f < faces.length; f++) {
      const faceId = faces[f];
      if (state.faceStatus[faceId] !== GameEngine.FACE_STATUS.AVAILABLE) {
        continue;
      }
      const board = state.faces[faceId];

      for (let l = 0; l < lines.length; l++) {
        const line = lines[l];
        let symbolCount = 0;
        let emptyCell = -1;

        for (let k = 0; k < 3; k++) {
          const idx = line[k];
          if (board[idx] === targetSymbol) {
            symbolCount += 1;
          } else if (board[idx] === null) {
            emptyCell = idx;
          }
        }

        if (symbolCount === 2 && emptyCell !== -1) {
          const key = faceId + ':' + emptyCell;
          if (!seenKeys[key]) {
            seenKeys[key] = true;
            candidates.push({
              face: faceId,
              cell: emptyCell,
              line: line.slice()
            });
          }
        }
      }
    }

    return candidates;
  }

  /**
   * Busca caras disponibles donde la posición central (casilla 5 / índice 4) esté libre,
   * separando las caras donde el rival ya tiene presencia (para cortar sus diagonales).
   *
   * @param {Object} state
   * @param {'X'|'O'} opponentSymbol
   * @returns {{contestedCenters: Array<{face: string, cell: number}>, emptyCenters: Array<{face: string, cell: number}>}}
   */
  function findCenterMoves(state, opponentSymbol) {
    const contestedCenters = [];
    const emptyCenters = [];
    const faces = GameEngine.FACES;

    for (let f = 0; f < faces.length; f++) {
      const faceId = faces[f];
      if (state.faceStatus[faceId] !== GameEngine.FACE_STATUS.AVAILABLE) {
        continue;
      }
      const board = state.faces[faceId];
      if (board[CENTER_CELL_INDEX] !== null) {
        continue;
      }

      let hasOpponentMark = false;
      for (let i = 0; i < 9; i++) {
        if (board[i] === opponentSymbol) {
          hasOpponentMark = true;
          break;
        }
      }

      const move = { face: faceId, cell: CENTER_CELL_INDEX };
      if (hasOpponentMark) {
        contestedCenters.push(move);
      } else {
        emptyCenters.push(move);
      }
    }

    return {
      contestedCenters: contestedCenters,
      emptyCenters: emptyCenters
    };
  }

  /**
   * Cuenta cuántas jugadas ha realizado ya la máquina en la partida actual.
   * @param {Object} state
   * @param {'A'|'B'} aiPlayerId
   * @returns {number}
   */
  function countPlayerMoves(state, aiPlayerId) {
    if (!Array.isArray(state.history)) {
      return 0;
    }
    let count = 0;
    for (let i = 0; i < state.history.length; i++) {
      if (state.history[i].player === aiPlayerId) {
        count += 1;
      }
    }
    return count;
  }

  /**
   * Nivel I: elige una combinación libre (cara, posición) completamente aleatoria.
   */
  function chooseMoveLevel1(state, rngFn) {
    const available = getAvailableMoves(state);
    if (available.length === 0) {
      throw new Error('No existen movimientos disponibles para la máquina.');
    }
    const chosen = pickRandom(available, rngFn);
    return {
      face: chosen.face,
      cell: chosen.cell,
      level: LEVELS.LEVEL_1,
      strategy: 'LEVEL_1_RANDOM'
    };
  }

  /**
   * Nivel II:
   * 1. Ganar una cara si la máquina tiene 2 en línea.
   * 2. Bloquear si el contrincante tiene 2 en línea.
   * 3. Etapa inicial aleatoria (primer turno de la máquina si no hay amenazas).
   * 4. Control del centro (casilla 5 / índice 4) por defecto en caras disponibles.
   * 5. Respaldo aleatorio si ya no quedan centros disponibles.
   */
  function chooseMoveLevel2(state, aiPlayerId, rngFn) {
    const opponentId = aiPlayerId === 'A' ? 'B' : 'A';
    const aiSymbol = state.players[aiPlayerId].symbol;
    const opponentSymbol = state.players[opponentId].symbol;

    // Prioridad 1: si la máquina tiene 2 en línea, ganar la cara inmediatamente
    const winningMoves = findTwoInARowMoves(state, aiSymbol);
    if (winningMoves.length > 0) {
      const winChoice = pickRandom(winningMoves, rngFn);
      return {
        face: winChoice.face,
        cell: winChoice.cell,
        level: LEVELS.LEVEL_2,
        strategy: 'LEVEL_2_WIN_FACE'
      };
    }

    // Prioridad 2: si el contrincante tiene 2 en línea, bloquear la tercera casilla
    const blockingMoves = findTwoInARowMoves(state, opponentSymbol);
    if (blockingMoves.length > 0) {
      const blockChoice = pickRandom(blockingMoves, rngFn);
      return {
        face: blockChoice.face,
        cell: blockChoice.cell,
        level: LEVELS.LEVEL_2,
        strategy: 'LEVEL_2_BLOCK_OPPONENT'
      };
    }

    // Prioridad 3: etapa inicial del juego -> defensa con posición aleatoria en Cara-Posición
    const aiMovesCount = countPlayerMoves(state, aiPlayerId);
    if (aiMovesCount === 0) {
      const available = getAvailableMoves(state);
      if (available.length === 0) {
        throw new Error('No existen movimientos disponibles para la máquina.');
      }
      const initChoice = pickRandom(available, rngFn);
      return {
        face: initChoice.face,
        cell: initChoice.cell,
        level: LEVELS.LEVEL_2,
        strategy: 'LEVEL_2_INITIAL_RANDOM'
      };
    }

    // Prioridad 4: por defecto, ocupar el centro (posición 5 / índice 4) para neutralizar diagonales
    const centers = findCenterMoves(state, opponentSymbol);
    if (centers.contestedCenters.length > 0) {
      const centerDef = pickRandom(centers.contestedCenters, rngFn);
      return {
        face: centerDef.face,
        cell: centerDef.cell,
        level: LEVELS.LEVEL_2,
        strategy: 'LEVEL_2_CENTER_DEFENSE'
      };
    }
    if (centers.emptyCenters.length > 0) {
      const centerOpen = pickRandom(centers.emptyCenters, rngFn);
      return {
        face: centerOpen.face,
        cell: centerOpen.cell,
        level: LEVELS.LEVEL_2,
        strategy: 'LEVEL_2_CENTER_DEFAULT'
      };
    }

    // Prioridad 5: respaldo aleatorio cuando ya no quedan centros libres
    const remaining = getAvailableMoves(state);
    if (remaining.length === 0) {
      throw new Error('No existen movimientos disponibles para la máquina.');
    }
    const fallback = pickRandom(remaining, rngFn);
    return {
      face: fallback.face,
      cell: fallback.cell,
      level: LEVELS.LEVEL_2,
      strategy: 'LEVEL_2_RANDOM_FALLBACK'
    };
  }

  /**
   * Calcula la siguiente jugada legal para la máquina según el nivel elegido.
   * @param {Object} state - Estado lógico de GameEngine (solo lectura).
   * @param {'A'|'B'} aiPlayerId
   * @param {string} level - 'LEVEL_1' | 'LEVEL_2'
   * @param {Function} [rngFn] - Generador opcional [0, 1) para pruebas determinísticas.
   * @returns {{face: string, cell: number, level: string, strategy: string}}
   */
  function chooseMove(state, aiPlayerId, level, rngFn) {
    if (!state || state.status !== GameEngine.GAME_STATUS.PLAYING) {
      throw new Error('La partida no está activa para calcular un movimiento de la máquina.');
    }
    if (state.currentPlayer !== aiPlayerId) {
      throw new Error('No es el turno de la máquina (' + aiPlayerId + ').');
    }

    const normalizedLevel = normalizeLevel(level);
    if (normalizedLevel === LEVELS.LEVEL_1) {
      return chooseMoveLevel1(state, rngFn);
    }
    return chooseMoveLevel2(state, aiPlayerId, rngFn);
  }

  return Object.freeze({
    LEVELS: LEVELS,
    LEVEL_LABELS: LEVEL_LABELS,
    CENTER_CELL_INDEX: CENTER_CELL_INDEX,
    normalizeLevel: normalizeLevel,
    getDisplayName: getDisplayName,
    getAvailableMoves: getAvailableMoves,
    findTwoInARowMoves: findTwoInARowMoves,
    chooseMove: chooseMove
  });
})();
