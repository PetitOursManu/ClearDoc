/**
 * Fichier d'une fiche de paie : une seule page HTML, sans dépendance.
 *
 * - Ouverte dans un navigateur, elle montre l'image de la fiche et ses blocs
 *   cliquables, chacun avec son lien vers l'explication sur ClearDoc.
 * - Envoyée dans Admin → Fiches de paie → « Importer une fiche », elle redonne la
 *   même fiche : l'image est dans la page (data:), les blocs dans un bloc JSON.
 *
 * Rien n'y est exécuté : pas de script, et une politique de sécurité qui n'autorise
 * que l'image de la page et ses styles.
 */
import { AdminActionError } from './adminActions.js';
import { imageKind } from './uploads.js';

export const FILE_FORMAT = 'cleardoc-fiche';
export const FILE_VERSION = 1;
export const MAX_BLOCKS = 500;
const DATA_ID = 'cleardoc-fiche';
const IMAGE_ID = 'cleardoc-image';

const refuse = (message) => new AdminActionError(400, 'payslip_file_invalid', message);

const escapeHtml = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (v) => Math.round(Number(v) * 1000) / 1000;
const clamp = (v, min, max) => Math.min(Math.max(v, min), max);

/** Adresse de l'explication sur ClearDoc. */
export const explanationUrl = (site, documentId) => `${site}/explications#${encodeURIComponent(documentId)}`;

/**
 * La page HTML d'une fiche.
 * @param {object} o
 * @param {string} o.name
 * @param {{ buffer: Buffer, mime: string }} o.image
 * @param {{ title: string, documentId: string | null, x: number, y: number, width: number, height: number, open?: boolean }[]} o.blocks
 *   `open: false` : bloc gardé, sans lien (explication supprimée ou réservée à une autre structure)
 * @param {string} o.site  adresse de ClearDoc, sans « / » final
 * @param {Date} [o.now]
 */
