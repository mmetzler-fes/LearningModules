// Python im Dokument – liegt im lm-editor (src/python/), damit dieselben Darstellungen auch dort laufen,
// auch offline in einer .zlm. Hier nur, woher LearningModules Pyodide holt (pyodide-static.ts) und
// welcher Service Worker input() beantwortet (py-sw.js).
import { configurePython } from '../../lm-editor/src/python/python-run.js';

configurePython({ base: '/vendor/pyodide/', sw: new URL('py-sw.js', document.baseURI).href });

export * from '../../lm-editor/src/python/python-run.js';
