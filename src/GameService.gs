/**
 * GameService.gs
 * Capa de coordinación entre el FrontEnd (google.script.run), StateStore y GameEngine.
 *
 * Todas las funciones api* retornan un objeto plano serializable:
 * { ok: boolean, state: Object|null, moveResult?: Object|null, errorCode: string|null, error: string|null }
 */

/**
 * Crea una nueva partida, la almacena en StateStore y retorna su estado inicial.
 * @param {string} playerAName
 * @param {string} playerBName
 * @returns {Object}
 */
function apiCreateGame(playerAName, playerBName) {
  try {
    const gameState = GameEngine.createGame(playerAName, playerBName);
    StateStore.save(gameState);

    return {
      ok: true,
      errorCode: null,
      error: null,
      state: GameEngine.getGameState(gameState)
    };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'CREATE_GAME_ERROR',
      error: err && err.message ? err.message : 'No fue posible crear la partida.',
      state: null
    };
  }
}

/**
 * Obtiene el estado actual de una partida existente.
 * @param {string} gameId
 * @returns {Object}
 */
function apiGetGameState(gameId) {
  try {
    const storedState = StateStore.load(gameId);
    if (!storedState) {
      return {
        ok: false,
        errorCode: 'GAME_NOT_FOUND',
        error: 'La partida no existe o expiró. Inicia una nueva partida.',
        state: null
      };
    }

    return {
      ok: true,
      errorCode: null,
      error: null,
      state: GameEngine.getGameState(storedState)
    };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'GET_STATE_ERROR',
      error: err && err.message ? err.message : 'Error al consultar la partida.',
      state: null
    };
  }
}

/**
 * Valida y registra una jugada para una partida activa.
 * @param {string} gameId
 * @param {'A'|'B'} playerId
 * @param {string} faceId
 * @param {number} cellIndex
 * @returns {Object}
 */
function apiMakeMove(gameId, playerId, faceId, cellIndex) {
  try {
    const storedState = StateStore.load(gameId);
    if (!storedState) {
      return {
        ok: false,
        errorCode: 'GAME_NOT_FOUND',
        error: 'La partida no existe o expiró. Inicia una nueva partida.',
        state: null,
        moveResult: null
      };
    }

    const result = GameEngine.makeMove(storedState, playerId, faceId, cellIndex);
    if (result.ok) {
      StateStore.save(result.state);
    }

    return result;
  } catch (err) {
    return {
      ok: false,
      errorCode: 'MAKE_MOVE_ERROR',
      error: err && err.message ? err.message : 'Error al procesar el movimiento.',
      state: null,
      moveResult: null
    };
  }
}

/**
 * Reinicia una partida existente manteniendo el gameId y los jugadores (o actualizando nombres).
 * @param {string} gameId
 * @param {string} [playerAName]
 * @param {string} [playerBName]
 * @returns {Object}
 */
function apiResetGame(gameId, playerAName, playerBName) {
  try {
    const storedState = StateStore.load(gameId);
    if (!storedState && (!playerAName || !playerBName)) {
      return {
        ok: false,
        errorCode: 'GAME_NOT_FOUND',
        error: 'No se encontró la partida para reiniciar.',
        state: null
      };
    }

    const resetOptions = { keepId: true };
    if (playerAName !== undefined && playerAName !== null) {
      resetOptions.playerAName = playerAName;
    }
    if (playerBName !== undefined && playerBName !== null) {
      resetOptions.playerBName = playerBName;
    }

    const newState = GameEngine.resetGame(storedState, resetOptions);
    StateStore.save(newState);

    return {
      ok: true,
      errorCode: null,
      error: null,
      state: GameEngine.getGameState(newState)
    };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'RESET_GAME_ERROR',
      error: err && err.message ? err.message : 'No fue posible reiniciar la partida.',
      state: null
    };
  }
}
