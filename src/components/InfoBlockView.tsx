import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight, CheckCircle2, Clock, ExternalLink, Info, Lightbulb, Mail, Phone } from 'lucide-react';
import { InfoBlock, InfoBlockStyle } from '@/config/apiConfig';
import { useInView } from '@/hooks/useInView';

const PALETTE: Record<string, string> = {
  cream: '#FFF8EE', peach: '#FFD9BF', sage: '#B9CDB4', sky: '#BFD8EC', sand: '#EADBC6', ink: '#2B3446',
};

/** Texte lisible sur un fond donné (encre ou crème). */
function readableOn(hex: string) {
  const h = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255)
    .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.35 ? '#2B3446' : '#FFF8EE';
}

/** Classes et styles CSS d'un bloc, d'après ses réglages. */
export function blockAppearance(style: InfoBlockStyle) {
  const css: React.CSSProperties = {};
  const classes: string[] = [];
  let bg: string | null = null;
  switch (style.background) {
    case 'none': break;
    case 'card': classes.push('bg-card border border-border'); break;
    case 'custom': bg = style.color || '#FFD9BF'; css.backgroundColor = bg; break;
    case 'gradient':
      bg = style.color || '#FFD9BF';
      css.backgroundImage = `linear-gradient(${style.angle ?? 135}deg, ${style.color || '#FFD9BF'}, ${style.color2 || '#BFD8EC'})`;
      break;
    default: bg = PALETTE[style.background] || null; if (bg) css.backgroundColor = bg;
  }
  if (style.textColor) css.color = style.textColor;
  else if (bg) css.color = readableOn(bg);

  classes.push({ sm: 'text-sm', md: 'text-base', lg: 'text-lg', xl: 'text-xl' }[style.size] || 'text-base');
  classes.push({ left: 'text-left', center: 'text-center', right: 'text-right' }[style.align] || 'text-left');
  classes.push({ none: 'rounded-none', md: 'rounded-xl', xl: 'rounded-3xl', full: 'rounded-[2.5rem]' }[style.radius] || 'rounded-3xl');
  classes.push({ none: '', soft: 'shadow-md', strong: 'shadow-xl' }[style.shadow] || '');
  classes.push(`font-block-${style.font || 'nunito'}`);
  const padded = style.background !== 'none';
  return { css, className: classes.join(' '), padded };
}

/** Largeur du bloc dans la grille (6 colonnes à partir des tablettes). */
export const blockSpan = (width: InfoBlockStyle['width']) => ({
  full: 'md:col-span-6',
  'two-thirds': 'md:col-span-6 lg:col-span-4',
  half: 'md:col-span-3',
  third: 'md:col-span-3 lg:col-span-2',
}[width] || 'md:col-span-6');

const TONES = {
  info: { icon: Info, bg: '#BFD8EC' },
  success: { icon: CheckCircle2, bg: '#B9CDB4' },
  warning: { icon: AlertTriangle, bg: '#FFD9BF' },
  tip: { icon: Lightbulb, bg: '#FFF1C9' },
};

const isInternal = (url: string) => url.startsWith('/') && !url.startsWith('//');

