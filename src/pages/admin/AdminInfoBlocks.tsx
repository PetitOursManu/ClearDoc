import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle, ArrowDown, ArrowUp, CalendarClock, Eye, EyeOff, FileText, Image as ImageIcon, Link2, Loader2, Lock, MessageSquareWarning,
  MousePointerClick, Minus, Pencil, Plus, Trash2, Type, UserRound, Upload,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { AdminPageHeader } from '@/components/admin/AdminLayout';
import { PeriodField } from '@/components/admin/PeriodField';
import { DialogError } from '@/components/DialogError';
import { RichTextEditor } from '@/components/RichTextEditor';
import { InfoBlockView, blockSpan } from '@/components/InfoBlockView';
import { useAuth } from '@/contexts/AuthContext';
import { describePeriod, periodState } from '@/lib/schedule';
import {
  createInfoBlock, deleteInfoBlock, getAdminCompanies, getAdminInfoBlocks, reorderInfoBlocks, updateInfoBlock, uploadImage,
  InfoBlock, InfoBlockStyle, InfoBlockType, Structure,
} from '@/config/apiConfig';

const COMMON = '__common__';

const TYPES: { type: InfoBlockType; label: string; help: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { type: 'text', label: 'Texte', help: 'Un texte mis en forme (gras, couleurs, listes, tableaux).', icon: Type },
  { type: 'callout', label: 'Encadré', help: 'Une info importante, un conseil, une alerte.', icon: MessageSquareWarning },
  { type: 'links', label: 'Liens utiles', help: 'Une liste de liens vers des sites ou des pages.', icon: Link2 },
  { type: 'contact', label: 'Contact', help: 'Une personne ou un service : téléphone, e-mail, horaires.', icon: UserRound },
  { type: 'image', label: 'Image', help: 'Une photo ou une affiche, avec une légende.', icon: ImageIcon },
  { type: 'button', label: 'Bouton', help: 'Un gros bouton vers une page ou un document.', icon: MousePointerClick },
  { type: 'divider', label: 'Séparateur', help: 'Une ligne pour aérer, avec un titre de section.', icon: Minus },
];

const DEFAULT_STYLE: InfoBlockStyle = {
  background: 'card', textColor: null, font: 'nunito', titleFont: 'fredoka', size: 'md', align: 'left',
  width: 'full', radius: 'xl', shadow: 'none', animation: 'fade-up', delay: 0, emoji: '',
};

const DEFAULT_CONTENT: Record<InfoBlockType, Record<string, unknown>> = {
  text: { html: '<p>Votre texte ici.</p>' },
  callout: { html: '<p>Une information importante.</p>', tone: 'info' },
  links: { items: [{ label: 'Site du groupe', url: 'https://', description: '' }] },
  contact: { name: '', role: '', phone: '', email: '', hours: '', note: '' },
  image: { url: '', alt: '', caption: '', link: '' },
  button: { label: 'Voir la fiche de paie', url: '/fiche-de-paie' },
  divider: { label: '' },
};

const BACKGROUNDS: { value: InfoBlockStyle['background']; label: string; swatch?: string }[] = [
  { value: 'card', label: 'Carte blanche' },
  { value: 'none', label: 'Aucun fond' },
  { value: 'cream', label: 'Crème', swatch: '#FFF8EE' },
  { value: 'peach', label: 'Pêche', swatch: '#FFD9BF' },
  { value: 'sage', label: 'Sauge', swatch: '#B9CDB4' },
  { value: 'sky', label: 'Bleu doux', swatch: '#BFD8EC' },
  { value: 'sand', label: 'Sable', swatch: '#EADBC6' },
  { value: 'ink', label: 'Bleu nuit', swatch: '#2B3446' },
  { value: 'custom', label: 'Couleur au choix' },
  { value: 'gradient', label: 'Dégradé' },
];

