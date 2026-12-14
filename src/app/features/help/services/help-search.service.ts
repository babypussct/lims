import { Injectable } from '@angular/core';
import { normalizeVietnameseSearchText } from '../../../core/layout/navigation.config';
import type { HelpArticleMeta } from '../models/help-article.model';

/**
 * Common laboratory and LIMS search synonyms / abbreviations.
 * Keys and expansions are normalized ASCII Vietnamese terms.
 */
const HELP_QUERY_SYNONYMS: Readonly<Record<string, readonly string[]>> = {
  kq: ['ket qua'],
  'nhap kq': ['nhap ket qua'],
  'tra cuu kq': ['tra cuu ket qua'],
  app: ['ung dung', 'pwa'],
  'cai app': ['cai dat ung dung', 'pwa'],
  qr: ['ma qr', 'quet qr'],
  pass: ['mat khau'],
  mk: ['mat khau'],
  'quen mk': ['quen mat khau', 'khoi phuc mat khau'],
  login: ['dang nhap'],
  logout: ['dang xuat'],
  chuan: ['chat chuan'],
  'ton kho': ['kho hoa chat', 'ton kho'],
  'pha che': ['chuan bi dung dich', 'cong thuc'],
  'khong vao duoc': ['loi truy cap', 'su co'],
  'bi khoa': ['cho phe duyet', 'khong co quyen'],
  'phien ban': ['cap nhat', 'nhat ky cap nhat'],
  iphone: ['ios', 'iphone', 'ipad'],
  mac: ['macos', 'safari'],
  win: ['windows'],
};

export interface HelpSearchResult {
  article: HelpArticleMeta;
  score: number;
  matchedIn: 'title' | 'alias' | 'keyword' | 'summary' | 'code';
}

function expandNormalizedQuery(normalizedQuery: string): string[] {
  const variants = new Set<string>([normalizedQuery]);
  for (const [abbr, expansions] of Object.entries(HELP_QUERY_SYNONYMS)) {
    if (normalizedQuery === abbr || normalizedQuery.includes(abbr)) {
      for (const expansion of expansions) {
        variants.add(normalizedQuery.replace(abbr, expansion));
        variants.add(expansion);
      }
    }
  }
  return Array.from(variants).filter(Boolean);
}

