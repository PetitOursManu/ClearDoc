import { ReactNode } from 'react';
import { CheckCircle2, Loader2 } from 'lucide-react';

export const SECTION = 'bg-card rounded-2xl shadow-sm border border-border p-5 sm:p-6';
export const NATIVE_SELECT = 'h-10 w-full rounded-xl border border-input bg-background px-3 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';

export function Section({ title, icon, help, children, aside }: {
  title: string; icon?: ReactNode; help?: ReactNode; children: ReactNode; aside?: ReactNode;
}) {
  return (
    <section className={SECTION}>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
        <h2 className="text-lg font-semibold flex items-center gap-2">{icon}{title}</h2>
        {aside}
      </div>
      {help && <div className="text-sm text-muted-foreground mb-4">{help}</div>}
      <div className={help ? '' : 'mt-4'}>{children}</div>
    </section>
  );
}

export function Saved({ show, children = 'Enregistré' }: { show: boolean; children?: ReactNode }) {
  if (!show) return null;
  return <span role="status" className="text-sm text-green-700 dark:text-green-400 flex items-center gap-1"><CheckCircle2 className="h-4 w-4" />{children}</span>;
}

export const Spinner = () => <Loader2 className="h-4 w-4 animate-spin" />;
