/**
 * StateStore.gs
 * Adaptador de almacenamiento temporal de partidas para Google Apps Script.
 *
 * En Apps Script cada llamada a google.script.run es stateless.
 * Este módulo encapsula CacheService.getScriptCache() por gameId (TTL 6 horas)
 * para poder sustituirlo fácilmente en versiones futuras (Sheets, Firestore, etc.)
 * sin modificar GameEngine ni GameService.
 */

const StateStore = (function () {
  'use strict';

  const KEY_PREFIX = 'TRICKY3D_GAME_';
  const CACHE_TTL_SECONDS = 21600; // Máximo permitido por CacheService (6 horas)

  // Respaldo en memoria usado únicamente en entornos de prueba fuera de Apps Script.
  const memoryFallback = {};

  function getCache() {
    if (typeof CacheService !== 'undefined' && CacheService.getScriptCache) {
      return CacheService.getScriptCache();
    }
    return null;
  }

  function buildKey(gameId) {
    return KEY_PREFIX + String(gameId);
  }

  /**
   * Guarda el estado de la partida serializado en caché.
   * @param {Object} gameState
   */
  function save(gameState) {
    if (!gameState || !gameState.id) {
      throw new Error('No se puede guardar un estado sin identificador de partida.');
    }
    const key = buildKey(gameState.id);
    const payload = JSON.stringify(gameState);
    const cache = getCache();

    if (cache) {
      cache.put(key, payload, CACHE_TTL_SECONDS);
    } else {
      memoryFallback[key] = payload;
    }
  }

  /**
   * Recupera el estado de una partida por su gameId, o null si no existe/expiró.
   * @param {string} gameId
   * @returns {Object|null}
   */
  function load(gameId) {
    if (!gameId || typeof gameId !== 'string') {
      return null;
    }
    const key = buildKey(gameId);
    const cache = getCache();
    const raw = cache ? cache.get(key) : (memoryFallback[key] || null);

    if (!raw) {
      return null;
    }

    try {
      return JSON.parse(raw);
    } catch (err) {
      return null;
    }
  }

  /**
   * Elimina una partida almacenada.
   * @param {string} gameId
   */
  function remove(gameId) {
    if (!gameId || typeof gameId !== 'string') {
      return;
    }
    const key = buildKey(gameId);
    const cache = getCache();

    if (cache) {
      cache.remove(key);
    } else {
      delete memoryFallback[key];
    }
  }

  return Object.freeze({
    save: save,
    load: load,
    remove: remove
  });
})();
