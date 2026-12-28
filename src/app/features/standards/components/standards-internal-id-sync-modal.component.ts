import { CommonModule } from '@angular/common';
import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  StandardInternalIdApplySummary,
  StandardInternalIdSyncBatch,
  StandardInternalIdSyncChange,
  StandardInternalIdSyncIssue,
  StandardInternalIdSyncReport,
  StandardCodeRegistry,
  StandardCodeEvent,
} from '../../../core/models/standard.model';
import { ConfirmationService } from '../../../core/services/confirmation.service';
import { ToastService } from '../../../core/services/toast.service';
import { AppModalShellComponent } from '../../../shared/components/ui/modal-shell/modal-shell.component';
import { HorizontalActiveScrollDirective } from '../../../shared/directives/horizontal-active-scroll.directive';
import {
  calculateInternalIdApplySummary,
  countTargetCodes,
  CorrectionValidationResult,
  exportReportCsv,
  exportReportJson,
  isValidInternalId,
  normalizeInternalId,
  planInternalIdBatches,
  StandardSyncPartialFailureError,
  SyncBatchProgress,
  validateInternalIdCorrections,
} from '../../../shared/utils/standard-internal-id';
import { StandardService } from '../standard.service';

export type SyncFilter = 'all' | 'manual' | 'safe' | 'duplicate' | 'registry' | 'reference';
export type RegistryFilter = 'ALL' | 'ASSIGNED' | 'AVAILABLE' | 'CONFLICT' | 'MIGRATED';
export type SyncView = 'scan' | 'history' | 'registry';
export type { CorrectionValidationResult };

/**
 * Manager-facing repair workspace for legacy internal-id data. The service
 * always re-scans immediately before writing; this component is only the
 * review/approval surface and never writes directly to Firestore.
 */
