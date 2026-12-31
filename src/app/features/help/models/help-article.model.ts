import type { PermissionCode } from '../../../core/auth/permission-catalog';
import type { HelpVisibility } from './help-category.model';
import type { HelpContentBlock } from './help-content-block.model';

export type HelpArticleStatus = 'draft' | 'published' | 'archived';

export type HelpContentChunkId =
  | 'public-auth'
  | 'public-pwa-faq'
  | 'workspace'
  | 'operations'
  | 'storage-admin';

/**
 * Lightweight article metadata used for indexing, Vietnamese search,
 * category listings, and contextual matching without loading full article bodies.
 */
export interface HelpArticleMeta {
  id: string;
  slug: string;
  title: string;
  summary: string;
  icon?: string;
  categoryId: string;
  moduleId?: string;
  chunkId: HelpContentChunkId;
  visibility: HelpVisibility;
  requiredPermissions?: readonly PermissionCode[];
  denyStandardAuditMode?: boolean;
  /** Also shown to a standards-only account. Unmarked signed-in articles stay hidden from it. */
  standardsAccount?: boolean;
  keywords: readonly string[];
  aliases?: readonly string[];
  relatedArticleIds?: readonly string[];
  contextRoutes?: readonly string[];
  order: number;
  featured?: boolean;
  status: HelpArticleStatus;
  revision: number;
  applicableVersion?: string;
  createdAt: string;
  updatedAt: string;
}

export interface HelpArticle extends HelpArticleMeta {
  blocks: readonly HelpContentBlock[];
}
