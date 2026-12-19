import { cn } from '@/lib/utils';

const LOGO_URL = 'https://i.postimg.cc/YCNJPVd6/Clear-Doc.png';

/**
 * Le logo de ClearDoc, sur fond blanc (il est noir : il reste lisible en mode sombre).
 * À ne pas confondre avec Cleary, la mascotte de l'assistant, qui ne sert jamais de logo.
 */
export function ClearDocLogo({ className, alt = '' }: { className?: string; alt?: string }) {
  return (
    <span className={cn('shrink-0 grid place-items-center rounded-2xl bg-white shadow-sm ring-1 ring-sand', className)}>
      <img src={LOGO_URL} alt={alt} className="w-[70%] h-auto object-contain" />
    </span>
  );
}