@Component({
  selector: 'app-standards-internal-id-sync-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, AppModalShellComponent, HorizontalActiveScrollDirective],
  template: `
    @if (isOpen()) {
      <app-modal-shell
        title="Đồng bộ Mã quản lý nội bộ"
        description="Quét cả hồ sơ vật lý, yêu cầu mượn và nhật ký. Chỉ thay đổi lỗi xác định được duy nhất; mã thiếu/sai cần người quản lý đối chiếu thủ công."
        size="xl"
        [closeOnBackdrop]="false"
        [closeDisabled]="isBusy()"
        (closed)="close.emit()"
      >
        <div modalBody class="-mx-4 -my-3 sm:-mx-6 sm:-my-5 flex h-full min-h-0 flex-col relative overflow-hidden">

          <div class="px-5 sm:px-6 py-2.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div class="flex items-center gap-1 bg-slate-200/70 dark:bg-slate-800 p-1 rounded-xl text-xs font-bold" role="group" aria-label="Góc nhìn làm việc">
              <button
                type="button"
                [attr.aria-pressed]="activeView() === 'scan'"
                (click)="setView('scan')"
                [class]="activeView() === 'scan' ? 'bg-white dark:bg-slate-700 text-slate-800 dark:text-slate-100 shadow-xs' : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'"
                class="px-3 py-1.5 rounded-lg transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/50"
              >
                <i class="fa-solid fa-list-check mr-1.5" aria-hidden="true"></i>Quét & Đối chiếu
              </button>
              <button
                type="button"
                [attr.aria-pressed]="activeView() === 'history'"
                (click)="setView('history')"
                [class]="activeView() === 'history' ? 'bg-white dark:bg-slate-700 text-slate-800 dark:text-slate-100 shadow-xs' : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'"
                class="px-3 py-1.5 rounded-lg transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/50"
              >
                <i class="fa-solid fa-clock-rotate-left mr-1.5" aria-hidden="true"></i>Lịch sử đồng bộ
              </button>
              <button
                type="button"
                [attr.aria-pressed]="activeView() === 'registry'"
                (click)="setView('registry')"
                [class]="activeView() === 'registry' ? 'bg-white dark:bg-slate-700 text-slate-800 dark:text-slate-100 shadow-xs' : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'"
                class="px-3 py-1.5 rounded-lg transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/50"
              >
                <i class="fa-solid fa-book-bookmark mr-1.5" aria-hidden="true"></i>Sổ mã & Sự kiện
              </button>
            </div>

            @if (activeView() === 'scan') {
              <div class="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  (click)="exportJson()"
                  [disabled]="!report() || isBusy()"
                  title="Xuất dữ liệu chi tiết của lần quét"
                  aria-label="Xuất dữ liệu chi tiết của lần quét"
                  class="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold disabled:opacity-40 shadow-xs transition-all"
                >
                  <i class="fa-solid fa-file-code mr-1.5 text-amber-600 dark:text-amber-400" aria-hidden="true"></i>Xuất dữ liệu chi tiết
                </button>
                <button
                  type="button"
                  (click)="exportCsv()"
                  [disabled]="!report() || isBusy()"
                  title="Xuất bảng dữ liệu ra tệp CSV"
                  aria-label="Xuất bảng dữ liệu ra tệp CSV"
                  class="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold disabled:opacity-40 shadow-xs transition-all"
                >
                  <i class="fa-solid fa-file-csv mr-1.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"></i>Xuất bảng dữ liệu
                </button>
                <button
                  type="button"
                  (click)="scan()"
                  [disabled]="isBusy()"
                  class="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-black hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 transition-all"
                >
                  @if (isScanning()) { <i class="fa-solid fa-spinner fa-spin mr-1" aria-hidden="true"></i>Đang quét } @else { <i class="fa-solid fa-rotate mr-1" aria-hidden="true"></i>Quét lại }
                </button>
              </div>
            } @else if (activeView() === 'history') {
              <button
                type="button"
                (click)="loadHistory()"
                [disabled]="isLoadingHistory()"
                class="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-black hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 transition-all"
              >
                @if (isLoadingHistory()) { <i class="fa-solid fa-spinner fa-spin mr-1" aria-hidden="true"></i>Đang tải } @else { <i class="fa-solid fa-rotate mr-1" aria-hidden="true"></i>Làm mới lịch sử }
              </button>
            } @else {
              <div class="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  (click)="exportRegistryCsv()"
                  [disabled]="isLoadingRegistry() || filteredRegistryEntries().length === 0"
                  title="Xuất danh sách sổ mã ra tệp CSV"
                  aria-label="Xuất danh sách sổ mã ra tệp CSV"
                  class="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold disabled:opacity-40 shadow-xs transition-all"
                >
                  <i class="fa-solid fa-file-csv mr-1.5 text-indigo-600 dark:text-indigo-400" aria-hidden="true"></i>Xuất CSV sổ mã
                </button>
                <button
                  type="button"
                  (click)="loadRegistry()"
                  [disabled]="isLoadingRegistry()"
                  class="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-black hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 transition-all"
                >
                  @if (isLoadingRegistry()) { <i class="fa-solid fa-spinner fa-spin mr-1" aria-hidden="true"></i>Đang tải } @else { <i class="fa-solid fa-rotate mr-1" aria-hidden="true"></i>Làm mới sổ mã }
                </button>
              </div>
            }
          </div>

          @if (activeView() === 'scan') {
            <div class="px-5 sm:px-6 py-2.5 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div aria-live="polite" class="flex flex-wrap gap-2 text-[11px] font-bold">
                @if (report(); as current) {
                  <span class="rounded-full bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-slate-600 dark:text-slate-300">{{current.standardsCount}} hồ sơ vật lý</span>
                  <span class="rounded-full bg-emerald-50 dark:bg-emerald-950/30 px-2.5 py-1 text-emerald-700 dark:text-emerald-300">{{current.safeChanges.length}} thay đổi an toàn</span>
                  @if (manualIssues().length > 0) { <span class="rounded-full bg-amber-50 dark:bg-amber-950/30 px-2.5 py-1 text-amber-700 dark:text-amber-300">{{manualIssues().length}} cần nhập mã</span> }
                  <span class="rounded-full bg-red-50 dark:bg-red-950/30 px-2.5 py-1 text-red-700 dark:text-red-300">{{nonManualConflicts().length}} xung đột/lỗi</span>
                  <span class="rounded-full bg-fuchsia-50 dark:bg-fuchsia-950/30 px-2.5 py-1 text-fuchsia-700 dark:text-fuchsia-300">{{current.usageCount + (current.nestedUsageCount || 0)}} nhật ký</span>
                  <span class="rounded-full bg-fuchsia-50 dark:bg-fuchsia-950/30 px-2.5 py-1 text-fuchsia-700 dark:text-fuchsia-300">{{current.purchaseRequestsCount || 0}} yêu cầu mua</span>
                } @else {
                  <span class="text-slate-500 dark:text-slate-400">Chưa có kết quả quét.</span>
                }
              </div>
            </div>

            @if (report()) {
              <section class="px-4 sm:px-6 py-3 border-b border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0 space-y-3">
                <div class="flex flex-wrap items-center justify-between gap-3">
                  <div class="relative flex-1 min-w-[240px] max-w-xl">
                    <i class="fa-solid fa-search absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs" aria-hidden="true"></i>
                    <input type="search" aria-label="Tìm kiếm hồ sơ, mã, loại cảnh báo hoặc nội dung gợi ý" [ngModel]="searchQuery()" (ngModelChange)="setSearchQuery($event)" placeholder="Tìm hồ sơ, mã, loại cảnh báo hoặc nội dung gợi ý..." class="w-full pl-8 pr-8 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-800 dark:text-slate-200 outline-none focus:ring-2 focus:ring-amber-500/40">
                    @if (searchQuery()) {
                      <button type="button" (click)="setSearchQuery('')" class="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1" aria-label="Xóa tìm kiếm"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
                    }
                  </div>
                  <span aria-live="polite" class="text-[11px] font-bold text-slate-500 dark:text-slate-400">Hiển thị {{filteredItemCount()}} mục phù hợp</span>
                </div>
                <div [appHorizontalActiveScroll]="activeFilter()" class="soft-ui-tab-strip flex items-center gap-1 overflow-x-auto pb-0.5 text-[11px] font-bold" role="group" aria-label="Bộ lọc đồng bộ mã nội bộ">
                  @for (option of filterOptions; track option.key) {
                    <button type="button" [attr.aria-pressed]="activeFilter() === option.key" (click)="setFilter(option.key)" [class]="filterClass(option.key)" class="shrink-0" [title]="option.description">
                      <i [class]="option.icon + ' mr-1'" aria-hidden="true"></i>{{option.label}} ({{filterCount(option.key)}})
                    </button>
                  }
                </div>
              </section>
            }

            <main class="flex-1 overflow-y-auto custom-scrollbar bg-slate-50/60 dark:bg-slate-950/30 p-4 sm:p-6 space-y-4">
              @if (partialFailure(); as pf) {
                <div class="rounded-2xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 p-4 space-y-3">
                  <div class="flex items-start gap-3">
                    <i class="fa-solid fa-triangle-exclamation text-amber-600 dark:text-amber-400 text-lg mt-0.5" aria-hidden="true"></i>
                    <div class="min-w-0 flex-1">
                      <h4 class="text-sm font-black text-amber-900 dark:text-amber-100">Đồng bộ hoàn thành một phần</h4>
                      <p class="text-xs text-amber-800/90 dark:text-amber-200/90 mt-1">
                        Đã áp dụng thành công <strong>{{pf.completedBatchIds.length}}/{{pf.totalBatches}} đợt xử lý</strong> (<strong>{{pf.completedChangesCount}} thay đổi</strong>). Quá trình bị gián đoạn ở đợt {{pf.failedBatchIndex}}:
                      </p>
                      <p class="text-[11px] font-mono text-red-700 dark:text-red-300 mt-1 bg-white/60 dark:bg-slate-900/60 p-2 rounded-lg border border-amber-200 dark:border-amber-800/50 break-words">
                        {{errorMessage() || pf.message}}
                      </p>
                    </div>
                  </div>
                  <div class="flex flex-wrap items-center gap-2 pt-1 border-t border-amber-200/70 dark:border-amber-800/40">
                    <button
                      type="button"
                      (click)="retryRemainingAfterPartialFailure()"
                      [disabled]="isBusy()"
                      class="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-black shadow-sm disabled:opacity-50 transition-colors"
                    >
                      <i class="fa-solid fa-rotate mr-1.5" aria-hidden="true"></i>Quét lại & tiếp tục phần còn lại
                    </button>
                    <button
                      type="button"
                      (click)="setView('history')"
                      class="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-xs font-black"
                    >
                      <i class="fa-solid fa-clock-rotate-left mr-1.5" aria-hidden="true"></i>Xem lịch sử các đợt đã ghi
                    </button>
                  </div>
                </div>
              }

              @if (applyProgress(); as progress) {
                <div
                  class="rounded-2xl border bg-white dark:bg-slate-900 p-4 shadow-sm space-y-2.5"
                  [ngClass]="progress.phase === 'ALL_COMPLETED'
                    ? 'border-emerald-200 dark:border-emerald-900/60'
                    : 'border-fuchsia-200 dark:border-fuchsia-900/60'"
                >
                  <div class="flex items-center justify-between gap-2 text-xs font-black">
                    <span [ngClass]="progress.phase === 'ALL_COMPLETED'
                      ? 'text-emerald-700 dark:text-emerald-300'
                      : 'text-fuchsia-700 dark:text-fuchsia-300'">
                      @if (progress.phase === 'ALL_COMPLETED') {
                        <i class="fa-solid fa-circle-check mr-1.5" aria-hidden="true"></i>
                      } @else {
                        <i class="fa-solid fa-spinner fa-spin mr-1.5" aria-hidden="true"></i>
                      }
                      {{progress.message || 'Đang thực hiện đồng bộ...'}}
                    </span>
                    <span class="font-mono text-slate-600 dark:text-slate-300">{{progress.percent}}%</span>
                  </div>
                  <div class="w-full h-2.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div
                      class="h-full bg-gradient-to-r from-fuchsia-500 to-emerald-500 transition-all duration-300 rounded-full"
                      [style.width.%]="progress.percent"
                    ></div>
                  </div>
                  <div class="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                    <span>{{progress.completedChanges}} / {{progress.totalChanges}} thay đổi</span>
                    @if (progress.totalBatches > 0) {
                      <span>Đợt {{progress.currentBatch}} / {{progress.totalBatches}}</span>
                    }
                  </div>
                </div>
              }

              @if (errorMessage() && !partialFailure()) {
                <div class="rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/20 text-red-700 dark:text-red-300 px-4 py-3 text-xs font-bold">{{errorMessage()}}</div>
              }

              @if (report(); as current) {
                <section class="rounded-2xl border border-fuchsia-200 dark:border-fuchsia-900/50 bg-fuchsia-50/70 dark:bg-fuchsia-950/20 px-4 py-3 space-y-3">
                  <div class="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h4 class="text-sm font-black text-fuchsia-900 dark:text-fuchsia-100"><i class="fa-solid fa-list-check mr-2" aria-hidden="true"></i>Phạm vi sẽ đồng bộ</h4>
                      <p class="text-[11px] text-fuchsia-800/80 dark:text-fuchsia-200/80 mt-1">Chọn theo tài liệu nghiệp vụ. Các thay đổi của cùng một tài liệu luôn được xử lý trong cùng một đợt; bộ lọc phía trên chỉ thay đổi phần hiển thị.</p>
                    </div>
                    <div class="flex flex-wrap items-center gap-2">
                      @if (quickBatchTarget(); as batch) {
                        <button
                          type="button"
                          (click)="selectQuickBatch()"
                          [disabled]="isBusy()"
                          class="px-2.5 py-1.5 rounded-lg bg-fuchsia-600 hover:bg-fuchsia-700 text-white text-[11px] font-black shadow-sm disabled:opacity-40 transition-colors"
                          [title]="'Chọn đợt ' + batch.batchIndex + ' gồm ' + batch.changeCount + ' thay đổi hợp lệ; các dữ liệu liên quan luôn được xử lý cùng nhau'"
                        >
                          <i class="fa-solid fa-bolt mr-1" aria-hidden="true"></i>Chọn nhanh đợt {{batch.batchIndex}} ({{batch.changeCount}})
                        </button>
                      }
                      <button type="button" (click)="toggleAllSafeChanges(true)" [disabled]="isBusy() || safeChanges().length === 0" class="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-fuchsia-200 dark:border-fuchsia-800 text-[11px] font-black text-fuchsia-700 dark:text-fuchsia-300 disabled:opacity-40">Chọn tất cả</button>
                      <button type="button" (click)="toggleAllSafeChanges(false)" [disabled]="isBusy() || selectedSafeChangeCount() === 0" class="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-black text-slate-600 dark:text-slate-300 disabled:opacity-40">Bỏ chọn tất cả</button>
                    </div>
                  </div>
                  <div aria-live="polite" class="flex flex-wrap items-center gap-2 text-[11px] font-black">
                    <span class="rounded-full bg-fuchsia-100 dark:bg-fuchsia-900/50 px-2.5 py-1 text-fuchsia-800 dark:text-fuchsia-200">Đã chọn {{selectedSafeChangeCount()}}/{{safeChanges().length}} thay đổi</span>
                    <span class="rounded-full bg-white/80 dark:bg-slate-900/70 px-2.5 py-1 text-slate-600 dark:text-slate-300">{{selectedSafeDocumentCount()}} tài liệu</span>
                    @if (quickBatchTarget(); as batch) {
                      <span class="text-fuchsia-700 dark:text-fuchsia-300">Đợt kế tiếp {{batch.batchIndex}}/{{quickBatchPlan().totalBatches}} · {{batch.changeCount}} thay đổi hợp lệ</span>
                    }
                    @if (applySummary().estimatedBatches > 1) {
                      <span class="text-amber-700 dark:text-amber-300"><i class="fa-solid fa-layer-group mr-1" aria-hidden="true"></i>Sẽ tự chia thành {{applySummary().estimatedBatches}} đợt theo giới hạn an toàn của hệ thống</span>
                    }
                    @if (selectedSafeChangeCount() === 0 && validCorrectionCount() === 0) {
                      <span class="text-red-700 dark:text-red-300">Chưa có mục nào được chọn để đồng bộ.</span>
                    }
                  </div>
                </section>

                @if (showFilter('manual') && filteredManualIssues().length > 0) {
                  <section class="rounded-2xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/20 overflow-hidden">
                    <div class="px-4 py-3 border-b border-amber-200/70 dark:border-amber-900/40">
                      <h4 class="text-sm font-black text-amber-800 dark:text-amber-200"><i class="fa-solid fa-user-check mr-2" aria-hidden="true"></i>{{filteredManualIssues().length}} hồ sơ cần đối chiếu mã</h4>
                      <p class="text-[11px] text-amber-700/80 dark:text-amber-300/80 mt-1">Không tự gán theo tên/lô vì có thể là hai chuẩn vật lý khác nhau. Mã chuẩn có 4 ký tự bắt đầu A/B/C; riêng nghiệp vụ SDHET nhập đúng SDHET.</p>
                    </div>
                    <div class="divide-y divide-amber-200/70 dark:divide-amber-900/40">
                      @for (issue of filteredManualIssues(); track issue.id) {
                        <div class="px-4 py-3 grid lg:grid-cols-[minmax(0,1fr)_220px] gap-3 items-start">
                          <div class="min-w-0">
                            <div class="flex flex-wrap items-center gap-2">
                              <span class="text-xs font-black text-slate-700 dark:text-slate-200">{{collectionLabel(issue.collection)}}</span>
                              @if (issue.internalId) { <span class="font-mono text-[10px] text-red-600 dark:text-red-300">Mã hiện tại: {{issue.internalId}}</span> }
                              @else { <span class="font-mono text-[10px] text-amber-700 dark:text-amber-300">Mã hiện tại: Chưa có mã quản lý</span> }
                              <span class="rounded-full px-2 py-0.5 text-[9px] font-black bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-300">{{issueKindLabel(issue.kind)}}</span>
                            </div>
                            <p class="text-xs font-bold text-slate-700 dark:text-slate-200 mt-1">{{issue.message}}</p>
                            @if (issue.detail) { <p class="text-[11px] text-slate-600 dark:text-slate-300 mt-1"><strong>Chi tiết:</strong> {{issue.detail}}</p> }
                            @if (issue.suggestion) { <p class="text-[11px] text-amber-800 dark:text-amber-200 mt-1"><strong>Gợi ý sửa:</strong> {{issue.suggestion}}</p> }
                            <p class="text-[10px] text-slate-400 mt-1">Dữ liệu liên quan: {{collectionLabel(issue.collection)}}</p>
                          </div>
                          <div class="space-y-1">
                            <label class="block">
                              <span class="block text-[10px] font-black uppercase tracking-wide text-amber-800/80 dark:text-amber-200/80 mb-1">Mã sau khi đối chiếu</span>
                              <input
                                [id]="'manual-input-' + issue.documentId"
                                [ngModel]="correctionValue(issue.documentId)"
                                (ngModelChange)="setCorrection(issue.documentId, $event)"
                                [attr.aria-invalid]="!getCorrectionValidation(issue.documentId).valid"
                                [attr.aria-describedby]="'manual-validation-' + issue.documentId"
                                maxlength="5"
                                autocomplete="off"
                                placeholder="AA01 hoặc SDHET"
                                [class]="inputClass(issue.documentId)"
                              >
                            </label>
                            @if (correctionValue(issue.documentId)) {
                              @let val = getCorrectionValidation(issue.documentId);
                              <div
                                [id]="'manual-validation-' + issue.documentId"
                                role="status"
                                class="text-[10px] font-bold flex items-center gap-1"
                                [class]="validationTextClass(val.level)"
                              >
                                <i [class]="validationIconClass(val.level)" aria-hidden="true"></i><span>{{val.message}}</span>
                              </div>
                            }
                          </div>
                        </div>
                      }
                    </div>
                  </section>
                }

                @if (showFilter('safe') && filteredSafeChanges().length > 0) {
                  <section class="rounded-2xl border border-emerald-200 dark:border-emerald-900/50 bg-white dark:bg-slate-900 overflow-hidden">
                    <div class="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
                      <div>
                        <h4 class="text-sm font-black text-slate-800 dark:text-slate-100">Thay đổi có thể đồng bộ tự động</h4>
                        <p class="text-[11px] text-slate-500 dark:text-slate-400 mt-1">Chuẩn hóa chữ hoa/khoảng trắng, sửa sổ mã khi chỉ có đúng một chủ sở hữu và cập nhật các bản lưu lịch sử.</p>
                      </div>
                      <span class="text-xs font-black text-emerald-600 dark:text-emerald-400">{{filteredSafeChanges().length}}</span>
                    </div>
                    <div class="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                      @for (group of visibleSafeChangeGroups(); track group.key) {
                        <div class="px-3 py-2.5 text-[11px]">
                          <label class="flex items-start gap-2.5 cursor-pointer">
                            <input type="checkbox" [checked]="isSafeDocumentSelected(group.key)" (change)="toggleSafeDocument(group.key, $any($event.target).checked)" [disabled]="isBusy()" class="mt-0.5 w-4 h-4 accent-fuchsia-600 shrink-0" [attr.aria-label]="'Chọn thay đổi của ' + group.key">
                            <span class="min-w-0 flex-1">
                              <span class="flex flex-wrap items-center gap-2">
                                <span class="font-black text-slate-600 dark:text-slate-300 truncate">{{documentDisplayLabel(group.changes[0])}}</span>
                                <span class="rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-black text-slate-500 dark:text-slate-400">{{group.changes.length}} thay đổi</span>
                              </span>
                              @for (change of group.changes; track change.field) {
                                <span class="mt-1 block text-slate-500 dark:text-slate-400 break-words"><strong class="text-slate-700 dark:text-slate-200">{{fieldLabel(change.field)}}</strong>: {{formatValue(change.before)}} → <strong class="text-emerald-700 dark:text-emerald-300">{{formatValue(change.after)}}</strong><span class="block text-[10px] text-slate-400">{{change.reason}}</span></span>
                              }
                            </span>
                          </label>
                        </div>
                      }
                    </div>
                    @if (filteredSafeChangeGroups().length > visibleSafeChangeGroups().length) {
                      <p class="px-4 py-2 text-[10px] text-slate-400 border-t border-slate-100 dark:border-slate-800">Đang hiển thị {{visibleSafeChangeGroups().length}}/{{filteredSafeChangeGroups().length}} tài liệu phù hợp; hãy dùng tìm kiếm để xem phần còn lại.</p>
                    }
                  </section>
                }

                @if (showConflictGroup() && filteredConflicts().length > 0) {
                  <section class="rounded-2xl border border-red-200 dark:border-red-900/50 bg-white dark:bg-slate-900 overflow-hidden">
                    <div class="px-4 py-3 border-b border-slate-100 dark:border-slate-800">
                      <h4 class="text-sm font-black text-red-700 dark:text-red-300"><i class="fa-solid fa-triangle-exclamation mr-2" aria-hidden="true"></i>{{filteredConflicts().length}} cảnh báo cần xử lý nghiệp vụ</h4>
                      <p class="text-[11px] text-slate-500 dark:text-slate-400 mt-1">Mỗi cảnh báo nêu rõ giá trị đang gặp vấn đề, nguyên nhân và hướng đối chiếu; công cụ không tự ghi đè các trường hợp chưa xác định duy nhất.</p>
                    </div>
                    <div class="max-h-[32rem] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                      @for (issue of visibleConflicts(); track issue.id) {
                        <div class="px-4 py-3 text-xs">
                          <div class="flex flex-wrap gap-2 items-center"><span class="font-black text-slate-700 dark:text-slate-200">{{collectionLabel(issue.collection)}}</span><span class="text-[10px] text-red-600 dark:text-red-300">{{issueKindLabel(issue.kind)}}</span>@if (issue.internalId) { <span class="font-mono text-[10px] text-slate-500 dark:text-slate-400">Mã: {{issue.internalId}}</span> }</div>
                          <p class="text-slate-700 dark:text-slate-300 mt-1">{{issue.message}}</p>
                          @if (issue.detail) { <p class="text-[11px] text-slate-600 dark:text-slate-400 mt-1"><strong>Chi tiết:</strong> {{issue.detail}}</p> }
                          @if (issue.suggestion) { <p class="text-[11px] text-amber-700 dark:text-amber-300 mt-1"><strong>Gợi ý xử lý:</strong> {{issue.suggestion}}</p> }
                          @if (issue.suggestedInternalId) { <p class="text-[11px] text-fuchsia-700 dark:text-fuchsia-300 mt-1"><strong>Mã tham chiếu đề xuất:</strong> {{issue.suggestedInternalId}}</p> }
                        </div>
                      }
                    </div>
                    @if (filteredConflicts().length > visibleConflicts().length) {
                      <p class="px-4 py-2 text-[10px] text-slate-400 border-t border-slate-100 dark:border-slate-800">Đang hiển thị {{visibleConflicts().length}}/{{filteredConflicts().length}} mục phù hợp; hãy thu hẹp bộ lọc hoặc tìm kiếm để xử lý từng nhóm.</p>
                    }
                  </section>
                }

                @if (filteredItemCount() === 0) {
                  <section class="rounded-2xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/70 dark:bg-emerald-950/20 px-4 py-4">
                    <p class="text-sm font-black text-emerald-800 dark:text-emerald-200"><i class="fa-solid fa-circle-check mr-2" aria-hidden="true"></i>{{activeFilter() === 'all' ? 'Không có cảnh báo hoặc thay đổi cần xử lý.' : 'Không có mục nào trong bộ lọc hiện tại.'}}</p>
                  </section>
                }
              } @else if (isScanning()) {
                <div class="py-20 text-center text-slate-400"><i class="fa-solid fa-spinner fa-spin text-3xl mb-3" aria-hidden="true"></i><p class="text-sm font-bold">Đang đọc danh sách mã và các bản sao lịch sử...</p></div>
              }
            </main>
          } @else if (activeView() === 'history') {
            <main class="flex-1 overflow-y-auto custom-scrollbar bg-slate-50/60 dark:bg-slate-950/30 p-4 sm:p-6 space-y-4">
              @if (errorMessage()) {
                <div class="rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/20 text-red-700 dark:text-red-300 px-4 py-3 text-xs font-bold">{{errorMessage()}}</div>
              }

              <div class="rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/30 p-3.5 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2.5">
                <i class="fa-solid fa-shield-halved text-base mt-0.5 shrink-0" aria-hidden="true"></i>
                <div>
                  <strong class="font-bold">Lịch sử truy vết không thể chỉnh sửa</strong>
                  <p class="text-[11px] text-amber-700/90 dark:text-amber-300/90 mt-0.5">
                    Các đợt đồng bộ mã được ghi lại vĩnh viễn kèm giá trị trước và sau của từng tài liệu (hiển thị tối đa 20 đợt gần nhất). Hệ thống không cho phép chỉnh sửa hoặc xóa trực tiếp các bản ghi này để bảo đảm tính toàn vẹn dữ liệu.
                  </p>
                </div>
              </div>

              @if (isLoadingHistory()) {
                <div class="py-16 text-center text-slate-400">
                  <i class="fa-solid fa-spinner fa-spin text-2xl mb-2" aria-hidden="true"></i>
                  <p class="text-xs font-bold">Đang tải lịch sử các đợt đồng bộ...</p>
                </div>
              } @else if (historyBatches().length === 0) {
                @if (!errorMessage()) {
                  <div class="py-16 text-center text-slate-400">
                    <i class="fa-solid fa-clock-rotate-left text-3xl mb-2 opacity-50" aria-hidden="true"></i>
                    <p class="text-xs font-bold">Chưa có đợt đồng bộ mã nào được thực hiện.</p>
                  </div>
                }
              } @else {
                <div class="space-y-3">
                  @for (batch of historyBatches(); track batch.id) {
                    <div class="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
                      <div class="px-4 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                        <button
                          type="button"
                          (click)="toggleBatch(batch.id)"
                          [attr.aria-expanded]="expandedBatchId() === batch.id"
                          [attr.aria-controls]="'audit-batch-details-' + batch.id"
                          class="flex-1 min-w-0 text-left flex flex-wrap items-center justify-between gap-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/50 rounded-lg p-1 -m-1"
                        >
                          <div class="flex flex-wrap items-center gap-2.5">
                            <span class="text-xs font-black text-slate-800 dark:text-slate-100">Đợt đồng bộ</span>
                            @if (batch.status === 'APPLIED') {
                              <span class="rounded-full px-2 py-0.5 text-[10px] font-black bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300">
                                <i class="fa-solid fa-circle-check mr-1" aria-hidden="true"></i>Đã áp dụng
                              </span>
                            } @else {
                              <span class="rounded-full px-2 py-0.5 text-[10px] font-black bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                                <i class="fa-solid fa-rotate-left mr-1" aria-hidden="true"></i>Đã hoàn tác
                              </span>
                            }
                            <span class="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                              • {{batch.createdByName || 'Người dùng'}}
                            </span>
                            <span class="text-[11px] font-semibold text-slate-400">
                              • {{formatTimestamp(batch.createdAt || batch.generatedAt)}}
                            </span>
                          </div>
                          <div class="flex items-center gap-2 text-xs font-bold text-slate-600 dark:text-slate-300 shrink-0">
                            <span class="bg-slate-100 dark:bg-slate-800 rounded-lg px-2.5 py-1 text-[11px]">{{batch.recordCount || batch.changes.length}} thay đổi</span>
                            <i [class]="expandedBatchId() === batch.id ? 'fa-solid fa-chevron-up text-xs text-slate-400' : 'fa-solid fa-chevron-down text-xs text-slate-400'" aria-hidden="true"></i>
                          </div>
                        </button>
                      </div>

                      @if (expandedBatchId() === batch.id) {
                        <div [id]="'audit-batch-details-' + batch.id" class="border-t border-slate-100 dark:border-slate-800 p-4 bg-slate-50/50 dark:bg-slate-950/40 space-y-2">
                          <h5 class="text-[11px] font-black uppercase tracking-wide text-slate-500">Chi tiết {{batch.changes.length}} thay đổi trong đợt:</h5>
                          <div class="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                            @for (change of batch.changes; track change.collection + '/' + change.documentId + '/' + change.field + $index) {
                              <div class="px-3.5 py-2.5 grid md:grid-cols-[160px_110px_1fr] gap-2 text-[11px]">
                                <span class="text-slate-600 dark:text-slate-400 truncate">
                                  {{documentDisplayLabel(change)}}
                                </span>
                                <span class="font-black text-slate-700 dark:text-slate-200">{{fieldLabel(change.field)}}</span>
                                <div class="text-slate-600 dark:text-slate-300 break-words">
                                  <div>{{formatValue(change.before)}} → <strong class="text-emerald-600 dark:text-emerald-400">{{formatValue(change.after)}}</strong></div>
                                  <p class="text-[10px] text-slate-400 mt-0.5">{{change.reason}}</p>
                                </div>
                              </div>
                            }
                          </div>
                        </div>
                      }
                    </div>
                  }
                </div>
              }
            </main>
          }


          @if (activeView() === 'registry') {
            <div class="px-5 sm:px-6 py-3 border-b border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div class="flex flex-wrap items-center gap-2">
                @if (certificationInfo(); as cert) {
                  @if (cert.verified) {
                    <div class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/80 text-emerald-800 dark:text-emerald-200 text-xs font-bold" title="Hệ thống đã chứng nhận chuẩn hóa; các thao tác tạo/khôi phục/thu hồi chạy ở tốc độ cao không cần quét toàn bộ danh mục.">
                      <i class="fa-solid fa-shield-check text-emerald-600 dark:text-emerald-400" aria-hidden="true"></i>
                      <span>Chuẩn hóa tối ưu: <strong>ĐÃ KÍCH HOẠT</strong></span>
                      @if (cert.verifiedAt) {
                        <span class="text-[10px] text-emerald-700/80 dark:text-emerald-300/80">({{formatTimestamp(cert.verifiedAt)}})</span>
                      }
                    </div>
                  } @else {
                    <div class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/80 text-amber-800 dark:text-amber-200 text-xs font-bold" title="Chưa kích hoạt chứng nhận; hệ thống kiểm tra an toàn toàn diện khi thao tác.">
                      <i class="fa-solid fa-triangle-exclamation text-amber-600 dark:text-amber-400" aria-hidden="true"></i>
                      <span>Chuẩn hóa tối ưu: <strong>Chưa kích hoạt</strong></span>
                    </div>
                  }
                } @else {
                  <div class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-bold">
                    <i class="fa-solid fa-circle-question text-slate-400" aria-hidden="true"></i>
                    <span>Trạng thái chứng nhận: Đang kiểm tra...</span>
                  </div>
                }
              </div>

              <div aria-live="polite" class="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                <span class="rounded-full bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-slate-700 dark:text-slate-300 font-mono">{{registryStats().total}} tổng mã</span>
                <span class="rounded-full bg-emerald-50 dark:bg-emerald-950/30 px-2.5 py-1 text-emerald-700 dark:text-emerald-300">{{registryStats().assigned}} đang cấp</span>
                <span class="rounded-full bg-blue-50 dark:bg-blue-950/30 px-2.5 py-1 text-blue-700 dark:text-blue-300">{{registryStats().available}} sẵn sàng cấp</span>
                @if (registryStats().conflict > 0) {
                  <span class="rounded-full bg-red-50 dark:bg-red-950/30 px-2.5 py-1 text-red-700 dark:text-red-300">{{registryStats().conflict}} xung đột</span>
                }
                @if (registryStats().migrated > 0) {
                  <span class="rounded-full bg-purple-50 dark:bg-purple-950/30 px-2.5 py-1 text-purple-700 dark:text-purple-300">{{registryStats().migrated}} chuyển đổi (Alias)</span>
                }
              </div>
            </div>

            <section class="px-4 sm:px-6 py-3 border-b border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0 space-y-3">
              <div class="flex flex-wrap items-center justify-between gap-3">
                <div class="relative flex-1 min-w-[240px] max-w-xl">
                  <i class="fa-solid fa-search absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs" aria-hidden="true"></i>
                  <input
                    type="search"
                    aria-label="Tìm theo mã quản lý hoặc mã hồ sơ chuẩn"
                    [ngModel]="registrySearchQuery()"
                    (ngModelChange)="registrySearchQuery.set($event)"
                    placeholder="Tìm theo mã quản lý hoặc mã hồ sơ chuẩn..."
                    class="w-full pl-8 pr-8 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-800 dark:text-slate-200 outline-none focus:ring-2 focus:ring-indigo-500/40"
                  >
                  @if (registrySearchQuery()) {
                    <button type="button" (click)="registrySearchQuery.set('')" class="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1" aria-label="Xóa tìm kiếm">
                      <i class="fa-solid fa-xmark" aria-hidden="true"></i>
                    </button>
                  }
                </div>
                <span aria-live="polite" class="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  Hiển thị {{filteredRegistryEntries().length}} / {{registryEntries().length}} mã
                </span>
              </div>

              <div [appHorizontalActiveScroll]="registryFilter()" class="soft-ui-tab-strip flex items-center gap-1 overflow-x-auto pb-0.5 text-[11px] font-bold" role="group" aria-label="Bộ lọc sổ mã quản lý">
                <button
                  type="button"
                  [attr.aria-pressed]="registryFilter() === 'ALL'"
                  (click)="registryFilter.set('ALL')"
                  [class]="registryFilter() === 'ALL' ? 'bg-indigo-600 text-white shadow-xs' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'"
                  class="px-3 py-1.5 rounded-lg transition-all"
                >
                  <i class="fa-solid fa-layer-group mr-1.5" aria-hidden="true"></i>Tất cả ({{registryStats().total}})
                </button>
                <button
                  type="button"
                  [attr.aria-pressed]="registryFilter() === 'ASSIGNED'"
                  (click)="registryFilter.set('ASSIGNED')"
                  [class]="registryFilter() === 'ASSIGNED' ? 'bg-emerald-600 text-white shadow-xs' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'"
                  class="px-3 py-1.5 rounded-lg transition-all"
                >
                  <i class="fa-solid fa-circle-check mr-1.5" aria-hidden="true"></i>Đang cấp ({{registryStats().assigned}})
                </button>
                <button
                  type="button"
                  [attr.aria-pressed]="registryFilter() === 'AVAILABLE'"
                  (click)="registryFilter.set('AVAILABLE')"
                  [class]="registryFilter() === 'AVAILABLE' ? 'bg-blue-600 text-white shadow-xs' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'"
                  class="px-3 py-1.5 rounded-lg transition-all"
                >
                  <i class="fa-solid fa-rotate-left mr-1.5" aria-hidden="true"></i>Sẵn sàng ({{registryStats().available}})
                </button>
                @if (registryStats().conflict > 0) {
                  <button
                    type="button"
                    [attr.aria-pressed]="registryFilter() === 'CONFLICT'"
                    (click)="registryFilter.set('CONFLICT')"
                    [class]="registryFilter() === 'CONFLICT' ? 'bg-rose-600 text-white shadow-xs' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'"
                    class="px-3 py-1.5 rounded-lg transition-all"
                  >
                    <i class="fa-solid fa-triangle-exclamation mr-1.5" aria-hidden="true"></i>Xung đột ({{registryStats().conflict}})
                  </button>
                }
                @if (registryStats().migrated > 0) {
                  <button
                    type="button"
                    [attr.aria-pressed]="registryFilter() === 'MIGRATED'"
                    (click)="registryFilter.set('MIGRATED')"
                    [class]="registryFilter() === 'MIGRATED' ? 'bg-purple-600 text-white shadow-xs' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'"
                    class="px-3 py-1.5 rounded-lg transition-all"
                  >
                    <i class="fa-solid fa-arrow-right-arrow-left mr-1.5" aria-hidden="true"></i>Chuyển đổi ({{registryStats().migrated}})
                  </button>
                }
              </div>
            </section>

            <main class="flex-1 overflow-y-auto custom-scrollbar bg-slate-50/60 dark:bg-slate-950/30 p-4 sm:p-6 space-y-4">
              @if (errorMessage()) {
                <div class="rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/20 text-red-700 dark:text-red-300 px-4 py-3 text-xs font-bold">{{errorMessage()}}</div>
              }
              @if (isLoadingRegistry()) {
                <div class="py-16 text-center text-slate-400">
                  <i class="fa-solid fa-spinner fa-spin text-3xl mb-3 text-indigo-500" aria-hidden="true"></i>
                  <p class="text-xs font-bold">Đang tải dữ liệu sổ mã và lịch sử sở hữu...</p>
                </div>
              } @else if (filteredRegistryEntries().length === 0) {
                @if (!errorMessage()) {
                  <div class="py-16 text-center text-slate-400">
                    <i class="fa-solid fa-book-bookmark text-3xl mb-3 opacity-40" aria-hidden="true"></i>
                    <p class="text-xs font-bold">Không tìm thấy mã quản lý nào phù hợp với bộ lọc hiện tại.</p>
                  </div>
                }
              } @else {
                <div class="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
                  <table class="w-full text-left text-xs">
                    <thead class="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-black uppercase tracking-wider text-slate-500">
                      <tr>
                        <th class="px-4 py-3">Mã quản lý</th>
                        <th class="px-4 py-3">Trạng thái</th>
                        <th class="px-4 py-3">Hồ sơ đang giữ</th>
                        <th class="px-3 py-3 text-center">Lượt cấp</th>
                        <th class="px-4 py-3">Lần cấp gần nhất</th>
                        <th class="px-4 py-3">Lần trả gần nhất</th>
                        <th class="px-4 py-3 text-right">Lịch sử sự kiện</th>
                      </tr>
                    </thead>
                    <tbody class="divide-y divide-slate-100 dark:divide-slate-800 font-medium">
                      @for (entry of visibleRegistryEntries(); track entry.internal_id) {
                        <tr class="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
                          <td class="px-4 py-3 font-mono font-black text-slate-800 dark:text-slate-100 whitespace-nowrap">
                            {{entry.internal_id}}
                          </td>
                          <td class="px-4 py-3 whitespace-nowrap">
                            @if (entry.migrationStatus === 'MIGRATED') {
                              <span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-purple-100 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300">
                                <i class="fa-solid fa-arrow-right" aria-hidden="true"></i>Alias → {{entry.migratedTo}}
                              </span>
                            } @else if (entry.status === 'ASSIGNED') {
                              <span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                                <i class="fa-solid fa-circle-check" aria-hidden="true"></i>Đang cấp
                              </span>
                            } @else if (entry.status === 'AVAILABLE') {
                              <span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300">
                                <i class="fa-solid fa-rotate-left" aria-hidden="true"></i>Sẵn sàng
                              </span>
                            } @else {
                              <span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300">
                                <i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i>Xung đột
                              </span>
                            }
                          </td>
                          <td class="px-4 py-3 text-slate-600 dark:text-slate-300">
                            @if (entry.currentStandardId) {
                              <span class="font-mono text-[11px] bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded text-slate-800 dark:text-slate-200">
                                {{entry.currentStandardId}}
                              </span>
                            } @else if (entry.migrationStatus === 'MIGRATED') {
                              <span class="text-purple-600 dark:text-purple-400 text-[11px]">Đã chuyển sang mã {{entry.migratedTo}}</span>
                            } @else {
                              <span class="text-slate-400 italic text-[11px]">(Trống - sẵn sàng cấp)</span>
                            }
                          </td>
                          <td class="px-3 py-3 text-center font-bold text-slate-700 dark:text-slate-200">
                            {{entry.assignmentCount || 0}}
                          </td>
                          <td class="px-4 py-3 text-slate-500 dark:text-slate-400 whitespace-nowrap text-[11px]">
                            {{formatTimestamp(entry.lastAssignedAt)}}
                          </td>
                          <td class="px-4 py-3 text-slate-500 dark:text-slate-400 whitespace-nowrap text-[11px]">
                            {{formatTimestamp(entry.lastReleasedAt)}}
                          </td>
                          <td class="px-4 py-3 text-right whitespace-nowrap">
                            <button
                              type="button"
                              (click)="openCodeEvents(entry.internal_id)"
                              class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/40 dark:hover:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 text-[11px] font-bold transition shadow-2xs"
                              [title]="'Xem nhật ký sự kiện vòng đời của mã ' + entry.internal_id"
                            >
                              <i class="fa-solid fa-clock-rotate-left" aria-hidden="true"></i>Sự kiện
                            </button>
                          </td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              }
            </main>
          }
        </div>

        <div modalFooter class="flex w-full flex-wrap items-center justify-between gap-3">
          @if (activeView() === 'scan') {
            <div class="flex flex-col gap-0.5 max-w-2xl">
              <p class="text-[10px] text-slate-400"><i class="fa-solid fa-lock mr-1"></i>Mỗi lần thay đổi đều lưu người thực hiện, thời điểm và giá trị trước/sau. Hệ thống kiểm tra lại dữ liệu trước khi áp dụng thay đổi.</p>
              @if (applySummary(); as summary) {
                @if (summary.physicalStandardsCount > 0 || summary.safeCount > 0 || summary.manualCount > 0) {
                  <div aria-live="polite" class="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-2 mt-0.5">
                    <span class="text-amber-700 dark:text-amber-300">Dự kiến áp dụng ({{summary.estimatedBatches}} đợt):</span>
                    <span>{{summary.physicalStandardsCount}} chuẩn vật lý</span>
                    <span>• {{summary.registryCount}} mục sổ mã</span>
                    <span>• {{summary.requestsCount}} yêu cầu</span>
                    <span>• {{summary.usageCount}} nhật ký</span>
                    @if (summary.manualCount > 0) { <span class="text-emerald-600 dark:text-emerald-400">• {{summary.manualCount}} mã sửa</span> }
                    <span>• Tổng {{summary.totalChanges}} thay đổi / {{summary.totalDocuments}} tài liệu</span>
                    @if (hasInvalidCorrections()) {
                      <span class="text-red-600 dark:text-red-400 font-black">• Còn mã nhập không hợp lệ</span>
                    }
                  </div>
                }
              }
            </div>
            <div class="flex gap-2">
              <button type="button" (click)="close.emit()" [disabled]="isBusy()" class="px-4 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-black disabled:opacity-40">Đóng</button>
              <button type="button" (click)="apply()" [disabled]="isBusy() || !canApply()" class="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-black disabled:opacity-40 shadow-sm transition-colors">
                @if (isApplying()) { <i class="fa-solid fa-spinner fa-spin mr-1"></i>Đang đồng bộ } @else { <i class="fa-solid fa-check mr-1"></i>Áp dụng đồng bộ }
              </button>
            </div>
          } @else if (activeView() === 'history') {
            <p class="text-[10px] text-slate-400"><i class="fa-solid fa-shield-halved mr-1"></i>Lịch sử các đợt đồng bộ chỉ xem để bảo đảm khả năng truy vết.</p>
            <div class="flex gap-2">
              <button type="button" (click)="close.emit()" [disabled]="isLoadingHistory()" class="px-4 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-black disabled:opacity-40">Đóng</button>
              <button type="button" (click)="loadHistory()" [disabled]="isLoadingHistory()" class="px-4 py-2 rounded-lg bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-200 text-xs font-black disabled:opacity-40 shadow-xs transition-colors">
                <i class="fa-solid fa-rotate mr-1"></i>Làm mới
              </button>
            </div>
          } @else {
            <p class="text-[10px] text-slate-400"><i class="fa-solid fa-book-bookmark mr-1"></i>Sổ mã quản lý nội bộ là nguồn chân lý duy nhất bảo đảm mỗi mã chỉ cấp cho 1 chuẩn tại một thời điểm.</p>
            <div class="flex gap-2">
              <button type="button" (click)="close.emit()" [disabled]="isLoadingRegistry()" class="px-4 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-black disabled:opacity-40">Đóng</button>
              <button type="button" (click)="loadRegistry()" [disabled]="isLoadingRegistry()" class="px-4 py-2 rounded-lg bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-200 text-xs font-black disabled:opacity-40 shadow-xs transition-colors">
                <i class="fa-solid fa-rotate mr-1"></i>Làm mới
              </button>
            </div>
          }
        </div>

        @if (showEventsDrawer()) {
          <div class="absolute inset-0 z-30 flex flex-col bg-white dark:bg-slate-900 animate-fade-in" role="dialog" aria-modal="true" aria-labelledby="events-drawer-title">
            <div class="w-full h-full flex flex-col overflow-hidden">
              <div class="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-800/40 shrink-0">
                <div class="flex items-center gap-2">
                  <i class="fa-solid fa-clock-rotate-left text-indigo-600 dark:text-indigo-400" aria-hidden="true"></i>
                  <h4 id="events-drawer-title" class="text-sm font-black text-slate-800 dark:text-slate-100">
                    Lịch sử vòng đời mã: <span class="font-mono text-indigo-600 dark:text-indigo-400 font-black">{{selectedCodeForEvents()}}</span>
                  </h4>
                </div>
                <button
                  type="button"
                  (click)="closeEventsDrawer()"
                  class="w-7 h-7 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-200/50 dark:hover:bg-slate-700/50 flex items-center justify-center transition"
                  aria-label="Đóng lịch sử sự kiện"
                >
                  <i class="fa-solid fa-xmark" aria-hidden="true"></i>
                </button>
              </div>

              <div class="p-5 overflow-y-auto flex-1 custom-scrollbar space-y-3">
                @if (isLoadingEvents()) {
                  <div class="py-12 text-center text-slate-400">
                    <i class="fa-solid fa-spinner fa-spin text-2xl mb-2 text-indigo-500" aria-hidden="true"></i>
                    <p class="text-xs font-bold">Đang tải lịch sử sự kiện...</p>
                  </div>
                } @else if (selectedCodeEvents().length === 0) {
                  <div class="py-12 text-center text-slate-400">
                    <i class="fa-solid fa-clock-rotate-left text-2xl mb-2 opacity-40" aria-hidden="true"></i>
                    <p class="text-xs font-bold">Chưa có sự kiện nào được ghi nhận cho mã này.</p>
                  </div>
                } @else {
                  <div class="relative border-l-2 border-indigo-200 dark:border-indigo-900/60 ml-3 pl-4 space-y-4">
                    @for (event of selectedCodeEvents(); track event.id || event.eventId || $index) {
                      <div class="relative group">
                        <span class="absolute -left-[23px] top-1.5 w-3 h-3 rounded-full border-2 border-white dark:border-slate-900" [ngClass]="codeEventDotClass(event.type)"></span>
                        <div class="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 p-3.5 space-y-2">
                          <div class="flex flex-wrap items-center justify-between gap-2">
                            <div class="flex items-center gap-2">
                              <span [class]="codeEventTypeBadgeClass(event.type)">
                                {{codeEventTypeLabel(event.type)}}
                              </span>
                              <span class="text-[10px] font-bold text-slate-500 dark:text-slate-400 bg-white dark:bg-slate-800 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700">
                                {{codeEventSourceLabel(event.source)}}
                              </span>
                            </div>
                            <span class="text-[11px] font-mono text-slate-400">
                              {{formatTimestamp(event.createdAt)}}
                            </span>
                          </div>

                          @if (event.reason) {
                            <p class="text-xs text-slate-700 dark:text-slate-200 font-semibold">
                              {{event.reason}}
                            </p>
                          }

                          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-slate-200/60 dark:border-slate-700/60 text-[11px]">
                            <div>
                              <span class="text-slate-400">Người thực hiện: </span>
                              <strong class="text-slate-700 dark:text-slate-200">{{event.actorName || event.actorUid || '(Hệ thống)'}}</strong>
                            </div>
                            @if (event.assignmentSequence) {
                              <div class="sm:text-right">
                                <span class="text-slate-400">Lượt cấp thứ: </span>
                                <strong class="text-slate-700 dark:text-slate-200">#{{event.assignmentSequence}}</strong>
                              </div>
                            }
                          </div>

                          <div class="mt-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-2 text-[10px] font-mono grid grid-cols-2 gap-2">
                            <div>
                              <div class="text-slate-400 font-bold uppercase tracking-wider mb-0.5">Trước:</div>
                              <div class="text-slate-600 dark:text-slate-300">Chuẩn: {{event.before.standardId || '(trống)'}}</div>
                              <div class="text-slate-600 dark:text-slate-300">Trạng thái: {{event.before.registryStatus || event.before.lifecycleStatus || '(chưa có)'}}</div>
                            </div>
                            <div class="border-l border-slate-100 dark:border-slate-800 pl-2">
                              <div class="text-emerald-600 dark:text-emerald-400 font-bold uppercase tracking-wider mb-0.5">Sau:</div>
                              <div class="text-emerald-700 dark:text-emerald-300 font-bold">Chuẩn: {{event.after.standardId || '(trống)'}}</div>
                              <div class="text-emerald-700 dark:text-emerald-300">Trạng thái: {{event.after.registryStatus || event.after.lifecycleStatus || '(chưa có)'}}</div>
                            </div>
                          </div>
                        </div>
                      </div>
                    }
                  </div>
                }
              </div>

              <div class="px-5 py-3 border-t border-slate-100 dark:border-slate-800 flex justify-end bg-slate-50/70 dark:bg-slate-800/40 shrink-0">
                <button
                  type="button"
                  (click)="closeEventsDrawer()"
                  class="px-4 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-200 text-xs font-bold transition"
                >
                  Đóng
                </button>
              </div>
            </div>
          </div>
        }
      </app-modal-shell>
    }
  `,
})
export class StandardsInternalIdSyncModalComponent {
  readonly stdService = inject(StandardService);
  readonly confirmation = inject(ConfirmationService);
  readonly toast = inject(ToastService);
  private readonly SCAN_TIMEOUT_MS = 120_000;
  private readonly POST_APPLY_VERIFICATION_TIMEOUT_MS = 120_000;

