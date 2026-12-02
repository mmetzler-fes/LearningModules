import { readFileSync } from 'fs';
import { join } from 'path';

/** Der lm-editor holt dieselbe Pyodide-Version wie der Server (lm-editor/tools/fetch-pyodide.mjs, sw.js). */
describe('Pyodide-Version im lm-editor', () => {
  const version = JSON.parse(readFileSync(require.resolve('pyodide/package.json'), 'utf8')).version;
  const editor = join(__dirname, 'renderer', 'lm-editor');

  it('fetch-pyodide.mjs und sw.js nennen die Version des Servers', () => {
    expect(readFileSync(join(editor, 'tools', 'fetch-pyodide.mjs'), 'utf8')).toContain(`PYODIDE_VERSION = '${version}'`);
    expect(readFileSync(join(editor, 'sw.js'), 'utf8')).toContain(`'lm-editor-pyodide-${version}'`);
  });
});
