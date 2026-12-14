import { Injectable } from '@angular/core';
import { HelpRepository } from './help.repository';
import type { HelpArticle, HelpArticleMeta, HelpContentChunkId } from '../models/help-article.model';
import type { HelpCategory } from '../models/help-category.model';
import type { HelpContentBlock } from '../models/help-content-block.model';

type ArticleBodyMap = Readonly<Record<string, readonly HelpContentBlock[]>>;

/**
 * Static lazy-loaded Help Repository.
 *
 * - Zero Firestore queries.
 * - Metadata index loads on demand when the Help Center or Contextual Drawer opens.
 * - Full article block content is split into category chunks and loaded lazily only
 *   when a user opens an article in that chunk, then cached in memory.
 */
@Injectable({ providedIn: 'root' })
export class StaticHelpRepository extends HelpRepository {
  private indexPromise: Promise<{
    categories: readonly HelpCategory[];
    articles: readonly HelpArticleMeta[];
  }> | null = null;

  private readonly chunkCache = new Map<HelpContentChunkId, Promise<ArticleBodyMap>>();

  private loadIndex() {
    if (!this.indexPromise) {
      this.indexPromise = import('../content/help-index.content').then((module) => ({
        categories: module.HELP_CATEGORIES,
        articles: module.HELP_ARTICLE_INDEX,
      }));
    }
    return this.indexPromise;
  }

  private loadChunk(chunkId: HelpContentChunkId): Promise<ArticleBodyMap> {
    const cached = this.chunkCache.get(chunkId);
    if (cached) return cached;

    let loader: Promise<ArticleBodyMap>;
    switch (chunkId) {
      case 'public-auth':
        loader = import('../content/public-auth.content').then((m) => m.PUBLIC_AUTH_ARTICLE_BODIES);
        break;
      case 'public-pwa-faq':
        loader = import('../content/public-pwa-faq.content').then((m) => m.PUBLIC_PWA_FAQ_ARTICLE_BODIES);
        break;
      case 'workspace':
        loader = import('../content/workspace.content').then((m) => m.WORKSPACE_ARTICLE_BODIES);
        break;
      case 'operations':
        loader = import('../content/operations.content').then((m) => m.OPERATIONS_ARTICLE_BODIES);
        break;
      case 'storage-admin':
        loader = import('../content/storage-admin.content').then((m) => m.STORAGE_ADMIN_ARTICLE_BODIES);
        break;
    }

    this.chunkCache.set(chunkId, loader);
    return loader;
  }

  async getCategories(): Promise<readonly HelpCategory[]> {
    const index = await this.loadIndex();
    return index.categories;
  }

  async getArticleIndex(): Promise<readonly HelpArticleMeta[]> {
    const index = await this.loadIndex();
    return index.articles;
  }

  async getArticleBySlug(slug: string): Promise<HelpArticle | null> {
    const index = await this.loadIndex();
    const meta = index.articles.find((article) => article.slug === slug);
    if (!meta) return null;

    const bodies = await this.loadChunk(meta.chunkId);
    const blocks = bodies[meta.id] ?? [];
    return { ...meta, blocks };
  }

  async getArticlesByIds(ids: readonly string[]): Promise<readonly HelpArticle[]> {
    if (ids.length === 0) return [];
    const index = await this.loadIndex();
    const metas = ids
      .map((id) => index.articles.find((article) => article.id === id))
      .filter((article): article is HelpArticleMeta => Boolean(article));

    const uniqueChunks = Array.from(new Set(metas.map((meta) => meta.chunkId)));
    const loadedChunks = await Promise.all(
      uniqueChunks.map(async (chunkId) => [chunkId, await this.loadChunk(chunkId)] as const),
    );
    const chunkMap = new Map<HelpContentChunkId, ArticleBodyMap>(loadedChunks);

    return metas.map((meta) => ({
      ...meta,
      blocks: chunkMap.get(meta.chunkId)?.[meta.id] ?? [],
    }));
  }
}