  isOpen = input(false);
  close = output<void>();
  initialView = input<SyncView>('scan');

  activeView = signal<SyncView>('scan');
  registryEntries = signal<StandardCodeRegistry[]>([]);
  isLoadingRegistry = signal(false);
  registryFilter = signal<RegistryFilter>('ALL');
  registrySearchQuery = signal('');
  certificationInfo = signal<{ verified: boolean; verifiedAt?: any; verifiedByName?: string; schemaVersion?: number } | null>(null);
  isLoadingCertification = signal(false);
  selectedCodeEvents = signal<StandardCodeEvent[]>([]);
  selectedCodeForEvents = signal<string | null>(null);
  isLoadingEvents = signal(false);
  showEventsDrawer = signal(false);
  report = signal<StandardInternalIdSyncReport | null>(null);
  corrections = signal<Record<string, string>>({});
  /** null means the initial/default scope: all safe changes are selected. */
  selectedSafeChangeKeys = signal<Set<string> | null>(null);
  isScanning = signal(false);
  isApplying = signal(false);
  applyProgress = signal<SyncBatchProgress | null>(null);
  partialFailure = signal<StandardSyncPartialFailureError | null>(null);
  errorMessage = signal('');
  isBusy = computed(() => this.isScanning() || this.isApplying());
  activeFilter = signal<SyncFilter>('all');
  searchQuery = signal('');

