/**
 * Fichiers envoyés (data/uploads) : réception, contrôle et service.
 *
 * Le nom et le type annoncés par le navigateur ne sont jamais crus : l'extension
 * est prise dans une liste fermée, un PDF doit commencer comme un PDF, et tout
 * autre fichier présent dans le dossier est téléchargé, jamais affiché comme une page.
 */
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';

const IMAGE_FILE = /\.(jpe?g|png|gif|webp)$/i;
const IMAGE_OR_PDF = /\.(jpe?g|png|gif|webp|pdf)$/i;
const PDF_FILE = /\.pdf$/i;

/** Nom d'un fichier envoyé sur ce serveur (« /uploads/nom.ext »), ou null. */
export function uploadName(url) {
  const m = typeof url === 'string' ? /^\/uploads\/([A-Za-z0-9._-]+)$/.exec(url) : null;
  return m && m[1] !== '.' && m[1] !== '..' ? m[1] : null;
}

/** Adresse d'une image envoyée sur ce serveur (pas un PDF ni un autre fichier). */
export const isUploadedImage = (url) => Boolean(uploadName(url)) && IMAGE_FILE.test(url);

const refuse = (message) => Object.assign(new Error(message), { clientMessage: message });

/** Réception des images et des PDF (multer). */
export function createUploaders(uploadsDir) {
  const imageUpload = multer({
    storage: multer.diskStorage({
      destination: (_req, _file, cb) => cb(null, uploadsDir),
      filename: (_req, file, cb) => cb(null, `${uuidv4()}${path.extname(file.originalname).toLowerCase()}`),
    }),
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => (IMAGE_OR_PDF.test(path.extname(file.originalname))
      ? cb(null, true)
      : cb(refuse('Seuls les fichiers images et PDF sont acceptés'))),
  });
  const pdfUpload = multer({
    storage: multer.diskStorage({
      destination: (_req, _file, cb) => cb(null, uploadsDir),
      // Toujours .pdf, quel que soit le nom d'origine.
      filename: (_req, _file, cb) => cb(null, `${uuidv4()}.pdf`),
    }),
    limits: { fileSize: 20 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => (PDF_FILE.test(file.originalname)
      ? cb(null, true)
      : cb(refuse('Seuls les fichiers PDF sont acceptés'))),
  });
  return { imageUpload, pdfUpload };
}

/** Type d'une image selon ses premiers octets (jamais selon son nom). */
export function imageKind(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf[0] === 0x89 && buf.toString('latin1', 1, 4) === 'PNG') return { ext: 'png', mime: 'image/png' };
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: 'jpg', mime: 'image/jpeg' };
  if (buf.toString('latin1', 0, 4) === 'GIF8') return { ext: 'gif', mime: 'image/gif' };
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return { ext: 'webp', mime: 'image/webp' };
  return null;
}

/** Le fichier commence-t-il comme un PDF ? (« %PDF- » dans le premier kilo-octet, comme les lecteurs PDF) */
export function looksLikePdf(filePath) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const head = Buffer.alloc(1024);
    const n = fs.readSync(fd, head, 0, head.length, 0);
    return head.subarray(0, n).includes('%PDF-');
  } finally {
    fs.closeSync(fd);
  }
}

/** Options d'express.static pour /uploads : un fichier inattendu (.html, .svg…) n'est jamais affiché. */
export const uploadsStaticOptions = {
  setHeaders: (res, filePath) => {
    if (IMAGE_OR_PDF.test(filePath)) return;
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', 'attachment');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  },
};
