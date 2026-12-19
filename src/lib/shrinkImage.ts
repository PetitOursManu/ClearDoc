/** Plus grand côté d'une image affichée sur le site. */
const MAX_SIDE = 1600;
/** En dessous, une image déjà à la bonne taille est envoyée telle quelle. */
const SMALL_FILE = 400 * 1024;

/** Dimensions réduites pour tenir dans `max`, sans jamais agrandir. */
export function fitInside(width: number, height: number, max = MAX_SIDE) {
  const ratio = Math.min(1, max / Math.max(width, height, 1));
  return { width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)) };
}

/**
 * Réduit une photo dans le navigateur avant l'envoi : une photo de téléphone pèse
 * plusieurs Mo et serait chargée par chaque visiteur. Retire aussi le lieu de prise
 * de vue gardé dans le fichier. Les GIF (animés) et les images illisibles ne changent pas.
 */
export async function shrinkImage(file: File): Promise<File> {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type) || typeof createImageBitmap !== 'function') return file;
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const { width, height } = fitInside(bitmap.width, bitmap.height);
    if (width === bitmap.width && file.size <= SMALL_FILE) return file;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return file;
    context.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    const encode = (type: string) => new Promise<Blob | null>(resolve => canvas.toBlob(resolve, type, 0.85));
    let blob = await encode('image/webp');
    // Navigateur sans écriture WebP : il rend un PNG, trop lourd pour une photo.
    if (blob?.type !== 'image/webp' && file.type === 'image/jpeg') blob = await encode('image/jpeg');
    if (!blob || blob.size >= file.size) return file;
    const extension = blob.type.replace('image/', '').replace('jpeg', 'jpg');
    return new File([blob], `${file.name.replace(/\.[^.]*$/, '') || 'image'}.${extension}`, { type: blob.type });
  } catch {
    return file;
  }
}