  historyBatches = signal<StandardInternalIdSyncBatch[]>([]);
  isLoadingHistory = signal(false);
  expandedBatchId = signal<string | null>(null);

  readonly filterOptions: readonly {
    key: SyncFilter;
    label: string;
    icon: string;
    description: string;
  }[] = [
    { key: 'all', label: 'Tất cả', icon: 'fa-solid fa-layer-group', description: 'Hiển thị mọi nhóm cần xem xét.' },
    { key: 'manual', label: 'Cần nhập mã', icon: 'fa-solid fa-pen-to-square', description: 'Hồ sơ vật lý thiếu hoặc sai định dạng mã.' },
    { key: 'safe', label: 'Thay đổi an toàn', icon: 'fa-solid fa-circle-check', description: 'Các thay đổi xác định rõ có thể ghi tự động.' },
    { key: 'duplicate', label: 'Trùng mã', icon: 'fa-solid fa-clone', description: 'Nhiều hồ sơ hiện tại cùng sở hữu một mã.' },
    { key: 'registry', label: 'Sổ mã', icon: 'fa-solid fa-database', description: 'Mã và thông tin sở hữu trong sổ mã không khớp.' },
    { key: 'reference', label: 'Tham chiếu', icon: 'fa-solid fa-link', description: 'Yêu cầu hoặc nhật ký không khớp hồ sơ vật lý.' },
  ];

