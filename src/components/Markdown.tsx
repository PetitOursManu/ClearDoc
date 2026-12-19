import { lazy, Suspense } from 'react';

/** Chargé au premier texte à mettre en forme : l'ouverture du site n'est pas ralentie. */
const MarkdownText = lazy(() => import('@/components/MarkdownText'));

/** Texte Markdown mis en forme (réponses de Cleary) ; le texte brut s'affiche en attendant. */
export function Markdown({ children }: { children: string }) {
  return <Suspense fallback={<p className="whitespace-pre-line">{children}</p>}><MarkdownText>{children}</MarkdownText></Suspense>;
}
