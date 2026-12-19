/**
 * Charge sanitize-html sur toutes les versions de Node prises en charge.
 *
 * sanitize-html est en CommonJS et appelle require('htmlparser2'), qui n'existe
 * plus qu'en module ES. Avant Node 22.12, require() refuse un module ES et le
 * serveur s'arrête au démarrage (ERR_REQUIRE_ESM) : c'est le cas avec le Node
 * 22.11 que fournit Nixpacks sur Coolify.
 *
 * On charge donc htmlparser2 avec import(), autorisé partout, puis on le place
 * dans le cache de require() : sanitize-html le trouve déjà prêt.
 * Ne pas revenir à un sanitize-html plus ancien pour éviter ce détour : les
 * versions sans htmlparser2 12 ont des failles XSS connues.
 */
import Module, { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);

// Le htmlparser2 que sanitize-html utilisera, même si npm en installe plusieurs.
const parserFile = createRequire(require.resolve('sanitize-html')).resolve('htmlparser2');

if (!require.cache[parserFile]) {
  const parser = new Module(parserFile);
  parser.filename = parserFile;
  parser.exports = await import(pathToFileURL(parserFile).href);
  parser.loaded = true;
  require.cache[parserFile] = parser;
}

export default require('sanitize-html');
