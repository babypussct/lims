import { AppDatePickerComponent } from '../../shared/components/ui/date-picker/date-picker.component';
import { SpikeHistoryComponent } from './spike-history.component';
import { DatePipe } from '@angular/common';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { Request } from '../../core/models/request.model';
import { RequestHistoryPageService } from '../../core/services/request-history-page.service';
import { SpikeReaderService } from './adapters/spike-reader.service';
import { QcSpikeArchiveFlagsService } from './archive/qc-spike-archive-flags.service';
import { QcSpikeSyncService, serverReason, type ArchiveUiStatus } from './archive/qc-spike-sync.service';
import { exportQcSpikeCsv, exportQcSpikeXlsx } from './archive/qc-spike-export';
import type { RevisionEntry } from './archive/qc-spike-manifest';

@Component({
  standalone: true,
  imports: [DatePipe, SpikeHistoryComponent, AppDatePickerComponent],
  selector: 'app-spike-monitor',
  template: `
    <section class="mx-auto max-w-5xl space-y-4 p-5 text-slate-800 dark:text-slate-100">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 class="text-2xl font-semibold">Theo dõi QC Spike</h1>
          <p class="text-sm">Số liệu đã lưu trong Kết quả phân tích · Chỉ đọc</p>
        </div>
        @if (archiveMode()) {
          <div class="flex flex-wrap items-center gap-2 text-xs">
            <span class="rounded-full border px-2.5 py-1 font-medium">{{ statusLabels[archiveSync.status()] }}</span>
            @if (archiveSync.generation(); as gen) {
              <span class="rounded-full border px-2.5 py-1">Gen #{{ gen.generation }}</span>
            }
            @if (archiveSync.isSharedDeviceMode()) {
              <span class="rounded-full border px-2.5 py-1">Máy dùng chung (chỉ RAM)</span>
            }
          </div>
        }
      </div>

      @if (showAdminDriveCard()) {
        <div class="rounded-xl border border-slate-300 p-3 text-sm space-y-2">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <strong>Kết nối kho Google Drive QC Spike (Quản trị):</strong>
              @if (archiveSync.driveOAuthStatus()?.configured) {
                <span> Đã kết nối ({{ archiveSync.driveOAuthStatus()?.source === 'env' ? 'Biến môi trường' : 'Đã lưu mã hóa trên máy chủ' }})</span>
              } @else {
                <span> Chưa kết nối — bấm nút bên cạnh và đăng nhập tài khoản Google sở hữu thư mục kho.</span>
              }
            </div>
            <button type="button" [disabled]="oauthBusy()" (click)="connectDrive()">
              {{ oauthBusy() ? 'Đang chuyển tới Google…' : (archiveSync.driveOAuthStatus()?.configured ? 'Kết nối lại Google Drive' : 'Kết nối Google Drive kho QC Spike') }}
            </button>
          </div>
          @if (driveNotice()) {
            <p role="status" class="text-xs opacity-90">{{ driveNotice() }}</p>
          }
        </div>
      }

      @if (archiveMode()) {
        <div class="rounded-xl border border-slate-300 p-3 text-sm space-y-2">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <strong>Kho lịch sử QC Spike:</strong>
              @if (archiveSync.coverage(); as cov) {
                <span>
                  {{ cov.eligibleRuns }} mẻ hợp lệ / {{ cov.totalRuns }} mẻ kiểm kê
                  @if (cov.earliestDate && cov.latestDate) {
                    · Phạm vi {{ cov.earliestDate }} → {{ cov.latestDate }}
                  }
                  @if (cov.unresolvedErrors > 0) {
                    · {{ cov.unresolvedErrors }} lỗi/thiếu nguồn cần đối chiếu
                  }
                </span>
              }
            </div>
            <div class="flex flex-wrap gap-2">
              <button type="button" [disabled]="archiveSync.syncBusy()" (click)="manualSync()">
                {{ archiveSync.syncBusy() ? 'Đang đồng bộ…' : 'Đồng bộ' }}
              </button>
              <button type="button" [disabled]="!archiveSync.generation()" (click)="downloadExport('csv', false)">Xuất CSV (lọc)</button>
              <button type="button" [disabled]="!archiveSync.generation()" (click)="downloadExport('xlsx', false)">Xuất XLSX (lọc)</button>
              <button type="button" [disabled]="!archiveSync.generation()" (click)="downloadExport('xlsx', true)">Xuất toàn bộ</button>
              @if (archiveSync.canAdminSync()) {
                <button type="button" [disabled]="archiveSync.syncBusy()" (click)="adminReconcile()">Đối chiếu nguồn</button>
              }
            </div>
          </div>
          @if (archiveSync.lastSyncedAt(); as syncedAt) {
            <p class="text-xs opacity-80">Đồng bộ gần nhất: {{ syncedAt | date: 'HH:mm dd/MM/yyyy' : '+0700' }} · Hệ thống tự đồng bộ mỗi đêm</p>
          }
          @if (archiveSync.errorMessage()) {
            <p role="alert" class="text-xs text-amber-700 dark:text-amber-300">{{ archiveSync.errorMessage() }}</p>
          }
        </div>
      }

      <div class="flex flex-wrap items-end gap-3">
        <label>Từ ngày<app-date-picker #start ariaLabel="Từ ngày" /></label>
        <label>Đến ngày<app-date-picker #end ariaLabel="Đến ngày" /></label>
        @if (archiveMode()) {
          <label>Lọc SOP
            <select [value]="archiveSopFilter()" (change)="archiveSopFilter.set($any($event.target).value)">
              <option value="">Tất cả SOP</option>
              @for (sop of archiveSopOptions(); track sop.id) {
                <option [value]="sop.id">{{ sop.label }}</option>
              }
            </select>
          </label>
          <button type="button" (click)="applyArchiveFilter(start.value(), end.value())">Tổng hợp lịch sử</button>
        } @else {
          <button [disabled]="busy()" (click)="load(start.value(), end.value())">Tổng hợp lịch sử</button>
        }
      </div>

      @if (showAdminDriveCard()) {
        <div class="rounded-xl border border-slate-300 p-3 text-sm space-y-2">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <strong>Kết nối kho Google Drive QC Spike (Quản trị):</strong>
              @if (archiveSync.driveOAuthStatus()?.configured) {
                <span> Đã kết nối ({{ archiveSync.driveOAuthStatus()?.source === 'env' ? 'Biến môi trường' : 'Đã lưu mã hóa trên máy chủ' }})</span>
              } @else {
                <span> Chưa kết nối — bấm nút bên cạnh và đăng nhập tài khoản Google sở hữu thư mục kho.</span>
              }
            </div>
            <button type="button" [disabled]="oauthBusy()" (click)="connectDrive()">
              {{ oauthBusy() ? 'Đang chuyển tới Google…' : (archiveSync.driveOAuthStatus()?.configured ? 'Kết nối lại Google Drive' : 'Kết nối Google Drive kho QC Spike') }}
            </button>
          </div>
          @if (driveNotice()) {
            <p role="status" class="text-xs opacity-90">{{ driveNotice() }}</p>
          }
        </div>
      }

      @if (archiveMode()) {
        @if (archiveQuery(); as q) {
          <app-spike-history
            [runs]="archiveHistoryRuns()"
            [partial]="!q.complete"
            [refresh]="0"
            [archiveGroups]="q.groups"
            [archiveBaselineReady]="q.baselineReady"
            [archiveSummary]="archiveSummaryText()"
          />
          <div class="grid gap-3 md:grid-cols-2">
            <label>Xem hồ sơ gốc (1 mẻ/lượt · đọc trực tiếp Firestore)
              <select #archiveBatch class="w-full" [disabled]="busy()" (change)="showArchiveRun(archiveBatch.value)">
                <option value="">Chọn mẻ để kiểm tra hồ sơ gốc</option>
                @for (rec of visibleArchiveRecords(); track rec.run.id) {
                  <option [value]="rec.run.id">
                    {{ rec.run.analysisDate || 'Chưa có ngày' }} · {{ rec.run.sopName || rec.run.sopId }} · {{ rec.run.inputs.batchCode || rec.run.id }} [{{ rec.inventory }}]
                  </option>
                }
              </select>
            </label>
            <label>Truy vết lịch sử phiên bản (revision)
              <select #revBatch class="w-full" [disabled]="revBusy()" (change)="inspectRevisions(revBatch.value)">
                <option value="">Chọn mẻ để xem lịch sử phiên bản</option>
                @for (rec of visibleArchiveRecords(); track rec.run.id) {
                  <option [value]="rec.run.id">
                    {{ rec.run.analysisDate || 'Chưa có ngày' }} · {{ rec.run.inputs.batchCode || rec.run.id }}
                  </option>
                }
              </select>
            </label>
          </div>
          @if (q.records.length > archiveDisplayLimit()) {
            <button type="button" (click)="archiveDisplayLimit.set(archiveDisplayLimit() + 200)">
              Tải tiếp danh sách cục bộ ({{ visibleArchiveRecords().length }}/{{ q.records.length }})
            </button>
          }
          @if (revisions().length) {
            <div class="rounded-xl border border-slate-300 p-3 space-y-2 text-sm">
              <h2 class="font-semibold">Lịch sử phiên bản (Revision) · {{ selectedRevisionRunId() }}</h2>
              <div class="max-h-60 overflow-auto">
                <table class="w-full text-left text-xs">
                  <thead><tr><th>#</th><th>Thao tác</th><th>Trạng thái</th><th>Thời điểm</th><th>Source Rev</th><th>QC Hash</th></tr></thead>
                  <tbody>
                    @for (rev of revisions(); track rev.eventId) {
                      <tr>
                        <td>{{ rev.ordinal }}</td>
                        <td>{{ rev.operation }}</td>
                        <td>{{ rev.inventory }}</td>
                        <td>{{ rev.occurredAt | date: 'HH:mm dd/MM/yyyy' : '+0700' }}</td>
                        <td class="font-mono">{{ rev.sourceRevision || '—' }}</td>
                        <td class="font-mono">{{ (rev.qcRevision || 'TOMBSTONE').slice(0, 12) }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            </div>
          }
        }
      } @else {
        @if (runs().length) {
          <app-spike-history [runs]="runs()" [partial]="more()" [refresh]="refresh()" />
          <label>Xem riêng một mẻ
            <select #batch class="w-full" [disabled]="busy()" (change)="show(batch.value)">
              <option value="">Chọn mẻ để xem Spike</option>
              @for (run of runs(); track run.id) {
                <option [value]="run.id">{{ run.analysisDate || 'Chưa có ngày' }} · {{ run.sopName || run.sopId }} · {{ run.inputs?.['batchCode'] || run.id }}</option>
              }
            </select>
          </label>
        }
        @if (more()) {
          <button [disabled]="busy()" (click)="load(start.value(), end.value(), true)">Tải tiếp lịch sử</button>
        }
      }

      <p role="status">{{ busy() ? 'Đang tải…' : message() }}</p>
      @if (result(); as data) {
        <h2 class="font-semibold">{{ data.status === 'completed' ? 'Đã hoàn thành' : 'Bản lưu · chưa xác nhận hoàn thành' }}</h2>
        @if (data.cells.length) {
          <div class="overflow-auto">
            <table class="w-full text-left text-sm">
              <caption class="text-left pb-3">Nồng độ theo đơn vị gốc của SOP · Chưa đánh giá giới hạn</caption>
              <thead><tr><th>Mã chỉ tiêu</th><th>Cột nguồn</th><th>Spike</th></tr></thead>
              <tbody>
                @for (cell of data.cells; track cell.id) {
                  <tr><th scope="row">{{ cell.id }}</th><td>{{ cell.sourceColumn }}</td>
                    <td class="font-mono">{{ cell.value ?? reasons[cell.reason || 'MISSING'] }}</td></tr>
                }
              </tbody>
            </table>
          </div>
        } @else { <p>Chưa có dữ liệu QC_SPIKE cho biểu mẫu này.</p> }
      }
    </section>
  `,
  styles: [`
    label { display:block; min-width:0; font-size:.875rem }
    input,select,button { display:block; margin-top:.4rem; border:1px solid #94a3b8; border-radius:.5rem; padding:.6rem; background:transparent }
    option { color:#172554; background:white }
    button { background:#115e59; color:white; padding-inline:1rem }
    button:disabled { opacity:.6 }
    td,th { padding:.7rem; border-bottom:1px solid #94a3b855 }
  `],
})
export class SpikeMonitorComponent {
  private readonly history = inject(RequestHistoryPageService);
  private readonly reader = inject(SpikeReaderService);
  private readonly flags = inject(QcSpikeArchiveFlagsService);
  readonly archiveSync = inject(QcSpikeSyncService);