  manualIssues = computed(() => (this.report()?.issues || []).filter(issue =>
    issue.collection === 'reference_standards' &&
    (issue.kind === 'MISSING' || issue.kind === 'INVALID_FORMAT')
  ));
  safeChanges = computed(() => this.report()?.safeChanges || []);
  nonManualConflicts = computed(() => {
    const manualIds = new Set(this.manualIssues().map(issue => issue.id));
    return (this.report()?.conflicts || []).filter(issue => !manualIds.has(issue.id));
  });
  filteredManualIssues = computed(() => this.manualIssues().filter(issue =>
    (this.activeFilter() === 'all' || this.activeFilter() === 'manual') && this.matchesSearch([
      issue.collection, issue.documentId, issue.standardId, issue.internalId, issue.kind,
      issue.parentStandardId, issue.referencedStandardId, issue.rawDocumentId, issue.canonicalDocumentId,
      issue.message, issue.detail, issue.suggestion, issue.suggestedInternalId,
    ])
  ));
  filteredSafeChanges = computed(() => this.safeChanges().filter(change =>
    (this.activeFilter() === 'all' || this.activeFilter() === 'safe') && this.matchesSearch([
      change.collection, change.documentId, change.field, change.before, change.after, change.reason,
    ])
  ));
  filteredSafeChangeGroups = computed(() => {
    const activeFilter = this.activeFilter();
    if (activeFilter !== 'all' && activeFilter !== 'safe') return [];
    const queryValues = (change: StandardInternalIdSyncChange): readonly unknown[] => [
      change.collection, change.documentId, change.field, change.before, change.after, change.reason,
    ];
    const groups = new Map<string, StandardInternalIdSyncChange[]>();
    for (const change of this.safeChanges()) {
      const key = this.safeDocumentKey(change);
      groups.set(key, [...(groups.get(key) || []), change]);
    }
    return [...groups.entries()]
      // Keep the full document group visible after a search matches one of
      // its fields, so the displayed count matches what the checkbox selects.
      .filter(([, changes]) => changes.some(change => this.matchesSearch(queryValues(change))))
      .map(([key, changes]) => ({ key, changes }));
  });
  visibleSafeChangeGroups = computed(() => this.filteredSafeChangeGroups().slice(0, 80));
  filteredConflicts = computed(() => this.nonManualConflicts().filter(issue =>
    this.conflictMatchesActiveFilter(issue) && this.matchesSearch([
      issue.collection, issue.documentId, issue.standardId, issue.internalId, issue.kind,
      issue.parentStandardId, issue.referencedStandardId, issue.rawDocumentId, issue.canonicalDocumentId,
      issue.message, issue.detail, issue.suggestion, issue.suggestedInternalId,
    ])
  ));
  visibleSafeChanges = computed(() => this.filteredSafeChanges().slice(0, 80));
  visibleConflicts = computed(() => this.filteredConflicts().slice(0, 120));
  filteredItemCount = computed(() => this.filteredManualIssues().length + this.filteredSafeChanges().length + this.filteredConflicts().length);

