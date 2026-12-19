import { Link } from 'react-router-dom';
import Markdown, { Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';

const LINK = 'font-semibold underline underline-offset-4 break-words';

/**
 * Réponse de Cleary mise en forme. Le HTML écrit par le modèle reste du texte, les
 * images sont ignorées (elles chargeraient une adresse choisie par le modèle) et les
 * adresses dangereuses sont retirées par react-markdown.
 */
const components: Components = {
  p: ({ children }) => <p className="whitespace-pre-line">{children}</p>,
  a: ({ href, children }) => {
    if (!href) return <>{children}</>;
    if (/^\/(?!\/)/.test(href)) return <Link to={href} className={LINK}>{children}</Link>;
    return <a href={href} target="_blank" rel="noopener noreferrer" className={LINK}>{children}</a>;
  },
  ul: ({ children }) => <ul className="list-disc pl-5 space-y-1">{children}</ul>,
  ol: ({ children, start }) => <ol start={start} className="list-decimal pl-5 space-y-1">{children}</ol>,
  h1: ({ children }) => <p className="font-display text-lg font-semibold">{children}</p>,
  h2: ({ children }) => <p className="font-display text-lg font-semibold">{children}</p>,
  h3: ({ children }) => <p className="font-semibold">{children}</p>,
  h4: ({ children }) => <p className="font-semibold">{children}</p>,
  blockquote: ({ children }) => <blockquote className="border-l-4 border-coral/50 pl-3">{children}</blockquote>,
  code: ({ children }) => <code className="rounded bg-background/70 px-1 py-0.5 text-[0.92em]">{children}</code>,
  pre: ({ children }) => <pre className="overflow-x-auto rounded-xl bg-background/70 p-3 text-sm">{children}</pre>,
  hr: () => <hr className="border-sand dark:border-border" />,
  table: ({ children }) => <div className="overflow-x-auto"><table className="w-full text-sm border-collapse">{children}</table></div>,
  th: ({ children }) => <th className="border border-sand dark:border-border px-2 py-1 text-left font-semibold">{children}</th>,
  td: ({ children }) => <td className="border border-sand dark:border-border px-2 py-1 align-top">{children}</td>,
};

export default function MarkdownText({ children }: { children: string }) {
  return (
    <div className="space-y-2.5">
      <Markdown remarkPlugins={[remarkGfm]} components={components} disallowedElements={['img']} unwrapDisallowed>{children}</Markdown>
    </div>
  );
}
