/**
 * ConfigStore.gs
 * Gestión de parámetros de configuración de Tricky3D en la hoja "config" de Google Sheets.
 *
 * Estructura de la hoja "config":
 *   Columna A: Parametro
 *   Columna B: Valor
 *   Columna C: Descripcion
 *
 * Parámetro principal:
 *   SOLO_URL = 1  -> La aplicación opera exclusivamente con parámetros recibidos por URL.
 *                    No se permite ingresar usuarios manualmente desde la interfaz.
 *   SOLO_URL != 1 -> Permite ingreso manual desde la interfaz (Local, Vs. Máquina, Online)
 *                    además de seguir aceptando parámetros por URL.
 */

const ConfigStore = (function () {
  'use strict';

  const CONFIG_SHEET_NAME = 'config';
  const PARAM_URL_ONLY = 'SOLO_URL';
  const DEFAULT_URL_ONLY_VALUE = 1;
  const DEFAULT_DESCRIPTION =
    '1 = Solo permite ingreso por parámetros URL; 0 = Permite ingreso manual en la interfaz';

  // Adaptador inyectable exclusivamente para pruebas unitarias locales/en memoria.
  let customAdapter = null;

  function getSpreadsheetId() {
    if (typeof SheetStore !== 'undefined' && SheetStore.SPREADSHEET_ID) {
      return SheetStore.SPREADSHEET_ID;
    }
    return '1cu3X0QDoNiDJ9_LhHqnXbWIwgBHKoDPdTLlHGov3BeY';
  }

  function findSheetCaseInsensitive(ss, targetName) {
    const exact = ss.getSheetByName(targetName);
    if (exact) {
      return exact;
    }
    const lowerTarget = targetName.toLowerCase();
    const sheets = ss.getSheets();
    for (let i = 0; i < sheets.length; i++) {
      if (sheets[i].getName().toLowerCase() === lowerTarget) {
        return sheets[i];
      }
    }
    return null;
  }

  /**
   * Adaptador real sobre Google Sheets (crea automáticamente la hoja "config" si no existe).
   */
  function getRealAdapter() {
    if (typeof SpreadsheetApp === 'undefined') {
      return null;
    }

    const ss = SpreadsheetApp.openById(getSpreadsheetId());
    let sheet = findSheetCaseInsensitive(ss, CONFIG_SHEET_NAME);
    let createdSheet = false;

    if (!sheet) {
      sheet = ss.insertSheet(CONFIG_SHEET_NAME);
      createdSheet = true;
    }

    return {
      wasCreated: createdSheet,
      getSheetName: function () {
        return sheet.getName();
      },
      getRows: function () {
        const lastRow = sheet.getLastRow();
        if (lastRow === 0) {
          return [];
        }
        const cols = Math.max(sheet.getLastColumn(), 3);
        return sheet.getRange(1, 1, lastRow, cols).getValues();
      },
      writeHeadersAndDefault: function () {
        const rows = [
          ['Parametro', 'Valor', 'Descripcion'],
          [PARAM_URL_ONLY, DEFAULT_URL_ONLY_VALUE, DEFAULT_DESCRIPTION]
        ];
        sheet.getRange(1, 1, rows.length, 3).setValues(rows);
      },
      appendRow: function (rowValues) {
        const nextRow = sheet.getLastRow() + 1;
        sheet.getRange(nextRow, 1, 1, rowValues.length).setValues([rowValues]);
      }
    };
  }

  function getAdapter() {
    return customAdapter || getRealAdapter();
  }

  /**
   * Garantiza que la hoja "config" exista y contenga el parámetro SOLO_URL (en 1 por defecto).
   * Devuelve el objeto de configuración leído en tiempo real.
   *
   * @returns {{urlOnlyMode: boolean, soloUrlValue: string, sheetName: string, initialized: boolean}}
   */
  function getAppConfig() {
    const adapter = getAdapter();

    // En entornos de prueba sin SpreadsheetApp ni mock, no bloquear pruebas unitarias de Etapa 1
    if (!adapter) {
      return {
        urlOnlyMode: false,
        soloUrlValue: '0',
        sheetName: CONFIG_SHEET_NAME,
        initialized: false
      };
    }

    let rows = adapter.getRows();
    let initialized = Boolean(adapter.wasCreated);

    // Si la hoja está vacía, crear encabezados y SOLO_URL = 1 por defecto
    if (rows.length === 0) {
      adapter.writeHeadersAndDefault();
      initialized = true;
      return {
        urlOnlyMode: String(DEFAULT_URL_ONLY_VALUE) === '1',
        soloUrlValue: String(DEFAULT_URL_ONLY_VALUE),
        sheetName: adapter.getSheetName(),
        initialized: initialized
      };
    }

    // Buscar el parámetro SOLO_URL en la columna A (a partir de la fila 2; o fila 1 si no tiene encabezados)
    for (let i = 0; i < rows.length; i++) {
      const key = String(rows[i][0] !== undefined && rows[i][0] !== null ? rows[i][0] : '')
        .trim()
        .toUpperCase();
      if (key === PARAM_URL_ONLY) {
        const rawVal = rows[i][1] !== undefined && rows[i][1] !== null ? String(rows[i][1]).trim() : '';
        return {
          urlOnlyMode: rawVal === '1',
          soloUrlValue: rawVal,
          sheetName: adapter.getSheetName(),
          initialized: initialized
        };
      }
    }

    // Si la hoja existía pero aún no tenía la fila SOLO_URL, agregarla en 1 por defecto
    adapter.appendRow([PARAM_URL_ONLY, DEFAULT_URL_ONLY_VALUE, DEFAULT_DESCRIPTION]);
    initialized = true;

    return {
      urlOnlyMode: String(DEFAULT_URL_ONLY_VALUE) === '1',
      soloUrlValue: String(DEFAULT_URL_ONLY_VALUE),
      sheetName: adapter.getSheetName(),
      initialized: initialized
    };
  }

  /**
   * Indica si la aplicación está restringida a ejecutarse exclusivamente por parámetros URL.
   * @returns {boolean}
   */
  function isUrlOnlyMode() {
    return getAppConfig().urlOnlyMode;
  }

  /**
   * Permite inyectar un adaptador en memoria durante pruebas unitarias.
   * Pasar null restaura el acceso real a Google Sheets.
   */
  function setTestAdapter(mockAdapter) {
    customAdapter = mockAdapter || null;
  }

  return Object.freeze({
    CONFIG_SHEET_NAME: CONFIG_SHEET_NAME,
    PARAM_URL_ONLY: PARAM_URL_ONLY,
    DEFAULT_URL_ONLY_VALUE: DEFAULT_URL_ONLY_VALUE,
    getAppConfig: getAppConfig,
    isUrlOnlyMode: isUrlOnlyMode,
    setTestAdapter: setTestAdapter
  });
})();
