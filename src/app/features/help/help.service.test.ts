import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PERMISSIONS } from '../../core/auth/permission-catalog';
import { HELP_ARTICLE_INDEX, HELP_CATEGORIES } from './content/help-index.content';
import { PUBLIC_AUTH_ARTICLE_BODIES } from './content/public-auth.content';
import { PUBLIC_PWA_FAQ_ARTICLE_BODIES } from './content/public-pwa-faq.content';
import { WORKSPACE_ARTICLE_BODIES } from './content/workspace.content';
import { OPERATIONS_ARTICLE_BODIES } from './content/operations.content';
import { STORAGE_ADMIN_ARTICLE_BODIES } from './content/storage-admin.content';
import {
  filterAccessibleArticles,
  filterAccessibleCategories,
  type HelpAccessContext,
} from './services/help-access.utils';
import {
  matchContextHelpArticles,
  searchHelpArticles,
} from './services/help-search.service';
import { StaticHelpRepository } from './repositories/static-help.repository';

const PUBLIC_CONTEXT: HelpAccessContext = {
  isAuthenticated: false,
  isAdmin: false,
  isStandardAuditMode: false,
  hasPermission: () => false,
};

function staffContext(permissions: readonly string[], isStandardAuditMode = false): HelpAccessContext {
  const permSet = new Set(permissions);
  return {
    isAuthenticated: true,
    isAdmin: false,
    isStandardAuditMode,
    hasPermission: (code) => permSet.has(code),
  };
}

const ADMIN_CONTEXT: HelpAccessContext = {
  isAuthenticated: true,
  isAdmin: true,
  isStandardAuditMode: false,
  hasPermission: () => true,
};