  selectedSafeChanges = computed(() => {
    const selected = this.selectedSafeChangeKeys();
    return selected === null
      ? this.safeChanges()
      : this.safeChanges().filter(change => selected.has(this.safeDocumentKey(change)));
  });
  selectedSafeChangeCount = computed(() => this.selectedSafeChanges().length);
  selectedSafeDocumentCount = computed(() => new Set(this.selectedSafeChanges().map(change => this.safeDocumentKey(change))).size);
  quickBatchPlan = computed(() => planInternalIdBatches(this.safeChanges()));
  allSafeChangesSelected = computed(() => {
    return this.safeChanges().length > 0 && this.selectedSafeChangeCount() === this.safeChanges().length;
  });
  /**
   * Selects the first not-yet-completely-selected atomic batch. When the
   * default scope is "all", this intentionally points to batch 1 so the
   * operator can immediately switch from the full preview to a safe pilot.
   */
  quickBatchTarget = computed(() => {
    const chunks = this.quickBatchPlan().chunks;
    if (chunks.length === 0) return null;
    if (this.allSafeChangesSelected()) return chunks[0];

    const selected = this.selectedSafeChangeKeys() || new Set<string>();
    return chunks.find(chunk => {
      const keys = new Set(chunk.changes.map(change => this.safeDocumentKey(change)));
      return [...keys].some(key => !selected.has(key));
    }) || null;
  });
  selectedReport = computed<StandardInternalIdSyncReport | null>(() => {
    const current = this.report();
    return current ? { ...current, safeChanges: this.selectedSafeChanges() } : null;
  });

  targetCodeCounts = computed(() => countTargetCodes(this.corrections()));
  correctionValidations = computed(() => validateInternalIdCorrections(this.corrections(), this.report()));
  hasInvalidCorrections = computed(() => {
    for (const result of this.correctionValidations().values()) {
      if (!result.valid) return true;
    }
    return false;
  });
  applySummary = computed<StandardInternalIdApplySummary>(() =>
    calculateInternalIdApplySummary(this.selectedReport(), this.corrections())
  );

  registryStats = computed(() => {
    const entries = this.registryEntries();
    let assigned = 0;
    let available = 0;
    let conflict = 0;
    let migrated = 0;
    for (const entry of entries) {
      if (entry.migrationStatus === 'MIGRATED') migrated++;
      if (entry.status === 'ASSIGNED') assigned++;
      else if (entry.status === 'AVAILABLE') available++;
      else if (entry.status === 'CONFLICT') conflict++;
    }
    return {
      total: entries.length,
      assigned,
      available,
      conflict,
      migrated,
    };
  });

  filteredRegistryEntries = computed(() => {
    const filter = this.registryFilter();
    const query = this.registrySearchQuery().trim().toLowerCase();
    return this.registryEntries().filter(entry => {
      if (filter === 'ASSIGNED' && entry.status !== 'ASSIGNED') return false;
      if (filter === 'AVAILABLE' && entry.status !== 'AVAILABLE') return false;
      if (filter === 'CONFLICT' && entry.status !== 'CONFLICT') return false;
      if (filter === 'MIGRATED' && entry.migrationStatus !== 'MIGRATED') return false;
      if (!query) return true;
      return (
        entry.internal_id.toLowerCase().includes(query) ||
        (entry.currentStandardId && entry.currentStandardId.toLowerCase().includes(query)) ||
        (entry.lastReleasedStandardId && entry.lastReleasedStandardId.toLowerCase().includes(query)) ||
        (entry.migratedTo && entry.migratedTo.toLowerCase().includes(query))
      );
    });
  });

  visibleRegistryEntries = computed(() => this.filteredRegistryEntries().slice(0, 200));

  constructor() {
    effect(() => {
      const open = this.isOpen();
      if (open) {
        // scan() reads the busy signals before it changes them. Keep those
        // signals out of this effect so finishing one scan cannot start a new
        // scan indefinitely.
        untracked(() => {
          void this.scan();
        });
      } else {
        this.report.set(null);
        this.corrections.set({});
        this.selectedSafeChangeKeys.set(null);
        this.errorMessage.set('');
        this.partialFailure.set(null);
        this.applyProgress.set(null);
        this.activeFilter.set('all');
        this.searchQuery.set('');
        this.activeView.set('scan');
        this.historyBatches.set([]);
        this.expandedBatchId.set(null);
        this.registryEntries.set([]);
        this.selectedCodeEvents.set([]);
        this.selectedCodeForEvents.set(null);
        this.showEventsDrawer.set(false);
      }
    });

    effect(() => {
      const view = this.initialView();
      if (this.isOpen()) {
        untracked(() => {
          this.setView(view);
        });
      }
    });
  }

  setView(view: SyncView): void {
    this.activeView.set(view);
    if (view === 'history') {
      void this.loadHistory();
    } else if (view === 'registry') {
      void this.loadRegistry();
      void this.loadCertification();
    }
  }

  async scan(preserveApplyProgress = false, timeoutMs = this.SCAN_TIMEOUT_MS): Promise<void> {
    if (this.isScanning() || this.isApplying()) return;
    if (!preserveApplyProgress) this.applyProgress.set(null);
    this.isScanning.set(true);
    this.errorMessage.set('');
    let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
    const timeoutCode = preserveApplyProgress
      ? 'POST_APPLY_VERIFICATION_TIMEOUT'
      : 'INTERNAL_ID_SCAN_TIMEOUT';
    try {
      const scanPromise = this.stdService.scanInternalIdSync();
      const report = timeoutMs && timeoutMs > 0
        ? await Promise.race([
            scanPromise,
            new Promise<never>((_, reject) => {
              timeoutHandle = setTimeout(() => reject(new Error(timeoutCode)), timeoutMs);
            }),
          ])
        : await scanPromise;
      this.setReport(report);
    } catch (error: any) {
      console.error('[StandardsInternalIdSync] Scan failed:', error);
      this.errorMessage.set(
        error?.message === 'POST_APPLY_VERIFICATION_TIMEOUT'
          ? 'Đồng bộ đã ghi xong, nhưng quét xác minh sau đồng bộ mất quá lâu. Có thể bấm “Quét lại” để xác minh khi kết nối ổn định.'
          : error?.message === 'INTERNAL_ID_SCAN_TIMEOUT'
            ? 'Quét mã nội bộ mất quá lâu và đã được dừng chờ để tránh khóa cửa sổ. Có thể bấm “Quét lại” khi kết nối ổn định.'
          : 'Không thể kiểm tra dữ liệu mã quản lý. Vui lòng thử lại.'
      );
    } finally {
      if (timeoutHandle) clearTimeout(timeoutHandle);
      this.isScanning.set(false);
    }
  }

  private setReport(report: StandardInternalIdSyncReport): void {
    this.report.set(report);
    // A fresh scan is a new, explicit preview. Default to all deterministic
    // changes selected, while keeping the selection visible and editable.
    this.selectedSafeChangeKeys.set(new Set(report.safeChanges.map(change => this.safeDocumentKey(change))));
  }

  private safeDocumentKey(change: StandardInternalIdSyncChange): string {
    return `${change.collection}/${change.documentId}`;
  }

  async loadHistory(): Promise<void> {
    if (this.isLoadingHistory()) return;
    this.isLoadingHistory.set(true);
    this.errorMessage.set('');
    try {
      const batches = await this.stdService.getRecentBatches(20);
      this.historyBatches.set(batches);
    } catch (error: any) {
      console.error('[StandardsInternalIdSync] History load failed:', error);
      this.errorMessage.set('Không thể tải lịch sử thay đổi mã. Vui lòng thử lại.');
    } finally {
      this.isLoadingHistory.set(false);
    }
  }

