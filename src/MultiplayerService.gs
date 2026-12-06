/**
 * MultiplayerService.gs
 * Fachada expuesta a google.script.run para el modo Multiplayer en 2 dispositivos
 * respaldado por Google Sheets (hoja "Jugadas").
 *
 * Todas las funciones apiMp* devuelven objetos planos serializables:
 * { ok: boolean, errorCode: string|null, error: string|null, ... }
 */

/**
 * Normaliza y valida el correo electrónico del participante.
 * @param {string} rawEmail
 * @returns {string}
 */
function _mpValidateEmail(rawEmail) {
  const email = SheetStore.normalizeEmail(rawEmail);
  if (!email || email.indexOf('@') === -1) {
    throw new Error('Se requiere un correo electrónico válido para el modo multiplayer.');
  }
  return email;
}

/**
 * Normaliza el alias del jugador (si no llega, deriva uno limpio a partir del correo).
 * @param {string} rawAlias
 * @param {string} validEmail
 * @returns {string}
 */
function _mpNormalizeAlias(rawAlias, validEmail) {
  const trimmed = typeof rawAlias === 'string' ? rawAlias.trim() : '';
  const fallback = validEmail.split('@')[0] || 'Jugador';
  const alias = trimmed || fallback;
  return alias.slice(0, 24);
}

/**
 * Determina el rol ('A' | 'B' | null) de un email dentro de una partida.
 * @param {Object} match
 * @param {string} email
 * @returns {'A'|'B'|null}
 */
function _mpResolvePlayerRole(match, email) {
  if (!match) {
    return null;
  }
  if (match.playerAEmail === email) {
    return 'A';
  }
  if (match.playerBEmail === email) {
    return 'B';
  }
  return null;
}

/**
 * Evalúa de forma idempotente el estado inicial del jugador al abrir Tricky3D con parámetros URL.
 * - Si ya tiene una partida "En curso" -> RESUME_MATCH
 * - Si ya tiene una sala propia "No iniciado" -> RESUME_WAITING
 * - Si se solicitó un gameId concreto que le pertenece -> carga ese estado
 * - De lo contrario -> LOBBY junto con la lista actual de partidas en espera para el selector.
 *
 * @param {string} email
 * @param {string} alias
 * @param {string} [requestedGameId]
 * @returns {Object}
 */
function apiMpCheckSession(email, alias, requestedGameId) {
  try {
    const validEmail = _mpValidateEmail(email);
    const validAlias = _mpNormalizeAlias(alias, validEmail);

    // 1. Si llega un gameId explícito en la URL y pertenece al jugador, respetarlo
    if (requestedGameId && String(requestedGameId).trim()) {
      const requestedMatch = SheetStore.getMatchById(String(requestedGameId).trim(), true);
      if (requestedMatch) {
        const role = _mpResolvePlayerRole(requestedMatch, validEmail);
        if (role) {
          if (requestedMatch.sheetStatus === SheetStore.GAME_SHEET_STATUS.IN_PROGRESS) {
            return {
              ok: true,
              errorCode: null,
              error: null,
              action: 'RESUME_MATCH',
              playerEmail: validEmail,
              playerAlias: validAlias,
              playerRole: role,
              match: requestedMatch,
              waitingGames: []
            };
          }
          if (
            requestedMatch.sheetStatus === SheetStore.GAME_SHEET_STATUS.WAITING &&
            role === 'A'
          ) {
            return {
              ok: true,
              errorCode: null,
              error: null,
              action: 'RESUME_WAITING',
              playerEmail: validEmail,
              playerAlias: validAlias,
              playerRole: 'A',
              match: requestedMatch,
              waitingGames: []
            };
          }
          if (requestedMatch.sheetStatus === SheetStore.GAME_SHEET_STATUS.FINISHED) {
            return {
              ok: true,
              errorCode: null,
              error: null,
              action: 'VIEW_FINISHED',
              playerEmail: validEmail,
              playerAlias: validAlias,
              playerRole: role,
              match: requestedMatch,
              waitingGames: SheetStore.listWaitingGames(validEmail)
            };
          }
        }
      }
    }

    // 2. Reconexión idempotente por email
    const session = SheetStore.findSessionByEmail(validEmail);
    if (session.activeMatch) {
      const activeRole = _mpResolvePlayerRole(session.activeMatch, validEmail);
      return {
        ok: true,
        errorCode: null,
        error: null,
        action: 'RESUME_MATCH',
        playerEmail: validEmail,
        playerAlias: validAlias,
        playerRole: activeRole,
        match: session.activeMatch,
        waitingGames: []
      };
    }

    if (session.waitingOwnMatch) {
      return {
        ok: true,
        errorCode: null,
        error: null,
        action: 'RESUME_WAITING',
        playerEmail: validEmail,
        playerAlias: validAlias,
        playerRole: 'A',
        match: session.waitingOwnMatch,
        waitingGames: []
      };
    }

    // 3. Sin partida activa ni espera propia -> mostrar lobby con selector de partidas disponibles
    const waitingGames = SheetStore.listWaitingGames(validEmail);
    return {
      ok: true,
      errorCode: null,
      error: null,
      action: 'LOBBY',
      playerEmail: validEmail,
      playerAlias: validAlias,
      playerRole: null,
      match: null,
      waitingGames: waitingGames
    };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'MP_CHECK_SESSION_ERROR',
      error: err && err.message ? err.message : 'Error al verificar la sesión multiplayer.'
    };
  }
}

