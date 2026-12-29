import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

function read(relativePath: string): string {
  return readFileSync(new URL(relativePath, import.meta.url), 'utf8');
}

describe('documents shared UI primitive integration', () => {
  it('uses shared page, toolbar, button and empty/skeleton primitives on the documents browser', () => {
    const component = read('./documents.component.ts');

    assert.match(component, /AppButtonComponent/);
    assert.match(component, /AppEmptyStateComponent/);
    assert.match(component, /AppPageHeaderComponent/);
    assert.match(component, /AppToolbarComponent/);
    assert.match(component, /SkeletonComponent/);
    assert.match(component, /<app-page-header\b/);
    assert.match(component, /title="Phiếu giao nhận mẫu"/);
    assert.match(component, /<app-toolbar\b/);
    assert.match(component, /toolbarSearch/);
    assert.match(component, /toolbarActions/);
    assert.match(component, /<app-button\b[^>]*emptyStateActions/);
    assert.match(component, /<app-empty-state\b/);
    assert.match(component, /<app-skeleton\b/);
    assert.match(component, /@defer \(when store\.previewItem\(\) !== null\)/);
    assert.match(component, /@loading \(after 100ms; minimum 200ms\)/);
    assert.match(component, /class="absolute inset-0 z-\[100\]/);

    // Spatial anchor, borderless header, and soft-ui-segmented control
    assert.match(component, /class="[^"]*p-4 md:p-6[^"]*"/);
    assert.match(component, /class="[^"]*soft-ui-segmented[^"]*"/);
    assert.match(component, /hidden sm:inline-flex/);
    assert.doesNotMatch(component, /<app-page-header[^>]*border/);
    assert.doesNotMatch(component, /<app-page-header[^>]*shadow/);
  });

  it('keeps document preview as an explicit fullscreen viewer boundary', () => {
    const preview = read('./document-preview-modal.component.ts');

    assert.match(preview, /document-preview-overlay fixed inset-0 z-\[100\]/);
    assert.match(preview, /role="dialog"/);
    assert.match(preview, /aria-modal="true"/);
    assert.match(preview, /aria-labelledby="document-preview-title"/);
    assert.match(preview, /@HostListener\('document:keydown'/);
    assert.match(preview, /event\.key === 'Escape'/);
    assert.match(preview, /event\.key !== 'Tab'/);
    assert.match(preview, /document\.fullscreenElement/);
    assert.match(preview, /this\.previousFocus\?\.focus\(\)/);
    assert.doesNotMatch(preview, /AppModalShellComponent/);
    assert.doesNotMatch(preview, /<app-modal-shell\b/);
  });

  it('never spends Firestore quota: no Firestore, LIMS proxy or signed-in download in the module', () => {
    const folder = new URL('./', import.meta.url);
    const sources = readdirSync(folder).filter(name => name.endsWith('.ts') && !name.endsWith('.test.ts'));
    assert.ok(sources.includes('public-drive.service.ts'));
    for (const name of sources) {
      const source = read('./' + name);
      assert.doesNotMatch(source, /firebase|onSnapshot|getDocs?\(/i, name);
      assert.doesNotMatch(source, /['"`]\/api\//, name);
      assert.doesNotMatch(source, /\.downloadFile\(/, name);
    }
  });

  it('loads the PDF, Excel and grid libraries only when they are needed', () => {
    const preview = read('./document-preview-modal.component.ts');
    assert.equal(preview.match(/@defer \(when previewBlob\(\) !== null; prefetch on immediate\)/g)?.length, 2);
    // Any other mention of the classes puts them back into the shared download.
    assert.equal(preview.match(/ExcelDocumentViewerComponent/g)?.length, 2);
    assert.equal(preview.match(/PdfDocumentViewerComponent/g)?.length, 2);
    assert.doesNotMatch(read('./documents.component.ts'), /ag-grid/);
  });
});
