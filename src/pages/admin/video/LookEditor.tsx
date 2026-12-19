import { ReactNode } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { VideoLook } from './look';
import { LogoFields, LookPreview, StyleFields, TextFields } from './LookFields';

/**
 * Apparence d'une vidéo précise, avec son aperçu : la même à la création et dans la
 * fenêtre « Modifier », pour que tout choix existe aux deux endroits.
 */
export function LookEditor({ look, set, id, watermarkUrl, title, extra, stickyClass = 'lg:top-24' }: {
  look: VideoLook;
  set: (fields: Partial<VideoLook>) => void;
  /** Préfixe des identifiants des champs. */
  id: string;
  watermarkUrl: string | null;
  /** Titre montré dans l'aperçu. */
  title?: string;
  /** Onglet de plus (les sections, dans la fenêtre « Modifier »). */
  extra?: { label: string; content: ReactNode };
  /** Distance du haut quand l'aperçu suit le défilement. */
  stickyClass?: string;
}) {
  return (
    <div className="grid lg:grid-cols-[minmax(0,1fr)_20rem] gap-5 items-start">
      <Tabs defaultValue="texte" className="min-w-0">
        <TabsList className="h-auto flex-wrap justify-start gap-1">
          <TabsTrigger value="texte" className="min-h-9">Texte et logo</TabsTrigger>
          <TabsTrigger value="style" className="min-h-9">Style</TabsTrigger>
          {extra && <TabsTrigger value="extra" className="min-h-9">{extra.label}</TabsTrigger>}
        </TabsList>
        <TabsContent value="texte" className="pt-4 space-y-6">
          <TextFields look={look} set={set} id={id} hasLogo={Boolean(watermarkUrl)} />
          {watermarkUrl ? <LogoFields look={look} set={set} id={id} /> : <p className="text-sm text-muted-foreground">Aucun logo : ajoutez-en un dans l’onglet « Apparence ».</p>}
        </TabsContent>
        <TabsContent value="style" className="pt-4"><StyleFields look={look} set={set} id={id} /></TabsContent>
        {extra && <TabsContent value="extra" className="pt-4">{extra.content}</TabsContent>}
      </Tabs>
      <div className={`order-first lg:order-none lg:sticky ${stickyClass} space-y-2`}>
        <LookPreview look={look} watermarkUrl={watermarkUrl} title={title} />
        <p className="text-xs text-muted-foreground text-center">Aperçu de la mise en page, avec un texte d’exemple</p>
      </div>
    </div>
  );
}