function SmartLink({ url, className, children }: { url: string; className?: string; children: React.ReactNode }) {
  if (isInternal(url) && !url.startsWith('/uploads/')) return <Link to={url} className={className}>{children}</Link>;
  const external = /^https?:/i.test(url);
  return (
    <a href={url} className={className} {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
      {children}
    </a>
  );
}

function BlockBody({ block }: { block: InfoBlock }) {
  const c = block.content as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  switch (block.type) {
    case 'text':
      return <div className="rich-content leading-relaxed" dangerouslySetInnerHTML={{ __html: String(c.html || '') }} />;
    case 'callout': {
      const tone = TONES[(c.tone as keyof typeof TONES)] || TONES.info;
      return (
        <div className="flex gap-3 items-start">
          <tone.icon className="h-6 w-6 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="rich-content leading-relaxed flex-1" dangerouslySetInnerHTML={{ __html: String(c.html || '') }} />
        </div>
      );
    }
    case 'links':
      return (
        <ul className="space-y-2">
          {(c.items as { label: string; url: string; description?: string }[] || []).map((it, i) => (
            <li key={i}>
              <SmartLink url={it.url} className="group flex items-start gap-3 rounded-2xl px-3 py-2.5 min-h-11 hover:bg-black/5 dark:hover:bg-white/10 transition">
                <ExternalLink className="h-5 w-5 shrink-0 mt-0.5 opacity-70" aria-hidden="true" />
                <span>
                  <span className="font-semibold underline-offset-4 group-hover:underline">{it.label}</span>
                  {it.description && <span className="block text-[0.9em] opacity-80">{it.description}</span>}
                </span>
              </SmartLink>
            </li>
          ))}
        </ul>
      );
    case 'image': {
      const img = <img src={String(c.url)} alt={String(c.alt || '')} loading="lazy" className="w-full h-auto rounded-2xl" />;
      return (
        <figure>
          {c.link ? <SmartLink url={String(c.link)}>{img}</SmartLink> : img}
          {c.caption && <figcaption className="mt-2 text-[0.9em] opacity-80">{String(c.caption)}</figcaption>}
        </figure>
      );
    }
    case 'contact':
      return (
        <div className="space-y-2">
          {c.name && <p className="font-semibold text-[1.1em]">{String(c.name)}</p>}
          {c.role && <p className="opacity-80 -mt-1">{String(c.role)}</p>}
          <div className="flex flex-col gap-1">
            {c.phone && (
              <a href={`tel:${String(c.phone).replace(/[^\d+]/g, '')}`} className="inline-flex items-center gap-2 min-h-11 font-semibold hover:underline underline-offset-4">
                <Phone className="h-5 w-5" aria-hidden="true" />{String(c.phone)}
              </a>
            )}
            {c.email && (
              <a href={`mailto:${String(c.email)}`} className="inline-flex items-center gap-2 min-h-11 font-semibold hover:underline underline-offset-4 break-all">
                <Mail className="h-5 w-5 shrink-0" aria-hidden="true" />{String(c.email)}
              </a>
            )}
            {c.hours && <p className="inline-flex items-center gap-2"><Clock className="h-5 w-5" aria-hidden="true" />{String(c.hours)}</p>}
          </div>
          {c.note && <p className="opacity-80">{String(c.note)}</p>}
        </div>
      );
    case 'button':
      return (
        <SmartLink
          url={String(c.url)}
          className="inline-flex items-center gap-2 min-h-12 px-6 rounded-2xl bg-ink text-cream font-bold text-[1.05em] hover:brightness-125 transition focus:outline-none focus-visible:ring-4 focus-visible:ring-coral/40"
        >
          {String(c.label || 'Ouvrir')}<ArrowRight className="h-5 w-5" aria-hidden="true" />
        </SmartLink>
      );
    case 'divider':
      return (
        <div className="flex items-center gap-4" role="separator">
          <span className="flex-1 h-0.5 bg-current opacity-20" />
          {c.label && <span className="font-semibold opacity-80">{String(c.label)}</span>}
          <span className="flex-1 h-0.5 bg-current opacity-20" />
        </div>
      );
    default:
      return null;
  }
}

/** Un bloc d'informations, avec son style et son animation d'apparition. */
export function InfoBlockView({ block, animate = true }: { block: InfoBlock; animate?: boolean }) {
  const { ref, inView } = useInView<HTMLDivElement>();
  const style = block.style;
  const look = blockAppearance(style);
  const entrance = ['fade-up', 'fade-in', 'zoom-in', 'slide-left', 'slide-right', 'bounce-in'].includes(style.animation) ? style.animation : null;
  const loop = style.animation === 'float' ? 'cd-loop-float' : style.animation === 'pulse' ? 'cd-loop-pulse' : '';
  const animClasses = animate ? `${entrance ? `cd-anim cd-${entrance} ${inView ? 'cd-in' : ''}` : ''} ${loop}` : '';

  // Encadré : couleur du ton si le fond n'est pas choisi.
  if (block.type === 'callout' && style.background === 'card') {
    const tone = TONES[(block.content.tone as keyof typeof TONES)] || TONES.info;
    look.css.backgroundColor = tone.bg;
    look.css.color = style.textColor || '#2B3446';
    look.className = look.className.replace('bg-card border border-border', '');
  }

  return (
    <div
      ref={ref}
      className={`${look.className} ${look.padded ? 'p-5 sm:p-7' : ''} ${animClasses} h-full`}
      style={{ ...look.css, animationDelay: animate && style.delay ? `${style.delay}ms` : undefined }}
    >
      {block.title && block.type !== 'divider' && (
        <h3 className={`font-block-${style.titleFont || 'fredoka'} font-semibold text-[1.35em] leading-tight ${block.subtitle ? 'mb-1' : 'mb-3'} flex items-center gap-2 ${style.align === 'center' ? 'justify-center' : style.align === 'right' ? 'justify-end' : ''}`}>
          {style.emoji && <span aria-hidden="true">{style.emoji}</span>}
          {block.title}
        </h3>
      )}
      {block.subtitle && block.type !== 'divider' && <p className="mb-3 opacity-80 leading-snug whitespace-pre-line">{block.subtitle}</p>}
      <BlockBody block={block} />
    </div>
  );
}
