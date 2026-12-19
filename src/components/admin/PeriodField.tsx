import { CalendarClock } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { describePeriod, fromLocalParts, periodState, toLocalParts, Period } from '@/lib/schedule';

const STATES = {
  always: 'Toujours affiché.',
  upcoming: 'Pas encore affiché :',
  shown: 'Affiché en ce moment :',
  ended: 'Période terminée, plus affiché :',
};

/** Choix d'une période d'affichage avec le calendrier et l'heure de l'appareil. */
export function PeriodField({ id, label, value, onChange }: {
  id: string; label: string; value: Period; onChange: (p: Period) => void;
}) {
  const on = Boolean(value.from || value.until);
  const rows = [
    { key: 'from' as const, text: 'Apparaît le', defaultTime: '00:00' },
    { key: 'until' as const, text: 'Disparaît le', defaultTime: '23:59' },
  ];
  const wrong = Boolean(value.from && value.until && value.until <= value.from);
  const state = periodState(value);

  const toggle = (checked: boolean) => {
    if (!checked) return onChange({ from: null, until: null });
    const start = new Date();
    start.setMinutes(0, 0, 0);
    start.setHours(start.getHours() + 1);
    onChange({ from: start.toISOString(), until: null });
  };

  return (
    <div className="rounded-2xl border p-3 space-y-3">
      <div className="flex items-center justify-between gap-4">
        <Label htmlFor={`${id}-on`} className="flex items-center gap-2"><CalendarClock className="h-4 w-4" />{label}</Label>
        <Switch id={`${id}-on`} checked={on} onCheckedChange={toggle} />
      </div>
      {on && (
        <>
          {rows.map(({ key, text, defaultTime }) => {
            const parts = toLocalParts(value[key]);
            const set = (date: string, time: string) => onChange({ ...value, [key]: fromLocalParts(date, time, defaultTime) });
            return (
              <div key={key} className="grid grid-cols-[1fr_auto] xs:grid-cols-[6.5rem_1fr_auto] items-center gap-2">
                <Label htmlFor={`${id}-${key}`} className="col-span-2 xs:col-span-1 text-sm">{text}</Label>
                <Input id={`${id}-${key}`} type="date" value={parts.date} onChange={e => set(e.target.value, parts.time)} />
                <Input type="time" value={parts.time} disabled={!parts.date} onChange={e => set(parts.date, e.target.value)} aria-label={`${text} : heure`} className="w-28" />
              </div>
            );
          })}
          <p className={`text-xs ${wrong ? 'text-red-600 dark:text-red-400' : 'text-muted-foreground'}`} role={wrong ? 'alert' : undefined}>
            {wrong ? 'La date de fin doit être après la date de début.' : `${STATES[state]}${state === 'always' ? '' : ` ${describePeriod(value)}`}. Une date vide : pas de limite. Heure de votre appareil.`}
          </p>
        </>
      )}
    </div>
  );
}