export function buildPayslipFile({ name, image, blocks, site, now = new Date() }) {
  const data = {
    format: FILE_FORMAT,
    version: FILE_VERSION,
    name,
    site,
    exportedAt: now.toISOString(),
    blocks: blocks.map((b) => ({ title: b.title, documentId: b.documentId || null, x: num(b.x), y: num(b.y), width: num(b.width), height: num(b.height) })),
  };
  const linkOf = (b) => (b.documentId && b.open !== false ? explanationUrl(site, b.documentId) : null);
  const zones = blocks.map((b) => {
    const style = `left:${num(b.x)}%;top:${num(b.y)}%;width:${num(b.width)}%;height:${num(b.height)}%`;
    const href = linkOf(b);
    return href
      ? `<a class="bloc" href="${escapeHtml(href)}" target="_blank" rel="noopener" style="${style}" title="${escapeHtml(b.title)}"><span>${escapeHtml(b.title)}</span></a>`
      : `<span class="bloc ferme" style="${style}" title="${escapeHtml(b.title)}"><span>${escapeHtml(b.title)}</span></span>`;
  }).join('\n');
  const list = blocks.map((b) => {
    const href = linkOf(b);
    return `<li>${href ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener">${escapeHtml(b.title)}</a>` : `${escapeHtml(b.title)} <em>(sans lien)</em>`}</li>`;
  }).join('\n');
  const date = now.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
  // Dans un bloc <script>, « < » s'écrit \u003c : le JSON ne peut jamais fermer la balise.
  const json = JSON.stringify(data).replace(/</g, '\\u003c');
  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<meta name="generator" content="ClearDoc">
<title>Fiche de paie – ${escapeHtml(name)}</title>
<style>
  body { margin: 0; background: #fdf8f1; color: #2b2622; font: 16px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; }
  main { max-width: 1000px; margin: 0 auto; padding: 24px 16px 48px; }
  h1 { font-size: 1.8rem; margin: 0 0 4px; }
  .aide { margin: 0 0 16px; color: #6b6158; }
  .fiche { position: relative; background: #fff; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 18px rgba(0,0,0,.08); }
  .fiche img { display: block; width: 100%; height: auto; }
  .bloc { position: absolute; box-sizing: border-box; border: 2px solid rgba(59,130,246,.45); background: rgba(96,165,250,.12); border-radius: 4px; }
  .bloc span { display: none; position: absolute; left: 0; bottom: 100%; margin-bottom: 4px; background: #1e293b; color: #fff; font-size: 12px; padding: 4px 8px; border-radius: 6px; white-space: nowrap; z-index: 2; }
  a.bloc:hover, a.bloc:focus { border-color: #2563eb; background: rgba(96,165,250,.3); outline: none; }
  .bloc:hover span, .bloc:focus span { display: block; }
  .ferme { border-style: dashed; border-color: rgba(217,119,6,.6); background: rgba(245,158,11,.12); }
  h2 { font-size: 1.2rem; margin: 28px 0 8px; }
  ol { padding-left: 1.4em; } li { margin: 2px 0; }
  a { color: #1d4ed8; }
  .pied { margin-top: 28px; font-size: 14px; color: #6b6158; }
  @media (prefers-color-scheme: dark) {
    body { background: #1c1917; color: #f5f0ea; } .aide, .pied { color: #b8aea4; } a { color: #93c5fd; }
  }
</style>
</head>
<body>
<main>
<h1>${escapeHtml(name)}</h1>
<p class="aide">Touchez un bloc pour lire son explication sur ClearDoc.</p>
<div class="fiche">
<img id="${IMAGE_ID}" src="data:${image.mime};base64,${image.buffer.toString('base64')}" alt="Fiche de paie : ${escapeHtml(name)}">
${zones}
</div>
<h2>Blocs cliquables (${blocks.length})</h2>
${blocks.length ? `<ol>\n${list}\n</ol>` : '<p>Aucun bloc.</p>'}
<p class="pied">Fiche exportée de ClearDoc (${escapeHtml(site)}) le ${escapeHtml(date)}. Pour la remettre dans ClearDoc : Administration → Fiches de paie → Importer une fiche.</p>
</main>
<script type="application/json" id="${DATA_ID}">${json}</script>
</body>
</html>
`;
}

/** Les blocs du fichier, revérifiés : un fichier modifié à la main ne passe pas n'importe quoi. */
function cleanBlocks(list) {
  if (!Array.isArray(list)) throw refuse('Fichier abîmé : la liste des blocs est illisible');
  if (list.length > MAX_BLOCKS) throw refuse(`Trop de blocs (${MAX_BLOCKS} au plus)`);
  const out = [];
  for (const b of list) {
    if (!b || typeof b !== 'object') continue;
    const [x, y, w, h] = [b.x, b.y, b.width, b.height].map(Number);
    if (![x, y, w, h].every(Number.isFinite)) continue;
    const left = clamp(x, 0, 100);
    const top = clamp(y, 0, 100);
    const width = clamp(w, 0, 100 - left);
    const height = clamp(h, 0, 100 - top);
    if (width <= 0 || height <= 0) continue;
    out.push({
      title: String(b.title ?? '').replace(/\s+/g, ' ').trim().slice(0, 200) || 'Bloc sans titre',
      documentId: typeof b.documentId === 'string' && b.documentId.trim() ? b.documentId.trim().slice(0, 100) : null,
      x: num(left), y: num(top), width: num(width), height: num(height),
    });
  }
  return out;
}

/**
 * Lit un fichier envoyé : une fiche exportée de ClearDoc, ou une image seule (sans bloc).
 * @returns {{ name: string, image: { buffer: Buffer, ext: string, mime: string }, blocks: object[] }}
 */
export function readPayslipFile(buffer, filename = '') {
  const baseName = String(filename).replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, '').replace(/[_]+/g, ' ').trim().slice(0, 80);
  const kind = imageKind(buffer);
  if (kind) return { name: baseName || 'Fiche de paie', image: { buffer, ...kind }, blocks: [] };

  const text = Buffer.isBuffer(buffer) ? buffer.toString('utf8') : '';
  const dataAt = text.indexOf(`id="${DATA_ID}"`);
  if (dataAt < 0) throw refuse('Fichier non reconnu : choisissez une fiche téléchargée depuis ClearDoc (.html) ou une image (PNG, JPEG, GIF, WebP)');
  const start = text.indexOf('>', dataAt);
  const end = text.indexOf('</script>', start);
  let data;
  try { data = JSON.parse(text.slice(start + 1, end)); } catch { data = null; }
  if (start < 0 || end < 0 || !data || data.format !== FILE_FORMAT) throw refuse('Fichier abîmé : ses blocs sont illisibles');
  if (Number(data.version) > FILE_VERSION) throw refuse('Cette fiche vient d’une version plus récente de ClearDoc : mettez ClearDoc à jour');

  const imgAt = text.indexOf(`id="${IMAGE_ID}"`);
  const tagStart = imgAt < 0 ? -1 : text.lastIndexOf('<img', imgAt);
  const tagEnd = imgAt < 0 ? -1 : text.indexOf('>', imgAt);
  const tag = tagStart < 0 || tagEnd < 0 ? '' : text.slice(tagStart, tagEnd);
  const m = /\ssrc="data:image\/(?:png|jpeg|gif|webp);base64,([A-Za-z0-9+/=\s]+)"/.exec(tag);
  const image = m ? Buffer.from(m[1].replace(/\s+/g, ''), 'base64') : null;
  const imageType = image && imageKind(image);
  if (!imageType) throw refuse('Fichier abîmé : l’image de la fiche est illisible');

  const name = String(data.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 80) || baseName || 'Fiche de paie';
  return { name, image: { buffer: image, ...imageType }, blocks: cleanBlocks(data.blocks) };
}

/** Nom de fichier : « fiche-de-paie-cadre » (« fiche-apprenti » reste tel quel). */
export function fileSlug(name) {
  const s = String(name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  if (!s) return 'fiche-de-paie';
  return s.startsWith('fiche') ? s : `fiche-de-paie-${s}`;
}
