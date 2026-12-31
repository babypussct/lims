import { Injectable, computed, inject } from '@angular/core';
import { AuthService } from '../../../core/services/auth.service';
import { StateService } from '../../../core/services/state.service';
import type { HelpArticleMeta } from '../models/help-article.model';
import type { HelpCategory } from '../models/help-category.model';
import {
  canViewHelpArticle,
  filterAccessibleArticles,
  filterAccessibleCategories,
  type HelpAccessContext,
} from './help-access.utils';

export {
  canViewHelpArticle,
  canViewHelpCategory,
  canViewHelpTarget,
  filterAccessibleArticles,
  filterAccessibleCategories,
  type HelpAccessContext,
} from './help-access.utils';

@Injectable({ providedIn: 'root' })
export class HelpAccessService {
  private readonly auth = inject(AuthService);
  private readonly state = inject(StateService);

  readonly context = computed<HelpAccessContext>(() => {
    const user = this.state.currentUser();
    const isAuthenticated = Boolean(user && user.role !== 'pending');
    const isAdmin = this.state.isAdmin();
    const isStandardAuditMode = this.auth.isStandardAuditMode();

    return {
      isAuthenticated,
      isAdmin,
      isStandardAuditMode,
      isStandardsAccount: this.auth.isStandardsAccount(),
      hasPermission: (permission: string) => this.auth.hasPermission(permission),
    };
  });

  canViewArticle(article: HelpArticleMeta): boolean {
    return canViewHelpArticle(article, this.context());
  }

  filterArticles<T extends HelpArticleMeta>(articles: readonly T[]): T[] {
    return filterAccessibleArticles(articles, this.context());
  }

  filterCategories(
    categories: readonly HelpCategory[],
    articles: readonly HelpArticleMeta[],
  ): HelpCategory[] {
    return filterAccessibleCategories(categories, articles, this.context());
  }
}
