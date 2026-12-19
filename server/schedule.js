/**
 * Période d'affichage d'un contenu : « apparaît le », « disparaît le », chacun facultatif.
 * Les instants sont gardés en UTC (ISO 8601) : l'admin choisit l'heure de son appareil,
 * le serveur compare avec la sienne sans dépendre de son fuseau horaire.
 */
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

export class ScheduleError extends Error {
  constructor(message) {
    super(message);
    this.status = 400;
  }
}

function cleanInstant(v) {
  if (v === null || v === undefined || v === '') return null;
  const t = typeof v === 'string' && INSTANT.test(v) ? Date.parse(v) : NaN;
  if (!Number.isFinite(t)) throw new ScheduleError('Date ou heure invalide');
  return new Date(t).toISOString();
}

/** Période vérifiée : la fin doit venir après le début. */
export function cleanPeriod(from, until) {
  const period = { from: cleanInstant(from), until: cleanInstant(until) };
  if (period.from && period.until && period.until <= period.from) {
    throw new ScheduleError('La date de fin doit être après la date de début');
  }
  return period;
}

/** Le contenu est-il affiché à cet instant ? */
export const isShown = (from, until, now = Date.now()) =>
  (!from || Date.parse(from) <= now) && (!until || Date.parse(until) > now);

/** Prochain instant où l'affichage change, pour qu'une page ouverte se mette à jour ; sinon null. */
export function nextChange(periods, now = Date.now()) {
  const times = periods.flatMap((p) => [p.from, p.until]).filter(Boolean).map(Date.parse).filter((t) => t > now);
  return times.length ? new Date(Math.min(...times)).toISOString() : null;
}
