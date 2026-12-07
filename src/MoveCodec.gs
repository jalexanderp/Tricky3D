/**
 * MoveCodec.gs
 * Traductor puro entre el formato compacto de jugadas en Google Sheets (ej. "AFR5")
 * y las coordenadas lógicas del motor GameEngine (faceId + índice 0..8).
 *
 * Formato de 4 caracteres:
 * - Posición 1: Letra jugador ('A' | 'B')
 * - Posición 2-3: Cara jugada ('FR' | 'BA' | 'TO' | 'LE' | 'RI' | 'BT')
 * - Posición 4: Casilla jugada ('1'..'9', donde 5 es el centro)
 */

const MoveCodec = (function () {
  'use strict';

  const FACE_TO_CODE = Object.freeze({
    FRONT: 'FR',
    BACK: 'BA',
    TOP: 'TO',
    LEFT: 'LE',
    RIGHT: 'RI',
    BOTTOM: 'BT'
  });

  const CODE_TO_FACE = Object.freeze({
    FR: 'FRONT',
    BA: 'BACK',
    TO: 'TOP',
    LE: 'LEFT',
    RI: 'RIGHT',
    BT: 'BOTTOM'
  });

  const MOVE_REGEX = /^([AB])(FR|BA|TO|LE|RI|BT)([1-9])$/;

  /**
   * Codifica una jugada del motor (playerId, faceId, cellIndex 0..8) a su código compacto de 4 caracteres.
   * @param {'A'|'B'} playerId
   * @param {string} faceId
   * @param {number} cellIndex - Entero 0..8
   * @returns {string} Ej: "AFR5"
   */
  function encodeMove(playerId, faceId, cellIndex) {
    if (playerId !== 'A' && playerId !== 'B') {
      throw new Error('Jugador inválido para codificar jugada: ' + playerId);
    }
    const faceCode = FACE_TO_CODE[faceId];
    if (!faceCode) {
      throw new Error('Cara inválida para codificar jugada: ' + faceId);
    }
    if (typeof cellIndex !== 'number' || !Number.isInteger(cellIndex) || cellIndex < 0 || cellIndex > 8) {
      throw new Error('Índice de casilla inválido para codificar jugada: ' + cellIndex);
    }
    const sheetCell = cellIndex + 1;
    return playerId + faceCode + String(sheetCell);
  }

  /**
   * Decodifica un código de jugada de Google Sheets (ej. "BBT9") al formato del motor.
   * @param {string} rawCode
   * @returns {{code: string, player: 'A'|'B', face: string, faceCode: string, cell: number, sheetCell: number}}
   */
  function decodeMove(rawCode) {
    if (typeof rawCode !== 'string') {
      throw new Error('Código de jugada inválido (no es texto): ' + rawCode);
    }
    const normalized = rawCode.trim().toUpperCase();
    const match = MOVE_REGEX.exec(normalized);
    if (!match) {
      throw new Error('Formato de jugada inválido en Google Sheets: "' + rawCode + '"');
    }

    const player = match[1];
    const faceCode = match[2];
    const sheetCell = parseInt(match[3], 10);

    return {
      code: normalized,
      player: player,
      face: CODE_TO_FACE[faceCode],
      faceCode: faceCode,
      cell: sheetCell - 1,
      sheetCell: sheetCell
    };
  }

  /**
   * Extrae y decodifica todas las jugadas no vacías desde una fila de la hoja Jugadas.
   * @param {Array<any>} rowValues - Fila completa leída desde la hoja.
   * @param {number} firstMoveIndex - Índice base-0 donde comienza Jugada01 (por defecto 9).
   * @returns {Array<Object>}
   */
  function extractMovesFromRow(rowValues, firstMoveIndex) {
    const startIdx = typeof firstMoveIndex === 'number' ? firstMoveIndex : 9;
    const moves = [];
    if (!Array.isArray(rowValues)) {
      return moves;
    }

    for (let i = startIdx; i < rowValues.length; i++) {
      const raw = rowValues[i];
      if (raw === null || raw === undefined) {
        continue;
      }
      const text = String(raw).trim();
      if (!text) {
        continue;
      }
      moves.push(decodeMove(text));
    }

    return moves;
  }

  return Object.freeze({
    FACE_TO_CODE: FACE_TO_CODE,
    CODE_TO_FACE: CODE_TO_FACE,
    encodeMove: encodeMove,
    decodeMove: decodeMove,
    extractMovesFromRow: extractMovesFromRow
  });
})();
