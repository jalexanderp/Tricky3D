/**
 * GameEngine.gs
 * Motor de reglas puro para Rubik Tic-Tac-Toe 3D (Tricky3D).
 *
 * - 100% independiente de Three.js y de servicios de Google Apps Script.
 * - Fuente única de verdad del estado lógico.
 * - No muta el estado recibido cuando una operación es inválida.
 * - Compatible con Apps Script V8 y reutilizable en otros backends.
 */

const GameEngine = (function () {
  'use strict';

  const FACES = Object.freeze([
    'FRONT',
    'BACK',
    'TOP',
    'BOTTOM',
    'LEFT',
    'RIGHT'
  ]);

  const FACE_STATUS = Object.freeze({
    AVAILABLE: 'AVAILABLE',
    WON: 'WON',
    DRAW: 'DRAW'
  });

  const GAME_STATUS = Object.freeze({
    PLAYING: 'PLAYING',
    FINISHED: 'FINISHED'
  });

  const PLAYER_TYPES = Object.freeze({
    HUMAN: 'HUMAN',
    AI: 'AI'
  });

  const WINNING_LINES = Object.freeze([
    [0, 1, 2], // Fila superior
    [3, 4, 5], // Fila central
    [6, 7, 8], // Fila inferior
    [0, 3, 6], // Columna izquierda
    [1, 4, 7], // Columna central
    [2, 5, 8], // Columna derecha
    [0, 4, 8], // Diagonal principal
    [2, 4, 6]  // Diagonal secundaria
  ]);

  const MAX_NAME_LENGTH = 24;

  /**
   * Genera una copia profunda del estado del juego para garantizar inmutabilidad.
   * @param {Object} state
   * @returns {Object}
   */
  function cloneState(state) {
    return JSON.parse(JSON.stringify(state));
  }

  /**
   * Genera un identificador único de partida sin depender de APIs externas.
   * @returns {string}
   */
  function generateGameId() {
    const timestamp = Date.now();
    const randomPart = Math.random().toString(36).slice(2, 8).toUpperCase();
    return 'GAME_' + timestamp + '_' + randomPart;
  }

  /**
   * Valida y normaliza el pseudónimo de un jugador.
   * @param {string} rawName
   * @param {string} label
   * @returns {string}
   */
  function validatePlayerName(rawName, label) {
    if (typeof rawName !== 'string') {
      throw new Error('El nombre de ' + label + ' es obligatorio.');
    }
    const trimmed = rawName.trim();
    if (!trimmed) {
      throw new Error('El nombre de ' + label + ' no puede estar vacío.');
    }
    if (trimmed.length > MAX_NAME_LENGTH) {
      throw new Error(
        'El nombre de ' + label + ' no puede superar ' + MAX_NAME_LENGTH + ' caracteres.'
      );
    }
    return trimmed;
  }

  /**
   * Crea un mapa inicial para las seis caras con el valor devuelto por factoryFn.
   * @param {Function} factoryFn
   * @returns {Object}
   */
  function createFaceMap(factoryFn) {
    const map = {};
    for (let i = 0; i < FACES.length; i++) {
      map[FACES[i]] = factoryFn(FACES[i]);
    }
    return map;
  }

  /**
   * Verifica si un identificador corresponde a una de las 6 caras válidas.
   * @param {string} faceId
   * @returns {boolean}
   */
  function isValidFace(faceId) {
    return typeof faceId === 'string' && FACES.indexOf(faceId) !== -1;
  }

  /**
   * Verifica si un índice de celda es un entero válido entre 0 y 8.
   * @param {number} cellIndex
   * @returns {boolean}
   */
  function isValidCellIndex(cellIndex) {
    return (
      typeof cellIndex === 'number' &&
      Number.isInteger(cellIndex) &&
      cellIndex >= 0 &&
      cellIndex <= 8
    );
  }

  /**
   * Crea el estado inicial de una nueva partida.
   * @param {string} playerAName - Pseudónimo de Player A (símbolo X).
   * @param {string} playerBName - Pseudónimo de Player B (símbolo O).
   * @param {Object} [options] - Opciones opcionales (id, playerAType, playerBType).
   * @returns {Object} Estado lógico inicial de la partida.
   */
  function createGame(playerAName, playerBName, options) {
    const opts = options || {};
    const nameA = validatePlayerName(playerAName, 'Player A');
    const nameB = validatePlayerName(playerBName, 'Player B');

    const typeA = opts.playerAType === PLAYER_TYPES.AI ? PLAYER_TYPES.AI : PLAYER_TYPES.HUMAN;
    const typeB = opts.playerBType === PLAYER_TYPES.AI ? PLAYER_TYPES.AI : PLAYER_TYPES.HUMAN;

    return {
      id: typeof opts.id === 'string' && opts.id.trim() ? opts.id.trim() : generateGameId(),
      status: GAME_STATUS.PLAYING,
      winner: null,
      gameOverReason: null,
      players: {
        A: {
          id: 'A',
          name: nameA,
          symbol: 'X',
          score: 0,
          type: typeA
        },
        B: {
          id: 'B',
          name: nameB,
          symbol: 'O',
          score: 0,
          type: typeB
        }
      },
      currentPlayer: 'A',
      faces: createFaceMap(function () {
        return Array(9).fill(null);
      }),
      faceWinners: createFaceMap(function () {
        return null;
      }),
      faceWinningLines: createFaceMap(function () {
        return null;
      }),
      faceStatus: createFaceMap(function () {
        return FACE_STATUS.AVAILABLE;
      }),
      lastMove: null,
      history: []
    };
  }

  /**
   * Evalúa un tablero 3x3 (array de 9 posiciones) y devuelve el símbolo ganador ('X' | 'O') o null.
   * @param {Array<string|null>} board
   * @returns {'X'|'O'|null}
   */
  function checkFaceWinner(board) {
    if (!Array.isArray(board) || board.length !== 9) {
      return null;
    }

    for (let i = 0; i < WINNING_LINES.length; i++) {
      const line = WINNING_LINES[i];
      const a = board[line[0]];
      if (a !== null && a === board[line[1]] && a === board[line[2]]) {
        return a;
      }
    }
    return null;
  }

  /**
   * Devuelve la línea ganadora [i0, i1, i2] si existe ganador en el tablero, o null.
   * Útil para resaltado visual en etapas posteriores.
   * @param {Array<string|null>} board
   * @returns {Array<number>|null}
   */
  function getWinningLine(board) {
    if (!Array.isArray(board) || board.length !== 9) {
      return null;
    }

    for (let i = 0; i < WINNING_LINES.length; i++) {
      const line = WINNING_LINES[i];
      const a = board[line[0]];
      if (a !== null && a === board[line[1]] && a === board[line[2]]) {
        return line.slice();
      }
    }
    return null;
  }

  /**
   * Verifica si una cara está empatada (las 9 posiciones ocupadas y sin ganador).
   * @param {Array<string|null>} board
   * @returns {boolean}
   */
  function checkFaceDraw(board) {
    if (!Array.isArray(board) || board.length !== 9) {
      return false;
    }
    if (checkFaceWinner(board) !== null) {
      return false;
    }
    for (let i = 0; i < 9; i++) {
      if (board[i] === null) {
        return false;
      }
    }
    return true;
  }

  /**
   * Alterna el turno entre 'A' y 'B'.
   * @param {'A'|'B'} currentPlayer
   * @returns {'A'|'B'}
   */
  function changeTurn(currentPlayer) {
    if (currentPlayer === 'A') {
      return 'B';
    }
    if (currentPlayer === 'B') {
      return 'A';
    }
    throw new Error('Jugador inválido para cambio de turno: ' + currentPlayer);
  }

  /**
   * Recalcula y actualiza las puntuaciones de ambos jugadores a partir de faceWinners.
   * Garantiza consistencia absoluta sin acumulación errónea.
   * @param {Object} state
   * @returns {{A: number, B: number}}
   */
  function updateScore(state) {
    let scoreA = 0;
    let scoreB = 0;

    for (let i = 0; i < FACES.length; i++) {
      const faceId = FACES[i];
      if (state.faceStatus[faceId] === FACE_STATUS.WON) {
        if (state.faceWinners[faceId] === 'A') {
          scoreA += 1;
        } else if (state.faceWinners[faceId] === 'B') {
          scoreB += 1;
        }
      }
    }

    state.players.A.score = scoreA;
    state.players.B.score = scoreB;

    return { A: scoreA, B: scoreB };
  }

  /**
   * Cuenta cuántas caras siguen disponibles para jugar.
   * @param {Object} state
   * @returns {number}
   */
  function countAvailableFaces(state) {
    let available = 0;
    for (let i = 0; i < FACES.length; i++) {
      if (state.faceStatus[FACES[i]] === FACE_STATUS.AVAILABLE) {
        available += 1;
      }
    }
    return available;
  }

  /**
   * Comprueba si la partida ha terminado aplicando:
   * 1. Victoria matemática anticipada: scoreLíder > scoreRival + carasDisponibles
   *    (cubre automáticamente >= 4 caras ganadas y escenarios con empates).
   * 2. Todas las 6 caras resueltas (ganadas o empatadas).
   *
   * @param {Object} state
   * @returns {{isOver: boolean, winner: 'A'|'B'|'DRAW'|null, reason: string|null}}
   */
  function checkGameOver(state) {
    const scoreA = state.players.A.score;
    const scoreB = state.players.B.score;
    const availableFaces = countAvailableFaces(state);

    // Victoria matemática anticipada (cuando aún quedan caras disponibles)
    if (availableFaces > 0) {
      if (scoreA > scoreB + availableFaces) {
        return {
          isOver: true,
          winner: 'A',
          reason: 'MATHEMATICAL_VICTORY'
        };
      }
      if (scoreB > scoreA + availableFaces) {
        return {
          isOver: true,
          winner: 'B',
          reason: 'MATHEMATICAL_VICTORY'
        };
      }
      return {
        isOver: false,
        winner: null,
        reason: null
      };
    }

    // Las 6 caras están resueltas
    let winner = 'DRAW';
    if (scoreA > scoreB) {
      winner = 'A';
    } else if (scoreB > scoreA) {
      winner = 'B';
    }

    return {
      isOver: true,
      winner: winner,
      reason: 'ALL_FACES_RESOLVED'
    };
  }

  /**
   * Determina hacia qué cara debe rotar automáticamente el cubo tras la jugada actual.
   * Reglas acordadas:
   * - Si la partida terminó: null (mantener visible la jugada final).
   * - Jugada #1 (history.length < 2): null (queda en la pantalla actual).
   * - Jugada #2 en adelante: cara de la penúltima jugada (history[n - 2].face),
   *   es decir, la cara donde el jugador entrante realizó su última jugada.
   *
   * @param {Object} state
   * @returns {string|null}
   */
  function getAutoRotateTargetFace(state) {
    if (!state || state.status === GAME_STATUS.FINISHED) {
      return null;
    }
    if (!Array.isArray(state.history) || state.history.length < 2) {
      return null;
    }
    return state.history[state.history.length - 2].face;
  }

  /**
   * Valida todas las precondiciones obligatorias de una jugada sin modificar el estado.
   * @param {Object} state
   * @param {'A'|'B'} playerId
   * @param {string} faceId
   * @param {number} cellIndex
   * @returns {{valid: boolean, code: string|null, message: string|null}}
   */
  function validateMove(state, playerId, faceId, cellIndex) {
    if (!state || typeof state !== 'object') {
      return {
        valid: false,
        code: 'INVALID_STATE',
        message: 'El estado de la partida no es válido.'
      };
    }

    // 1. La partida debe estar activa
    if (state.status !== GAME_STATUS.PLAYING) {
      return {
        valid: false,
        code: 'GAME_FINISHED',
        message: 'La partida ya ha finalizado.'
      };
    }

    // 2. El jugador debe corresponder al turno actual
    if (playerId !== 'A' && playerId !== 'B') {
      return {
        valid: false,
        code: 'INVALID_PLAYER',
        message: 'Jugador no reconocido.'
      };
    }
    if (state.currentPlayer !== playerId) {
      return {
        valid: false,
        code: 'NOT_YOUR_TURN',
        message: 'No es el turno de este jugador.'
      };
    }

    // 3. La cara debe existir
    if (!isValidFace(faceId)) {
      return {
        valid: false,
        code: 'INVALID_FACE',
        message: 'La cara seleccionada no existe.'
      };
    }

    // 4. La posición debe ser válida (entero de 0 a 8)
    if (!isValidCellIndex(cellIndex)) {
      return {
        valid: false,
        code: 'INVALID_CELL',
        message: 'La posición debe ser un número entero entre 0 y 8.'
      };
    }

    // 5. La cara no debe estar bloqueada
    if (state.faceStatus[faceId] !== FACE_STATUS.AVAILABLE) {
      return {
        valid: false,
        code: 'FACE_LOCKED',
        message: 'La cara ' + faceId + ' ya está resuelta y bloqueada.'
      };
    }

    // 6. La posición debe estar vacía
    if (state.faces[faceId][cellIndex] !== null) {
      return {
        valid: false,
        code: 'CELL_OCCUPIED',
        message: 'La posición seleccionada ya está ocupada.'
      };
    }

    return {
      valid: true,
      code: null,
      message: null
    };
  }

  /**
   * Ejecuta una jugada si pasa todas las validaciones.
   * Nunca muta el objeto state recibido; retorna un nuevo estado clonado.
   *
   * @param {Object} state
   * @param {'A'|'B'} playerId
   * @param {string} faceId
   * @param {number} cellIndex
   * @returns {Object} Resultado estandarizado { ok, state, moveResult, errorCode, error }
   */
  function makeMove(state, playerId, faceId, cellIndex) {
    const validation = validateMove(state, playerId, faceId, cellIndex);
    if (!validation.valid) {
      return {
        ok: false,
        errorCode: validation.code,
        error: validation.message,
        state: state ? cloneState(state) : null,
        moveResult: null
      };
    }

    const nextState = cloneState(state);
    const player = nextState.players[playerId];
    const symbol = player.symbol;

    // Registrar símbolo en el tablero lógico de la cara
    nextState.faces[faceId][cellIndex] = symbol;

    // Registrar movimiento en historial
    const moveRecord = {
      turn: nextState.history.length + 1,
      player: playerId,
      symbol: symbol,
      face: faceId,
      cell: cellIndex
    };
    nextState.history.push(moveRecord);
    nextState.lastMove = moveRecord;

    // Evaluar estado de la cara (victoria o empate)
    const board = nextState.faces[faceId];
    const winningSymbol = checkFaceWinner(board);
    let faceOutcome = 'IN_PROGRESS';
    let faceWinner = null;
    let winningLine = null;

    if (winningSymbol !== null) {
      faceOutcome = FACE_STATUS.WON;
      faceWinner = playerId;
      winningLine = getWinningLine(board);
      nextState.faceStatus[faceId] = FACE_STATUS.WON;
      nextState.faceWinners[faceId] = playerId;
      nextState.faceWinningLines[faceId] = winningLine;
      updateScore(nextState);
    } else if (checkFaceDraw(board)) {
      faceOutcome = FACE_STATUS.DRAW;
      nextState.faceStatus[faceId] = FACE_STATUS.DRAW;
      nextState.faceWinners[faceId] = null;
    }

    // Evaluar finalización global de la partida
    const gameOverInfo = checkGameOver(nextState);
    if (gameOverInfo.isOver) {
      nextState.status = GAME_STATUS.FINISHED;
      nextState.winner = gameOverInfo.winner;
      nextState.gameOverReason = gameOverInfo.reason;
    } else {
      nextState.currentPlayer = changeTurn(playerId);
    }

    const autoRotateToFace = getAutoRotateTargetFace(nextState);

    return {
      ok: true,
      errorCode: null,
      error: null,
      state: nextState,
      moveResult: {
        turn: moveRecord.turn,
        player: playerId,
        symbol: symbol,
        face: faceId,
        cell: cellIndex,
        faceOutcome: faceOutcome,
        faceWinner: faceWinner,
        winningLine: winningLine,
        gameOver: gameOverInfo.isOver,
        winner: gameOverInfo.winner,
        gameOverReason: gameOverInfo.reason,
        autoRotateToFace: autoRotateToFace
      }
    };
  }

  /**
   * Devuelve una copia segura del estado lógico actual.
   * @param {Object} state
   * @returns {Object|null}
   */
  function getGameState(state) {
    if (!state || typeof state !== 'object') {
      return null;
    }
    return cloneState(state);
  }

  /**
   * Reinicia una partida manteniendo los jugadores actuales (o actualizando sus nombres si se proveen).
   * @param {Object} state
   * @param {Object} [options] - { playerAName, playerBName, keepId }
   * @returns {Object} Nuevo estado lógico reiniciado.
   */
  function resetGame(state, options) {
    const opts = options || {};
    const currentA = state && state.players && state.players.A ? state.players.A : null;
    const currentB = state && state.players && state.players.B ? state.players.B : null;

    const nameA = opts.playerAName !== undefined ? opts.playerAName : (currentA ? currentA.name : '');
    const nameB = opts.playerBName !== undefined ? opts.playerBName : (currentB ? currentB.name : '');

    return createGame(nameA, nameB, {
      id: opts.keepId !== false && state && state.id ? state.id : undefined,
      playerAType: currentA ? currentA.type : PLAYER_TYPES.HUMAN,
      playerBType: currentB ? currentB.type : PLAYER_TYPES.HUMAN
    });
  }

  return Object.freeze({
    FACES: FACES,
    FACE_STATUS: FACE_STATUS,
    GAME_STATUS: GAME_STATUS,
    PLAYER_TYPES: PLAYER_TYPES,
    WINNING_LINES: WINNING_LINES,
    createGame: createGame,
    makeMove: makeMove,
    validateMove: validateMove,
    checkFaceWinner: checkFaceWinner,
    getWinningLine: getWinningLine,
    checkFaceDraw: checkFaceDraw,
    changeTurn: changeTurn,
    updateScore: updateScore,
    checkGameOver: checkGameOver,
    getAutoRotateTargetFace: getAutoRotateTargetFace,
    getGameState: getGameState,
    resetGame: resetGame
  });
})();