describe('Help Center content integrity, RBAC filtering, Vietnamese search, and contextual matching', () => {
  it('keeps implementation details out of reader-facing content and tables aligned', () => {
    const check = (value: unknown, owner: string): void => {
      if (typeof value === 'string') {
        assert.doesNotMatch(value, /(?:^|[\s(])\/[a-z][\w-]*|\b[a-z]+_[a-z_]+\b|\b[A-Z]+-\d{3}\b|\b(?:sidebar|cache|Firestore|Firebase|RBAC|API|localhost|\d+px)\b/i, owner + ': ' + value);
      } else if (Array.isArray(value)) {
        for (const child of value) check(child, owner);
      } else if (value && typeof value === 'object') {
        for (const [key, child] of Object.entries(value)) {
          if (!['id', 'route', 'icon', 'type', 'src'].includes(key)) check(child, owner);
        }
      }
    };
    for (const category of HELP_CATEGORIES) check([category.title, category.description], category.id);
    for (const article of HELP_ARTICLE_INDEX) check([article.title, article.summary], article.id);
    for (const group of [PUBLIC_AUTH_ARTICLE_BODIES, PUBLIC_PWA_FAQ_ARTICLE_BODIES, WORKSPACE_ARTICLE_BODIES, OPERATIONS_ARTICLE_BODIES, STORAGE_ADMIN_ARTICLE_BODIES]) {
      for (const [id, blocks] of Object.entries(group)) {
        check(blocks, id);
        for (const block of blocks) {
          if (block.type === 'table') {
            for (const row of block.rows) assert.equal(row.length, block.headers.length, id);
          }
        }
      }
    }
  });

  it('maintains complete, unique metadata and non-empty structured blocks for every indexed article', () => {
    const categoryIds = new Set(HELP_CATEGORIES.map((c) => c.id));
    const articleIds = new Set<string>();
    const slugs = new Set<string>();
    const allBodies = {
      ...PUBLIC_AUTH_ARTICLE_BODIES,
      ...PUBLIC_PWA_FAQ_ARTICLE_BODIES,
      ...WORKSPACE_ARTICLE_BODIES,
      ...OPERATIONS_ARTICLE_BODIES,
      ...STORAGE_ADMIN_ARTICLE_BODIES,
    };

    for (const meta of HELP_ARTICLE_INDEX) {
      assert.ok(!articleIds.has(meta.id), `Duplicate article id: ${meta.id}`);
      assert.ok(!slugs.has(meta.slug), `Duplicate article slug: ${meta.slug}`);
      articleIds.add(meta.id);
      slugs.add(meta.slug);

      assert.ok(categoryIds.has(meta.categoryId), `Unknown categoryId ${meta.categoryId} on ${meta.id}`);
      assert.ok(meta.keywords.length > 0, `Article ${meta.id} must define search keywords`);
      assert.ok(meta.applicableVersion, `Article ${meta.id} must define applicableVersion`);

      const blocks = allBodies[meta.id];
      assert.ok(Array.isArray(blocks) && blocks.length > 0, `Article ${meta.id} must have non-empty content blocks`);
    }

    for (const meta of HELP_ARTICLE_INDEX) {
      for (const relatedId of meta.relatedArticleIds ?? []) {
        assert.ok(articleIds.has(relatedId), `Article ${meta.id} references unknown relatedArticleId ${relatedId}`);
      }
    }
  });

  it('strictly restricts unauthenticated access to public guides only', () => {
    const publicArticles = filterAccessibleArticles(HELP_ARTICLE_INDEX, PUBLIC_CONTEXT);
    const publicCategories = filterAccessibleCategories(HELP_CATEGORIES, HELP_ARTICLE_INDEX, PUBLIC_CONTEXT);

    assert.equal(publicArticles.length, 14, 'Expected 14 public onboarding/PWA/FAQ guides');
    assert.ok(publicArticles.every((a) => a.visibility === 'public'));
    assert.deepEqual(
      publicCategories.map((c) => c.id),
      ['getting-started', 'pwa-install', 'faq-troubleshooting'],
    );
  });

  it('filters operational guides by real LIMS permissions and Standard Audit mode', () => {
    const analystCtx = staffContext([
      PERMISSIONS.SOP_VIEW,
      PERMISSIONS.INVENTORY_VIEW,
      PERMISSIONS.STANDARD_VIEW,
      PERMISSIONS.STANDARD_REQUEST,
    ]);
    const analystIds = new Set(
      filterAccessibleArticles(HELP_ARTICLE_INDEX, analystCtx).map((a) => a.id),
    );

    assert.ok(analystIds.has('AUTH-001'));
    assert.ok(analystIds.has('HOME-001'));
    assert.ok(analystIds.has('OPS-002'), 'SOP_VIEW grants results guide');
    assert.ok(analystIds.has('INV-001'), 'INVENTORY_VIEW grants inventory guide');
    assert.ok(analystIds.has('STD-001'), 'STANDARD_VIEW grants standards guide');
    assert.ok(analystIds.has('STD-002'), 'STANDARD_REQUEST grants standard requests guide');
    assert.ok(!analystIds.has('OPS-001'), 'Missing BATCH_RUN hides smart-batch guide');
    assert.ok(!analystIds.has('RPT-001'), 'Missing REPORT_VIEW hides reporting guide');
    assert.ok(!analystIds.has('ADM-001'), 'Missing admin permissions hides admin guide');

    // Standard Audit mode: sees STD-001, denied STD-002
    const auditCtx = staffContext([PERMISSIONS.STANDARD_AUDIT_VIEW], true);
    const auditIds = new Set(
      filterAccessibleArticles(HELP_ARTICLE_INDEX, auditCtx).map((a) => a.id),
    );
    assert.ok(auditIds.has('STD-001'), 'Audit mode can view standards lookup guide');
    assert.ok(!auditIds.has('STD-002'), 'Audit mode must hide standard requests/usage guide');

    // Manager sees all published guides
    const adminArticles = filterAccessibleArticles(HELP_ARTICLE_INDEX, ADMIN_CONTEXT);
    assert.equal(adminArticles.length, HELP_ARTICLE_INDEX.length);
  });

  it('supports Vietnamese diacritic-insensitive search, synonyms, abbreviations, and scope isolation', () => {
    const allAdminArticles = filterAccessibleArticles(HELP_ARTICLE_INDEX, ADMIN_CONTEXT);
    const publicArticles = filterAccessibleArticles(HELP_ARTICLE_INDEX, PUBLIC_CONTEXT);

    const expectations: readonly [string, string][] = [
      ['dang nhap', 'AUTH-001'],
      ['quet qr', 'AUTH-004'],
      ['cai app', 'PWA-001'],
      ['iphone', 'PWA-003'],
      ['quen mat khau', 'AUTH-006'],
      ['nhap kq', 'OPS-002'],
      ['ton kho', 'INV-001'],
      ['SOP', 'OPS-006'],
      ['cap nhat phien ban', 'PWA-005'],
      ['khong vao duoc', 'FAQ-002'],
    ];

    for (const [query, expectedId] of expectations) {
      const results = searchHelpArticles(allAdminArticles, query, 5);
      assert.ok(results.length > 0, `Query "${query}" should return at least one result`);
      assert.ok(
        results.slice(0, 3).some((r) => r.article.id === expectedId),
        `Query "${query}" expected ${expectedId} in top 3, got: ${results.slice(0, 3).map((r) => r.article.id).join(', ')}`,
      );
    }

    // Scope isolation: unauthenticated search must not return operational articles
    const unauthResults = searchHelpArticles(publicArticles, 'nhap kq', 5);
    assert.ok(unauthResults.every((r) => r.article.visibility === 'public'));
  });

  it('matches contextual help articles for active LIMS routes', () => {
    const adminArticles = filterAccessibleArticles(HELP_ARTICLE_INDEX, ADMIN_CONTEXT);

    assert.equal(matchContextHelpArticles(adminArticles, '/results/batch-2026-01')[0]?.id, 'OPS-002');
    assert.equal(matchContextHelpArticles(adminArticles, '/smart-batch')[0]?.id, 'OPS-001');
    assert.equal(matchContextHelpArticles(adminArticles, '/inventory?tab=low')[0]?.id, 'INV-001');
    assert.equal(matchContextHelpArticles(adminArticles, '/standards/std-99')[0]?.id, 'STD-001');
    assert.equal(matchContextHelpArticles(adminArticles, '/dashboard')[0]?.id, 'HOME-001');
    assert.equal(matchContextHelpArticles(adminArticles, '/settings/access/users')[0]?.id, 'ADM-001');
  });

  it('loads lazy article bodies cleanly through StaticHelpRepository without Firestore', async () => {
    const repo = new StaticHelpRepository();
    const article = await repo.getArticleBySlug('dang-nhap-bang-ma-qr');

    assert.ok(article);
    assert.equal(article.id, 'AUTH-004');
    assert.ok(article.blocks.some((b) => b.type === 'steps'));
    assert.ok(article.blocks.some((b) => b.type === 'warning'));

    const missing = await repo.getArticleBySlug('slug-khong-ton-tai');
    assert.equal(missing, null);
  });
});
