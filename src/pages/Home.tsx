import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, BookOpen, Eye, Search, ShieldCheck } from 'lucide-react';
import { SiteLayout, StructureCards } from '@/components/site/SiteLayout';
import { Cleary } from '@/components/Cleary';
import { useStructure } from '@/contexts/StructureContext';
import { useSiteSettings } from '@/contexts/SiteSettingsContext';
import { useInView } from '@/hooks/useInView';
import { openCleary, useAgentEnabled } from '@/components/AgentWidget';
import { useDeclarePage } from '@/lib/openPage';

/** Bloc qui apparaît en douceur en arrivant à l'écran (rien si l'animation est réduite). */
function Reveal({ children, delay = 0, className = '' }: { children: React.ReactNode; delay?: number; className?: string }) {
  const { ref, inView } = useInView<HTMLDivElement>();
  return (
    <div ref={ref} className={`cd-anim cd-fade-up ${inView ? 'cd-in' : ''} ${className}`} style={{ animationDelay: `${delay}ms` }}>
      {children}
    </div>
  );
}

const EXAMPLE_LINES: [string, string, string][] = [
  ['Salaire de base', '1 980,00 €', '#BFD8EC'],
  ['Prime de crèche', '60,00 €', '#B9CDB4'],
  ['Cotisations salariales', '− 452,18 €', '#FFD9BF'],
  ['Net à payer', '1 587,82 €', '#EADBC6'],
];

/** À droite du titre : l'image choisie dans l'admin, sinon un exemple de bulletin de salaire. */
function HomePicture() {
  const { settings, loaded } = useSiteSettings();
  const [broken, setBroken] = useState<string | null>(null);
  const custom = settings.homeImage && settings.homeImage !== broken ? settings.homeImage : '';
  const mascot = settings.showHomeMascot && <Cleary className="h-24 w-20 absolute bottom-2 right-6 cd-loop-float" mood="happy" />;

  if (custom) {
    return (
      <div className="cd-anim cd-in cd-zoom-in relative rounded-3xl overflow-hidden" style={{ animationDelay: '150ms' }}>
        <img src={custom} alt={settings.homeImageAlt} onError={() => setBroken(custom)} className="block w-full h-auto max-h-[32rem] object-cover" />
        <span aria-hidden="true">{mascot}</span>
      </div>
    );
  }
  // Tant que les réglages ne sont pas lus : la place est gardée, sans montrer l'exemple.
  return (
    <div className={loaded ? 'cd-anim cd-in cd-zoom-in' : 'invisible'} style={{ animationDelay: '150ms' }} aria-hidden="true">
      <div className={`rounded-3xl bg-peach p-6 sm:p-10 relative overflow-hidden ${settings.showHomeMascot ? 'pb-24 sm:pb-28' : ''}`}>
        <div className="rounded-3xl bg-white p-5 sm:p-6 text-ink -rotate-2">
          <p className="font-display text-lg font-semibold mb-3">Bulletin de salaire — exemple</p>
          {EXAMPLE_LINES.map(([label, value, tint]) => (
            <div key={label} className="flex items-center justify-between gap-3 py-2.5 border-b-2 border-dashed border-sand last:border-0 text-sm sm:text-base">
              <span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: tint }} />{label}</span>
              <span className="font-bold tabular-nums whitespace-nowrap">{value}</span>
            </div>
          ))}
        </div>
        {mascot}
      </div>
    </div>
  );
}

/** Ancres de cette page : toute autre ancre est un ancien lien vers une explication. */
const PAGE_ANCHORS = new Set(['accueil', 'structures', 'actions', 'cleary', 'contenu']);