/**
 * Obtiene la lista fresca de partidas en estado "No iniciado" para el selector del Jugador B.
 * @param {string} email
 * @returns {Object}
 */
function apiMpListWaitingGames(email) {
  try {
    const validEmail = _mpValidateEmail(email);
    const waitingGames = SheetStore.listWaitingGames(validEmail);
    return {
      ok: true,
      errorCode: null,
      error: null,
      waitingGames: waitingGames
    };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'MP_LIST_WAITING_ERROR',
      error: err && err.message ? err.message : 'Error al consultar partidas en espera.'
    };
  }
}

/**
 * Crea una sala de espera como Jugador A (idempotente: no crea duplicados si ya espera).
 * @param {string} email
 * @param {string} alias
 * @returns {Object}
 */
function apiMpCreateWaitingGame(email, alias) {
  try {
    const validEmail = _mpValidateEmail(email);
    const validAlias = _mpNormalizeAlias(alias, validEmail);
    const res = SheetStore.createWaitingGame(validEmail, validAlias);
    const role = _mpResolvePlayerRole(res.match, validEmail);

    return {
      ok: true,
      errorCode: null,
      error: null,
      action: res.action,
      playerRole: role,
      match: res.match
    };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'MP_CREATE_WAITING_ERROR',
      error: err && err.message ? err.message : 'No fue posible crear la sala de espera.'
    };
  }
}

/**
 * Une al Jugador B a la partida elegida en el selector.
 * @param {string} gameId
 * @param {string} email
 * @param {string} alias
 * @returns {Object}
 */
function apiMpJoinGame(gameId, email, alias) {
  try {
    const validEmail = _mpValidateEmail(email);
    const validAlias = _mpNormalizeAlias(alias, validEmail);
    const res = SheetStore.joinGame(gameId, validEmail, validAlias);

    if (!res.ok) {
      return {
        ok: false,
        errorCode: res.errorCode || 'MP_JOIN_ERROR',
        error: res.error || 'No fue posible unirse a la partida.',
        match: res.match || null,
        waitingGames: SheetStore.listWaitingGames(validEmail)
      };
    }

    return {
      ok: true,
      errorCode: null,
      error: null,
      action: 'ENTER_MATCH',
      playerRole: 'B',
      match: res.match
    };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'MP_JOIN_EXCEPTION',
      error: err && err.message ? err.message : 'Error al unirse a la partida.'
    };
  }
}

/**
 * Cancela la sala de espera del Jugador A antes de que se una un contrincante.
 * @param {string} gameId
 * @param {string} email
 * @returns {Object}
 */
function apiMpCancelWaitingGame(gameId, email) {
  try {
    const validEmail = _mpValidateEmail(email);
    const res = SheetStore.cancelWaitingGame(gameId, validEmail);
    if (!res.ok) {
      return {
        ok: false,
        errorCode: res.errorCode,
        error: res.error
      };
    }

    return {
      ok: true,
      errorCode: null,
      error: null,
      cancelledGameId: res.gameId,
      waitingGames: SheetStore.listWaitingGames(validEmail)
    };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'MP_CANCEL_ERROR',
      error: err && err.message ? err.message : 'No fue posible cancelar la sala de espera.'
    };
  }
}

/**
 * Consulta el estado sincronizado de una partida (usado por el timer de 10 s en espera
 * y por el polling durante la partida en curso).
 * @param {string} gameId
 * @param {string} email
 * @returns {Object}
 */
function apiMpGetMatchState(gameId, email) {
  try {
    const validEmail = _mpValidateEmail(email);
    const match = SheetStore.getMatchById(gameId, false);
    if (!match) {
      return {
        ok: false,
        errorCode: 'GAME_NOT_FOUND',
        error: 'La partida no fue encontrada.'
      };
    }

    const role = _mpResolvePlayerRole(match, validEmail);
    if (!role) {
      return {
        ok: false,
        errorCode: 'UNAUTHORIZED_PLAYER',
        error: 'No tienes permiso para consultar esta partida.'
      };
    }

    return {
      ok: true,
      errorCode: null,
      error: null,
      playerRole: role,
      sheetStatus: match.sheetStatus,
      match: match
    };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'MP_GET_STATE_ERROR',
      error: err && err.message ? err.message : 'Error al consultar el estado de la partida.'
    };
  }
}

/**
 * Registra una jugada en modo Multiplayer validando identidad por email y turno activo.
 * @param {string} gameId
 * @param {string} email
 * @param {string} faceId
 * @param {number} cellIndex
 * @returns {Object}
 */
function apiMpMakeMove(gameId, email, faceId, cellIndex) {
  try {
    const validEmail = _mpValidateEmail(email);
    const res = SheetStore.recordMove(gameId, validEmail, faceId, cellIndex);
    if (!res.ok) {
      return {
        ok: false,
        errorCode: res.errorCode || 'MP_MOVE_INVALID',
        error: res.error || 'Movimiento inválido.',
        match: res.match || null
      };
    }

    return {
      ok: true,
      errorCode: null,
      error: null,
      playerRole: res.playerRole,
      moveCode: res.moveCode,
      moveResult: res.moveResult,
      state: res.state,
      match: res.match
    };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'MP_MAKE_MOVE_ERROR',
      error: err && err.message ? err.message : 'Error al registrar la jugada multiplayer.'
    };
  }
}
