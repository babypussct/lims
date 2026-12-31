import { canAccessNavigationTarget } from '../../../core/layout/navigation.config';
import type { HelpArticleMeta } from '../models/help-article.model';
import type { HelpCategory, HelpVisibility } from '../models/help-category.model';
import type { PermissionCode } from '../../../core/auth/permission-catalog';

export interface HelpAccessContext {
  isAuthenticated: boolean;
  isAdmin: boolean;
  isStandardAuditMode: boolean;
  isStandardsAccount?: boolean;
  hasPermission: (permission: string) => boolean;
}

export function canViewHelpTarget(
  target: {
    visibility: HelpVisibility;
    requiredPermissions?: readonly PermissionCode[];
    denyStandardAuditMode?: boolean;
    standardsAccount?: unknown;
  },
  context: HelpAccessContext,
): boolean {
  if (target.visibility === 'public') return true;
  if (!context.isAuthenticated) return false;
  if (context.isStandardsAccount && !target.standardsAccount) return false;
  if (target.visibility === 'authenticated') {
    if (target.denyStandardAuditMode && context.isStandardAuditMode && !context.isAdmin) {
      return false;
    }
    return true;
  }

  return canAccessNavigationTarget(
    target.requiredPermissions,
    target.denyStandardAuditMode,
    context,
  );
}

export function canViewHelpArticle(
  article: HelpArticleMeta,
  context: HelpAccessContext,
): boolean {
  if (article.status !== 'published') return false;
  return canViewHelpTarget(article, context);
}

export function canViewHelpCategory(
  category: HelpCategory,
  context: HelpAccessContext,
  accessibleArticles?: readonly HelpArticleMeta[],
): boolean {
  if (!canViewHelpTarget(category, context)) return false;
  if (accessibleArticles) {
    return accessibleArticles.some((article) => article.categoryId === category.id);
  }
  return true;
}

export function filterAccessibleArticles<T extends HelpArticleMeta>(
  articles: readonly T[],
  context: HelpAccessContext,
): T[] {
  return articles
    .filter((article) => canViewHelpArticle(article, context))
    .sort((a, b) => a.order - b.order);
}

export function filterAccessibleCategories(
  categories: readonly HelpCategory[],
  articles: readonly HelpArticleMeta[],
  context: HelpAccessContext,
): HelpCategory[] {
  const visibleArticles = filterAccessibleArticles(articles, context);
  return categories
    .filter((category) => canViewHelpCategory(category, context, visibleArticles))
    .map((category) => context.isStandardsAccount && category.standardsAccount
      ? { ...category, ...category.standardsAccount }
      : category)
    .sort((a, b) => a.order - b.order);
}