const FONTS: { value: InfoBlockStyle['font']; label: string }[] = [
  { value: 'nunito', label: 'Nunito (ronde, très lisible)' },
  { value: 'fredoka', label: 'Fredoka (titres arrondis)' },
  { value: 'lexend', label: 'Lexend (lecture facile)' },
  { value: 'merriweather', label: 'Merriweather (classique)' },
  { value: 'playfair', label: 'Playfair Display (élégante)' },
  { value: 'caveat', label: 'Caveat (manuscrite)' },
];

const ANIMATIONS: { value: InfoBlockStyle['animation']; label: string }[] = [
  { value: 'fade-up', label: 'Monte en douceur' },
  { value: 'fade-in', label: 'Fondu' },
  { value: 'zoom-in', label: 'Zoom' },
  { value: 'slide-left', label: 'Arrive par la droite' },
  { value: 'slide-right', label: 'Arrive par la gauche' },
  { value: 'bounce-in', label: 'Rebond' },
  { value: 'float', label: 'Flotte doucement (en continu)' },
  { value: 'pulse', label: 'Respire (en continu)' },
  { value: 'none', label: 'Aucune' },
];

const typeLabel = (t: InfoBlockType) => TYPES.find(x => x.type === t)?.label ?? t;

function Field({ label, children, htmlFor }: { label: string; children: React.ReactNode; htmlFor?: string }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
    </div>
  );
}

