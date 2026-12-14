/**
 * Code.gs
 * Punto de entrada de la Web App de Google Apps Script para Rubik Tic-Tac-Toe 3D (Tricky3D).
 *
 * - Lee el parámetro SOLO_URL desde la hoja "config" de Google Sheets (ConfigStore).
 * - Lee parámetros de URL para modo Multiplayer / Vs. Máquina:
 *     ?email=ana@gmail.com&alias=Ana
 *     ?email=ana@gmail.com&alias=Ana&gameId=2026120601
 */

/**
 * Sirve la interfaz principal inyectando los parámetros URL y la configuración de la hoja "config".
 * @param {GoogleAppsScript.Events.DoGet} e
 * @returns {GoogleAppsScript.HTML.HtmlOutput}
 */
function doGet(e) {
  const params = e && e.parameter ? e.parameter : {};
  const initialParams = {
    email: String(params.email || params.correo || '').trim(),
    alias: String(params.alias || params.nombre || params.name || params.player || '').trim(),
    gameId: String(params.gameId || params.idJuego || params.id || '').trim()
  };

  let appConfig = { urlOnlyMode: false };
  try {
    const cfg = ConfigStore.getAppConfig();
    appConfig = {
      urlOnlyMode: Boolean(cfg.urlOnlyMode)
    };
  } catch (err) {
    appConfig = {
      urlOnlyMode: false,
      configWarning: err && err.message ? err.message : 'No se pudo leer la hoja config.'
    };
  }

  const template = HtmlService.createTemplateFromFile('Index');
  // Escapar '<' para prevenir inyección dentro de etiqueta <script>
  template.initialParamsJson = JSON.stringify(initialParams).replace(/</g, '\\u003c');
  template.appConfigJson = JSON.stringify(appConfig).replace(/</g, '\\u003c');

  return template
    .evaluate()
    .setTitle('Rubik Tic-Tac-Toe 3D — Tricky3D')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

/**
 * Incluye el contenido de un archivo HTML parcial (estilos o scripts) dentro de Index.html.
 * @param {string} filename - Nombre del archivo HTML en Apps Script (sin extensión .html).
 * @returns {string}
 */
function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}
