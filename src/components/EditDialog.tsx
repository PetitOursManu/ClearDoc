import { useState, useEffect } from 'react';
import { Video, Trash2, Loader2 } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RichTextEditor } from '@/components/RichTextEditor';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { DialogError } from '@/components/DialogError';
import { PayslipItem } from '@/types/payslip';
import { Category } from '@/types/category';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import { useStructure } from '@/contexts/StructureContext';
import { getCategories, deleteVideo } from '@/config/apiConfig';

const COMMON = '__common__';

const fallbackCategories: Category[] = [
  { id: 'salaire', title: 'Salaire' },
  { id: 'cotisations', title: 'Cotisations' },
  { id: 'net', title: 'Net' },
  { id: 'employeur', title: 'Employeur' },
  { id: 'autres', title: 'Autres' },
];

interface EditDialogProps {
  item: PayslipItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Une erreur lancée ici s'affiche dans la fenêtre, qui reste ouverte. */
  onSave: (item: PayslipItem) => void | Promise<void>;
  onVideoDeleted?: (id: string) => void;
}

export function EditDialog({ item, open, onOpenChange, onSave, onVideoDeleted }: EditDialogProps) {
  const { t } = useLanguage();
  const { isFullAdmin, canManage } = useAuth();
  const { structures } = useStructure();
  const manageable = structures.filter(s => canManage(s.id));
  const [categories, setCategories] = useState<Category[]>(fallbackCategories);
  const [editedItem, setEditedItem] = useState<PayslipItem | null>(null);
  const [deletingVideo, setDeletingVideo] = useState(false);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setSaveError(null);
      getCategories()
        .then(data => {
          if (data?.categories && Array.isArray(data.categories)) {
            setCategories(data.categories);
          }
        })
        .catch(() => {});
    }
  }, [open]);

  useEffect(() => {
    if (item) {
      setEditedItem({ ...item });
    }
  }, [item]);

  const handleSave = async () => {
    if (!editedItem) return;
    setSaving(true);
    setSaveError(null);
    try {
      await onSave(editedItem);
      onOpenChange(false);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Enregistrement impossible');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteVideo = async () => {
    if (!editedItem?.id) return;
    if (!window.confirm('Supprimer la vidéo de cette fiche ? Cette action est irréversible.')) return;
    setDeletingVideo(true);
    setVideoError(null);
    try {
      await deleteVideo(editedItem.id);
      setEditedItem({ ...editedItem, videoUrl: '' });
      onVideoDeleted?.(editedItem.id);
    } catch (err) {
      setVideoError(err instanceof Error ? err.message : 'Erreur lors de la suppression');
    } finally {
      setDeletingVideo(false);
    }
  };

  if (!editedItem) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t('edit.title')}</DialogTitle>
          <DialogDescription>
            {t('edit.description')}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-6 py-4">
          <div className="space-y-2">
            <Label htmlFor="title">{t('edit.field.title')}</Label>
            <Input
              id="title"
              value={editedItem.title}
              onChange={(e) =>
                setEditedItem({ ...editedItem, title: e.target.value })
              }
            />
          </div>
          
          {(isFullAdmin || manageable.length > 0) && (
            <div className="space-y-2">
              <Label htmlFor="structure">Visible par</Label>
              <Select
                value={editedItem.structureId ?? COMMON}
                onValueChange={(value) =>
                  setEditedItem({ ...editedItem, structureId: value === COMMON ? null : value })
                }
              >
                <SelectTrigger id="structure">
                  <SelectValue placeholder="Choisir" />
                </SelectTrigger>
                <SelectContent>
                  {isFullAdmin && <SelectItem value={COMMON}>Toutes les structures (explication commune)</SelectItem>}
                  {manageable.map((s) => (
                    <SelectItem key={s.id} value={s.id}>Seulement {s.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="category">{t('edit.field.category')}</Label>
            <Select
              value={editedItem.category}
              onValueChange={(value) =>
                setEditedItem({
                  ...editedItem,
                  category: value
                })
              }
            >
              <SelectTrigger id="category">
                <SelectValue placeholder={t('edit.field.categoryPlaceholder')} />
              </SelectTrigger>
              <SelectContent>
                {categories.map((cat) => (
                  <SelectItem key={cat.id} value={cat.id}>
                    {cat.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="imageUrl">{t('edit.field.imageUrl')}</Label>
            <Input
              id="imageUrl"
              value={editedItem.imageUrl}
              onChange={(e) =>
                setEditedItem({ ...editedItem, imageUrl: e.target.value })
              }
              placeholder={t('edit.field.imageUrlPlaceholder')}
            />
            {editedItem.imageUrl && (
              <div className="mt-2 rounded-lg overflow-hidden border">
                <img
                  src={editedItem.imageUrl}
                  alt={t('edit.field.imagePreview')}
                  className="w-full h-48 object-cover"
                  onError={(e) => {
                    (e.target as HTMLImageElement).src =
                      'https://images.pexels.com/photos/6863332/pexels-photo-6863332.jpeg?auto=compress&cs=tinysrgb&w=800';
                  }}
                />
              </div>
            )}
          </div>
          
          {editedItem.videoUrl && (
            <div className="space-y-2">
              <Label className="flex items-center gap-2">
                <Video className="h-4 w-4" />
                Vidéo explicative
              </Label>
              <div className="rounded-lg overflow-hidden border">
                <video controls className="w-full max-h-56 bg-black">
                  <source src={editedItem.videoUrl} type="video/mp4" />
                </video>
              </div>
              {videoError && <p className="text-sm text-red-600 dark:text-red-400">{videoError}</p>}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleDeleteVideo}
                disabled={deletingVideo}
                className="gap-2 text-red-600 hover:text-red-700 dark:text-red-400"
              >
                {deletingVideo ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                Supprimer la vidéo
              </Button>
            </div>
          )}

          <div className="space-y-2">
            <Label>{t('edit.field.description')}</Label>
            <RichTextEditor
              content={editedItem.description}
              onChange={(html) => setEditedItem({ ...editedItem, description: html })}
              placeholder={t('edit.field.description')}
            />
          </div>
        </div>
        <DialogError message={saveError} />
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('edit.button.cancel')}
          </Button>
          <Button onClick={handleSave} disabled={saving} className="gap-2">
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            {t('edit.button.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