function ChoiceSelect<T extends string>({ id, value, onChange, options }: {
  id: string; value: T; onChange: (v: T) => void; options: { value: T; label: string }[];
}) {
  return (
    <Select value={value} onValueChange={v => onChange(v as T)}>
      <SelectTrigger id={id}><SelectValue /></SelectTrigger>
      <SelectContent>{options.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
    </Select>
  );
}

/** Formulaire du contenu, selon le type de bloc. */
function ContentForm({ draft, setContent }: { draft: InfoBlock; setContent: (c: Record<string, unknown>) => void }) {
  const c = draft.content as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const set = (k: string, v: unknown) => setContent({ ...c, [k]: v });
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  switch (draft.type) {
    case 'text':
      return <RichTextEditor content={String(c.html || '')} onChange={html => set('html', html)} />;
    case 'callout':
      return (
        <div className="space-y-3">
          <Field label="Ton" htmlFor="tone">
            <ChoiceSelect id="tone" value={String(c.tone || 'info')} onChange={v => set('tone', v)} options={[
              { value: 'info', label: 'Information (bleu)' }, { value: 'success', label: 'Bonne nouvelle (vert)' },
              { value: 'warning', label: 'Attention (pêche)' }, { value: 'tip', label: 'Conseil (jaune)' },
            ]} />
          </Field>
          <RichTextEditor content={String(c.html || '')} onChange={html => set('html', html)} />
        </div>
      );
    case 'links': {
      const items = (c.items as { label: string; url: string; description: string }[]) || [];
      const update = (i: number, k: string, v: string) => set('items', items.map((it, j) => (j === i ? { ...it, [k]: v } : it)));
      return (
        <div className="space-y-3">
          {items.map((it, i) => (
            <div key={i} className="rounded-2xl border p-3 space-y-2">
              <div className="flex gap-2">
                <Input value={it.label} onChange={e => update(i, 'label', e.target.value)} placeholder="Texte du lien" aria-label="Texte du lien" />
                <Button type="button" variant="ghost" size="icon" onClick={() => set('items', items.filter((_, j) => j !== i))} aria-label="Retirer ce lien"><Trash2 className="h-4 w-4" /></Button>
              </div>
              <Input value={it.url} onChange={e => update(i, 'url', e.target.value)} placeholder="https://… ou /fiche-de-paie ou mailto:…" aria-label="Adresse" />
              <Input value={it.description || ''} onChange={e => update(i, 'description', e.target.value)} placeholder="Petite description (facultatif)" aria-label="Description" />
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" onClick={() => set('items', [...items, { label: '', url: 'https://', description: '' }])} className="gap-1.5">
            <Plus className="h-4 w-4" />Ajouter un lien
          </Button>
        </div>
      );
    }
    case 'contact':
      return (
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Nom ou service" htmlFor="c-name"><Input id="c-name" value={c.name || ''} onChange={e => set('name', e.target.value)} /></Field>
          <Field label="Rôle" htmlFor="c-role"><Input id="c-role" value={c.role || ''} onChange={e => set('role', e.target.value)} /></Field>
          <Field label="Téléphone" htmlFor="c-phone"><Input id="c-phone" value={c.phone || ''} onChange={e => set('phone', e.target.value)} inputMode="tel" /></Field>
          <Field label="E-mail" htmlFor="c-email"><Input id="c-email" value={c.email || ''} onChange={e => set('email', e.target.value)} type="email" /></Field>
          <Field label="Horaires" htmlFor="c-hours"><Input id="c-hours" value={c.hours || ''} onChange={e => set('hours', e.target.value)} placeholder="Lundi au vendredi, 9 h – 12 h" /></Field>
          <Field label="Note" htmlFor="c-note"><Input id="c-note" value={c.note || ''} onChange={e => set('note', e.target.value)} /></Field>
        </div>
      );
    case 'image':
      return (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={async e => {
              const file = e.target.files?.[0];
              if (!file) return;
              setUploading(true);
              setUploadError(null);
              try { set('url', (await uploadImage(file)).imageUrl); } catch (err) { setUploadError(err instanceof Error ? err.message : 'Envoi impossible'); }
              finally { setUploading(false); if (fileRef.current) fileRef.current.value = ''; }
            }} />
            <Button type="button" variant="outline" onClick={() => fileRef.current?.click()} disabled={uploading} className="gap-2">
              {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}Envoyer une image
            </Button>
            <span className="text-sm text-muted-foreground">ou une adresse https :</span>
          </div>
          <Input value={c.url || ''} onChange={e => set('url', e.target.value)} placeholder="https://…" aria-label="Adresse de l'image" />
          {uploadError && <p className="text-sm text-red-600">{uploadError}</p>}
          <Field label="Description pour les personnes qui ne voient pas l'image" htmlFor="i-alt"><Input id="i-alt" value={c.alt || ''} onChange={e => set('alt', e.target.value)} /></Field>
          <Field label="Légende (facultatif)" htmlFor="i-cap"><Input id="i-cap" value={c.caption || ''} onChange={e => set('caption', e.target.value)} /></Field>
          <Field label="Lien au clic (facultatif)" htmlFor="i-link"><Input id="i-link" value={c.link || ''} onChange={e => set('link', e.target.value)} /></Field>
        </div>
      );
    case 'button':
      return (
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Texte du bouton" htmlFor="b-label"><Input id="b-label" value={c.label || ''} onChange={e => set('label', e.target.value)} /></Field>
          <Field label="Adresse" htmlFor="b-url"><Input id="b-url" value={c.url || ''} onChange={e => set('url', e.target.value)} placeholder="/fiche-de-paie ou https://…" /></Field>
        </div>
      );
    case 'divider':
      return <Field label="Titre au milieu de la ligne (facultatif)" htmlFor="d-label"><Input id="d-label" value={c.label || ''} onChange={e => set('label', e.target.value)} /></Field>;
    default:
      return null;
  }
}

/** Formulaire du style d'un bloc. */
function StyleForm({ style, set }: { style: InfoBlockStyle; set: (s: InfoBlockStyle) => void }) {
  const up = <K extends keyof InfoBlockStyle>(k: K, v: InfoBlockStyle[K]) => set({ ...style, [k]: v });
  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <Label>Fond</Label>
        <div className="flex flex-wrap gap-2">
          {BACKGROUNDS.map(b => (
            <button key={b.value} type="button" onClick={() => up('background', b.value)} aria-pressed={style.background === b.value}
              className={`flex items-center gap-2 rounded-2xl border-2 px-3 py-2 text-sm min-h-11 ${style.background === b.value ? 'border-coral' : 'border-border hover:border-sand'}`}>
              {b.swatch && <span className="h-4 w-4 rounded-full border" style={{ backgroundColor: b.swatch }} />}
              {b.label}
            </button>
          ))}
        </div>
        {(style.background === 'custom' || style.background === 'gradient') && (
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <input type="color" value={style.color || '#FFD9BF'} onChange={e => up('color', e.target.value)} aria-label="Couleur" className="h-10 w-14 rounded border cursor-pointer" />
            {style.background === 'gradient' && (
              <>
                <input type="color" value={style.color2 || '#BFD8EC'} onChange={e => up('color2', e.target.value)} aria-label="Deuxième couleur" className="h-10 w-14 rounded border cursor-pointer" />
                <label className="flex items-center gap-2 text-sm">Angle
                  <input type="range" min={0} max={360} step={15} value={style.angle ?? 135} onChange={e => up('angle', Number(e.target.value))} />
                  {style.angle ?? 135}°
                </label>
              </>
            )}
          </div>
        )}
      </div>
      <div className="flex items-center gap-3">
        <Switch id="own-text" checked={Boolean(style.textColor)} onCheckedChange={on => up('textColor', on ? '#2B3446' : null)} />
        <Label htmlFor="own-text">Couleur du texte au choix</Label>
        {style.textColor && <input type="color" value={style.textColor} onChange={e => up('textColor', e.target.value)} aria-label="Couleur du texte" className="h-9 w-12 rounded border cursor-pointer" />}
      </div>
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="Police du texte" htmlFor="s-font"><ChoiceSelect id="s-font" value={style.font} onChange={v => up('font', v)} options={FONTS} /></Field>
        <Field label="Police du titre" htmlFor="s-tfont"><ChoiceSelect id="s-tfont" value={style.titleFont} onChange={v => up('titleFont', v)} options={FONTS} /></Field>
        <Field label="Taille du texte" htmlFor="s-size"><ChoiceSelect id="s-size" value={style.size} onChange={v => up('size', v)} options={[
          { value: 'sm', label: 'Petite' }, { value: 'md', label: 'Normale' }, { value: 'lg', label: 'Grande' }, { value: 'xl', label: 'Très grande' }]} /></Field>
        <Field label="Alignement" htmlFor="s-align"><ChoiceSelect id="s-align" value={style.align} onChange={v => up('align', v)} options={[
          { value: 'left', label: 'À gauche' }, { value: 'center', label: 'Centré' }, { value: 'right', label: 'À droite' }]} /></Field>
        <Field label="Largeur (grands écrans)" htmlFor="s-width"><ChoiceSelect id="s-width" value={style.width} onChange={v => up('width', v)} options={[
          { value: 'full', label: 'Toute la largeur' }, { value: 'two-thirds', label: 'Deux tiers' }, { value: 'half', label: 'Moitié' }, { value: 'third', label: 'Un tiers' }]} /></Field>
        <Field label="Coins" htmlFor="s-radius"><ChoiceSelect id="s-radius" value={style.radius} onChange={v => up('radius', v)} options={[
          { value: 'xl', label: 'Très arrondis' }, { value: 'full', label: 'Bulle' }, { value: 'md', label: 'Arrondis' }, { value: 'none', label: 'Droits' }]} /></Field>
        <Field label="Ombre" htmlFor="s-shadow"><ChoiceSelect id="s-shadow" value={style.shadow} onChange={v => up('shadow', v)} options={[
          { value: 'none', label: 'Aucune' }, { value: 'soft', label: 'Légère' }, { value: 'strong', label: 'Marquée' }]} /></Field>
        <Field label="Animation" htmlFor="s-anim"><ChoiceSelect id="s-anim" value={style.animation} onChange={v => up('animation', v)} options={ANIMATIONS} /></Field>
        <Field label={`Délai avant l'animation : ${style.delay} ms`} htmlFor="s-delay">
          <input id="s-delay" type="range" min={0} max={1500} step={100} value={style.delay} onChange={e => up('delay', Number(e.target.value))} className="w-full" />
        </Field>
        <Field label="Emoji devant le titre (facultatif)" htmlFor="s-emoji"><Input id="s-emoji" value={style.emoji} onChange={e => up('emoji', e.target.value)} maxLength={8} placeholder="📞" /></Field>
      </div>
      <p className="text-xs text-muted-foreground">Les animations sont coupées pour les visiteurs qui ont demandé moins de mouvements à leur appareil.</p>
    </div>
  );
}

/** Admin : les blocs « Informations » de chaque structure (et ceux communs à toutes). */
export function AdminInfoBlocks() {
  const { isFullAdmin, canManage } = useAuth();
  const [blocks, setBlocks] = useState<InfoBlock[]>([]);
  const [structures, setStructures] = useState<Structure[]>([]);
  const [scope, setScope] = useState<string>(COMMON);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<InfoBlock | null>(null);
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [previewKey, setPreviewKey] = useState(0);

  const load = useCallback(async () => {
    try {
      const [b, c] = await Promise.all([getAdminInfoBlocks(), getAdminCompanies()]);
      setBlocks(b.blocks);
      setStructures(c.companies);
      setScope(prev => (prev !== COMMON || isFullAdmin ? prev : c.companies[0]?.id ?? COMMON));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chargement impossible');
    } finally {
      setLoading(false);
    }
  }, [isFullAdmin]);

  useEffect(() => { load(); }, [load]);

  const scopeId = scope === COMMON ? null : scope;
  const editable = canManage(scopeId);
  const list = useMemo(() => blocks.filter(b => (b.structureId ?? null) === scopeId).sort((a, b) => a.sortOrder - b.sortOrder), [blocks, scopeId]);

  const fail = (err: unknown) => setError(err instanceof Error ? err.message : 'Erreur');

  const startAdd = (type: InfoBlockType) => {
    setAdding(false);
    setError(null);
    setDraft({
      id: '', structureId: scopeId, type, title: type === 'divider' ? '' : typeLabel(type), subtitle: '',
      content: { ...DEFAULT_CONTENT[type] }, style: { ...DEFAULT_STYLE, background: type === 'divider' ? 'none' : 'card' },
      visible: true, showFrom: null, showUntil: null, sortOrder: list.length,
    });
  };

  const save = async () => {
    if (!draft) return;
    setSaving(true);
    setError(null);
    try {
      const { title, subtitle, content, style, visible, showFrom, showUntil } = draft;
      const fields = { title, subtitle, content, style, visible, showFrom, showUntil };
      if (!draft.id) {
        const created = await createInfoBlock({ structureId: scopeId, type: draft.type, ...fields });
        setBlocks(prev => [...prev, { ...created, editable: true }]);
      } else {
        const saved = await updateInfoBlock(draft.id, fields);
        setBlocks(prev => prev.map(b => (b.id === saved.id ? { ...saved, editable: true } : b)));
      }
      setDraft(null);
    } catch (err) { fail(err); } finally { setSaving(false); }
  };

  const move = async (index: number, dir: -1 | 1) => {
    const ids = list.map(b => b.id);
    const j = index + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[index], ids[j]] = [ids[j], ids[index]];
    try {
      await reorderInfoBlocks(scopeId, ids);
      setBlocks(prev => prev.map(b => (ids.includes(b.id) ? { ...b, sortOrder: ids.indexOf(b.id) } : b)));
    } catch (err) { fail(err); }
  };

  const toggleVisible = async (b: InfoBlock) => {
    try {
      const saved = await updateInfoBlock(b.id, { visible: !b.visible });
      setBlocks(prev => prev.map(x => (x.id === b.id ? { ...saved, editable: true } : x)));
    } catch (err) { fail(err); }
  };

  const remove = async (b: InfoBlock) => {
    if (!window.confirm(`Supprimer le bloc « ${b.title || typeLabel(b.type)} » ?`)) return;
    try {
      await deleteInfoBlock(b.id);
      setBlocks(prev => prev.filter(x => x.id !== b.id));
    } catch (err) { fail(err); }
  };

  const scopeOptions = [
    ...(isFullAdmin ? [{ value: COMMON, label: 'Commun à toutes les structures' }] : []),
    ...structures.filter(s => canManage(s.id)).map(s => ({ value: s.id, label: s.name })),
    ...(!isFullAdmin ? [{ value: COMMON, label: 'Commun (lecture seule)' }] : []),
  ];

  return (
    <div className="px-4 py-8 max-w-6xl mx-auto">
      <AdminPageHeader
        title="Informations"
        description="Les informations pratiques de chaque structure : textes, contacts, liens, images, boutons… Elles s’affichent dans « Informations et documents », au-dessus des documents PDF."
        actions={editable && <Button onClick={() => setAdding(true)} className="gap-2"><Plus className="h-4 w-4" />Ajouter un bloc</Button>}
      />
      {error && !draft && (
        <div role="alert" className="mb-4 flex items-start gap-2 p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg text-sm text-red-700 dark:text-red-300">
          <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />{error}
        </div>
      )}
      <div className="mb-6 max-w-sm">
        <Field label="Informations de" htmlFor="scope">
          <ChoiceSelect id="scope" value={scope} onChange={setScope} options={scopeOptions} />
        </Field>
      </div>

      {loading ? (
        <div className="flex justify-center py-16"><Loader2 className="h-8 w-8 animate-spin text-muted-foreground" /></div>
      ) : list.length === 0 ? (
        <div className="text-center py-16 rounded-3xl border-2 border-dashed">
          <FileText className="h-10 w-10 mx-auto mb-3 text-muted-foreground" />
          <p className="text-muted-foreground">Aucun bloc pour le moment.</p>
          {editable && <Button className="mt-4 gap-2" onClick={() => setAdding(true)}><Plus className="h-4 w-4" />Ajouter le premier bloc</Button>}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-6 gap-4">
          {list.map((b, i) => {
            const period = { from: b.showFrom ?? null, until: b.showUntil ?? null };
            const state = periodState(period);
            return (
            <div key={b.id} className={`${blockSpan(b.style.width)} relative group`}>
              <div className={b.visible && (state === 'always' || state === 'shown') ? '' : 'opacity-50'}><InfoBlockView block={b} animate={false} /></div>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <span className="text-xs rounded-full bg-muted px-2 py-0.5">{typeLabel(b.type)}</span>
                {!b.visible && <span className="text-xs rounded-full bg-muted px-2 py-0.5">masqué</span>}
                {state !== 'always' && (
                  <span className="inline-flex items-center gap-1 text-xs rounded-full bg-muted px-2 py-0.5">
                    <CalendarClock className="h-3 w-3" aria-hidden="true" />
                    {{ upcoming: 'à venir', shown: 'affiché', ended: 'terminé' }[state]} : {describePeriod(period)}
                  </span>
                )}
                {editable ? (
                  <span className="ml-auto flex gap-1">
                    <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Monter"><ArrowUp className="h-4 w-4" /></Button>
                    <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => move(i, 1)} disabled={i === list.length - 1} aria-label="Descendre"><ArrowDown className="h-4 w-4" /></Button>
                    <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => toggleVisible(b)} aria-label={b.visible ? 'Masquer' : 'Afficher'}>{b.visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</Button>
                    <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => { setError(null); setDraft(JSON.parse(JSON.stringify(b))); }} aria-label="Modifier"><Pencil className="h-4 w-4" /></Button>
                    <Button variant="ghost" size="icon" className="h-8 w-8 text-red-600" onClick={() => remove(b)} aria-label="Supprimer"><Trash2 className="h-4 w-4" /></Button>
                  </span>
                ) : <Lock className="h-4 w-4 ml-auto text-muted-foreground" aria-label="lecture seule" />}
              </div>
            </div>
            );
          })}
        </div>
      )}

      {/* Choix du type */}
      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Ajouter un bloc</DialogTitle>
            <DialogDescription>Choisissez ce que vous voulez montrer.</DialogDescription>
          </DialogHeader>
          <div className="grid sm:grid-cols-2 gap-3">
            {TYPES.map(t => (
              <button key={t.type} type="button" onClick={() => startAdd(t.type)} className="text-left rounded-2xl border-2 p-4 hover:border-coral transition flex gap-3 min-h-[88px]">
                <t.icon className="h-6 w-6 shrink-0 mt-0.5" />
                <span><span className="font-semibold block">{t.label}</span><span className="text-sm text-muted-foreground">{t.help}</span></span>
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* Édition */}
      <Dialog open={Boolean(draft)} onOpenChange={open => { if (!open) setDraft(null); }}>
        <DialogContent className="sm:max-w-5xl max-h-[92vh] overflow-y-auto">
          {draft && (
            <>
              <DialogHeader>
                <DialogTitle>{draft.id ? 'Modifier' : 'Nouveau'} bloc : {typeLabel(draft.type)}</DialogTitle>
              </DialogHeader>
              <div className="grid lg:grid-cols-2 gap-6">
                <div className="space-y-4 min-w-0">
                  {draft.type !== 'divider' && (
                    <>
                      <Field label="Titre" htmlFor="blk-title"><Input id="blk-title" value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} maxLength={160} /></Field>
                      <Field label="Petite description sous le titre (facultatif)" htmlFor="blk-subtitle">
                        <Textarea id="blk-subtitle" rows={2} value={draft.subtitle} onChange={e => setDraft({ ...draft, subtitle: e.target.value })} maxLength={300} />
                      </Field>
                    </>
                  )}
                  <Tabs defaultValue="content">
                    <TabsList>
                      <TabsTrigger value="content">Contenu</TabsTrigger>
                      <TabsTrigger value="style">Style et animation</TabsTrigger>
                    </TabsList>
                    <TabsContent value="content" className="pt-3">
                      <ContentForm draft={draft} setContent={content => setDraft({ ...draft, content })} />
                    </TabsContent>
                    <TabsContent value="style" className="pt-3">
                      <StyleForm style={draft.style} set={style => setDraft({ ...draft, style })} />
                    </TabsContent>
                  </Tabs>
                  <div className="flex items-center gap-3">
                    <Switch id="blk-visible" checked={draft.visible} onCheckedChange={v => setDraft({ ...draft, visible: v })} />
                    <Label htmlFor="blk-visible">Visible sur le site</Label>
                  </div>
                  {draft.visible && (
                    <PeriodField id="blk-period" label="Programmer l’affichage" value={{ from: draft.showFrom ?? null, until: draft.showUntil ?? null }}
                      onChange={p => setDraft({ ...draft, showFrom: p.from, showUntil: p.until })} />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-sm font-semibold">Aperçu</p>
                    <Button type="button" variant="ghost" size="sm" onClick={() => setPreviewKey(k => k + 1)}>Rejouer l’animation</Button>
                  </div>
                  <div className="rounded-3xl bg-background border p-4 sm:p-6">
                    <InfoBlockView key={previewKey} block={draft} />
                  </div>
                </div>
              </div>
              <DialogError message={error} />
              <DialogFooter className="gap-2">
                <Button variant="outline" onClick={() => setDraft(null)}>Annuler</Button>
                <Button onClick={save} disabled={saving}>{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Enregistrer'}</Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