  toggleBatch(batchId: string): void {
    this.expandedBatchId.update(current => current === batchId ? null : batchId);
  }

  exportJson(): void {
    const current = this.report();
    if (!current) return;
    const content = exportReportJson(current, this.applySummary());
    const timestampStr = this.formatTimestampForFile(current.generatedAt);
    this.triggerDownload(content, `internal-id-sync-scan-${timestampStr}.json`, 'application/json;charset=utf-8');
  }

  exportCsv(): void {
    const current = this.report();
    if (!current) return;
    const content = exportReportCsv(current, this.applySummary());
    const timestampStr = this.formatTimestampForFile(current.generatedAt);
    this.triggerDownload(content, `internal-id-sync-scan-${timestampStr}.csv`, 'text/csv;charset=utf-8');
  }

  private triggerDownload(content: string, filename: string, mimeType: string): void {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
    this.toast.show(`Đã xuất báo cáo: ${filename}`, 'success');
  }

  private formatTimestampForFile(timestamp: number): string {
    const d = new Date(timestamp);
    if (isNaN(d.getTime())) return 'report';
    return d.toISOString().replace(/[:.]/g, '-').slice(0, 19);
  }

  correctionValue(documentId: string): string {
    return this.corrections()[documentId] || '';
  }

  setCorrection(documentId: string, value: string): void {
    const normalized = normalizeInternalId(value).slice(0, 5);
    this.corrections.update(current => ({ ...current, [documentId]: normalized }));
  }

  getCorrectionValidation(documentId: string): CorrectionValidationResult {
    return this.correctionValidations().get(documentId) || { level: 'empty', message: '', valid: true };
  }

  collectionLabel(collection: string): string {
    const labels: Record<string, string> = {
      reference_standards: 'Hồ sơ chất chuẩn',
      reference_standard_logs: 'Nhật ký sử dụng chất chuẩn',
      standard_requests: 'Yêu cầu chất chuẩn',
      purchase_requests: 'Yêu cầu mua chất chuẩn',
      standard_usages: 'Nhật ký sử dụng',
      standard_code_registry: 'Sổ mã chất chuẩn',
    };
    return labels[collection] || 'Dữ liệu chất chuẩn';
  }

  fieldLabel(field: string): string {
    const labels: Record<string, string> = {
      internal_id: 'Mã quản lý nội bộ',
      internalId: 'Mã quản lý nội bộ',
      standardId: 'Hồ sơ chất chuẩn',
      usageLogs: 'Nhật ký sử dụng',
      __document__: 'Hồ sơ',
      migrationStatus: 'Trạng thái chuyển đổi',
      migratedTo: 'Mã đích',
      status: 'Trạng thái',
      ownerStandardId: 'Hồ sơ sở hữu',
      ownerStandardInternalId: 'Mã của hồ sơ sở hữu',
    };
    return labels[field] || 'Thông tin hồ sơ';
  }

  issueKindLabel(kind: string): string {
    const labels: Record<string, string> = {
      MISSING: 'Thiếu mã',
      INVALID_FORMAT: 'Sai định dạng mã',
      DUPLICATE_ACTIVE: 'Trùng mã đang dùng',
      REGISTRY_MISMATCH: 'Sổ mã không khớp',
      REGISTRY_KEY_MISMATCH: 'Sổ mã cần đối chiếu',
      REQUEST_REFERENCE: 'Yêu cầu chưa khớp hồ sơ',
      USAGE_REFERENCE: 'Nhật ký chưa khớp hồ sơ',
      MISSING_REFERENCE: 'Thiếu liên kết hồ sơ',
      PARENT_REFERENCE_MISMATCH: 'Liên kết hồ sơ không khớp',
    };
    return labels[kind] || 'Cần đối chiếu';
  }

  documentDisplayLabel(change: Pick<StandardInternalIdSyncChange, 'collection' | 'field' | 'before' | 'after'>): string {
    const field = String(change.field || '');
    const isBusinessCode = field === 'internal_id' || field === 'internalId' || field === 'ownerStandardInternalId';
    const businessCode = String(change.after || change.before || '').trim();
    return isBusinessCode && businessCode
      ? `${this.collectionLabel(change.collection)} · ${businessCode}`
      : this.collectionLabel(change.collection);
  }

  setFilter(filter: SyncFilter): void {
    this.activeFilter.set(filter);
  }

  setSearchQuery(value: string): void {
    this.searchQuery.set(value);
  }

  validCorrectionCount(): number {
    return Object.entries(this.corrections())
      .filter(([id, raw]) => String(raw || '').trim() && this.getCorrectionValidation(id).valid)
      .length;
  }

  toggleAllSafeChanges(selected: boolean): void {
    this.selectedSafeChangeKeys.set(selected
      ? new Set(this.safeChanges().map(change => this.safeDocumentKey(change)))
      : new Set<string>());
  }

  selectQuickBatch(): void {
    if (this.isBusy()) return;
    const batch = this.quickBatchTarget();
    if (!batch) return;

    this.selectedSafeChangeKeys.set(new Set(
      batch.changes.map(change => this.safeDocumentKey(change))
    ));
    this.toast.show(
      `Đã chọn đợt ${batch.batchIndex}: ${batch.changeCount} thay đổi hợp lệ trên ${batch.documentCount} tài liệu.`,
      'info',
    );
  }

  isSafeDocumentSelected(documentKey: string): boolean {
    const selected = this.selectedSafeChangeKeys();
    return selected === null || selected.has(documentKey);
  }

  toggleSafeDocument(documentKey: string, selected: boolean): void {
    const next = new Set(this.selectedSafeChangeKeys() ?? this.safeChanges().map(change => this.safeDocumentKey(change)));
    if (selected) next.add(documentKey);
    else next.delete(documentKey);
    this.selectedSafeChangeKeys.set(next);
  }

  filterClass(filter: SyncFilter): string {
    const active = this.activeFilter() === filter;
    return active
      ? 'shrink-0 rounded-lg bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-200 px-2.5 py-1.5 ring-1 ring-amber-300/80 dark:ring-amber-700/80'
      : 'shrink-0 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 px-2.5 py-1.5';
  }

  filterCount(filter: SyncFilter): number {
    switch (filter) {
      case 'all':
        return this.manualIssues().length + this.safeChanges().length + this.nonManualConflicts().length;
      case 'manual':
        return this.manualIssues().length;
      case 'safe':
        return this.safeChanges().length;
      case 'duplicate':
        return this.nonManualConflicts().filter(issue => issue.kind === 'DUPLICATE_ACTIVE').length;
      case 'registry':
        return this.nonManualConflicts().filter(issue =>
          issue.kind === 'REGISTRY_MISMATCH' || issue.kind === 'REGISTRY_KEY_MISMATCH'
        ).length;
      case 'reference':
        return this.nonManualConflicts().filter(issue =>
          issue.kind === 'REQUEST_REFERENCE' ||
          issue.kind === 'USAGE_REFERENCE' ||
          issue.kind === 'MISSING_REFERENCE' ||
          issue.kind === 'PARENT_REFERENCE_MISMATCH'
        ).length;
    }
  }

  showFilter(filter: 'manual' | 'safe'): boolean {
    return this.activeFilter() === 'all' || this.activeFilter() === filter;
  }

  showConflictGroup(): boolean {
    return this.activeFilter() === 'all'
      || this.activeFilter() === 'duplicate'
      || this.activeFilter() === 'registry'
      || this.activeFilter() === 'reference';
  }

  private conflictMatchesActiveFilter(issue: StandardInternalIdSyncIssue): boolean {
    const active = this.activeFilter();
    if (active === 'all') return true;
    if (active === 'duplicate') return issue.kind === 'DUPLICATE_ACTIVE';
    if (active === 'registry') return issue.kind === 'REGISTRY_MISMATCH' || issue.kind === 'REGISTRY_KEY_MISMATCH';
    if (active === 'reference') {
      return issue.kind === 'REQUEST_REFERENCE' ||
        issue.kind === 'USAGE_REFERENCE' ||
        issue.kind === 'MISSING_REFERENCE' ||
        issue.kind === 'PARENT_REFERENCE_MISMATCH';
    }
    return false;
  }

  private matchesSearch(values: readonly unknown[]): boolean {
    const query = this.searchQuery().trim().toLocaleLowerCase('vi-VN');
    if (!query) return true;
    return values.some(value => value !== null && value !== undefined
      && String(value).toLocaleLowerCase('vi-VN').includes(query));
  }

  inputClass(documentId: string): string {
    const val = this.getCorrectionValidation(documentId);
    const base = 'w-full rounded-xl bg-white dark:bg-slate-900 px-3 py-2 text-sm font-black font-mono uppercase tracking-wider outline-none transition-all ';
    if (!this.correctionValue(documentId)) {
      return base + 'border border-amber-300 dark:border-amber-800 text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-amber-500/40';
    }
    if (!val.valid) {
      return base + 'border border-red-400 dark:border-red-600 text-red-700 dark:text-red-300 bg-red-50/40 dark:bg-red-950/30 focus:ring-2 focus:ring-red-500/40';
    }
    return base + 'border border-emerald-400 dark:border-emerald-600 text-emerald-800 dark:text-emerald-200 bg-emerald-50/40 dark:bg-emerald-950/30 focus:ring-2 focus:ring-emerald-500/40';
  }

  validationTextClass(level: string): string {
    switch (level) {
      case 'valid':
        return 'text-emerald-700 dark:text-emerald-300';
      case 'invalid_format':
      case 'duplicate_in_batch':
        return 'text-red-600 dark:text-red-400';
      case 'conflict_existing_owner':
        return 'text-amber-700 dark:text-amber-300';
      default:
        return 'text-slate-500 dark:text-slate-400';
    }
  }

  validationIconClass(level: string): string {
    switch (level) {
      case 'valid':
        return 'fa-solid fa-circle-check';
      case 'invalid_format':
      case 'duplicate_in_batch':
        return 'fa-solid fa-circle-xmark';
      case 'conflict_existing_owner':
        return 'fa-solid fa-triangle-exclamation';
      default:
        return 'fa-solid fa-circle-info';
    }
  }

  canApply(): boolean {
    const current = this.report();
    if (!current || this.hasInvalidCorrections()) return false;
    // The fallback keeps this method usable in lightweight non-DI regression
    // tests that instantiate the component prototype directly.
    const selectedCount = typeof (this as any).selectedSafeChangeCount === 'function'
      ? this.selectedSafeChangeCount()
      : current.safeChanges.length;
    return selectedCount > 0 || this.validCorrectionCount() > 0;
  }

