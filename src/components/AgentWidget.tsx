import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Eye, Loader2, Mic, Send, Square, X } from 'lucide-react';
import { Cleary } from '@/components/Cleary';
import { Markdown } from '@/components/Markdown';
import { useStructure } from '@/contexts/StructureContext';
import { useSiteSettings } from '@/contexts/SiteSettingsContext';
import { getOpenPage, useOpenPage, OpenPage } from '@/lib/openPage';
import { askAgent, getAgentConfig, transcribeAudio, AgentConfig, AgentMood } from '@/config/apiConfig';

const MAX_QUESTION = 500;

/** Exemple de question, selon la page ouverte. */
const EXAMPLES: Partial<Record<OpenPage['kind'], string>> = {
  explication: 'Ex. : explique-moi cette page plus simplement',
  fiche: 'Ex. : c’est quoi la première ligne de cette fiche ?',
};

interface Message {
  role: 'user' | 'assistant';
  content: string;
  sources?: { title: string; url: string }[];
}

/** Ouvre la bulle de Cleary depuis n'importe quelle page. */
export const openCleary = () => window.dispatchEvent(new Event('cleary:open'));

let configCache: Promise<AgentConfig | null> | null = null;
const loadConfig = () => (configCache ||= getAgentConfig().catch(() => null));

/** Cleary est-il proposé aux visiteurs (activé, configuré, affiché) ? */
export function useAgentEnabled() {
  const { settings } = useSiteSettings();
  const [enabled, setEnabled] = useState(false);
  useEffect(() => { loadConfig().then(c => setEnabled(Boolean(c?.enabled))); }, []);
  return enabled && settings.showAgent;
}

