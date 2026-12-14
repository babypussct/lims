import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

function read(relativePath: string): string {
  return readFileSync(new URL(relativePath, import.meta.url), 'utf8');
}

describe('Help Center architecture, lazy loading, public shell, and accessibility contracts', () => {
  it('wires /help as a lazy-loaded public-capable route and defers the contextual drawer', () => {
    const routes = read('../../app.routes.ts');
    const appComponent = read('../../app.component.ts');
    const contextService = read('./services/help-context.service.ts');

    assert.match(routes, /path:\s*'help'[\s\S]*?loadChildren:\s*\(\)\s*=>\s*import\('\.\/features\/help\/help\.routes'\)/);
    assert.match(appComponent, /url\.startsWith\('\/help'\)/);
    assert.match(appComponent, /@defer\s*\(when helpContext\.isOpen\(\)\)[\s\S]*?<app-help-context-drawer>/);

    // Keep HelpContextService free of content/repository imports so initial/login bundle stays lean
    assert.doesNotMatch(contextService, /content\//);
    assert.doesNotMatch(contextService, /repository/i);
  });

  it('reuses AppModalShell drawer placement for contextual help without custom fullscreen overlays', () => {
    const drawer = read('./components/help-context-drawer.component.ts');
    const modalShell = read('../../shared/components/ui/modal-shell/modal-shell.component.ts');
    const modalA11y = read('../../shared/directives/modal-a11y.directive.ts');
    const renderer = read('./components/help-article-content.component.ts');

    assert.match(drawer, /<app-modal-shell[\s\S]*?placement="drawer"/);
    assert.doesNotMatch(drawer, /fixed[^\n]*inset-0/);
    assert.match(drawer, /\[compact\]="true"/, 'Drawer must render illustrations in compact height mode');
    assert.match(modalShell, /placement\s*=\s*input<AppModalPlacement>\('center'\)/);
    assert.match(drawer, /openInlineArticle\(/, 'Drawer must support inline reading to preserve unsaved form state');
    assert.match(modalA11y, /event\.key === 'Escape'[\s\S]*?event\.stopPropagation\(\)/, 'Escape inside nested zoom modal must not also close the parent Help drawer');
    assert.match(renderer, /markImageFailed\(/, 'Help article images must handle load failures gracefully without leaking paths');
  });

  it('exposes the contextual ? button on AppHeader and Help Center link in profile menu', () => {
    const header = read('../../core/layout/app-header.component.ts');
    const navConfig = read('../../core/layout/navigation.config.ts');

    assert.match(header, /openContextualHelp\(\)/);
    assert.match(header, /fa-circle-question/);
    assert.match(header, /Trung tâm hướng dẫn/);
    assert.match(navConfig, /'help':\s*'Trung tâm hướng dẫn'/);
  });

  it('keeps internal article identifiers out of the rendered help views', () => {
    for (const view of ['pages/help-center', 'pages/help-category', 'pages/help-article', 'components/help-search', 'components/help-context-drawer']) {
      assert.doesNotMatch(read('./' + view + '.component.ts'), /\{\{[^}]*\.(?:id|revision|slug|route|permissions)\s*\}\}/);
    }
  });

  it('keeps Help shells Soft UI compliant, dark-mode safe, and hash-routing safe', () => {
    const shell = read('./components/help-shell.component.ts');
    const toc = read('./components/help-table-of-contents.component.ts');
    const renderer = read('./components/help-article-content.component.ts');

    assert.match(shell, /<app-page-header\b/);
    assert.doesNotMatch(shell, /<app-page-header[^>]*border/);
    assert.doesNotMatch(shell, /<app-page-header[^>]*shadow/);
    assert.equal((shell.match(/<ng-content\b/g) ?? []).length, 1, 'HelpShellComponent must keep a single default <ng-content> slot so Angular projects content in both public and authenticated states');
    assert.match(shell, /dark:/);

    // Must scroll via DOM API instead of hash href so HashLocationStrategy routes stay intact
    assert.match(toc, /scrollIntoView\(/);
    assert.doesNotMatch(toc, /href="#/);

    // Must render structured blocks without innerHTML
    assert.doesNotMatch(renderer, /\[innerHTML\]|innerHTML/);
  });
});
