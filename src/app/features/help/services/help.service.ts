import { Injectable, computed, inject, signal } from '@angular/core';
import { HELP_REPOSITORY, HelpRepository } from '../repositories/help.repository';
import { StaticHelpRepository } from '../repositories/static-help.repository';
import { HelpAccessService } from './help-access.service';
import { HelpSearchService, type HelpSearchResult } from './help-search.service';
import type { HelpArticle, HelpArticleMeta } from '../models/help-article.model';
import type { HelpCategory } from '../models/help-category.model';

@Injectable({ providedIn: 'root' })
export class HelpService {
  private readonly repository: HelpRepository =
    inject(HELP_REPOSITORY, { optional: true }) ?? inject(StaticHelpRepository);
  private readonly access = inject(HelpAccessService);
  private readonly searchService = inject(HelpSearchService);

  private readonly rawCategories = signal<readonly HelpCategory[]>([]);
  private readonly rawArticles = signal<readonly HelpArticleMeta[]>([]);
  readonly isLoaded = signal(false);
  readonly isLoading = signal(false);

  private loadPromise: Promise<void> | null = null;

  readonly isAuthenticated = computed(() => this.access.context().isAuthenticated);

  readonly visibleArticles = computed(() =>
    this.access.filterArticles(this.rawArticles()),
  );

  readonly visibleCategories = computed(() =>
    this.access.filterCategories(this.rawCategories(), this.rawArticles()),
  );

  readonly featuredArticles = computed(() => {
    const articles = this.visibleArticles();
    const isAuth = this.isAuthenticated();
    const featured = articles.filter((article) => article.featured);

    if (!isAuth) {
      return featured.slice(0, 6);
    }

    // Signed-in users see workspace + core operational highlights first, followed by public essentials
    const prioritized = [
      ...featured.filter((article) => article.visibility !== 'public'),
      ...featured.filter((article) => article.visibility === 'public'),
    ];
    return prioritized.slice(0, 6);
  });

  async ensureLoaded(): Promise<void> {
    if (this.isLoaded()) return;
    if (this.loadPromise) return this.loadPromise;

    this.isLoading.set(true);
    this.loadPromise = Promise.all([
      this.repository.getCategories(),
      this.repository.getArticleIndex(),
    ])
      .then(([categories, articles]) => {
        this.rawCategories.set(categories);
        this.rawArticles.set(articles);
        this.isLoaded.set(true);
      })
      .finally(() => {
        this.isLoading.set(false);
        this.loadPromise = null;
      });

    return this.loadPromise;
  }

  search(query: string, limit = 10): HelpSearchResult[] {
    return this.searchService.search(this.visibleArticles(), query, limit);
  }

  getArticlesByCategory(categoryId: string): HelpArticleMeta[] {
    return this.visibleArticles().filter((article) => article.categoryId === categoryId);
  }

  getCategoryBySlug(slug: string): HelpCategory | undefined {
    return this.visibleCategories().find((category) => category.slug === slug);
  }

  getCategoryById(id: string): HelpCategory | undefined {
    return this.visibleCategories().find((category) => category.id === id);
  }

  getContextArticles(url: string): HelpArticleMeta[] {
    const matched = this.searchService.matchForRoute(this.visibleArticles(), url);
    if (matched.length > 0) return matched;
    return this.featuredArticles();
  }

  getRelatedArticles(article: HelpArticleMeta): HelpArticleMeta[] {
    const visible = this.visibleArticles();
    const byId = new Map(visible.map((item) => [item.id, item]));
    const explicit = (article.relatedArticleIds ?? [])
      .map((id) => byId.get(id))
      .filter((item): item is HelpArticleMeta => Boolean(item && item.id !== article.id));

    if (explicit.length >= 3) return explicit.slice(0, 4);

    const sameCategory = visible.filter(
      (item) =>
        item.categoryId === article.categoryId &&
        item.id !== article.id &&
        !explicit.some((existing) => existing.id === item.id),
    );
    return [...explicit, ...sameCategory].slice(0, 4);
  }

  getAdjacentArticles(article: HelpArticleMeta): {
    prev: HelpArticleMeta | null;
    next: HelpArticleMeta | null;
  } {
    const siblings = this.getArticlesByCategory(article.categoryId);
    const index = siblings.findIndex((item) => item.id === article.id);
    if (index < 0) return { prev: null, next: null };
    return {
      prev: index > 0 ? siblings[index - 1] : null,
      next: index < siblings.length - 1 ? siblings[index + 1] : null,
    };
  }

  async loadArticleBySlug(slug: string): Promise<{
    status: 'ok' | 'not-found' | 'auth-required' | 'forbidden';
    article: HelpArticle | null;
  }> {
    await this.ensureLoaded();
    const meta = this.rawArticles().find((item) => item.slug === slug);
    if (!meta || meta.status !== 'published') {
      return { status: 'not-found', article: null };
    }

    if (!this.access.canViewArticle(meta)) {
      return {
        status: this.isAuthenticated() ? 'forbidden' : 'auth-required',
        article: null,
      };
    }

    const article = await this.repository.getArticleBySlug(slug);
    if (!article) return { status: 'not-found', article: null };
    // The public sign-in link would send an authenticated reader to their workspace.
    if (this.isAuthenticated()) {
      const blocks = article.blocks.filter(block => block.type !== 'action' || block.route !== '/');
      return { status: 'ok', article: { ...article, blocks } };
    }
    return { status: 'ok', article };
  }
}
