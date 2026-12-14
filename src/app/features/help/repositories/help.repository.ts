import { InjectionToken } from '@angular/core';
import type { HelpArticle, HelpArticleMeta } from '../models/help-article.model';
import type { HelpCategory } from '../models/help-category.model';

/**
 * Data source abstraction for the LIMS Help Center.
 *
 * MVP uses `StaticHelpRepository` (lazy-loaded structured content chunks).
 * Future phases can plug in `FirestoreHelpRepository` or a composite repository
 * combining static public docs with permission-gated Firestore articles.
 */
export abstract class HelpRepository {
  abstract getCategories(): Promise<readonly HelpCategory[]>;
  abstract getArticleIndex(): Promise<readonly HelpArticleMeta[]>;
  abstract getArticleBySlug(slug: string): Promise<HelpArticle | null>;
  abstract getArticlesByIds(ids: readonly string[]): Promise<readonly HelpArticle[]>;
}

export const HELP_REPOSITORY = new InjectionToken<HelpRepository>('HELP_REPOSITORY');
