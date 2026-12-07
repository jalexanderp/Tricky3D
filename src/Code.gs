/**
 * Code.gs
 * Punto de entrada de la Web App de Google Apps Script para Rubik Tic-Tac-Toe 3D (Tricky3D).
 *
 * Soporta parámetros por URL para modo Multiplayer idempotente:
 *   ?email=ana@gmail.com&alias=Ana
 *   ?email=ana@gmail.com&alias=Ana&gameId=2026120601
 * También acepta alias comunes: correo, nombre, name, player, idJuego, id.
 */

/**
 * Sirve la interfaz principal de la aplicación web inyectando los parámetros de URL.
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

  const template = HtmlService.createTemplateFromFile('Index');
  // Escapar '<' para prevenir inyección dentro de etiqueta <script>
  template.initialParamsJson = JSON.stringify(initialParams).replace(/</g, '\\u003c');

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
