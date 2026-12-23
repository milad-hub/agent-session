const fs = require('fs');
const path = require('path');
const { createInstrumenter } = require('istanbul-lib-instrument');

const file = path.join(__dirname, '..', '..', 'src', 'webview', 'assets', 'main.js');
const source = fs.readFileSync(file, 'utf8');
const instrumented = createInstrumenter({ esModules: false }).instrumentSync(source, file);

module.exports = function coveredPanel(html, coverage) {
  if (!coverage || !html.includes(source)) return html;
  return html.replace(source, () => instrumented);
};
