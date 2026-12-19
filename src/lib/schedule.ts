/** Période d'affichage d'un contenu : instants ISO (UTC), chacun facultatif. */
export interface Period { from: string | null; until: string | null }
export type PeriodState = 'always' | 'upcoming' | 'shown' | 'ended';

const pad = (n: number) => String(n).padStart(2, '0');

/** Date et heure locales pour les champs du formulaire. */
export function toLocalParts(iso: string | null): { date: string; time: string } {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return { date: '', time: '' };
  return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}` };
}

/** Instant choisi dans le formulaire, à l'heure de l'appareil ; null sans date. */
export function fromLocalParts(date: string, time: string, defaultTime: string): string | null {
  if (!date) return null;
  const d = new Date(`${date}T${time || defaultTime}`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function periodState({ from, until }: Period, now = Date.now()): PeriodState {
  if (!from && !until) return 'always';
  if (until && Date.parse(until) <= now) return 'ended';
  if (from && Date.parse(from) > now) return 'upcoming';
  return 'shown';
}

const format = (iso: string) => new Date(iso).toLocaleString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** « à partir du… », « jusqu'au… », « du… au… ». */
export function describePeriod({ from, until }: Period): string {
  if (from && until) return `du ${format(from)} au ${format(until)}`;
  if (from) return `à partir du ${format(from)}`;
  if (until) return `jusqu’au ${format(until)}`;
  return 'toujours';
}
