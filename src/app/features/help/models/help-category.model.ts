import type { PermissionCode } from '../../../core/auth/permission-catalog';

export type HelpVisibility = 'public' | 'authenticated' | 'restricted';

export type HelpCategoryAccent =
  | 'fuchsia'
  | 'indigo'
  | 'emerald'
  | 'amber'
  | 'sky'
  | 'teal'
  | 'slate';

export interface HelpCategory {
  id: string;
  slug: string;
  title: string;
  description: string;
  icon: string;
  illustration?: string;
  illustrationAlt?: string;
  accent: HelpCategoryAccent;
  visibility: HelpVisibility;
  requiredPermissions?: readonly PermissionCode[];
  denyStandardAuditMode?: boolean;
  /** Wording for a standards-only account, which sees only part of the category. */
  standardsAccount?: { title: string; description: string };
  order: number;
}