  readonly archiveMode = this.flags.readEnabled;
  readonly statusLabels: Record<ArchiveUiStatus, string> = {
    EMPTY: 'Chưa có dữ liệu kho',
    LOADING: 'Đang tải kho lịch sử…',
    PARTIAL: 'Một phần (có lỗi/thiếu nguồn)',
    READY: 'Sẵn sàng (đã xác minh)',
    STALE: 'Bản cục bộ (chưa làm mới)',
    OFFLINE: 'Ngoại tuyến',
    ERROR: 'Lỗi đồng bộ kho',
  };

  readonly runs = signal<Request[]>([]);
  readonly result = signal<Awaited<ReturnType<SpikeReaderService['read']>>>(null);
  readonly refresh = signal(0);
  readonly busy = signal(false);
  readonly more = signal(false);
  readonly message = signal('');
  readonly reasons = {
    MISSING: 'Chưa nhập',
    CENSORED: 'Dưới ngưỡng hoặc ND',
    NON_NUMERIC: 'Không phải số',
    CONFLICTING_LEGACY_VALUE: 'Dữ liệu cũ và mới khác nhau',
  };
  private range = '';

  // Local archive filter & inspection state (0 Firestore reads on filter changes).
  readonly archiveStart = signal('');
  readonly archiveEnd = signal('');
  readonly archiveSopFilter = signal('');
  readonly archiveDisplayLimit = signal(200);
  readonly revBusy = signal(false);
  readonly revisions = signal<RevisionEntry[]>([]);
  readonly selectedRevisionRunId = signal('');
  readonly oauthBusy = signal(false);
  readonly driveNotice = signal('');