/** Cleary, en bas à droite : questions sur la fiche de paie, réponses tirées de ClearDoc seulement. */
export function AgentWidget() {
  const { settings } = useSiteSettings();
  const { selectedId } = useStructure();
  const page = useOpenPage();
  const [config, setConfig] = useState<AgentConfig | null>(null);
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [mood, setMood] = useState<AgentMood>('smile');
  const [error, setError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { loadConfig().then(setConfig); }, []);
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener('cleary:open', show);
    return () => window.removeEventListener('cleary:open', show);
  }, []);
  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 50);
  }, [open]);
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, busy]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  // Le champ grandit avec la question, jusqu'à la limite fixée par sa classe max-h.
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
  }, [input, open]);

  if (!config?.enabled || !settings.showAgent) return null;
  const sprite = (m: AgentMood) => config.sprites?.[m] || null;

  const send = async (text: string) => {
    const message = text.trim();
    if (!message || busy) return;
    setError(null);
    const history = messages.map(m => ({ role: m.role, content: m.content }));
    setMessages(m => [...m, { role: 'user', content: message }]);
    setInput('');
    setBusy(true);
    setMood('think');
    try {
      // Lue au moment d'envoyer : pendant une dictée, le visiteur a pu changer de page.
      const now = getOpenPage();
      const r = await askAgent({ message, history, structureId: selectedId, page: now && { kind: now.kind, id: now.id } });
      setMessages(m => [...m, { role: 'assistant', content: r.answer, sources: r.sources }]);
      setMood(r.mood);
      if (r.mood === 'talk') setTimeout(() => setMood('smile'), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cleary ne répond pas');
      setMood('confused');
    } finally {
      setBusy(false);
    }
  };

  const toggleRecording = async () => {
    if (recording) {
      recorder.current?.stop();
      return;
    }
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      chunks.current = [];
      rec.ondataavailable = e => { if (e.data.size) chunks.current.push(e.data); };
      rec.onstop = async () => {
        stream.getTracks().forEach(t => t.stop());
        setRecording(false);
        const blob = new Blob(chunks.current, { type: rec.mimeType || 'audio/webm' });
        setBusy(true);
        setMood('think');
        try {
          const { text } = await transcribeAudio(blob);
          if (text) await send(text);
          else setMood('confused');
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Dictée impossible');
          setMood('confused');
        } finally {
          setBusy(false);
        }
      };
      recorder.current = rec;
      rec.start();
      setRecording(true);
      setTimeout(() => { if (rec.state === 'recording') rec.stop(); }, 30000);
    } catch {
      setError('Le micro n’est pas accessible. Vous pouvez écrire votre question.');
    }
  };

  return (
    <div className="fixed z-40 bottom-3 right-3 sm:bottom-6 sm:right-6 flex flex-col items-end gap-3 max-w-[calc(100vw-1.5rem)]">
      {open && (
        <section
          role="dialog"
          aria-label={`Discuter avec ${config.name}`}
          className="cd-anim cd-in cd-fade-up w-[min(31rem,calc(100vw-1.5rem))] h-[min(50rem,calc(100dvh-6.5rem))] sm:h-[min(50rem,calc(100dvh-8.5rem))] flex flex-col rounded-3xl bg-card text-card-foreground border-2 border-sand dark:border-border shadow-xl overflow-hidden"
        >
          <header className="flex items-center gap-3 px-4 py-3 bg-peach text-ink">
            <Cleary className="h-12 w-10 shrink-0" mood={mood} sprite={sprite(mood)} title={config.name} />
            <div className="flex-1 min-w-0">
              <p className="font-display text-lg font-semibold leading-none">{config.name}</p>
              <p className="text-xs">Répond avec les informations de ClearDoc</p>
            </div>
            <button onClick={() => setOpen(false)} aria-label="Fermer" className="h-11 w-11 grid place-items-center rounded-2xl hover:bg-white/60">
              <X className="h-5 w-5" />
            </button>
          </header>

          <div ref={listRef} className="flex-1 overflow-y-auto p-4 space-y-3" aria-live="polite">
            <p className="mr-8 rounded-2xl bg-muted px-4 py-3 text-[15px] leading-relaxed">{config.welcome}</p>
            {messages.map((m, i) => (
              <div key={i} className={m.role === 'user' ? 'ml-8' : 'mr-8'}>
                {m.role === 'user'
                  ? <p className="rounded-2xl px-4 py-3 text-[15px] leading-relaxed whitespace-pre-line break-words bg-sky text-ink">{m.content}</p>
                  : (
                    <div className="rounded-2xl px-4 py-3 text-[15px] leading-relaxed break-words bg-muted">
                      <Markdown>{m.content}</Markdown>
                    </div>
                  )}
                {m.sources && m.sources.length > 0 && (
                  <ul className="mt-1.5 flex flex-wrap gap-1.5">
                    {m.sources.map(s => (
                      <li key={s.url}>
                        <Link to={s.url} onClick={() => setOpen(false)} className="inline-flex items-center rounded-full border border-sand px-3 py-1 text-xs font-semibold hover:border-coral">
                          {s.title}
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
            {busy && (
              <p className="mr-8 inline-flex items-center gap-2 rounded-2xl bg-muted px-4 py-3 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />{recording ? 'J’écoute…' : 'Je cherche dans ClearDoc…'}
              </p>
            )}
            {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
          </div>

          <form
            onSubmit={e => { e.preventDefault(); send(input); }}
            className="border-t-2 border-sand dark:border-border p-3 sm:p-4 space-y-2"
          >
            {page && (
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground" title={`${config.name} sait que cette page est ouverte`}>
                <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">Page ouverte : <strong className="font-semibold text-foreground">{page.title}</strong></span>
              </p>
            )}
            <label htmlFor="cleary-input" className="sr-only">Votre question</label>
            <textarea
              id="cleary-input"
              ref={inputRef}
              rows={2}
              value={input}
              maxLength={MAX_QUESTION}
              onChange={e => setInput(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(input); } }}
              placeholder={(page && EXAMPLES[page.kind]) || 'Ex. : c’est quoi le net à payer ?'}
              className="block w-full resize-none sm:min-h-[6.6rem] max-h-48 rounded-2xl border-2 border-sand dark:border-border bg-background px-4 py-3 text-base leading-relaxed focus:outline-none focus:border-coral"
            />
            <div className="flex items-center justify-end gap-2">
              <p className="mr-auto text-xs text-muted-foreground">
                {input.length >= MAX_QUESTION - 100
                  ? `${input.length} / ${MAX_QUESTION} caractères`
                  : <span className="hidden sm:inline">Entrée pour envoyer, Maj + Entrée pour aller à la ligne</span>}
              </p>
            {config.stt && (
              <button
                type="button"
                onClick={toggleRecording}
                disabled={busy && !recording}
                aria-label={recording ? 'Arrêter la dictée' : 'Dicter ma question'}
                aria-pressed={recording}
                className={`h-11 w-11 shrink-0 grid place-items-center rounded-2xl border-2 ${recording ? 'bg-coral text-white border-coral animate-pulse' : 'border-sand dark:border-border hover:border-coral'}`}
              >
                {recording ? <Square className="h-4 w-4" /> : <Mic className="h-5 w-5" />}
              </button>
            )}
            <button type="submit" disabled={!input.trim() || busy} className="min-h-11 px-4 shrink-0 inline-flex items-center gap-2 rounded-2xl bg-primary text-primary-foreground font-bold disabled:opacity-40">
              <Send className="h-5 w-5" aria-hidden="true" />Envoyer
            </button>
            </div>
          </form>
          <p className="px-4 pb-2 text-[11px] text-muted-foreground">
            Vos questions sont envoyées à un service d’IA. N’y mettez pas d’informations personnelles.
          </p>
        </section>
      )}
      <button
        onClick={() => setOpen(o => !o)}
        aria-label={open ? `Fermer ${config.name}` : `Poser une question à ${config.name}`}
        aria-expanded={open}
        className="h-16 w-16 sm:h-20 sm:w-20 rounded-3xl bg-peach border-[3px] border-ink grid place-items-center shadow-lg hover:-translate-y-1 transition focus:outline-none focus-visible:ring-4 focus-visible:ring-coral/40"
      >
        <Cleary className="h-11 w-9 sm:h-14 sm:w-12" mood={open ? mood : 'smile'} sprite={sprite(open ? mood : 'smile')} title={config.name} />
      </button>
    </div>
  );
}
