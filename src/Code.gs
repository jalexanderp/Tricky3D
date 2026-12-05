/**
 * Code.gs
 * Punto de entrada de la Web App de Google Apps Script para Rubik Tic-Tac-Toe 3D (Tricky3D).
 */

/**
 * Sirve la interfaz principal de la aplicación web.
 * @returns {GoogleAppsScript.HTML.HtmlOutput}
 */
function doGet() {
  const template = HtmlService.createTemplateFromFile('Index');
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