  readonly showAdminDriveCard = computed(() => {
    if (!this.archiveSync.canAdminSync()) return false;
    const oauth = this.archiveSync.driveOAuthStatus();
    if (!oauth) return !this.archiveMode();
    return !oauth.configured || !this.archiveMode();
  });

  readonly archiveSopOptions = computed(() => {
    const gen = this.archiveSync.generation();
    if (!gen) return [];
    const map = new Map<string, string>();
    for (const r of gen.records) {
      if (!map.has(r.run.sopId)) map.set(r.run.sopId, r.run.sopName || r.run.sopId);
    }
    return [...map.entries()].map(([id, label]) => ({ id, label })).sort((a, b) => a.label.localeCompare(b.label, 'vi'));
  });

  readonly archiveQuery = computed(() => {
    const start = this.archiveStart();
    const end = this.archiveEnd();
    if (start && end && start > end) return null;
    return this.archiveSync.queryLocal({
      start: start || undefined,
      end: end || undefined,
      sopId: this.archiveSopFilter() || undefined,
    });
  });

  readonly archiveHistoryRuns = computed(() => (this.archiveQuery()?.records ?? []).map(r => r.run));
  readonly visibleArchiveRecords = computed(() => (this.archiveQuery()?.records ?? []).slice(0, this.archiveDisplayLimit()));
  readonly archiveSummaryText = computed(() => {
    const q = this.archiveQuery();
    const gen = this.archiveSync.generation();
    if (!q || !gen) return '';
    const eligible = q.records.filter(r => r.inventory === 'ELIGIBLE').length;
    const noSpike = q.records.filter(r => r.inventory === 'NO_SPIKE').length;
    const issues = q.records.filter(r => ['ERROR', 'MISSING_DETAIL', 'UNSUPPORTED_SOP'].includes(r.inventory)).length;
    return `Kho lịch sử Gen #${gen.generation}: ${eligible} mẻ hợp lệ, ${noSpike} mẻ không có Spike, ${issues} mẻ lỗi/thiếu nguồn (0 lượt đọc Firestore lịch sử).`;
  });

