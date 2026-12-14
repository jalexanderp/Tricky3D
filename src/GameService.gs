/**
 * GameService.gs
 * Capa de coordinación entre el FrontEnd (google.script.run), StateStore, GameEngine y AiEngine.
 *
 * - Partidas locales (2 humanos en 1 dispositivo) y partidas vs. Máquina (Nivel I / Nivel II)
 *   se almacenan únicamente en StateStore (CacheService temporal), sin tocar Google Sheets.
 * - Todas las funciones api* retornan un objeto plano serializable:
 *   { ok: boolean, state: Object|null, moveResult?: Object|null, errorCode: string|null, error: string|null }
 */

/**
 * Crea una nueva partida local (2 jugadores humanos), la almacena en StateStore y retorna su estado inicial.
 * @param {string} playerAName
 * @param {string} playerBName
 * @returns {Object}
 */
function apiCreateGame(playerAName, playerBName) {
  try {
    if (typeof ConfigStore !== 'undefined' && ConfigStore.isUrlOnlyMode()) {
      return {
        ok: false,
        errorCode: 'URL_ONLY_MODE',
        error: 'El ingreso manual está deshabilitado. Debes acceder mediante los parámetros de la URL.',
        state: null
      };
    }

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
 * Crea una nueva partida de un jugador humano (A / X) contra la Máquina (B / O)
 * en Nivel I o Nivel II. No escribe en Google Sheets (usa únicamente StateStore).
 *
 * @param {string} playerAName
 * @param {string} aiLevel - 'LEVEL_1' | 'LEVEL_2'
 * @returns {Object}
 */
function apiCreateAiGame(playerAName, aiLevel) {
  try {
    const normalizedLevel = AiEngine.normalizeLevel(aiLevel);
    const aiName = AiEngine.getDisplayName(normalizedLevel);

    const gameState = GameEngine.createGame(playerAName, aiName, {
      playerAType: GameEngine.PLAYER_TYPES.HUMAN,
      playerBType: GameEngine.PLAYER_TYPES.AI
    });
    gameState.aiLevel = normalizedLevel;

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
      errorCode: 'CREATE_AI_GAME_ERROR',
      error: err && err.message ? err.message : 'No fue posible iniciar la partida contra la máquina.',
      state: null
    };
  }
}

/**
 * Obtiene el estado actual de una partida existente en StateStore.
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
 * Valida y registra una jugada para una partida activa (Local o turno humano en vs. Máquina).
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
      if (storedState.aiLevel) {
        result.state.aiLevel = storedState.aiLevel;
      }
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
 * Calcula y ejecuta la jugada de la Máquina utilizando AiEngine y el mismo motor GameEngine.makeMove().
 * @param {string} gameId
 * @returns {Object}
 */
function apiRequestAiMove(gameId) {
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

    if (storedState.status !== GameEngine.GAME_STATUS.PLAYING) {
      return {
        ok: false,
        errorCode: 'GAME_FINISHED',
        error: 'La partida ya finalizó.',
        state: GameEngine.getGameState(storedState),
        moveResult: null
      };
    }

    const activePlayerId = storedState.currentPlayer;
    const activePlayer = storedState.players[activePlayerId];
    if (!activePlayer || activePlayer.type !== GameEngine.PLAYER_TYPES.AI) {
      return {
        ok: false,
        errorCode: 'NOT_AI_TURN',
        error: 'No es el turno de la máquina.',
        state: GameEngine.getGameState(storedState),
        moveResult: null
      };
    }

    const aiLevel = storedState.aiLevel || AiEngine.LEVELS.LEVEL_1;
    const decision = AiEngine.chooseMove(storedState, activePlayerId, aiLevel);
    const result = GameEngine.makeMove(storedState, activePlayerId, decision.face, decision.cell);

    if (!result.ok) {
      return result;
    }

    result.state.aiLevel = aiLevel;
    StateStore.save(result.state);

    return {
      ok: true,
      errorCode: null,
      error: null,
      state: GameEngine.getGameState(result.state),
      moveResult: result.moveResult,
      aiDecision: decision
    };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'AI_MOVE_ERROR',
      error: err && err.message ? err.message : 'Error al calcular la jugada de la máquina.',
      state: null,
      moveResult: null
    };
  }
}

/**
 * Reinicia una partida existente (Local o vs. Máquina) manteniendo gameId, jugadores y nivel IA.
 * @param {string} gameId
 * @param {string} [playerAName]
 * @param {string} [playerBName]
 * @param {string} [aiLevel]
 * @returns {Object}
 */
function apiResetGame(gameId, playerAName, playerBName, aiLevel) {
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

    const effectiveAiLevel = aiLevel || (storedState && storedState.aiLevel) || null;
    const resetOptions = { keepId: true };
    if (playerAName !== undefined && playerAName !== null) {
      resetOptions.playerAName = playerAName;
    }
    if (effectiveAiLevel) {
      resetOptions.playerBName = AiEngine.getDisplayName(effectiveAiLevel);
    } else if (playerBName !== undefined && playerBName !== null) {
      resetOptions.playerBName = playerBName;
    }

    const newState = GameEngine.resetGame(storedState, resetOptions);
    if (effectiveAiLevel) {
      newState.aiLevel = AiEngine.normalizeLevel(effectiveAiLevel);
    }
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
