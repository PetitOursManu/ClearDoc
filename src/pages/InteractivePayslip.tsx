import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader2, ArrowLeft, AlertCircle, Lock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ThemeToggle } from '@/components/ThemeToggle';
import { StructurePicker, UnlockDialog } from '@/components/StructurePicker';
import { useStructure } from '@/contexts/StructureContext';
import { getPayslipModels, PayslipModel } from '@/config/apiConfig';

export function InteractivePayslip() {
  const navigate = useNavigate();
  const { selectedId, selected, accessVersion } = useStructure();
  const [models, setModels] = useState<PayslipModel[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  const [loading, setLoading] = useState(true);
  const [hoveredZoneId, setHoveredZoneId] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    getPayslipModels(selectedId)
      .then(data => {
        if (cancelled) return;
        const list = Array.isArray(data?.models) ? data.models.filter(m => m.imageUrl) : [];
        setModels(list);
        setLocked(Boolean(data?.locked));
        setActiveId(prev => (list.some(m => m.id === prev) ? prev : list[0]?.id ?? null));
      })
      .catch(() => { if (!cancelled) setModels([]); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [selectedId, accessVersion]);

  const active = models.find(m => m.id === activeId) ?? null;
  const zones = active?.zones ?? [];

  return (
    <div className="min-h-screen w-full bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950">
      <header className="bg-white/80 dark:bg-slate-900/80 backdrop-blur-sm border-b dark:border-slate-800 sticky top-0 z-10 shadow-sm">
        <div className="px-4 py-4 max-w-7xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="icon" onClick={() => navigate('/')} title="Retour">
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <button
              onClick={() => navigate('/')}
              className="flex items-center gap-2 hover:opacity-80 transition-opacity"
            >
              <div className="bg-white rounded-lg p-2 shadow-sm">
                <img
                  src="https://i.postimg.cc/YCNJPVd6/Clear-Doc.png"
                  alt="ClearDoc Logo"
                  className="h-6 w-6 object-contain"
                />
              </div>
              <span className="text-xl font-bold text-gray-900 dark:text-gray-100">ClearDoc</span>
            </button>
          </div>
          <ThemeToggle />
        </div>
      </header>

      <main className="px-4 py-8 max-w-5xl mx-auto">
        <div className="mb-6 text-center">
          <h1 className="text-3xl font-bold text-gray-900 dark:text-gray-100 mb-2">
            Fiche de paie interactive
          </h1>
          <p className="text-muted-foreground">
            Choisissez votre type de fiche, puis touchez une zone pour lire son explication
          </p>
        </div>

        <div className="mb-6 flex justify-center">
          <StructurePicker />
        </div>

        {locked && selected && (
          <div className="mb-6 flex flex-col sm:flex-row items-start sm:items-center gap-3 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 p-4 text-sm text-amber-800 dark:text-amber-300">
            <Lock className="h-5 w-5 shrink-0" />
            <p className="flex-1">
              {selected.name} a ses propres fiches de paie, réservées à ses salariés. En attendant le code, voici les fiches générales.
            </p>
            <Button variant="outline" size="sm" onClick={() => setUnlocking(selected.id)}>Entrer le code</Button>
          </div>
        )}

        {loading ? (
          <div className="flex justify-center py-16">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          </div>
        ) : models.length === 0 ? (
          <div className="text-center py-16">
            <div className="bg-white dark:bg-slate-900 rounded-lg p-8 max-w-md mx-auto shadow-sm">
              <AlertCircle className="h-12 w-12 text-muted-foreground mx-auto mb-4 opacity-50" />
              <h3 className="text-xl font-semibold mb-2 dark:text-gray-100">
                Aucune fiche configurée
              </h3>
              <p className="text-muted-foreground">
                L'administrateur n'a pas encore configuré la fiche de paie interactive.
              </p>
            </div>
          </div>
        ) : (
          <>
            {models.length > 1 && (
              <div role="tablist" aria-label="Type de fiche de paie" className="mb-6 flex flex-wrap justify-center gap-2">
                {models.map(m => (
                  <button
                    key={m.id}
                    role="tab"
                    aria-selected={m.id === activeId}
                    onClick={() => setActiveId(m.id)}
                    className={`min-h-11 px-5 py-2 rounded-full text-sm font-semibold border-2 transition-colors ${
                      m.id === activeId
                        ? 'bg-primary text-primary-foreground border-primary shadow-sm'
                        : 'bg-white dark:bg-slate-900 text-foreground border-slate-200 dark:border-slate-700 hover:border-primary/60'
                    }`}
                  >
                    {m.name}
                  </button>
                ))}
              </div>
            )}

            {active && (
              <div className="bg-white dark:bg-slate-900 rounded-xl shadow-lg overflow-hidden">
                <div className="relative" style={{ userSelect: 'none' }}>
                  <img
                    src={active.imageUrl ?? ''}
                    alt={`Fiche de paie : ${active.name}`}
                    className="w-full h-auto block"
                    draggable={false}
                  />
                  {zones.map(zone => (
                    <button
                      key={zone.id}
                      type="button"
                      aria-label={zone.document_title}
                      style={{
                        position: 'absolute',
                        left: `${zone.x}%`,
                        top: `${zone.y}%`,
                        width: `${zone.width}%`,
                        height: `${zone.height}%`,
                      }}
                      className={`cursor-pointer border-2 transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                        hoveredZoneId === zone.id
                          ? 'border-blue-500 bg-blue-400/30'
                          : 'border-blue-400/40 bg-blue-400/10'
                      }`}
                      onClick={() => navigate(`/#${zone.document_id}`)}
                      onMouseEnter={() => setHoveredZoneId(zone.id)}
                      onMouseLeave={() => setHoveredZoneId(null)}
                      onFocus={() => setHoveredZoneId(zone.id)}
                      onBlur={() => setHoveredZoneId(null)}
                    >
                      {hoveredZoneId === zone.id && (
                        <span
                          className={`absolute left-1/2 -translate-x-1/2 bg-slate-900 dark:bg-slate-700 text-white text-xs font-medium px-3 py-1.5 rounded-md whitespace-nowrap z-20 pointer-events-none shadow-lg ${
                            zone.y < 15 ? 'top-full mt-2' : 'bottom-full mb-2'
                          }`}
                        >
                          {zone.document_title}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
                {zones.length === 0 && (
                  <div className="py-8 text-center text-muted-foreground text-sm">
                    Aucune zone cliquable configurée pour le moment.
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </main>
      <UnlockDialog structureId={unlocking} onClose={() => setUnlocking(null)} />
    </div>
  );
}
