import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader2, Lock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { UnlockDialog } from '@/components/StructurePicker';
import { SiteLayout } from '@/components/site/SiteLayout';
import { Cleary } from '@/components/Cleary';
import { StructureBanner } from '@/components/site/StructureImage';
import { useStructure } from '@/contexts/StructureContext';
import { useDeclarePage } from '@/lib/openPage';
import { getPayslipModels, PayslipModel } from '@/config/apiConfig';

export function InteractivePayslip() {
  const navigate = useNavigate();
  const { selectedId, selected, structures, accessVersion } = useStructure();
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
  useDeclarePage('fiche', !active ? 'Fiche de paie interactive' : /fiche/i.test(active.name) ? active.name : `Fiche de paie « ${active.name} »`, active?.id);

  return (
    <SiteLayout>
      <div className="px-4 sm:px-6 py-8 max-w-5xl mx-auto">
        <StructureBanner className="mb-8" />
        <div className="mb-6 text-center">
          <h1 className="font-display text-3xl xs:text-4xl sm:text-5xl font-semibold mb-3">
            Fiche de paie interactive
          </h1>
          <p className="text-muted-foreground">
            Choisissez votre type de fiche, puis touchez une zone pour lire son explication
          </p>
        </div>

        {!selected && structures.length > 0 && (
          <p className="mb-6 text-center text-muted-foreground">
            Astuce : choisissez votre structure en haut de la page pour voir ses propres fiches.
          </p>
        )}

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
            <div className="bg-card rounded-lg p-8 max-w-md mx-auto shadow-sm">
              <Cleary className="h-20 w-16 mx-auto mb-4" mood="confused" />
              <h3 className="text-xl font-semibold mb-2 ">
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
                    className={`min-h-12 px-6 py-2 rounded-2xl text-base font-bold border-2 transition-colors ${
                      m.id === activeId
                        ? 'bg-ink text-cream border-ink dark:bg-cream dark:text-ink dark:border-cream'
                        : 'bg-card text-foreground border-sand hover:border-coral'
                    }`}
                  >
                    {m.name}
                  </button>
                ))}
              </div>
            )}

            {active && (
              <div className="bg-card rounded-xl shadow-lg overflow-hidden">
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
                      onClick={() => navigate(`/explications#${zone.document_id}`)}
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
      </div>
      <UnlockDialog structureId={unlocking} onClose={() => setUnlocking(null)} />
    </SiteLayout>
  );
}
