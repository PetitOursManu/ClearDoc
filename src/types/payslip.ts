export interface PayslipItem {
  id: string;
  title: string;
  description: string;
  imageUrl: string;
  videoUrl?: string;
  category: string;
  keywords: string[];
  /** Structure propre à cette explication ; vide = commune à toutes. */
  structureId?: string | null;
  /** Vue admin : le compte peut la modifier. */
  editable?: boolean;
}
