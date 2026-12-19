import { cn } from '@/lib/utils';
import { useStructure } from '@/contexts/StructureContext';
import { Structure } from '@/config/apiConfig';

/** Vignette d'une structure : son logo, sinon son image, sinon une pastille de sa couleur. */
export function StructureThumb({ structure, tint }: { structure: Structure | null; tint: string }) {
  if (structure?.logoUrl) return <img src={structure.logoUrl} alt="" className="h-7 w-7 shrink-0 rounded-lg bg-white object-contain p-0.5" />;
  if (structure?.imageUrl) return <img src={structure.imageUrl} alt="" className="h-7 w-7 shrink-0 rounded-lg object-cover" />;
  return <span className="h-3 w-3 rounded-full shrink-0 border border-ink/10" style={{ backgroundColor: tint }} />;
}

/** Bandeau avec l'image de la structure choisie ; rien si elle n'en a pas. */
export function StructureBanner({ className }: { className?: string }) {
  const { selected } = useStructure();
  if (!selected?.imageUrl) return null;
  return (
    <div className={cn('relative h-36 sm:h-48 rounded-3xl overflow-hidden', className)}>
      <img src={selected.imageUrl} alt="" className="h-full w-full object-cover" />
      <p className="absolute left-3 bottom-3 sm:left-4 sm:bottom-4 max-w-[calc(100%-1.5rem)] flex items-center gap-2 rounded-2xl bg-background/95 px-3 py-2 font-display text-lg sm:text-xl font-semibold">
        {selected.logoUrl && <img src={selected.logoUrl} alt="" className="h-7 w-7 shrink-0 rounded-lg bg-white object-contain p-0.5" />}
        <span className="truncate">{selected.name}</span>
      </p>
    </div>
  );
}