export function searchHelpArticles(
  articles: readonly HelpArticleMeta[],
  rawQuery: string,
  limit = 12,
): HelpSearchResult[] {
  const normalizedQuery = normalizeVietnameseSearchText(rawQuery);
  if (!normalizedQuery) return [];

  const queryVariants = expandNormalizedQuery(normalizedQuery);
  const queryTokens = normalizedQuery.split(/\s+/).filter((token) => token.length > 0);
  const expandedTokens = Array.from(
    new Set(
      queryVariants.flatMap((variant) => variant.split(/\s+/).filter((token) => token.length > 0)),
    ),
  );

  const results: HelpSearchResult[] = [];

  for (const article of articles) {
    const title = normalizeVietnameseSearchText(article.title);
    const summary = normalizeVietnameseSearchText(article.summary);
    const id = normalizeVietnameseSearchText(article.id);
    const aliases = (article.aliases ?? []).map(normalizeVietnameseSearchText);
    const keywords = article.keywords.map(normalizeVietnameseSearchText);
    const haystack = [title, summary, id, ...aliases, ...keywords].join(' ');

    let score = 0;
    let matchedIn: HelpSearchResult['matchedIn'] = 'summary';

    if (id === normalizedQuery) {
      score += 140;
      matchedIn = 'code';
    } else if (id.includes(normalizedQuery)) {
      score += 85;
      matchedIn = 'code';
    }

    for (const variant of queryVariants) {
      const weight = variant === normalizedQuery ? 1 : 0.82;
      if (title === variant) {
        score = Math.max(score, Math.round(130 * weight));
        matchedIn = 'title';
      } else if (title.startsWith(variant)) {
        score = Math.max(score, Math.round(115 * weight));
        matchedIn = 'title';
      } else if (title.includes(variant)) {
        score = Math.max(score, Math.round(95 * weight));
        matchedIn = 'title';
      }

      if (aliases.some((alias) => alias === variant)) {
        const aliasScore = Math.round(118 * weight);
        if (aliasScore > score) matchedIn = 'alias';
        score = Math.max(score, aliasScore);
      } else if (aliases.some((alias) => alias.includes(variant))) {
        const aliasScore = Math.round(88 * weight);
        if (aliasScore > score) matchedIn = 'alias';
        score = Math.max(score, aliasScore);
      }

      if (keywords.some((keyword) => keyword === variant || keyword.includes(variant))) {
        const keywordScore = Math.round(74 * weight);
        if (keywordScore > score) matchedIn = 'keyword';
        score = Math.max(score, keywordScore);
      }

      if (summary.includes(variant)) {
        const summaryScore = Math.round(52 * weight);
        if (summaryScore > score) matchedIn = 'summary';
        score = Math.max(score, summaryScore);
      }
    }

    // Token-level match: requires all raw tokens OR all tokens of at least one synonym variant.
    const matchesAllRawTokens =
      queryTokens.length > 1 && queryTokens.every((token) => haystack.includes(token));
    const matchesExpandedVariant =
      queryVariants.some((variant) => {
        const tokens = variant.split(/\s+/).filter(Boolean);
        return tokens.length > 0 && tokens.every((token) => haystack.includes(token));
      });

    if (matchesAllRawTokens || matchesExpandedVariant) {
      const titleTokenHits = expandedTokens.filter((token) => title.includes(token)).length;
      const keywordTokenHits = expandedTokens.filter((token) =>
        keywords.some((keyword) => keyword.includes(token)) ||
        aliases.some((alias) => alias.includes(token)),
      ).length;
      const tokenScore = 40 + titleTokenHits * 18 + keywordTokenHits * 10;
      if (tokenScore > score) {
        score = tokenScore;
        matchedIn = titleTokenHits > 0 ? 'title' : keywordTokenHits > 0 ? 'keyword' : 'summary';
      }
    }

    if (score > 0) {
      if (article.featured) score += 3;
      results.push({ article, score, matchedIn });
    }
  }

  return results
    .sort((a, b) => b.score - a.score || a.article.order - b.article.order)
    .slice(0, limit);
}

/**
 * Normalizes a router URL (e.g. `/results/abc?tab=1#top` -> `/results/abc`)
 * and matches accessible help articles whose `contextRoutes` apply to the screen.
 */
export function matchContextHelpArticles(
  articles: readonly HelpArticleMeta[],
  rawUrl: string,
): HelpArticleMeta[] {
  const cleanPath = (rawUrl || '/')
    .replace(/^#/, '')
    .split(/[?#]/)[0]
    .replace(/\/+$/, '') || '/';

  const firstSegment = '/' + (cleanPath.replace(/^\//, '').split('/')[0] || '');

  const scored: { article: HelpArticleMeta; specificity: number }[] = [];

  for (const article of articles) {
    const routes = article.contextRoutes ?? [];
    let best = 0;

    for (const pattern of routes) {
      const normalizedPattern = pattern.replace(/\/+$/, '') || '/';
      if (normalizedPattern === cleanPath) {
        best = Math.max(best, 100);
      } else if (cleanPath.startsWith(normalizedPattern + '/')) {
        best = Math.max(best, 80 + normalizedPattern.length);
      } else if (normalizedPattern === firstSegment && firstSegment !== '/') {
        best = Math.max(best, 60);
      }
    }

    if (best > 0) {
      scored.push({ article, specificity: best });
    }
  }

  return scored
    .sort((a, b) => b.specificity - a.specificity || a.article.order - b.article.order)
    .map((entry) => entry.article);
}

@Injectable({ providedIn: 'root' })
export class HelpSearchService {
  search(
    articles: readonly HelpArticleMeta[],
    query: string,
    limit = 12,
  ): HelpSearchResult[] {
    return searchHelpArticles(articles, query, limit);
  }

  matchForRoute(articles: readonly HelpArticleMeta[], url: string): HelpArticleMeta[] {
    return matchContextHelpArticles(articles, url);
  }
}