/** Page d'accueil : choix de la structure, puis ce que l'on veut faire. */
export function Home() {
  const navigate = useNavigate();
  const location = useLocation();
  const { selected, structures } = useStructure();
  const { settings } = useSiteSettings();
  const agent = useAgentEnabled();
  useDeclarePage('accueil', 'Accueil');

  // Anciens liens directs (/#id) : l'explication est maintenant sur /explications.
  useEffect(() => {
    const anchor = location.hash.slice(1);
    if (anchor && !PAGE_ANCHORS.has(anchor)) navigate(`/explications${location.hash}`, { replace: true });
  }, [location.hash, navigate]);

  const actions = [
    {
      to: '/explications', icon: Search, tint: '#FFD9BF', show: true,
      title: 'Comprendre une ligne de paie', text: "Cherchez un mot, lisez l'explication, regardez la vidéo.",
    },
    {
      to: '/fiche-de-paie', icon: Eye, tint: '#BFD8EC', show: settings.showPayslipPage,
      title: 'Explorer ma fiche de paie', text: "Touchez une zone de la fiche, on vous l'explique (Cadre ou Non-cadre).",
    },
    {
      to: '/informations', icon: BookOpen, tint: '#B9CDB4', show: settings.showInfoPage,
      title: 'Informations et documents', text: 'Contacts, liens utiles et documents de votre structure.',
    },
  ].filter(a => a.show);

  return (
    <SiteLayout>
      <section id="accueil" className="px-4 sm:px-6 pt-8 sm:pt-14 pb-8 grid lg:grid-cols-[1.2fr_1fr] gap-8 lg:gap-12 items-center fold-split">
        <div className="cd-anim cd-in cd-fade-up">
          <p className="inline-flex items-center gap-2 px-3 py-1.5 rounded-2xl bg-sage/60 text-ink font-semibold text-sm mb-5">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" /> Des explications vérifiées, pour chaque structure
          </p>
          <h1 className="font-display text-4xl xs:text-5xl lg:text-6xl leading-[1.05] font-semibold">Votre fiche de paie, enfin claire.</h1>
          <p className="mt-5 text-lg sm:text-xl leading-relaxed text-muted-foreground max-w-xl">
            Choisissez votre structure : vous verrez les explications, les fiches de paie et les informations qui vous concernent.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <a href="#structures" className="inline-flex items-center min-h-12 px-6 rounded-2xl bg-primary text-primary-foreground text-lg font-bold hover:brightness-110 active:scale-[0.98] transition focus:outline-none focus-visible:ring-4 focus-visible:ring-coral/40">
              {selected ? 'Changer de structure' : 'Choisir ma structure'}
            </a>
            <Link to="/explications" className="inline-flex items-center min-h-12 px-5 rounded-2xl border-2 border-sand text-lg font-semibold hover:border-ink dark:hover:border-cream transition">
              Voir les explications
            </Link>
          </div>
        </div>
        <HomePicture />
      </section>

      {structures.length > 0 && (
        <section id="structures" className="px-4 sm:px-6 py-8 sm:py-10 scroll-mt-24">
          <Reveal>
            <div className="flex flex-wrap items-end justify-between gap-2 mb-5">
              <h2 className="font-display text-2xl xs:text-3xl sm:text-4xl font-semibold"><span className="text-coral">1.</span> Quelle est votre structure ?</h2>
              {selected && <p className="text-muted-foreground">Choisie : <strong className="text-foreground">{selected.name}</strong></p>}
            </div>
            <StructureCards />
          </Reveal>
        </section>
      )}

      <section id="actions" className="px-4 sm:px-6 py-8 sm:py-10">
        <h2 className="font-display text-2xl xs:text-3xl sm:text-4xl font-semibold mb-5">
          {structures.length > 0 && <span className="text-coral">2. </span>}Que voulez-vous faire ?
        </h2>
        <div className="grid gap-4 sm:gap-5 grid-cols-1 md:grid-cols-[1.3fr_1fr_1fr]">
          {actions.map((a, i) => (
            <Reveal key={a.to} delay={i * 80}>
              <Link
                to={a.to}
                className="group h-full min-h-[220px] sm:min-h-[260px] rounded-3xl p-6 sm:p-7 flex flex-col text-ink transition hover:-translate-y-1 focus:outline-none focus-visible:ring-4 focus-visible:ring-coral/40"
                style={{ backgroundColor: a.tint }}
              >
                <span className="h-14 w-14 rounded-2xl bg-white grid place-items-center"><a.icon className="h-7 w-7" aria-hidden="true" /></span>
                <span className="mt-5 font-display text-xl sm:text-2xl font-semibold leading-snug">{a.title}</span>
                <span className="mt-2 text-base sm:text-lg leading-relaxed">{a.text}</span>
                <span className="mt-auto pt-5 inline-flex items-center gap-2 font-bold text-lg">
                  {a.title}
                  <ArrowRight className="h-5 w-5 transition group-hover:translate-x-1" aria-hidden="true" />
                </span>
              </Link>
            </Reveal>
          ))}
        </div>
      </section>

      {agent && (
        <section id="cleary" className="px-4 sm:px-6 py-8 sm:py-10">
          <Reveal>
            <div className="rounded-3xl border-[3px] border-sand dark:border-border bg-card p-6 sm:p-8 flex flex-col md:flex-row items-start md:items-center gap-6">
              <Cleary className="h-28 w-24 shrink-0" mood="happy" />
              <div className="flex-1">
                <h2 className="font-display text-2xl sm:text-3xl font-semibold">Une question ?</h2>
                <p className="mt-2 text-lg leading-relaxed max-w-2xl">
                  Cleary vous répond, en s'appuyant uniquement sur les informations de ClearDoc. S'il ne sait pas, il vous le dit.
                </p>
              </div>
              <button
                onClick={openCleary}
                className="min-h-12 px-6 rounded-2xl bg-ink text-cream dark:bg-cream dark:text-ink text-lg font-bold hover:brightness-110 transition focus:outline-none focus-visible:ring-4 focus-visible:ring-coral/40"
              >
                Poser une question à Cleary
              </button>
            </div>
          </Reveal>
        </section>
      )}
    </SiteLayout>
  );
}