  constructor() {
    if (typeof window !== 'undefined' && (window.location.hash.includes('qcSpikeDriveConnected=1') || window.location.search.includes('qcSpikeDriveConnected=1'))) {
      this.driveNotice.set('Đã kết nối thành công Google Drive kho QC Spike.');
    }
    effect(() => {
      if (this.archiveMode()) {
        void this.archiveSync.loadAndRefresh(false);
      }
    });
    effect(() => {
      if (this.archiveSync.canAdminSync()) {
        void this.archiveSync.checkAdminStatus();
      }
    });
  }

  async connectDrive() {
    this.oauthBusy.set(true);
    this.driveNotice.set('');
    try {
      const authUrl = await this.archiveSync.connectDriveArchive('/#/qc-spike');
      if (typeof window !== 'undefined') window.location.assign(authUrl);
    } catch (error) {
      this.driveNotice.set(error instanceof Error ? error.message : 'Không khởi tạo được kết nối Google Drive.');
      this.oauthBusy.set(false);
    }
  }

  applyArchiveFilter(start: string, end: string) {
    this.result.set(null);
    if (start && end && start > end) {
      this.message.set('Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.');
      return;
    }
    this.message.set('');
    this.archiveStart.set(start);
    this.archiveEnd.set(end);
    this.archiveDisplayLimit.set(200);
  }

  async manualSync() {
    this.message.set('');
    try {
      const msg = await this.archiveSync.triggerManualSync();
      this.message.set(msg);
    } catch {
      this.message.set('Không đồng bộ được kho lịch sử QC Spike.');
    }
  }

