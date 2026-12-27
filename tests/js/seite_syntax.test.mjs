/* Ein Syntaxfehler in der Seite laesst die ganze App leer. Am 27.12. waere einer fast live gegangen:
   Ein Zeilenkommentar hatte den Rest einer Zeile verschluckt, und kein Test sah hin. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
test('alle eingebetteten Skripte der Seite sind gueltig', () => {
  const s = readFileSync(new URL('../../site/template.html', import.meta.url), 'utf8');
  const l = [...s.matchAll(/<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/g)].filter(m => !/type=["'](?!text\/javascript|module)/.test(m[1])).map(m => m[2]).filter(t => t.trim());
  assert.ok(l.length > 0 && l.some(t => t.includes('async function ladeScan')));
  for (const t of l) assert.doesNotThrow(() => new vm.Script(t.replace(/\{\{[^}]*\}\}/g, '0')), t.slice(0, 80));
});
