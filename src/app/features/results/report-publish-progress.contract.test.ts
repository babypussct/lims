import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('report publication progress integration', () => {
  it('shows five real stages, indefinite motion, elapsed time and actionable failure', () => {
    const modal = read('./components/report-publish-progress-modal.component.ts');
    for (const label of ['Đang chuẩn bị dữ liệu', 'Đang gửi yêu cầu đến GAS', 'Đang xử lý và chờ phản hồi PDF', 'Đã nhận PDF', 'Xuất bản thành công']) {
      assert.ok(modal.includes(label));
    }
    assert.match(modal, /report-progress-indeterminate/);
    assert.match(modal, /elapsedLabel/);
    assert.doesNotMatch(modal, /aria-valuenow|% hoàn thành/);
    assert.match(modal, /closeDisabled\]="state\(\) === 'working'"/);
    assert.match(modal, /retry\.emit\(\)/);
  });

  it('guards duplicate submits and retries from the failed chunk', () => {
    const source = read('./result-entry.component.ts');
    const template = read('./result-entry.component.html');
    assert.match(template, /<app-report-publish-progress-modal\b/);
    assert.match(source, /if \(this\.isPublishing\(\)\) return;/);
    assert.match(source, /this\.startPublishProgress\(retryFromChunkIndex\)/);
    assert.match(source, /for \(let chunkIndex = retryFromChunkIndex; chunkIndex < chunks\.length; chunkIndex\+\+\)/);
    assert.match(source, /this\.publishRetryChunkIndex = chunkIndex/);
    assert.match(source, /this\.stopPublishElapsedTimer\(\)/);
  });

  it('freezes all chunk payloads before the first request and opens a valid result after publishing finishes', () => {
    const source = read('./result-entry.component.ts');
    const publish = source.slice(source.indexOf('  async triggerPublishReport('), source.indexOf('  closePreflightModal('));
    assert.ok(publish.indexOf('this.publishPlan = {') < publish.indexOf('await this.resultService.publishReport('));
    assert.ok(publish.includes('const plan = savedPlan || this.publishPlan!'));
    assert.ok(publish.includes('savedPlan.signature !== signature'));
    assert.ok(publish.includes('JSON.parse(JSON.stringify(payload))'));
    assert.ok(publish.indexOf('this.isPublishing.set(false);') < publish.indexOf('this.previewPublishedPdf(report.id)'));
    assert.match(publish, /recentPublishedReports\(\)\.find\(card => !!getPublishedReportPdfUrl\(card\)\)/);
  });

  it('uses the PDF modal list and existing bulk preparation with serializable navigation', () => {
    const modal = read('../../shared/components/print-preview-modal/print-preview-modal.component.ts');
    const service = read('../../core/services/print.service.ts');
    assert.match(modal, /<details[\s\S]*Danh sách/);
    assert.match(modal, /<app-report-bulk-print[^>]*\[inline\]="true"[^>]*label="In tất cả"/);
    assert.match(service, /publication: this\.publicationPreview\(\) \|\| undefined/);
    assert.match(service, /publication\?\.cards\?\.\[position - 1\]/);
    assert.match(service, /getPublishedReportPdfUrl\(card\)/);
  });

  it('tracks GAS request/receipt and applies a finite HTTP response timeout', () => {
    const resultService = read('./services/result.service.ts');
    const reportService = read('../../core/services/report.service.ts');
    assert.match(resultService, /onProgress\?\.\('sending'\)/);
    assert.match(resultService, /onProgress\?\.\('waiting'\)/);
    assert.match(resultService, /onProgress\?\.\('received'\)/);
    assert.match(reportService, /timeout\(\{ first: this\.reportResponseTimeoutMs \}\)/);
    assert.match(reportService, /error instanceof TimeoutError/);
  });

  it('opens the exact selected publication in the shared PDF modal and returns to the chooser', () => {
    const modal = read('./components/report-publish-progress-modal.component.ts');
    const source = read('./result-entry.component.ts');
    const template = read('./result-entry.component.html');
    const handler = source.slice(source.indexOf('  previewPublishedPdf('), source.indexOf('  onDraftChanged('));
    assert.match(modal, /preview\.emit\(report\.id\)/);
    assert.match(modal, /report\.title/);
    assert.match(modal, /report\.version/);
    assert.match(template, /\[reports\]="recentPublishedReports\(\)"/);
    assert.match(template, /\(preview\)="previewPublishedPdf\(\$event\)"/);
    assert.match(template, /publishProgressOpen\(\).*printService\.isPreviewPdfOpen\(\)/);
    assert.match(handler, /find\(card => card\.id === reportId\)/);
    assert.match(handler, /getPublishedReportPdfUrl\(report\)/);
    assert.match(handler, /this\.printService\.openPdfPreview\(/);
    assert.doesNotMatch(handler, /activeFilter|isPdfPaneOpen|closePublishProgress/);
  });
});
