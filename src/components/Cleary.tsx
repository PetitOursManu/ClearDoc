/** Humeurs de Cleary : les sprites envoyés dans l'admin (phase 6) les remplacent. */
export type ClearyMood = 'smile' | 'talk' | 'think' | 'confused' | 'happy';

interface ClearyProps {
  className?: string;
  mood?: ClearyMood;
  /** Image de l'humeur, si l'admin a envoyé des sprites ; sinon le dessin intégré. */
  sprite?: string | null;
  title?: string;
}

/** Cleary, la mascotte de ClearDoc : une petite fiche de paie souriante. */
export function Cleary({ className = 'h-12 w-10', mood = 'smile', sprite, title = 'Cleary, la mascotte de ClearDoc' }: ClearyProps) {
  if (sprite) return <img src={sprite} alt={title} className={`${className} object-contain`} draggable={false} />;

  const eyesY = mood === 'think' ? 48 : 52;
  const mouth = {
    smile: <path d="M44 72 q12 10 24 0" fill="none" stroke="#2B3446" strokeWidth="4" />,
    happy: <path d="M42 70 q14 16 28 0 z" fill="#E8744F" stroke="#2B3446" strokeWidth="4" />,
    talk: <path d="M46 72 q10 12 20 0 q-10 5 -20 0z" fill="#E8744F" stroke="#2B3446" strokeWidth="4" />,
    think: <path d="M46 74 h20" fill="none" stroke="#2B3446" strokeWidth="4" />,
    confused: <path d="M44 76 q6 -6 12 0 q6 6 12 0" fill="none" stroke="#2B3446" strokeWidth="4" />,
  }[mood];

  return (
    <svg viewBox="0 0 112 132" className={className} role="img" aria-label={title}>
      <g strokeLinecap="round" strokeLinejoin="round">
        <path d="M14 10 h62 l22 22 v90 a6 6 0 0 1 -6 6 h-78 a6 6 0 0 1 -6 -6 v-106 a6 6 0 0 1 6 -6z" fill="#FFFFFF" stroke="#2B3446" strokeWidth="4" />
        <path d="M76 10 v18 a4 4 0 0 0 4 4 h18" fill="#FFD9BF" stroke="#2B3446" strokeWidth="4" />
        <path d="M24 96 h42 M24 106 h56 M24 116 h34" stroke="#EADBC6" strokeWidth="5" />
        <circle cx="40" cy={eyesY} r="7" fill="#2B3446" />
        <circle cx="72" cy={eyesY} r="7" fill="#2B3446" />
        <circle cx="42.5" cy={eyesY - 2.5} r="2.2" fill="#FFFFFF" />
        <circle cx="74.5" cy={eyesY - 2.5} r="2.2" fill="#FFFFFF" />
        {mood === 'confused' && <path d="M32 38 l14 -4 M66 34 l14 4" stroke="#2B3446" strokeWidth="3.5" />}
        {mood === 'think' && <circle cx="94" cy="18" r="5" fill="#BFD8EC" stroke="#2B3446" strokeWidth="2.5" />}
        <circle cx="30" cy="66" r="5" fill="#FFD9BF" />
        <circle cx="82" cy="66" r="5" fill="#FFD9BF" />
        {mouth}
      </g>
    </svg>
  );
}