  async adminReconcile() {
    this.message.set('');
    try {
      const res = await this.archiveSync.triggerAdminReconcile('all');
      this.message.set(`Đã đối chiếu nguồn: ${String(res['status'] ?? 'OK')} (drift: ${String(res['driftCount'] ?? 0)}).`);
    } catch (error) {
      this.message.set(`Không thực hiện được đối chiếu nguồn. ${serverReason(error)}`.trim());
    }
  }

  downloadExport(format: 'csv' | 'xlsx', fullArchive: boolean) {
    const gen = this.archiveSync.generation();
    if (!gen) return;
    const filter = fullArchive ? {} : {
      start: this.archiveStart() || undefined,
      end: this.archiveEnd() || undefined,
      sopId: this.archiveSopFilter() || undefined,
    };
    const stamp = new Date().toISOString().slice(0, 10);
    if (format === 'csv') {
      const { csv } = exportQcSpikeCsv(gen, filter);
      this.triggerBrowserDownload(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `qc-spike-g${gen.generation}-${stamp}.csv`);
    } else {
      const { bytes } = exportQcSpikeXlsx(gen, filter);
      const copy = new Uint8Array(bytes);
      this.triggerBrowserDownload(
        new Blob([copy], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
        `qc-spike-g${gen.generation}-${stamp}.xlsx`,
      );
    }
  }

  private triggerBrowserDownload(blob: Blob, filename: string) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async showArchiveRun(id: string) {
    this.result.set(null);
    this.message.set('');
    const rec = this.archiveSync.getRecordById(id);
    if (!rec) return;
    this.busy.set(true);
    try {
      // Explicit drill-down reads at most 1 document pair from Firestore with telemetry phase 'qc-source'.
      const data = await this.reader.read(rec.run as unknown as Request, 'qc-source');
      this.result.set(data);
      if (!data) this.message.set('Hồ sơ nguồn không còn tồn tại hoặc không đọc được trên Firestore.');
    } catch (error) {
      this.message.set(error instanceof Error && error.message === 'UNSUPPORTED_SOP'
        ? 'Chưa nhận diện được cấu hình SOP của mẻ.'
        : 'Không thể đối chiếu hồ sơ nguồn với mẻ đã chọn.');
    } finally {
      this.busy.set(false);
    }
  }

  async inspectRevisions(id: string) {
    this.revisions.set([]);
    this.selectedRevisionRunId.set(id);
    if (!id) return;
    this.revBusy.set(true);
    try {
      const items = await this.archiveSync.loadRevisions(id);
      this.revisions.set(items);
      if (!items.length) this.message.set('Chưa có lịch sử phiên bản capture nào cho mẻ này.');
    } catch {
      this.message.set('Không tải được lịch sử phiên bản của mẻ.');
    } finally {
      this.revBusy.set(false);
    }
  }

  async load(start: string, end: string, more = false) {
    const range = start + '/' + end;
    more = more && this.range === range;
    if (!more) {
      this.refresh.update(value => value + 1);
      this.runs.set([]);
      this.result.set(null);
      this.more.set(false);
    }
    if (start && end && start > end) {
      this.message.set('Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.');
      return;
    }
    this.busy.set(true);
    try {
      let page = await this.history.load(start, end, more, !more, 'analysisDate', 'qc-history');
      // Each page reads at most 24 requests per date shape.
      for (let i = 1; !page.complete && i < 4; i++) {
        page = await this.history.load(start, end, true, false, 'analysisDate', 'qc-history');
      }
      this.range = range;
      this.runs.set(page.items);
      this.more.set(!page.complete);
      this.message.set(page.items.length ? '' : 'Không tìm thấy mẻ trong khoảng ngày này.');
    } catch {
      this.message.set('Không tải được danh sách mẻ. Hãy thử lại.');
    } finally { this.busy.set(false); }
  }

  async show(id: string) {
    this.result.set(null);
    this.message.set('');
    const run = this.runs().find(item => item.id === id);
    if (!run) return;
    this.busy.set(true);
    try {
      const data = await this.reader.read(run);
      this.result.set(data);
      if (!data) this.message.set('Không đọc được kết quả đã lưu.');
    } catch (error) {
      this.message.set(error instanceof Error && error.message === 'UNSUPPORTED_SOP'
        ? 'Chưa nhận diện được cấu hình SOP của mẻ.' : 'Không thể đối chiếu kết quả với mẻ đã chọn.');
    } finally { this.busy.set(false); }
  }
}
