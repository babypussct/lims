import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  effect,
  ElementRef,
  inject,
  viewChild,
} from '@angular/core';
import { CommonModule, DatePipe } from '@angular/common';
import {
  AppButtonComponent,
  AppEmptyStateComponent,
  AppUiProgressComponent,
} from '../../../shared/components/ui';
import { SkeletonComponent } from '../../../shared/components/skeleton/skeleton.component';
import { ResultExplorerFacade } from '../result-explorer.facade';
import { DatePresetKey, formatVnDateDisplay } from '../result-explorer.utils';

@Component({
  selector: 'app-explorer-list-pane',
  standalone: true,
  imports: [
    CommonModule,
    DatePipe,
    AppButtonComponent,
    AppEmptyStateComponent,
    AppUiProgressComponent,
    SkeletonComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (facade.mode() === 'batches') {
      @if (!facade.batchConfirmed()) {
        <!-- Zero-State (0 list reads) -->
        <section class="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div class="mx-auto max-w-2xl space-y-4">
            @if (facade.batchError()) {
              <div role="alert" class="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-200">
                <i class="fa-solid fa-circle-exclamation mt-0.5 shrink-0 text-rose-500" aria-hidden="true"></i>
                <span>{{ facade.batchError() }}</span>
              </div>
            }
            <div class="flex items-start gap-3.5">
              <div class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-300">
                <i class="fa-solid fa-layer-group text-base" aria-hidden="true"></i>
              </div>
              <div class="min-w-0 space-y-1">
                <h2 class="text-base font-extrabold text-slate-800 dark:text-slate-100">Tra cứu theo mẻ phân tích</h2>
                <p class="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  Nhập từ khóa, chọn khoảng <strong>ngày hiệu lực của mẻ</strong> hoặc mở <em>Bộ lọc nâng cao</em> (SOP, nhiều mã mẫu/mã mẻ/chỉ tiêu dán từ Excel), sau đó bấm <strong>Tìm kiếm</strong> để tải dữ liệu từ máy chủ.
                </p>
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-2 rounded-xl border border-slate-100 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-950/40">
              <span class="text-[11px] font-bold text-slate-500 dark:text-slate-400">Điền nhanh khoảng ngày:</span>
              @for (preset of quickDatePresets; track preset.key) {
                <button
                  type="button"
                  (click)="facade.applyBatchDatePreset(preset.key)"
                  class="rounded-full border px-2.5 py-1 text-[11px] font-bold transition"
                  [ngClass]="facade.batchDatePreset() === preset.key
                    ? 'border-indigo-500 bg-indigo-600 text-white'
                    : 'border-slate-200 bg-white text-slate-600 hover:border-indigo-300 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'">
                  {{ preset.label }}
                </button>
              }
              <div class="ml-auto">
                <app-button
                  size="sm"
                  [disabled]="!facade.batchValidation().valid"
                  (click)="facade.submitBatchSearch()">
                  <i class="fa-solid fa-magnifying-glass text-[11px]" aria-hidden="true"></i>
                  Tìm kiếm ngay
                </app-button>
              </div>
            </div>
          </div>
        </section>
      } @else {
        <!-- Batches Result Column -->
        <section
          class="flex min-w-0 flex-col rounded-2xl border border-slate-200/80 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900"
          aria-label="Danh sách mẻ phân tích">
          <!-- Column Header -->
          <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
            <div class="min-w-0">
              <h2 class="truncate text-sm font-extrabold text-slate-800 dark:text-slate-100">
                {{ facade.scopeLabels[facade.batchApplied()?.scope || 'completed'] }}
              </h2>
              <p class="mt-0.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                <span class="tabular-nums font-bold text-slate-700 dark:text-slate-200">{{ facade.batches().length }}</span> mẻ đã tải
                @if (facade.batchCursor()) {
                  <span>· Còn phạm vi chưa quét</span>
                }
              </p>
            </div>
            <app-button
              size="sm"
              variant="ghost"
              [loading]="facade.batchStatus() === 'loading'"
              (click)="facade.loadBatches(false)">
              <i class="fa-solid fa-rotate text-[11px]" aria-hidden="true"></i>
              Tải lại
            </app-button>
          </div>

          <!-- Scan Day-Progress Strip -->
          <div class="border-b border-slate-100 bg-slate-50/70 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-950/30" role="status">
            @let progress = facade.batchScanProgress();
            @if (progress.determinate) {
              <app-ui-progress
                [value]="progress.checkedDays"
                [max]="progress.totalDays"
                [status]="progress.isExhausted ? 'success' : 'info'"
                [label]="progress.summaryLabel"
                ariaLabel="Tiến độ quét theo số ngày hiệu lực" />
              <p class="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{{ progress.detailLabel }}</p>
            } @else {
              <p class="text-[11px] font-semibold text-slate-600 dark:text-slate-300">{{ progress.summaryLabel }}</p>
              <p class="text-[11px] text-slate-500 dark:text-slate-400">{{ progress.detailLabel }}</p>
            }
          </div>

          <!-- Separated Warnings & Errors -->
          <div class="space-y-2 px-4 pt-3 empty:hidden">
            @for (warning of facade.batchWarningBuckets().integrityWarnings; track warning.code) {
              <div role="status" class="flex items-start gap-2 rounded-xl border border-amber-200/80 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
                <i class="fa-solid fa-shield-exclamation mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true"></i>
                <span>{{ warning.message }}</span>
              </div>
            }
            @for (warning of facade.batchWarningBuckets().budgetWarnings; track warning.code) {
              <div role="status" class="flex items-start gap-2 rounded-xl border border-blue-200/70 bg-blue-50/80 px-3 py-2 text-xs text-blue-900 dark:border-blue-900/50 dark:bg-blue-950/30 dark:text-blue-200">
                <i class="fa-solid fa-gauge mt-0.5 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden="true"></i>
                <span>{{ warning.message }} Bấm <strong>Quét tiếp</strong> để kiểm tra các ngày trước đó.</span>
              </div>
            }
            @if (facade.batchError()) {
              <div role="alert" class="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-200">
                <i class="fa-solid fa-circle-exclamation mt-0.5 shrink-0 text-rose-500" aria-hidden="true"></i>
                <span>{{ facade.batchError() }}</span>
              </div>
            }
          </div>

          <!-- Scrollable List Body -->
          <div
            #listScroller
            (scroll)="onScroll($event)"
            class="flex-1 space-y-2 p-3 lg:max-h-[calc(100vh-20rem)] lg:overflow-y-auto">
            @if (facade.batchStatus() === 'loading' && !facade.batches().length) {
              @for (n of [1, 2, 3, 4]; track n) {
                <div class="space-y-2 rounded-xl border border-slate-100 p-3 dark:border-slate-800">
                  <app-skeleton width="55%" height="0.95rem" />
                  <app-skeleton width="85%" height="0.75rem" />
                  <div class="flex gap-3 pt-1">
                    <app-skeleton width="5rem" height="0.7rem" />
                    <app-skeleton width="4rem" height="0.7rem" />
                  </div>
                </div>
              }
            } @else if (!facade.batches().length && !facade.batchError() && facade.batchCursor()) {
              <div role="status" class="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 p-5 text-center dark:border-slate-700 dark:bg-slate-800/40">
                <i class="fa-solid fa-hourglass-half text-lg text-indigo-500" aria-hidden="true"></i>
                <p class="mt-2 text-xs font-bold text-slate-700 dark:text-slate-200">Chưa tìm thấy mẻ phù hợp trong phần đã quét</p>
                <p class="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  Khoảng ngày vẫn còn dữ liệu chưa kiểm tra. Bấm <strong>Quét tiếp</strong> để tiếp tục.
                </p>
              </div>
            } @else if (!facade.batches().length && !facade.batchError() && !facade.batchCursor()) {
              <app-empty-state
                icon="fa-layer-group"
                [title]="facade.batchWarningBuckets().integrityWarnings.length ? 'Không tìm thấy mẻ đủ điều kiện xác minh' : 'Không tìm thấy mẻ phân tích'"
                [message]="facade.batchWarningBuckets().integrityWarnings.length
                  ? 'Không có mẻ đủ điều kiện xác minh trong phạm vi ngày đã quét.'
                  : 'Thử thay đổi khoảng ngày hiệu lực hoặc điều chỉnh từ khóa lọc.'" />
            } @else {
              @for (batch of facade.batches(); track batch.requestId) {
                <button
                  type="button"
                  (click)="facade.selectBatch(batch.requestId)"
                  [attr.aria-pressed]="facade.selectedBatchId() === batch.requestId"
                  class="group w-full rounded-xl border p-3 text-left transition"
                  [ngClass]="facade.selectedBatchId() === batch.requestId
                    ? 'border-indigo-500 bg-indigo-50/70 shadow-sm ring-1 ring-indigo-500/20 dark:border-indigo-400 dark:bg-indigo-950/40'
                    : 'border-slate-200/80 bg-white hover:border-indigo-200 hover:bg-slate-50/80 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700 dark:hover:bg-slate-800/70'">
                  <div class="flex items-start justify-between gap-2">
                    <span class="min-w-0 break-words text-sm font-extrabold text-slate-800 group-hover:text-indigo-700 dark:text-slate-100 dark:group-hover:text-indigo-300">
                      {{ batch.batchCode }}
                    </span>
                    <span
                      class="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold"
                      [ngClass]="batch.completed === false
                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                        : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'">
                      {{ batch.completed === false ? 'Đã duyệt' : 'Hoàn thành' }}
                    </span>
                  </div>
                  <p class="mt-0.5 break-words text-xs font-medium text-slate-600 dark:text-slate-300">
                    {{ batch.sopName || batch.sopId || 'Chưa ghi nhận SOP' }}
                  </p>
                  <div class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                    <span class="inline-flex items-center gap-1 tabular-nums">
                      <i class="fa-regular fa-calendar text-[10px]" aria-hidden="true"></i>
                      {{ formatDate(batch.effectiveDate) }}
                      @if (batch.dateSource && batch.dateSource !== 'analysisDate') {
                        <span class="rounded bg-slate-100 px-1 py-0.5 text-[9px] font-semibold dark:bg-slate-800">{{ dateSourceLabel(batch.dateSource) }}</span>
                      }
                    </span>
                    <span class="inline-flex items-center gap-1 tabular-nums">
                      <i class="fa-solid fa-vial text-[10px]" aria-hidden="true"></i>
                      {{ batch.sampleCount }} mẫu
                    </span>
                    @if (batch.analyst) {
                      <span class="inline-flex items-center gap-1 truncate">
                        <i class="fa-regular fa-user text-[10px]" aria-hidden="true"></i>
                        {{ batch.analyst }}
                      </span>
                    }
                  </div>
                </button>
              }
            }
          </div>

          <!-- Load More Footer -->
          @if (facade.batchCursor()) {
            <div class="border-t border-slate-100 px-4 py-3 text-center dark:border-slate-800">
              <app-button
                variant="secondary"
                size="sm"
                [fullWidth]="true"
                [loading]="facade.batchLoadingMore()"
                [disabled]="facade.batchBusy()"
                (click)="facade.loadBatches(true)">
                <i class="fa-solid fa-forward text-[11px]" aria-hidden="true"></i>
                <span>{{ facade.batchError() ? 'Thử quét tiếp' : 'Quét tiếp khoảng ngày còn lại' }}</span>
              </app-button>
            </div>
          }
        </section>
      }
    } @else {
      <!-- Sample Publications Mode -->
      @if (!facade.sampleConfirmed()) {
        <!-- Zero-State (0 list reads) -->
        <section class="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div class="mx-auto max-w-2xl space-y-4">
            @if (facade.sampleError()) {
              <div role="alert" class="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-200">
                <i class="fa-solid fa-circle-exclamation mt-0.5 shrink-0 text-rose-500" aria-hidden="true"></i>
                <span>{{ facade.sampleError() }}</span>
              </div>
            }
            <div class="flex items-start gap-3.5">
              <div class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-300">
                <i class="fa-solid fa-vial text-base" aria-hidden="true"></i>
              </div>
              <div class="min-w-0 space-y-1">
                <h2 class="text-base font-extrabold text-slate-800 dark:text-slate-100">Tra cứu phiếu kết quả theo mã mẫu</h2>
                <p class="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  Nhập <strong>chính xác 1 mã số mẫu</strong> và khoảng ngày hiệu lực của mẻ để liệt kê toàn bộ phiếu đã phát hành gắn với mẫu đó — giữ nguyên đầy đủ các mẻ khác nhau, nhiều SOP và các lần phân tích lại.
                </p>
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-2 rounded-xl border border-slate-100 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-950/40">
              <span class="text-[11px] font-bold text-slate-500 dark:text-slate-400">Điền nhanh khoảng ngày:</span>
              @for (preset of quickDatePresets; track preset.key) {
                <button
                  type="button"
                  (click)="facade.applySampleDatePreset(preset.key)"
                  class="rounded-full border px-2.5 py-1 text-[11px] font-bold transition"
                  [ngClass]="facade.sampleDatePreset() === preset.key
                    ? 'border-indigo-500 bg-indigo-600 text-white'
                    : 'border-slate-200 bg-white text-slate-600 hover:border-indigo-300 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'">
                  {{ preset.label }}
                </button>
              }
            </div>
          </div>
        </section>
      } @else {
        <section
          class="flex min-w-0 flex-col rounded-2xl border border-slate-200/80 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900"
          aria-label="Danh sách phiếu phát hành theo mã mẫu">
          <!-- Column Header -->
          <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
            <div class="min-w-0">
              <div class="flex items-center gap-2">
                <h2 class="truncate text-sm font-extrabold text-slate-800 dark:text-slate-100">Phiếu kết quả theo mẫu</h2>
                @if (facade.sampleApplied(); as applied) {
                  <span class="rounded-md bg-indigo-100 px-1.5 py-0.5 font-mono text-[11px] font-bold text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300">
                    {{ applied.sample }}
                  </span>
                }
              </div>
              <p class="mt-0.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                <span class="tabular-nums font-bold text-slate-700 dark:text-slate-200">{{ facade.samplePublications().length }}</span> phiếu
                (<span class="tabular-nums">{{ facade.sampleUniqueBatchCount() }}</span> mẻ khớp)
                @if (facade.sampleCursor()) {
                  <span>· Còn phạm vi chưa quét</span>
                }
              </p>
            </div>
            <app-button
              size="sm"
              variant="ghost"
              [loading]="facade.sampleStatus() === 'loading'"
              (click)="facade.loadSamplePublications(false)">
              <i class="fa-solid fa-rotate text-[11px]" aria-hidden="true"></i>
              Tải lại
            </app-button>
          </div>

          <!-- Scan Day-Progress Strip -->
          <div class="border-b border-slate-100 bg-slate-50/70 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-950/30" role="status">
            @let progress = facade.sampleScanProgress();
            @if (progress.determinate) {
              <app-ui-progress
                [value]="progress.checkedDays"
                [max]="progress.totalDays"
                [status]="progress.isExhausted ? 'success' : 'info'"
                [label]="progress.summaryLabel"
                ariaLabel="Tiến độ quét theo số ngày hiệu lực" />
              <p class="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{{ progress.detailLabel }}</p>
            } @else {
              <p class="text-[11px] font-semibold text-slate-600 dark:text-slate-300">{{ progress.summaryLabel }}</p>
              <p class="text-[11px] text-slate-500 dark:text-slate-400">{{ progress.detailLabel }}</p>
            }
          </div>

          <!-- Separated Warnings & Errors -->
          <div class="space-y-2 px-4 pt-3 empty:hidden">
            @for (warning of facade.sampleWarningBuckets().integrityWarnings; track warning.code) {
              <div role="status" class="flex items-start gap-2 rounded-xl border border-amber-200/80 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
                <i class="fa-solid fa-shield-exclamation mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true"></i>
                <span>{{ warning.message }}</span>
              </div>
            }
            @for (warning of facade.sampleWarningBuckets().budgetWarnings; track warning.code) {
              <div role="status" class="flex items-start gap-2 rounded-xl border border-blue-200/70 bg-blue-50/80 px-3 py-2 text-xs text-blue-900 dark:border-blue-900/50 dark:bg-blue-950/30 dark:text-blue-200">
                <i class="fa-solid fa-gauge mt-0.5 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden="true"></i>
                <span>{{ warning.message }}</span>
              </div>
            }
            @if (facade.sampleError()) {
              <div role="alert" class="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-200">
                <i class="fa-solid fa-circle-exclamation mt-0.5 shrink-0 text-rose-500" aria-hidden="true"></i>
                <span>{{ facade.sampleError() }}</span>
              </div>
            }
          </div>

          <!-- Scrollable List Body -->
          <div
            #listScroller
            (scroll)="onScroll($event)"
            class="flex-1 space-y-2.5 p-3 lg:max-h-[calc(100vh-20rem)] lg:overflow-y-auto">
            @if (facade.sampleStatus() === 'loading' && !facade.samplePublications().length) {
              @for (n of [1, 2, 3]; track n) {
                <div class="space-y-2 rounded-xl border border-slate-100 p-3 dark:border-slate-800">
                  <app-skeleton width="60%" height="0.95rem" />
                  <app-skeleton width="90%" height="0.75rem" />
                  <div class="flex gap-2 pt-2">
                    <app-skeleton width="6.5rem" height="2rem" shape="rect" />
                    <app-skeleton width="7.5rem" height="2rem" shape="rect" />
                  </div>
                </div>
              }
            } @else if (!facade.samplePublications().length && !facade.sampleError() && facade.sampleCursor()) {
              <div role="status" class="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 p-5 text-center dark:border-slate-700 dark:bg-slate-800/40">
                <i class="fa-solid fa-hourglass-half text-lg text-indigo-500" aria-hidden="true"></i>
                <p class="mt-2 text-xs font-bold text-slate-700 dark:text-slate-200">Chưa tìm thấy phiếu chứa mẫu này trong phần đã quét</p>
                <p class="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  Vẫn còn ngày chưa quét trong khoảng thời gian đã chọn. Bấm <strong>Quét tiếp</strong> để tiếp tục.
                </p>
              </div>
            } @else if (!facade.samplePublications().length && !facade.sampleError() && !facade.sampleCursor()) {
              <app-empty-state
                icon="fa-file-circle-xmark"
                [title]="facade.sampleWarningBuckets().integrityWarnings.length ? 'Không tìm thấy phiếu đủ điều kiện xác minh trong phạm vi đã quét' : 'Không tìm thấy phiếu đã công bố'"
                [message]="facade.sampleWarningBuckets().integrityWarnings.length
                  ? 'Có cảnh báo phạm vi hoặc mẻ chưa có phiếu xác minh đủ điều kiện hiển thị. Kiểm tra thông báo phía trên.'
                  : 'Không có phiếu đã phát hành nào chứa mã mẫu này trong khoảng ngày hiệu lực đã chọn.'" />
            } @else {
              @for (row of facade.samplePublications(); track row.rowKey) {
                <article
                  class="rounded-xl border p-3 transition"
                  [ngClass]="facade.selectedBatchId() === row.requestId
                    ? 'border-indigo-500 bg-indigo-50/60 shadow-sm ring-1 ring-indigo-500/20 dark:border-indigo-400 dark:bg-indigo-950/35'
                    : 'border-slate-200/80 bg-white hover:border-indigo-200 dark:border-slate-800 dark:bg-slate-900'">
                  <div class="flex flex-wrap items-center gap-1.5">
                    <span class="break-words text-sm font-extrabold text-slate-900 dark:text-white">{{ row.batchCode }}</span>
                    <span class="rounded-full bg-indigo-100 px-2 py-0.5 font-mono text-[10px] font-bold text-indigo-700 dark:bg-indigo-950/80 dark:text-indigo-300">
                      {{ row.version ? 'v' + row.version : 'Chưa rõ phiên bản' }}
                    </span>
                    @if (row.stale) {
                      <span class="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950/70 dark:text-amber-200">
                        Phiếu cần cập nhật
                      </span>
                    } @else if (facade.safePdf(row.pdfUrl)) {
                      <span class="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                        Hiện hành
                      </span>
                    }
                    @if (row.isMasterPublication) {
                      <span class="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        Mẻ gộp
                      </span>
                    }
                  </div>

                  <p class="mt-1 break-words text-xs font-semibold text-slate-600 dark:text-slate-300">
                    {{ row.sopName || row.sopId || 'Chưa ghi nhận SOP' }} · {{ row.groupLabel || (row.seriesId ? 'Phiếu kết quả' : 'Phiếu toàn mẻ') }}
                  </p>

                  <div class="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                    <span class="tabular-nums">Ngày mẻ: {{ formatDate(row.effectiveDate) }}</span>
                    <span class="tabular-nums">Phát hành: {{ row.publishedAt ? (row.publishedAt | date:'dd/MM/yyyy HH:mm':'+0700') : 'Chưa ghi nhận' }}</span>
                    @if (row.analyst) { <span>{{ row.analyst }}</span> }
                  </div>

                  <div class="mt-2.5 flex flex-wrap items-center gap-2">
                    @if (facade.safePdf(row.pdfUrl); as url) {
                      <a
                        [href]="url"
                        target="_blank"
                        rel="noopener noreferrer"
                        class="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-indigo-700">
                        <i class="fa-solid fa-file-pdf" aria-hidden="true"></i>
                        <span>Mở PDF nguồn</span>
                        <i class="fa-solid fa-arrow-up-right-from-square text-[10px]" aria-hidden="true"></i>
                      </a>
                    } @else {
                      <span class="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                        <i class="fa-solid fa-link-slash text-[10px]" aria-hidden="true"></i>
                        Chưa có PDF hợp lệ
                      </span>
                    }
                    <app-button size="sm" variant="secondary" (click)="facade.openSampleSource(row)">
                      Xem mẻ &amp; lịch sử
                    </app-button>
                  </div>
                </article>
              }
            }
          </div>

          <!-- Load More Footer -->
          @if (facade.sampleCursor()) {
            <div class="border-t border-slate-100 px-4 py-3 text-center dark:border-slate-800">
              <app-button
                variant="secondary"
                size="sm"
                [fullWidth]="true"
                [loading]="facade.sampleLoadingMore()"
                [disabled]="facade.sampleBusy()"
                (click)="facade.loadSamplePublications(true)">
                <i class="fa-solid fa-forward text-[11px]" aria-hidden="true"></i>
                <span>{{ facade.sampleError() ? 'Thử quét tiếp' : 'Quét tiếp khoảng ngày còn lại' }}</span>
              </app-button>
            </div>
          }
        </section>
      }
    }
  `,
})
export class ExplorerListPaneComponent implements AfterViewInit {
  readonly facade = inject(ResultExplorerFacade);

  readonly quickDatePresets: readonly { key: Exclude<DatePresetKey, 'custom'>; label: string }[] = [
    { key: 'today', label: 'Hôm nay' },
    { key: '7d', label: '7 ngày' },
    { key: 'this_month', label: 'Tháng này' },
    { key: '30d', label: '30 ngày' },
    { key: '90d', label: '90 ngày' },
  ];

  private readonly scroller = viewChild<ElementRef<HTMLElement>>('listScroller');

  constructor() {
    // Restore saved scroll position when returning to list on mobile or switching modes
    effect(() => {
      const mode = this.facade.mode();
      const selected = this.facade.selectedBatchId();
      const el = this.scroller()?.nativeElement;
      if (!selected && el) {
        const saved = this.facade.getListScroll(mode);
        if (saved > 0) {
          queueMicrotask(() => {
            el.scrollTop = saved;
          });
        }
      }
    });
  }

  ngAfterViewInit(): void {
    const el = this.scroller()?.nativeElement;
    if (el) {
      const saved = this.facade.getListScroll(this.facade.mode());
      if (saved > 0) el.scrollTop = saved;
    }
  }

  onScroll(event: Event): void {
    const target = event.target as HTMLElement | null;
    if (target) this.facade.saveListScroll(target.scrollTop);
  }

  formatDate(iso: string | null): string {
    return iso ? formatVnDateDisplay(iso) : 'Chưa ghi nhận ngày';
  }

  dateSourceLabel(source: 'analysisDate' | 'approvedAt' | 'timestamp'): string {
    if (source === 'approvedAt') return 'Ngày duyệt';
    if (source === 'timestamp') return 'Ngày tạo';
    return 'Ngày PT';
  }
}
