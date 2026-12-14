/**
 * ConfigTests.gs
 * Pruebas unitarias de ConfigStore (en memoria) y utilitario para crear/verificar
 * la hoja real "config" con el parámetro SOLO_URL = 1 en Google Sheets.
 */

function _createInMemoryConfigAdapter(initialRows) {
  const rows = Array.isArray(initialRows) ? initialRows.map(function (r) { return r.slice(); }) : [];
  return {
    wasCreated: rows.length === 0,
    _rows: rows,
    getSheetName: function () {
      return 'config';
    },
    getRows: function () {
      return rows.map(function (r) { return r.slice(); });
    },
    writeHeadersAndDefault: function () {
      rows.length = 0;
      rows.push(['Parametro', 'Valor', 'Descripcion']);
      rows.push([
        ConfigStore.PARAM_URL_ONLY,
        ConfigStore.DEFAULT_URL_ONLY_VALUE,
        '1 = Solo permite ingreso por parámetros URL; 0 = Permite ingreso manual en la interfaz'
      ]);
    },
    appendRow: function (rowValues) {
      rows.push(rowValues.slice());
    }
  };
}

/**
 * Crea (si no existe) y verifica la hoja real "config" en Google Sheets con SOLO_URL = 1 por defecto.
 * Puedes ejecutar esta función desde el editor de Apps Script para comprobar la pestaña de inmediato.
 */
function initializeRealConfigSheet() {
  ConfigStore.setTestAdapter(null);
  const cfg = ConfigStore.getAppConfig();
  const msg =
    'Hoja config verificada -> Hoja: ' +
    cfg.sheetName +
    ' | SOLO_URL = "' +
    cfg.soloUrlValue +
    '" | Modo solo URL activo: ' +
    cfg.urlOnlyMode +
    ' | Inicializada ahora: ' +
    cfg.initialized;

  if (typeof Logger !== 'undefined' && Logger.log) {
    Logger.log(msg);
  } else if (typeof console !== 'undefined' && console.log) {
    console.log(msg);
  }
  return cfg;
}

/**
 * Pruebas unitarias de ConfigStore y bloqueo backend en modo SOLO_URL = 1 (en memoria).
 */
function runConfigAndUrlModeTests() {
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
    try {
      fn();
      results.push({ name: name, passed: true });
      logMessage('[PASS] ' + name);
    } catch (err) {
      results.push({ name: name, passed: false, error: err.message });
      logMessage('[FAIL] ' + name + ' -> ' + err.message);
    } finally {
      ConfigStore.setTestAdapter(null);
    }
  }

  // 1. Hoja vacía inicializa encabezados y SOLO_URL = 1 por defecto
  runTest('1. Hoja config vacía crea encabezados y SOLO_URL = 1 por defecto', function () {
    const mock = _createInMemoryConfigAdapter([]);
    ConfigStore.setTestAdapter(mock);

    const cfg = ConfigStore.getAppConfig();
    assertEqual(cfg.urlOnlyMode, true, 'Debe activar modo solo URL por defecto');
    assertEqual(cfg.soloUrlValue, '1', 'Valor por defecto es 1');
    assertEqual(cfg.initialized, true, 'Debe indicar que inicializó la hoja');
    assertEqual(mock._rows.length, 2, 'Fila de encabezado + fila SOLO_URL');
    assertEqual(mock._rows[1][0], 'SOLO_URL', 'Nombre de parámetro SOLO_URL');
    assertEqual(mock._rows[1][1], 1, 'Valor numérico 1 escrito en B2');
  });

  // 2. SOLO_URL = 0 desactiva el modo exclusivo por URL
  runTest('2. SOLO_URL = 0 permite ingreso manual por interfaz', function () {
    const mock = _createInMemoryConfigAdapter([
      ['Parametro', 'Valor', 'Descripcion'],
      ['SOLO_URL', 0, 'Permitir interfaz']
    ]);
    ConfigStore.setTestAdapter(mock);

    const cfg = ConfigStore.getAppConfig();
    assertEqual(cfg.urlOnlyMode, false, 'Con 0 debe permitir ingreso por interfaz');
    assertEqual(cfg.soloUrlValue, '0', 'Valor leído es 0');
  });

  // 3. Cualquier valor distinto de 1 (texto vacío, "NO", 2) permite ingreso por interfaz
  runTest('3. Valores distintos de 1 (vacío, NO, 2) desactivan bloqueo solo-URL', function () {
    const nonOneValues = ['', 'NO', 2, false];
    for (let i = 0; i < nonOneValues.length; i++) {
      const mock = _createInMemoryConfigAdapter([
        ['Parametro', 'Valor', 'Descripcion'],
        ['SOLO_URL', nonOneValues[i], '']
      ]);
      ConfigStore.setTestAdapter(mock);
      assertEqual(
        ConfigStore.isUrlOnlyMode(),
        false,
        'Valor ' + JSON.stringify(nonOneValues[i]) + ' no debe activar modo solo URL'
      );
    }
  });

  // 4. Protección en backend: apiCreateGame se bloquea cuando SOLO_URL = 1 y se permite con 0
  runTest('4. apiCreateGame rechaza ingreso manual si SOLO_URL = 1 y lo permite si SOLO_URL = 0', function () {
    const mockStrict = _createInMemoryConfigAdapter([
      ['Parametro', 'Valor', 'Descripcion'],
      ['SOLO_URL', 1, 'Solo URL']
    ]);
    ConfigStore.setTestAdapter(mockStrict);

    const blocked = apiCreateGame('Ana', 'Bruno');
    assertEqual(blocked.ok, false, 'Debe rechazar apiCreateGame cuando SOLO_URL = 1');
    assertEqual(blocked.errorCode, 'URL_ONLY_MODE', 'Código URL_ONLY_MODE');

    // Cambiar parámetro a 0 -> debe permitir crear partida local normalmente
    const mockOpen = _createInMemoryConfigAdapter([
      ['Parametro', 'Valor', 'Descripcion'],
      ['SOLO_URL', 0, 'Abierto']
    ]);
    ConfigStore.setTestAdapter(mockOpen);

    const allowed = apiCreateGame('Ana', 'Bruno');
    assertEqual(allowed.ok, true, 'Debe permitir apiCreateGame cuando SOLO_URL = 0');
    StateStore.remove(allowed.state.id);
  });

  // 5. Modo vs. Máquina sigue disponible con SOLO_URL = 1 (para usuarios que ingresan por URL)
  runTest('5. apiCreateAiGame sigue disponible en modo SOLO_URL = 1', function () {
    const mockStrict = _createInMemoryConfigAdapter([
      ['Parametro', 'Valor', 'Descripcion'],
      ['SOLO_URL', 1, 'Solo URL']
    ]);
    ConfigStore.setTestAdapter(mockStrict);

    const aiGame = apiCreateAiGame('Ana', 'LEVEL_2');
    assertEqual(aiGame.ok, true, 'apiCreateAiGame permitido para usuarios autenticados vía URL');
    StateStore.remove(aiGame.state.id);
  });

  const passedCount = results.filter(function (r) { return r.passed; }).length;
  const failedCount = results.length - passedCount;
  const summary =
    'RESUMEN CONFIG TESTS: ' +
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
