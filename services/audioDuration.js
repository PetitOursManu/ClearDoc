// services/audioDuration.js
// Durée réelle d'un fichier audio (MP3 ou WAV), lue dans ses en-têtes. Chaque service de
// voix a son propre débit : l'estimer d'après la taille du fichier couperait la voix.

const BITRATES = {
  1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], // MPEG 1, couche III
  2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],     // MPEG 2 et 2.5, couche III
};
const RATES = { 1: [44100, 48000, 32000], 2: [22050, 24000, 16000], 2.5: [11025, 12000, 8000] };

function mp3Seconds(buf) {
  let i = 0;
  // Étiquette ID3v2 au début : taille sur 4 octets de 7 bits.
  if (buf.length > 10 && buf.toString('latin1', 0, 3) === 'ID3') {
    i = 10 + ((buf[6] & 0x7f) << 21 | (buf[7] & 0x7f) << 14 | (buf[8] & 0x7f) << 7 | (buf[9] & 0x7f));
  }
  let seconds = 0;
  while (i + 4 <= buf.length) {
    const version = { 3: 1, 2: 2, 0: 2.5 }[(buf[i + 1] >> 3) & 3];
    const layer3 = ((buf[i + 1] >> 1) & 3) === 1;
    const bitrate = version && BITRATES[version === 1 ? 1 : 2][buf[i + 2] >> 4];
    const rate = version && RATES[version][(buf[i + 2] >> 2) & 3];
    if (buf[i] !== 0xff || (buf[i + 1] & 0xe0) !== 0xe0 || !layer3 || !bitrate || !rate) { i += 1; continue; }
    const samples = version === 1 ? 1152 : 576;
    seconds += samples / rate;
    i += Math.floor((samples / 8) * bitrate * 1000 / rate) + ((buf[i + 2] >> 1) & 1);
  }
  return seconds;
}

function wavSeconds(buf) {
  let byteRate = 0;
  for (let i = 12; i + 8 <= buf.length;) {
    const id = buf.toString('latin1', i, i + 4);
    const size = buf.readUInt32LE(i + 4);
    if (id === 'fmt ') byteRate = buf.readUInt32LE(i + 16);
    // Taille inconnue (flux) : tout ce qui reste.
    if (id === 'data') return byteRate ? Math.min(size, buf.length - i - 8) / byteRate : 0;
    i += 8 + size + (size % 2);
  }
  return 0;
}

export const isWav = (buf) => buf.length > 44 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WAVE';

/** Extension du fichier selon son contenu réel. */
export const audioExtension = (audio) => (isWav(audio) ? 'wav' : 'mp3');

/** Durée en secondes, ou 0 si le fichier n'est pas lisible. */
export const audioSeconds = (buf) => (isWav(buf) ? wavSeconds(buf) : mp3Seconds(buf));
