import assert from 'node:assert/strict';
import test from 'node:test';
import { buildBatchReportsProjection, findNewerPublicationVersion, getPublishedReportPdfUrl, type ReportCardProjection } from './result-reports-projection';

test('newer version warning follows the exact publication series, not another group', () => {
  const card: ReportCardProjection = { id: 'recent_0', publicationId: 'v2_A_123', kind: 'group', prefix: 'A', title: 'A001', subtitle: 'Phiếu 1', samples: ['A001'], version: 2, isStale: false };
  assert.equal(findNewerPublicationVersion(card, { version: 20, reports: { A_123: { version: 3 }, A_456: { version: 9 } } }), 3);
  assert.equal(findNewerPublicationVersion(card, { version: 20, reports: { A_123: { version: 2 }, A_456: { version: 9 } } }), null);
  assert.equal(findNewerPublicationVersion({ ...card, publicationId: 'v2' }, { version: 4 }), 4);
  assert.equal(findNewerPublicationVersion({ ...card, publicationId: 'v1_A_123' }, { reports: { A_123: { version: 3 } } }), null);
});

test('resolves each just-published PDF independently even for the same prefix and version', () => {
  const first: ReportCardProjection = {
    id: 'recent_0', kind: 'group', prefix: 'A', title: 'A001', subtitle: 'Phiếu vừa xuất 1',
    samples: ['A001'], version: 1, isStale: false,
    pdfViewUrl: 'https://drive.google.com/file/d/firstPdfFile123/preview',
  };
  const second: ReportCardProjection = {
    ...first, id: 'recent_1', title: 'A002', samples: ['A002'],
    pdfViewUrl: 'https://example.com/not-a-pdf',
    pdfUrl: 'https://drive.google.com/open?id=secondPdfFile456',
  };
  assert.equal(getPublishedReportPdfUrl({ ...first, pdfUrl: 'https://drive.google.com/open?id=otherPdfFile456' }), '');
  assert.equal(getPublishedReportPdfUrl({ ...first, pdfUrl: 'https://drive.google.com/open?id=firstPdfFile123' }), 'https://drive.google.com/file/d/firstPdfFile123/view');
  assert.equal(getPublishedReportPdfUrl(first), 'https://drive.google.com/file/d/firstPdfFile123/view');
  assert.equal(getPublishedReportPdfUrl(second), 'https://drive.google.com/file/d/secondPdfFile456/view');
  assert.equal(getPublishedReportPdfUrl({ ...second, pdfUrl: undefined, docsUrl: 'https://docs.google.com/document/d/secondDocFile456/edit' }), '');
});

test('projects real PDF coverage while excluding QC samples and marking stale reports', () => {
  const run = {
    id: 'B01',
    sampleList: ['A001', 'A002', 'B001', 'QC_SPIKE'],
    analysisResultSummary: {
      reports: {
        A_1: {
          id: 'A_1',
          prefix: 'A',
          version: 2,
          status: 'completed',
          pdfUrl: 'https://drive.google.com/file/d/abc/view',
          includedSamples: ['A001', 'A002'],
        },
        B_1: {
          id: 'B_1',
          prefix: 'B',
          version: 1,
          status: 'stale',
          pdfUrl: 'https://drive.google.com/file/d/def/view',
          includedSamples: ['B001'],
        },
      },
    },
  };

  const proj = buildBatchReportsProjection(run);
  assert.equal(proj.coverage.total, 3);
  assert.equal(proj.coverage.published, 2);
  assert.equal(proj.coverage.percent, 67);
  assert.deepEqual(proj.coverage.unpublishedSamples, ['B001']);
  assert.equal(proj.hasStaleReport, true);
  assert.equal(proj.activeCount, 1);
  assert.equal(proj.cards.length, 2);
});

test('supports legacy ALL report without includedSamples as covering all reportable samples', () => {
  const run = {
    id: 'B02',
    sampleList: ['S01', 'S02', 'QC_BLANK'],
    analysisResult: {
      pdfUrl: 'https://drive.google.com/file/d/legacy/view',
      version: 1,
    },
  };

  const proj = buildBatchReportsProjection(run);
  assert.equal(proj.coverage.total, 2);
  assert.equal(proj.coverage.published, 2);
  assert.equal(proj.coverage.percent, 100);
  assert.equal(proj.hasAnyReport, true);
  assert.equal(proj.hasStaleReport, false);
});

test('reports coverageKnown=false when run sampleList metadata is missing', () => {
  const proj = buildBatchReportsProjection({ id: 'B03' });
  assert.equal(proj.coverageKnown, false);
  assert.equal(proj.coverage.total, 0);
  assert.equal(proj.hasAnyReport, false);
});

test('multiple ALL chunks retain independent exact PDF scopes and deduplicate the latest root', () => {
  const first = 'https://drive.google.com/file/d/firstPdfFile123/view';
  const second = 'https://drive.google.com/file/d/secondPdfFile456/view';
  const projection = buildBatchReportsProjection({
    sampleList: ['A001', 'B001', 'C001', 'D001'],
    analysisResultSummary: {
      pdfUrl: second, version: 2, includedSamples: ['C001', 'D001'], allReportStatus: 'completed',
      reports: {
        ALL_1: { prefix: 'ALL', version: 1, pdfUrl: first, includedSamples: ['A001', 'B001'], status: 'completed' },
        ALL_2: { prefix: 'ALL', version: 2, pdfUrl: second, includedSamples: ['C001', 'D001'], status: 'completed' },
      },
    },
  });
  assert.equal(projection.coverage.published, 4);
  assert.equal(projection.activeCount, 2);
  assert.deepEqual(projection.cards.map(card => [card.kind, card.pdfUrl, card.samples]), [
    ['all', first, ['A001', 'B001']], ['all', second, ['C001', 'D001']],
  ]);
});
