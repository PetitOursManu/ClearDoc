import { useCallback, useEffect, useRef, useState } from 'react';
import { Building2, ExternalLink, FileText, Loader2, Lock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SiteLayout, StructureCards, structureTint } from '@/components/site/SiteLayout';
import { UnlockDialog } from '@/components/StructurePicker';
import { InfoBlockView, blockSpan } from '@/components/InfoBlockView';
import { Cleary } from '@/components/Cleary';
import { ClearDocLogo } from '@/components/ClearDocLogo';
import { useStructure } from '@/contexts/StructureContext';
import { useRefreshAt } from '@/hooks/useRefreshAt';
import { useDeclarePage } from '@/lib/openPage';
import { getInfoBlocks, getPdfFiles, InfoBlock } from '@/config/apiConfig';

interface PdfFile { id: string; name: string; filename: string; }

function BlockGrid({ blocks }: { blocks: InfoBlock[] }) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-6 gap-4 sm:gap-5">
      {blocks.map(b => (
        <div key={b.id} className={blockSpan(b.style.width)}>
          <InfoBlockView block={b} />
        </div>
      ))}
    </div>
  );
}

/** « Informations et documents » : les informations et les PDF de la structure choisie. */
export function InfoPage() {
  const { structures, selected, selectedId, accessVersion, loading: structuresLoading } = useStructure();
  const [own, setOwn] = useState<InfoBlock[]>([]);
  const [common, setCommon] = useState<InfoBlock[]>([]);
  const [pdfs, setPdfs] = useState<PdfFile[]>([]);
  const [locked, setLocked] = useState(false);
  const [loading, setLoading] = useState(true);
  const [unlocking, setUnlocking] = useState<string | null>(null);
  const [nextChange, setNextChange] = useState<string | null>(null);
  useDeclarePage('informations', 'Informations et documents');

  const showBlocks = useCallback((b: Awaited<ReturnType<typeof getInfoBlocks>>) => {
    setOwn(b.own);
    setCommon(b.common);
    setLocked(Boolean(b.locked));
    setNextChange(b.nextChange ?? null);
  }, []);

  // Bloc programmé : la page ouverte se met à jour à l'heure prévue, sans se recharger.
  const current = useRef(selectedId);
  current.current = selectedId;
  useRefreshAt(nextChange, () => {
    getInfoBlocks(selectedId).then(b => { if (current.current === selectedId) showBlocks(b); }).catch(() => {});
  });

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    Promise.all([
      getInfoBlocks(selectedId).catch(() => ({ common: [], own: [], locked: false, nextChange: null })),
      selectedId ? getPdfFiles(selectedId).then(d => d?.pdfs ?? []).catch(() => []) : Promise.resolve([]),
    ]).then(([b, p]) => {
      if (cancelled) return;
      showBlocks(b);
      setPdfs(p);
    }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [selectedId, accessVersion, showBlocks]);

  const tint = selected ? structureTint(selected, structures.findIndex(s => s.id === selected.id)) : '#FFD9BF';

  return (
    <SiteLayout>
      <div className="px-4 sm:px-6 py-8 sm:py-12 space-y-10">
        <header className="rounded-3xl p-6 sm:p-10 text-ink flex flex-col sm:flex-row sm:items-center gap-5" style={{ backgroundColor: tint }}>
          {selected?.logoUrl
            ? <img src={selected.logoUrl} alt="" className="h-20 w-20 rounded-3xl bg-white object-contain p-2 shrink-0" />
            : !selected
              ? <ClearDocLogo className="h-20 w-20 rounded-3xl" />
              : !selected.imageUrl && <span className="h-20 w-20 rounded-3xl bg-white grid place-items-center shrink-0"><Building2 className="h-10 w-10" aria-hidden="true" /></span>}
          <div className="min-w-0">
            <p className="text-sm font-semibold uppercase tracking-wide opacity-80">Informations et documents</p>
            <h1 className="font-display text-3xl xs:text-4xl sm:text-5xl font-semibold leading-tight">{selected?.name ?? 'Pour tout le groupe'}</h1>
            {selected?.description && <p className="mt-2 text-lg max-w-2xl">{selected.description}</p>}
          </div>
          {selected?.imageUrl && (
            <img src={selected.imageUrl} alt="" className="order-first sm:order-none sm:ml-auto w-full sm:w-64 lg:w-80 h-44 sm:h-48 shrink-0 rounded-3xl object-cover" />
          )}
        </header>

        {!selected && !structuresLoading && structures.length > 0 && (
          <section aria-labelledby="choisir">
            <h2 id="choisir" className="font-display text-2xl sm:text-3xl font-semibold mb-4">Choisissez votre structure</h2>
            <StructureCards />
          </section>
        )}

        {locked && selected && (
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 rounded-3xl border-2 border-sand bg-card p-5 sm:p-6">
            <Lock className="h-8 w-8 shrink-0" aria-hidden="true" />
            <p className="flex-1 text-lg">Les informations et documents de {selected.name} sont réservés à ses salariés.</p>
            <Button className="min-h-12 rounded-2xl text-base" onClick={() => setUnlocking(selected.id)}>Entrer le code d'accès</Button>
          </div>
        )}

        {loading ? (
          <div className="flex justify-center py-16"><Loader2 className="h-8 w-8 animate-spin text-muted-foreground" /></div>
        ) : (
          <>
            {own.length > 0 && <section aria-label={`Informations de ${selected?.name ?? 'la structure'}`}><BlockGrid blocks={own} /></section>}

            {selected && !locked && (
              <section aria-labelledby="documents">
                <h2 id="documents" className="font-display text-2xl sm:text-3xl font-semibold mb-4">Documents</h2>
                {pdfs.length === 0 ? (
                  <p className="text-muted-foreground">Aucun document pour le moment.</p>
                ) : (
                  <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {pdfs.map(pdf => (
                      <li key={pdf.id}>
                        <a
                          href={pdf.filename}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="group h-full bg-card rounded-3xl p-5 border-2 border-border hover:border-coral transition flex items-start gap-4 min-h-[88px] focus:outline-none focus-visible:ring-4 focus-visible:ring-coral/40"
                        >
                          <span className="bg-sky rounded-2xl p-3 shrink-0 text-ink"><FileText className="h-6 w-6" aria-hidden="true" /></span>
                          <span className="min-w-0">
                            <span className="block font-semibold group-hover:underline underline-offset-4 break-words">{pdf.name}</span>
                            <span className="mt-1 text-sm text-muted-foreground inline-flex items-center gap-1"><ExternalLink className="h-3.5 w-3.5" />Ouvrir le PDF</span>
                          </span>
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}

            {common.length > 0 && (
              <section aria-labelledby="groupe">
                <h2 id="groupe" className="font-display text-2xl sm:text-3xl font-semibold mb-4">{selected ? 'Pour tout le groupe' : 'Informations'}</h2>
                <BlockGrid blocks={common} />
              </section>
            )}

            {!own.length && !common.length && (!selected || (!pdfs.length && !locked)) && (
              <div className="text-center py-10">
                <Cleary className="h-24 w-20 mx-auto mb-3" mood="think" />
                <p className="text-muted-foreground">Aucune information publiée pour le moment.</p>
              </div>
            )}
          </>
        )}
      </div>
      <UnlockDialog structureId={unlocking} onClose={() => setUnlocking(null)} />
    </SiteLayout>
  );
}