  async apply(): Promise<void> {
    const current = this.report();
    if (!current || !this.canApply() || this.isBusy()) return;

    const summary = this.applySummary();
    const batchText = summary.estimatedBatches > 1
      ? `(Ước tính chia thành ${summary.estimatedBatches} đợt xử lý)`
      : `(1 đợt xử lý)`;

    const confirmMessage = [
      `TỔNG QUAN THAY ĐỔI ${batchText}:`,
      `• Tổng cộng ${summary.totalChanges} thay đổi trên ${summary.totalDocuments} tài liệu nghiệp vụ`,
      `• Thao tác ghi thực tế: ${summary.actualWrites} lần ghi dữ liệu (bao gồm nhật ký truy vết)`,
      ``,
      `PHẠM VI ÁP DỤNG:`,
      `• ${summary.physicalStandardsCount} chuẩn vật lý (${summary.manualCount} mã đối chiếu thủ công, ${summary.byChangeType?.codeNormalization || 0} mã chuẩn hóa)`,
      `• ${summary.registryCount} mục trong sổ mã được đồng bộ`,
      `• ${summary.requestsCount} yêu cầu mượn và mua được cập nhật bản lưu mã`,
      `• ${summary.usageCount} nhật ký sử dụng & nhật ký lồng cập nhật`,
      ``,
      `PHẠM VI LOẠI TRỪ & CẢNH BÁO:`,
      summary.blockingIssuesCount > 0
        ? `• ${summary.blockingIssuesCount} lỗi nghiêm trọng sẽ KHÔNG được áp dụng trong đợt này (cần xử lý riêng).`
        : `• Không có lỗi nghiêm trọng nào.`,
      `• Các cảnh báo về bản lưu lịch sử sẽ KHÔNG bị ghi đè tự động.`,
      ``,
      `Hệ thống sẽ kiểm tra lại dữ liệu trước khi áp dụng thay đổi để bảo đảm an toàn.`,
    ].join('\n');

    if (!await this.confirmation.confirm({
      title: 'Xác nhận áp dụng đồng bộ',
      message: confirmMessage,
      confirmText: 'Áp dụng đồng bộ',
      cancelText: 'Hủy',
    })) return;

    this.isApplying.set(true);
    this.errorMessage.set('');
    this.partialFailure.set(null);
    this.applyProgress.set(null);
    let appliedBatchIds: string[] | null = null;
    try {
      const batchIds = await this.stdService.applyInternalIdSync(
        current,
        this.corrections(),
        this.selectedSafeChangeKeys() === null ? undefined : [...this.selectedSafeChangeKeys()!],
        progress => {
          this.applyProgress.set(progress);
        },
      );
      appliedBatchIds = batchIds;
      this.toast.show(`Đã đồng bộ mã nội bộ qua ${batchIds.length} đợt xử lý.`, 'success');
      this.corrections.set({});
    } catch (error: any) {
      console.error('[StandardsInternalIdSync] Apply failed:', error);
      if (error instanceof StandardSyncPartialFailureError || error?.name === 'StandardSyncPartialFailureError') {
        this.partialFailure.set(error);
        this.errorMessage.set('Một phần thay đổi đã được áp dụng. Hãy quét lại dữ liệu và tiếp tục phần còn lại.');
        this.toast.show(`Đồng bộ dở dang: đã ghi ${error.completedBatchIds?.length || 0} đợt xử lý.`, 'warning');
      } else {
        this.errorMessage.set('Không thể áp dụng thay đổi mã quản lý. Vui lòng thử lại.');
      }
    } finally {
      this.isApplying.set(false);
      if (!appliedBatchIds) this.applyProgress.set(null);
    }

    if (!appliedBatchIds) return;

    const completedProgress = this.applyProgress() || {
      currentBatch: appliedBatchIds.length,
      totalBatches: appliedBatchIds.length,
      completedChanges: summary.totalChanges,
      totalChanges: summary.totalChanges,
      percent: 100,
      phase: 'ALL_COMPLETED' as const,
      message: `Đã đồng bộ thành công toàn bộ ${appliedBatchIds.length} đợt xử lý (${summary.totalChanges} thay đổi).`,
    };

    this.applyProgress.set({
      ...completedProgress,
      phase: 'RE_SCANNING',
      message: `Đã ghi xong ${appliedBatchIds.length}/${appliedBatchIds.length} đợt xử lý. Đang quét xác minh dữ liệu sau đồng bộ...`,
    });

    // A committed sync must never leave the modal permanently busy just
    // because the follow-up verification read stalls. Normal scans are also
    // bounded, while this verification pass uses a tighter timeout.
    await this.scan(true, this.POST_APPLY_VERIFICATION_TIMEOUT_MS);

    if (this.errorMessage()) {
      this.applyProgress.set({
        ...completedProgress,
        phase: 'ALL_COMPLETED',
        message: `Đồng bộ đã hoàn tất ${appliedBatchIds.length} đợt xử lý; chưa làm mới được dữ liệu hiển thị. Có thể bấm “Quét lại” để xác minh lại.`,
      });
      this.toast.show('Đồng bộ đã hoàn tất, nhưng bước quét xác minh sau đồng bộ chưa thành công.', 'warning');
      return;
    }

    this.applyProgress.set({
      ...completedProgress,
      phase: 'ALL_COMPLETED',
      message: `Hoàn tất đồng bộ ${appliedBatchIds.length} đợt xử lý (${completedProgress.totalChanges} thay đổi). Dữ liệu đã được quét xác minh và làm mới.`,
    });
  }

  async retryRemainingAfterPartialFailure(): Promise<void> {
    this.partialFailure.set(null);
    this.errorMessage.set('');
    await this.scan();
  }

  formatValue(value: unknown): string {
    if (value === null || value === undefined || value === '') return '(trống)';
    if (typeof value === 'object') return JSON.stringify(value);
    return String(value);
  }

  async loadRegistry(): Promise<void> {
    if (this.isLoadingRegistry()) return;
    this.isLoadingRegistry.set(true);
    this.errorMessage.set('');
    try {
      const entries = await this.stdService.listRegistryEntries();
      this.registryEntries.set(entries);
    } catch (error: any) {
      console.error('[StandardsInternalIdSync] Load registry failed:', error);
      this.errorMessage.set('Không thể tải dữ liệu sổ mã quản lý. Vui lòng thử lại.');
    } finally {
      this.isLoadingRegistry.set(false);
    }
  }

  async loadCertification(): Promise<void> {
    this.isLoadingCertification.set(true);
    try {
      const info = await this.stdService.getCertificationInfo();
      this.certificationInfo.set(info);
    } catch (error: any) {
      console.error('[StandardsInternalIdSync] Load certification failed:', error);
      this.certificationInfo.set(null);
    } finally {
      this.isLoadingCertification.set(false);
    }
  }

  async openCodeEvents(internalId: string): Promise<void> {
    this.selectedCodeForEvents.set(internalId);
    this.showEventsDrawer.set(true);
    this.isLoadingEvents.set(true);
    this.selectedCodeEvents.set([]);
    try {
      const events = await this.stdService.listCodeEvents({ internalId });
      this.selectedCodeEvents.set(events);
    } catch (error: any) {
      console.error('[StandardsInternalIdSync] Load code events failed:', error);
      this.toast.show('Không thể tải lịch sử sự kiện của mã ' + internalId, 'error');
    } finally {
      this.isLoadingEvents.set(false);
    }
  }

  closeEventsDrawer(): void {
    this.showEventsDrawer.set(false);
    this.selectedCodeForEvents.set(null);
    this.selectedCodeEvents.set([]);
  }

  exportRegistryCsv(): void {
    const entries = this.filteredRegistryEntries();
    if (entries.length === 0) return;

    const headers = [
      'Mã quản lý',
      'Trạng thái',
      'Chuẩn đang giữ',
      'Số lượt cấp',
      'Lần cấp gần nhất',
      'Lần trả gần nhất',
      'Chuẩn trả gần nhất',
      'Trạng thái Alias',
      'Mã đích Alias',
    ];

    const escapeCsv = (val: any) => {
      const str = val === null || val === undefined ? '' : String(val);
      return str.includes('"') || str.includes(',') || str.includes('\n') || str.includes('\r')
        ? '"' + str.replace(/"/g, '""') + '"'
        : str;
    };

    const rows = entries.map(e => [
      escapeCsv(e.internal_id),
      escapeCsv(e.status),
      escapeCsv(e.currentStandardId || ''),
      escapeCsv(e.assignmentCount || 0),
      escapeCsv(this.formatTimestamp(e.lastAssignedAt)),
      escapeCsv(this.formatTimestamp(e.lastReleasedAt)),
      escapeCsv(e.lastReleasedStandardId || ''),
      escapeCsv(e.migrationStatus || ''),
      escapeCsv(e.migratedTo || ''),
    ].join(','));

    const csvContent = '\uFEFF' + [headers.join(','), ...rows].join(String.fromCharCode(13, 10));
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const now = new Date();
    const dateStr = [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, '0'),
      String(now.getDate()).padStart(2, '0'),
      '_',
      String(now.getHours()).padStart(2, '0'),
      String(now.getMinutes()).padStart(2, '0'),
    ].join('');
    link.download = 'so-ma-noi-bo-' + dateStr + '.csv';
    link.click();
    URL.revokeObjectURL(url);
    this.toast.show('Đã xuất danh sách ' + entries.length + ' mã ra tệp CSV.', 'success');
  }

  codeEventTypeLabel(type: string): string {
    switch (type) {
      case 'ASSIGNED': return 'Cấp mã';
      case 'RELEASED': return 'Thu hồi / Trả mã';
      case 'REASSIGNED': return 'Đổi chủ sở hữu';
      case 'RECONCILED': return 'Khắc phục đối soát';
      default: return type || 'Sự kiện';
    }
  }

  codeEventTypeBadgeClass(type: string): string {
    switch (type) {
      case 'ASSIGNED':
        return 'inline-flex items-center px-2 py-0.5 rounded text-[10px] font-black bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300';
      case 'RELEASED':
        return 'inline-flex items-center px-2 py-0.5 rounded text-[10px] font-black bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300';
      case 'REASSIGNED':
        return 'inline-flex items-center px-2 py-0.5 rounded text-[10px] font-black bg-purple-100 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300';
      case 'RECONCILED':
        return 'inline-flex items-center px-2 py-0.5 rounded text-[10px] font-black bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300';
      default:
        return 'inline-flex items-center px-2 py-0.5 rounded text-[10px] font-black bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300';
    }
  }

  codeEventDotClass(type: string): string {
    switch (type) {
      case 'ASSIGNED': return 'bg-emerald-500';
      case 'RELEASED': return 'bg-amber-500';
      case 'REASSIGNED': return 'bg-purple-500';
      case 'RECONCILED': return 'bg-blue-500';
      default: return 'bg-slate-400';
    }
  }

  codeEventSourceLabel(source: string): string {
    switch (source) {
      case 'CREATE': return 'Tạo mới hồ sơ';
      case 'IMPORT': return 'Nhập từ tệp Excel';
      case 'SINGLE_RELEASE': return 'Trả mã đơn lẻ';
      case 'RECALL': return 'Thu hồi mã chuẩn ẩn';
      case 'RESTORE': return 'Khôi phục từ thùng rác';
      case 'AUTO_REUSE': return 'Tự động tái cấp';
      case 'RECONCILIATION': return 'Đồng bộ đối soát';
      default: return source || 'Thao tác';
    }
  }

    formatTimestamp(timestamp: any): string {
    if (!timestamp) return '(chưa rõ)';
    let date: Date;
    if (typeof timestamp?.toDate === 'function') {
      date = timestamp.toDate();
    } else if (typeof timestamp?.seconds === 'number') {
      date = new Date(timestamp.seconds * 1000);
    } else if (typeof timestamp === 'number') {
      date = new Date(timestamp);
    } else {
      date = new Date(timestamp);
    }
    if (isNaN(date.getTime())) return String(timestamp);
    return date.toLocaleString('vi-VN', {
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
  }
}
