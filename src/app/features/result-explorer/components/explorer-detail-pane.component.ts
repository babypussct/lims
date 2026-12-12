import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { CommonModule, DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  AppButtonComponent,
  AppEmptyStateComponent,
} from '../../../shared/components/ui';
import { SkeletonComponent } from '../../../shared/components/skeleton/skeleton.component';
import { ResultExplorerFacade } from '../result-explorer.facade';
import {
  formatVnDateDisplay,
  isHighlightedSample,
  publicationRenderKey,
  publicationRequestKey,
} from '../result-explorer.utils';
import type { ExplorerPublication } from '../result-explorer-api.service';

@Component({
  selector: 'app-explorer-detail-pane',
  standalone: true,
  imports: [
    CommonModule,
    DatePipe,
    FormsModule,
    AppButtonComponent,
    AppEmptyStateComponent,
    SkeletonComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section
      class="flex min-w-0 flex-col rounded-2xl border border-slate-200/80 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900"
      aria-label="Chi tiết mẻ phân tích">
      @if (!facade.selectedBatchId()) {
        <div class="p-8">
          <app-empty-state
            icon="fa-square-poll-vertical"
            title="Chọn một mẻ để xem chi tiết"
            message="Xem danh sách phiếu PDF đã phát hành, số liệu xác minh, QC và lịch sử phiên bản theo từng nhóm phiếu." />
        </div>
      } @else {
        <!-- Top Action Bar -->
        <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
          <div class="flex items-center gap-2">
            <app-button variant="secondary" size="sm" (click)="facade.selectBatch('')">
              <i class="fa-solid fa-arrow-left text-[11px]" aria-hidden="true"></i>
              <span>Danh sách</span>
            </app-button>
            @if (facade.activeSampleContextForDetail(); as sampleCtx) {
              <span class="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-bold text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200">
                <i class="fa-solid fa-vial text-[10px]" aria-hidden="true"></i>
                <span>Đang đối chiếu: <strong class="font-mono">{{ sampleCtx.sampleCode }}</strong></span>
              </span>
            }
          </div>

          <div class="flex items-center gap-2">
            @if (facade.showList()) {
              <button
                type="button"
                (click)="facade.toggleDetailExpanded()"
                [attr.aria-pressed]="facade.detailExpanded()"
                class="hidden h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 lg:inline-flex dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700">
                <i class="fa-solid text-[11px]" [ngClass]="facade.detailExpanded() ? 'fa-compress' : 'fa-expand'" aria-hidden="true"></i>
                <span>{{ facade.detailExpanded() ? 'Thu gọn' : 'Mở rộng bảng' }}</span>
              </button>
            }
            <app-button variant="ghost" size="sm" [loading]="facade.detailBusy()" (click)="facade.loadDetail()">
              <i class="fa-solid fa-rotate text-[11px]" aria-hidden="true"></i>
              <span>Tải lại</span>
            </app-button>
          </div>
        </div>

        <div class="space-y-4 p-4 sm:p-5">
          <!-- Loading Skeleton -->
          @if (facade.detailBusy() && !facade.detail()) {
            <div class="space-y-3">
              <app-skeleton width="42%" height="1.35rem" />
              <app-skeleton width="65%" height="0.9rem" />
              <div class="flex gap-2 pt-1">
                <app-skeleton width="6rem" height="1.5rem" shape="rect" />
                <app-skeleton width="7rem" height="1.5rem" shape="rect" />
                <app-skeleton width="8rem" height="1.5rem" shape="rect" />
              </div>
              <div class="grid gap-3 pt-3 sm:grid-cols-2">
                <app-skeleton width="100%" height="6.5rem" shape="rect" />
                <app-skeleton width="100%" height="6.5rem" shape="rect" />
              </div>
            </div>
          }

          <!-- Detail Error -->
          @if (facade.detailError()) {
            <div role="alert" class="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs font-semibold text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-200">
              <i class="fa-solid fa-circle-exclamation mt-0.5 shrink-0 text-rose-500" aria-hidden="true"></i>
              <span>{{ facade.detailError() }}</span>
            </div>
          }

          @if (facade.detail(); as current) {
            <!-- Batch Header Metadata -->
            <div class="space-y-2">
              <div class="flex flex-wrap items-start justify-between gap-2">
                <div class="min-w-0">
                  <h2 class="break-words text-lg font-extrabold tracking-tight text-slate-900 dark:text-white">
                    {{ current.batch.batchCode }}
                  </h2>
                  <p class="mt-0.5 break-words text-xs font-semibold text-slate-600 dark:text-slate-300">
                    {{ current.batch.sopName || current.batch.sopId || 'Chưa ghi nhận SOP' }}
                  </p>
                </div>
                <span
                  class="shrink-0 rounded-full px-3 py-1 text-xs font-bold"
                  [ngClass]="current.batch.completed === false
                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-200'
                    : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'">
                  {{ current.batch.completed === false ? 'Đã duyệt (chưa hoàn thành)' : 'Hoàn thành' }}
                </span>
              </div>

              <div class="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <span class="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 font-semibold dark:bg-slate-800">
                  <i class="fa-regular fa-calendar text-[11px] text-slate-400" aria-hidden="true"></i>
                  <span class="tabular-nums">{{ formatDate(current.batch.effectiveDate) }}</span>
                </span>
                @if (current.batch.completed === false) {
                  <span class="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 font-semibold tabular-nums dark:bg-slate-800">
                    <i class="fa-solid fa-vial text-[11px] text-slate-400" aria-hidden="true"></i>
                    {{ current.batch.sampleCount }} mẫu
                  </span>
                } @else {
                  <span class="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 font-semibold tabular-nums dark:bg-slate-800">
                    <i class="fa-solid fa-vial-circle-check text-[11px] text-slate-400" aria-hidden="true"></i>
                    {{ current.samples.length }} mẫu có phạm vi xác minh
                  </span>
                  <span class="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 font-semibold tabular-nums dark:bg-slate-800">
                    <i class="fa-solid fa-file-pdf text-[11px] text-slate-400" aria-hidden="true"></i>
                    {{ current.publications.length }} phiếu hiện hành
                  </span>
                }
                @if (current.batch.analyst) {
                  <span class="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 font-semibold dark:bg-slate-800">
                    <i class="fa-regular fa-user text-[11px] text-slate-400" aria-hidden="true"></i>
                    {{ current.batch.analyst }}
                  </span>
                }
              </div>
            </div>

            <!-- Detail Integrity Warnings -->
            @for (warning of facade.detailWarningBuckets().integrityWarnings; track warning.code) {
              <div role="status" class="flex items-start gap-2 rounded-xl border border-amber-200/80 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
                <i class="fa-solid fa-triangle-exclamation mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true"></i>
                <span>{{ warning.message }}</span>
              </div>
            }

            <!-- Approved (Unfinished) Batch State -->
            @if (facade.isApprovedUnfinished()) {
              <div class="rounded-2xl border border-amber-200/80 bg-amber-50/70 p-4 dark:border-amber-900/50 dark:bg-amber-950/30">
                <div class="flex items-start gap-3">
                  <div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700 dark:bg-amber-900/60 dark:text-amber-300">
                    <i class="fa-solid fa-clock text-sm" aria-hidden="true"></i>
                  </div>
                  <div class="space-y-1">
                    <h3 class="text-sm font-extrabold text-amber-900 dark:text-amber-200">
                      Mẻ đang ở trạng thái đã duyệt (chưa hoàn thành)
                    </h3>
                    <p class="text-xs leading-relaxed text-amber-800/90 dark:text-amber-200/80">
                      Mẻ này chỉ hiển thị thông tin hành chính (metadata). Phiếu PDF, số liệu phân tích, QC và lịch sử phát hành chỉ khả dụng sau khi mẻ hoàn thành và có phiếu được xác minh phạm vi.
                    </p>
                  </div>
                </div>
              </div>

              <!-- Explicitly disabled tabs for clarity -->
              <nav aria-label="Các mục chi tiết chưa khả dụng" class="flex flex-wrap gap-1.5 border-t border-slate-100 pt-3 dark:border-slate-800">
                @for (t of facade.detailTabs; track t.id) {
                  <button
                    type="button"
                    disabled
                    class="inline-flex cursor-not-allowed items-center gap-1.5 rounded-xl border border-slate-200/70 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-400 opacity-70 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-500">
                    <i class="fa-solid text-[11px]" [ngClass]="t.icon" aria-hidden="true"></i>
                    <span>{{ t.label }}</span>
                  </button>
                }
              </nav>
            } @else {
              <!-- Detail Section Tabs (clear surface + border + accent indicator) -->
              <nav
                role="tablist"
                aria-label="Nội dung chi tiết mẻ"
                class="flex flex-wrap gap-1.5 rounded-xl border border-slate-200/70 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-950/50">
                @for (t of facade.detailTabs; track t.id) {
                  <button
                    type="button"
                    role="tab"
                    [attr.aria-selected]="facade.tab() === t.id"
                    (click)="facade.switchTab(t.id)"
                    class="inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition sm:flex-none"
                    [ngClass]="facade.tab() === t.id
                      ? 'border border-indigo-200/80 bg-white text-indigo-700 shadow-sm dark:border-indigo-700/60 dark:bg-slate-800 dark:text-indigo-300'
                      : 'border border-transparent text-slate-600 hover:bg-white/60 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-100'">
                    <i class="fa-solid text-[11px]" [ngClass]="t.icon" aria-hidden="true"></i>
                    <span>{{ t.label }}</span>
                    @if (t.id === 'pdf') {
                      <span class="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-black tabular-nums text-slate-600 dark:bg-slate-700 dark:text-slate-200">
                        {{ current.publications.length }}
                      </span>
                    }
                    @if (t.id === 'qc' && facade.publicationWarningBuckets().qcWarnings.length) {
                      <span class="h-2 w-2 rounded-full bg-amber-500" title="Chưa thể hiển thị số liệu QC"></span>
                    }
                  </button>
                }
              </nav>

              <!-- Tab Panels -->
              @switch (facade.tab()) {
                @case ('pdf') {
                  <div class="space-y-3">
                    @for (report of current.publications; track pubKey(report)) {
                      <article
                        class="rounded-2xl border p-4 transition"
                        [ngClass]="isHighlightedSourcePub(report)
                          ? 'border-indigo-400 bg-indigo-50/40 dark:border-indigo-600 dark:bg-indigo-950/30'
                          : 'border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-900/60'">
                        <div class="flex flex-wrap items-start justify-between gap-2">
                          <div class="min-w-0 space-y-1">
                            <div class="flex flex-wrap items-center gap-1.5">
                              <h3 class="break-words text-sm font-extrabold text-slate-800 dark:text-slate-100">
                                {{ report.groupLabel || (report.seriesId ? 'Phiếu kết quả' : 'Phiếu toàn mẻ') }}
                              </h3>
                              <span class="rounded-full bg-indigo-100 px-2 py-0.5 font-mono text-[10px] font-bold text-indigo-700 dark:bg-indigo-950/80 dark:text-indigo-300">
                                {{ report.version ? 'v' + report.version : 'Chưa rõ phiên bản' }}
                              </span>
                              @if (report.stale) {
                                <span class="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950/70 dark:text-amber-200">
                                  Phiếu cần cập nhật
                                </span>
                              } @else {
                                <span class="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                                  Hiện hành
                                </span>
                              }
                              @if (report.archived) {
                                <span class="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                  Lưu trữ
                                </span>
                              }
                              @if (isHighlightedSourcePub(report)) {
                                <span class="rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-bold text-white">
                                  Phiếu vừa chọn
                                </span>
                              }
                            </div>
                            <p class="text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                              Phát hành: {{ report.publishedAt ? (report.publishedAt | date:'dd/MM/yyyy HH:mm':'+0700') : 'Chưa ghi nhận' }}
                              · {{ report.samples.length }} mẫu trong phạm vi
                            </p>
                          </div>

                          <div class="flex flex-wrap items-center gap-2">
                            @if (facade.safePdf(report.pdfUrl); as url) {
                              <a
                                [href]="url"
                                target="_blank"
                                rel="noopener noreferrer"
                                class="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-indigo-700">
                                <i class="fa-solid fa-file-pdf" aria-hidden="true"></i>
                                <span>Mở PDF</span>
                                <i class="fa-solid fa-arrow-up-right-from-square text-[10px]" aria-hidden="true"></i>
                              </a>
                            } @else {
                              <span class="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                                <i class="fa-solid fa-link-slash text-[10px]" aria-hidden="true"></i>
                                Chưa có liên kết PDF hợp lệ
                              </span>
                            }
                            <app-button size="sm" variant="secondary" (click)="facade.openPublication(report, 'results')">
                              <i class="fa-solid fa-table text-[11px]" aria-hidden="true"></i>
                              Xem số liệu
                            </app-button>
                          </div>
                        </div>

                        <!-- Sample Chips inside Publication -->
                        <div class="mt-3 flex flex-wrap gap-1.5">
                          @for (sample of report.samples; track sample) {
                            <span
                              class="rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold"
                              [ngClass]="isMatchedSample(sample)
                                ? 'border-indigo-400 bg-indigo-100 text-indigo-800 dark:border-indigo-500 dark:bg-indigo-900/70 dark:text-indigo-200'
                                : 'border-slate-200/80 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'">
                              {{ sample }}
                            </span>
                          }
                        </div>
                      </article>
                    } @empty {
                      <app-empty-state
                        icon="fa-file-shield"
                        title="Chưa có phiếu xác minh phạm vi"
                        message="Không tìm thấy phiếu hiện hành đủ điều kiện xác minh để hiển thị cho mẻ này." />
                    }
                  </div>
                }

                @case ('results') {
                  <ng-container [ngTemplateOutlet]="publicationValuesSection" [ngTemplateOutletContext]="{ tabKind: 'results', current: current }" />
                }

                @case ('qc') {
                  <ng-container [ngTemplateOutlet]="publicationValuesSection" [ngTemplateOutletContext]="{ tabKind: 'qc', current: current }" />
                }

                @case ('history') {
                  <div class="space-y-4">
                    @if (current.historyOwners.length) {
                      <!-- Owner Filter & Refresh -->
                      <div class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/30">
                        <label class="flex flex-wrap items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200">
                          <span>Nguồn lịch sử:</span>
                          <select
                            [ngModel]="facade.historyOwner()"
                            (ngModelChange)="facade.changeHistoryOwner($event)"
                            class="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
                            @for (owner of current.historyOwners; track owner.id) {
                              <option [value]="owner.id">{{ owner.master ? 'Mẻ tổng hợp' : 'Mẻ hiện tại' }} ({{ owner.id }})</option>
                            }
                          </select>
                        </label>
                        <app-button
                          variant="ghost"
                          size="sm"
                          [loading]="facade.historyBusy() && !facade.historyLoadingMore()"
                          (click)="facade.loadHistory(false)">
                          <i class="fa-solid fa-rotate text-[11px]" aria-hidden="true"></i>
                          Tải lại
                        </app-button>
                      </div>

                      <!-- Separated History Warnings & Errors -->
                      @for (warning of facade.historyWarningBuckets().integrityWarnings; track warning.code) {
                        <div role="status" class="flex items-start gap-2 rounded-xl border border-amber-200/80 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
                          <i class="fa-solid fa-triangle-exclamation mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true"></i>
                          <span>{{ warning.message }}</span>
                        </div>
                      }
                      @for (warning of facade.historyWarningBuckets().budgetWarnings; track warning.code) {
                        <div role="status" class="flex items-start gap-2 rounded-xl border border-blue-200/70 bg-blue-50/80 px-3 py-2 text-xs text-blue-900 dark:border-blue-900/50 dark:bg-blue-950/30 dark:text-blue-200">
                          <i class="fa-solid fa-gauge mt-0.5 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden="true"></i>
                          <span>{{ warning.message }}</span>
                        </div>
                      }
                      @if (facade.historyError()) {
                        <div role="alert" class="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-200">
                          <i class="fa-solid fa-circle-exclamation mt-0.5 shrink-0 text-rose-500" aria-hidden="true"></i>
                          <span>{{ facade.historyError() }}</span>
                        </div>
                      }

                      @if (facade.historyBusy() && !facade.historyItems().length) {
                        <div class="space-y-3">
                          @for (n of [1, 2, 3]; track n) {
                            <app-skeleton width="100%" height="5rem" shape="rect" />
                          }
                        </div>
                      } @else if (facade.historyGrouped().length) {
                        <!-- Grouped by (ownerRequestId, seriesId) with Soft UI Timeline Rail -->
                        <div class="space-y-5">
                          @for (group of facade.historyGrouped(); track group.groupKey) {
                            <div class="space-y-3">
                              <div class="flex items-center justify-between gap-2 border-b border-slate-100 pb-1.5 dark:border-slate-800">
                                <h3 class="text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                                  {{ group.title }}
                                </h3>
                                <span class="text-[11px] font-semibold tabular-nums text-slate-400">
                                  {{ group.items.length }} phiên bản đã tải
                                </span>
                              </div>

                              <ol class="soft-ui-timeline" role="list" [attr.aria-label]="'Lịch sử ' + group.title">
                                @for (report of group.items; track pubKey(report); let last = $last; let first = $first) {
                                  <li class="soft-ui-timeline__item" role="listitem">
                                    <div class="soft-ui-timeline__rail" aria-hidden="true">
                                      <span
                                        class="soft-ui-timeline__node"
                                        [attr.data-status]="timelineNodeStatus(report, first)">
                                        <i class="fa-solid" [ngClass]="report.stale ? 'fa-triangle-exclamation' : report.archived ? 'fa-box-archive' : 'fa-file-pdf'"></i>
                                      </span>
                                      @if (!last) {
                                        <span class="soft-ui-timeline__line"></span>
                                      }
                                    </div>

                                    <article class="min-w-0 pb-4">
                                      <div class="rounded-xl border border-slate-200/80 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900/70">
                                        <div class="flex flex-wrap items-start justify-between gap-2">
                                          <div class="flex flex-wrap items-center gap-1.5">
                                            <span class="rounded-full bg-indigo-100 px-2 py-0.5 font-mono text-[11px] font-bold text-indigo-700 dark:bg-indigo-950/80 dark:text-indigo-300">
                                              {{ report.version ? 'v' + report.version : 'Chưa rõ phiên bản' }}
                                            </span>
                                            @if (report.stale) {
                                              <span class="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950/70 dark:text-amber-200">
                                                Phiếu cần cập nhật
                                              </span>
                                            }
                                            @if (report.archived) {
                                              <span class="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                                Lưu trữ
                                              </span>
                                            }
                                          </div>
                                          <time class="text-[11px] font-semibold tabular-nums text-slate-500 dark:text-slate-400">
                                            {{ report.publishedAt ? (report.publishedAt | date:'dd/MM/yyyy HH:mm':'+0700') : 'Chưa ghi nhận thời điểm' }}
                                          </time>
                                        </div>

                                        <p class="mt-2 break-words font-mono text-[11px] text-slate-600 dark:text-slate-300">
                                          {{ report.samples.join(', ') }}
                                        </p>

                                        <div class="mt-2.5 flex flex-wrap items-center gap-2">
                                          @if (facade.safePdf(report.pdfUrl); as url) {
                                            <a
                                              [href]="url"
                                              target="_blank"
                                              rel="noopener noreferrer"
                                              class="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-bold text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300">
                                              <i class="fa-solid fa-file-pdf text-[11px]" aria-hidden="true"></i>
                                              <span>Mở PDF</span>
                                              <i class="fa-solid fa-arrow-up-right-from-square text-[9px]" aria-hidden="true"></i>
                                            </a>
                                          } @else {
                                            <span class="text-[11px] font-medium text-slate-400">Chưa có liên kết PDF hợp lệ</span>
                                          }
                                          <app-button size="sm" variant="secondary" (click)="facade.openPublication(report, 'results')">
                                            Xem số liệu phiên bản
                                          </app-button>
                                        </div>
                                      </div>
                                    </article>
                                  </li>
                                }
                              </ol>
                            </div>
                          }
                        </div>
                      } @else if (!facade.historyBusy() && !facade.historyError() && !facade.historyCursor() && !facade.historyPartial()) {
                        <app-empty-state icon="fa-clock-rotate-left" title="Chưa có phiên bản lịch sử đủ điều kiện" />
                      }

                      @if (facade.historyCursor()) {
                        <div class="pt-1 text-center">
                          <app-button
                            variant="secondary"
                            size="sm"
                            [loading]="facade.historyLoadingMore()"
                            [disabled]="facade.historyBusy()"
                            (click)="facade.loadHistory(true)">
                            {{ facade.historyError() ? 'Thử tải thêm lịch sử' : 'Tải thêm lịch sử' }}
                          </app-button>
                        </div>
                      }
                    } @else {
                      <app-empty-state icon="fa-clock-rotate-left" title="Lịch sử chưa khả dụng" />
                    }
                  </div>
                }
              }
            }
          }
        </div>
      }
    </section>

    <!-- Shared Template for Results & QC Tabs (single publication bar + local filter + table) -->
    <ng-template #publicationValuesSection let-tabKind="tabKind" let-current="current">
      <div class="space-y-3">
        <!-- Compact Publication / Version Selector Strip (replaces nested card-in-card) -->
        @if (current.publications.length > 0) {
          <div class="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/30">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="min-w-0">
                <p class="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {{ facade.selectedPublication() ? 'Phiên bản phiếu đang xem' : 'Chọn phiếu để xem số liệu' }}
                </p>
                @if (facade.selectedPublication(); as activePub) {
                  <div class="mt-1 flex flex-wrap items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100">
                    <span>{{ activePub.groupLabel || (activePub.seriesId ? 'Phiếu kết quả' : 'Phiếu toàn mẻ') }}</span>
                    <span class="rounded-full bg-indigo-100 px-2 py-0.5 font-mono text-[10px] text-indigo-700 dark:bg-indigo-950/80 dark:text-indigo-300">
                      {{ activePub.version ? 'v' + activePub.version : 'Chưa rõ phiên bản' }}
                    </span>
                    @if (activePub.stale) {
                      <span class="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] text-amber-800 dark:bg-amber-950/70 dark:text-amber-200">Cần cập nhật</span>
                    }
                    @if (activePub.archived) {
                      <span class="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] text-slate-700 dark:bg-slate-800 dark:text-slate-300">Lịch sử lưu trữ</span>
                    }
                    @if (activePub.publishedAt) {
                      <span class="text-[11px] font-medium tabular-nums text-slate-500 dark:text-slate-400">
                        · {{ activePub.publishedAt | date:'dd/MM/yyyy HH:mm':'+0700' }}
                      </span>
                    }
                  </div>
                }
              </div>

              <div class="flex flex-wrap items-center gap-2">
                @if (facade.selectedPublication(); as activePub) {
                  @if (facade.safePdf(activePub.pdfUrl); as url) {
                    <a
                      [href]="url"
                      target="_blank"
                      rel="noopener noreferrer"
                      class="inline-flex h-8 items-center gap-1.5 rounded-lg border border-indigo-200 bg-white px-2.5 text-xs font-bold text-indigo-700 transition hover:bg-indigo-50 dark:border-indigo-800 dark:bg-slate-900 dark:text-indigo-300">
                      <i class="fa-solid fa-file-pdf text-[11px]" aria-hidden="true"></i>
                      <span>Mở PDF</span>
                      <i class="fa-solid fa-arrow-up-right-from-square text-[9px]" aria-hidden="true"></i>
                    </a>
                  }
                  @if (current.publications.length > 1 || activePub.archived || activePub.historyId) {
                    <app-button size="sm" variant="ghost" (click)="facade.closePublication()">Đổi phiếu</app-button>
                  }
                }
              </div>
            </div>

            <!-- Quick Switcher Pills when multiple current publications exist -->
            @if (current.publications.length > 1) {
              <div class="mt-2.5 flex flex-wrap gap-1.5 border-t border-slate-200/70 pt-2.5 dark:border-slate-800">
                @for (report of current.publications; track pubKey(report)) {
                  <button
                    type="button"
                    (click)="facade.openPublication(report, tabKind)"
                    [attr.aria-pressed]="isSelectedPublication(report)"
                    class="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition"
                    [ngClass]="isSelectedPublication(report)
                      ? 'border-indigo-500 bg-indigo-600 text-white shadow-sm'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-indigo-300 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'">
                    <span>{{ report.groupLabel || 'Phiếu kết quả' }}</span>
                    <span class="font-mono text-[10px] opacity-85">{{ report.version ? 'v' + report.version : 'Legacy' }}</span>
                    <span class="text-[10px] opacity-75">({{ report.samples.length }})</span>
                  </button>
                }
              </div>
            }
          </div>
        }

        <!-- Loading / Error for Publication -->
        @if (facade.publicationBusy()) {
          <div role="status" class="space-y-2 rounded-xl border border-slate-200/70 p-4 dark:border-slate-800">
            <p class="text-xs font-semibold text-slate-500 dark:text-slate-400">Đang xác minh snapshot phiên bản phiếu…</p>
            <app-skeleton width="100%" height="2.2rem" shape="rect" />
            <app-skeleton width="100%" height="2.2rem" shape="rect" />
            <app-skeleton width="100%" height="2.2rem" shape="rect" />
          </div>
        }

        @if (facade.publicationError()) {
          <div role="alert" class="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-200">
            <i class="fa-solid fa-circle-exclamation mt-0.5 shrink-0 text-rose-500" aria-hidden="true"></i>
            <span>{{ facade.publicationError() }}</span>
          </div>
        }

        <!-- General Publication Warnings (SNAPSHOT_UNVERIFIED etc.) -->
        @for (warning of facade.publicationWarningBuckets().generalWarnings; track warning.code) {
          <div role="status" class="flex items-start gap-2 rounded-xl border border-amber-200/80 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
            <i class="fa-solid fa-file-circle-exclamation mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true"></i>
            <span>{{ warning.message }}</span>
          </div>
        }

        <!-- QC-only Warning (isolated strictly to QC tab so verified Results are never tainted) -->
        @if (tabKind === 'qc') {
          @for (warning of facade.publicationWarningBuckets().qcWarnings; track warning.code) {
            <div role="status" class="flex items-start gap-2 rounded-xl border border-amber-200/80 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
              <i class="fa-solid fa-shield-halved mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true"></i>
              <span>{{ warning.message }} (Không suy diễn QC đạt hay không đạt khi thiếu snapshot QC.)</span>
            </div>
          }
        }

        <!-- Values Table or Selection Empty State -->
        @if (!facade.publicationBusy()) {
          @if (tabKind === 'results' && facade.resultValues().length) {
            <ng-container
              [ngTemplateOutlet]="valuesTable"
              [ngTemplateOutletContext]="{
                allRows: facade.resultValues(),
                filteredRows: facade.filteredResultValues(),
                label: 'Mẫu',
                allowHighlight: true
              }" />
          } @else if (tabKind === 'qc' && facade.qcValues().length) {
            <ng-container
              [ngTemplateOutlet]="valuesTable"
              [ngTemplateOutletContext]="{
                allRows: facade.qcValues(),
                filteredRows: facade.filteredQcValues(),
                label: 'Mẫu QC',
                allowHighlight: false
              }" />
          } @else if (!facade.selectedPublication()) {
            @if (current.publications.length === 0) {
              <app-empty-state icon="fa-file-shield" title="Chưa có phiếu đủ điều kiện" message="Không có phiếu xác minh phạm vi để đọc số liệu." />
            } @else {
              <div class="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 p-5 text-center dark:border-slate-700 dark:bg-slate-800/30">
                <i class="fa-solid fa-hand-pointer text-lg text-indigo-500" aria-hidden="true"></i>
                <p class="mt-2 text-xs font-bold text-slate-700 dark:text-slate-200">Chọn một phiếu phía trên để đối chiếu số liệu</p>
                <p class="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  Mẻ có nhiều phiếu theo nhóm mẫu. Hệ thống giữ riêng từng phiếu để không gộp nhầm phiên bản.
                </p>
              </div>
            }
          } @else if (
            (tabKind === 'results' && !facade.publicationWarningBuckets().generalWarnings.length)
            || (tabKind === 'qc' && !facade.publicationWarningBuckets().generalWarnings.length && !facade.publicationWarningBuckets().qcWarnings.length)
          ) {
            <p class="rounded-xl border border-slate-200/70 bg-slate-50 px-4 py-3 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-300">
              {{ tabKind === 'qc' ? 'Chưa có số liệu QC đã xác minh cho phiên bản phiếu này.' : 'Chưa thể hiển thị số liệu của phiên bản phiếu này.' }}
            </p>
          }
        }
      </div>
    </ng-template>

    <!-- Local-Filtered Data Table (client-side only, preserves exact published strings: 0, ND, <LOQ) -->
    <ng-template #valuesTable let-allRows="allRows" let-filteredRows="filteredRows" let-label="label" let-allowHighlight="allowHighlight">
      <div class="space-y-2">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="relative min-w-0 flex-1 sm:max-w-xs">
            <i class="fa-solid fa-filter pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[10px] text-slate-400" aria-hidden="true"></i>
            <input
              type="text"
              [ngModel]="facade.detailLocalFilter()"
              (ngModelChange)="facade.detailLocalFilter.set($event)"
              placeholder="Lọc trong bảng đang xem…"
              aria-label="Lọc nhanh trong bảng đang xem"
              class="h-8 w-full rounded-xl border border-slate-200 bg-slate-50 pl-8 pr-8 text-xs font-semibold text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-950/40 dark:text-slate-100" />
            @if (facade.detailLocalFilter()) {
              <button
                type="button"
                (click)="facade.detailLocalFilter.set('')"
                aria-label="Xóa bộ lọc bảng"
                class="absolute inset-y-0 right-0 flex w-8 items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
                <i class="fa-solid fa-xmark text-xs" aria-hidden="true"></i>
              </button>
            }
          </div>
          <span class="text-[11px] font-semibold tabular-nums text-slate-500 dark:text-slate-400">
            Lọc trong bảng đang xem: <strong>{{ filteredRows.length }}/{{ allRows.length }}</strong> dòng
          </span>
        </div>

        <div class="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
          <table class="w-full text-left text-xs">
            <thead class="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:bg-slate-800/80 dark:text-slate-400">
              <tr>
                <th scope="col" class="px-3 py-2.5">{{ label }}</th>
                <th scope="col" class="px-3 py-2.5">Chỉ tiêu</th>
                <th scope="col" class="px-3 py-2.5 text-right">Kết quả</th>
                <th scope="col" class="px-3 py-2.5">Đơn vị</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100 dark:divide-slate-800">
              @for (row of filteredRows; track $index) {
                <tr
                  class="transition hover:bg-slate-50/80 dark:hover:bg-slate-800/50"
                  [ngClass]="allowHighlight && isMatchedSample(row.label) ? 'bg-indigo-50/70 dark:bg-indigo-950/35' : ''">
                  <th scope="row" class="break-words px-3 py-2.5 font-mono font-bold text-slate-800 dark:text-slate-100">
                    <span>{{ row.label }}</span>
                    @if (allowHighlight && isMatchedSample(row.label)) {
                      <span class="ml-1.5 inline-block rounded-full bg-indigo-600 px-1.5 py-0.5 font-sans text-[9px] font-bold text-white">Đang tìm</span>
                    }
                  </th>
                  <td class="break-words px-3 py-2.5 font-medium text-slate-700 dark:text-slate-200">{{ row.analyte }}</td>
                  <td class="px-3 py-2.5 text-right font-mono font-bold tabular-nums text-slate-900 dark:text-white">{{ row.value === '' ? '—' : row.value }}</td>
                  <td class="px-3 py-2.5 text-slate-600 dark:text-slate-300">{{ row.unit || '—' }}</td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="4" class="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                    Không có dòng nào khớp bộ lọc cục bộ trong bảng đang xem.
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </div>
    </ng-template>
  `,
})
export class ExplorerDetailPaneComponent {
  readonly facade = inject(ResultExplorerFacade);

  formatDate(iso: string | null): string {
    return iso ? formatVnDateDisplay(iso) : 'Chưa ghi nhận ngày';
  }

  pubKey(report: ExplorerPublication): string {
    return publicationRenderKey(report);
  }

  isSelectedPublication(report: ExplorerPublication): boolean {
    const batchId = this.facade.selectedBatchId();
    const activeKey = this.facade.activePublicationKey();
    if (!batchId || !activeKey) return false;
    return publicationRequestKey(batchId, report) === activeKey;
  }

  isHighlightedSourcePub(report: ExplorerPublication): boolean {
    const matched = this.facade.matchedSourcePublication();
    if (!matched) return false;
    return publicationRenderKey(matched) === publicationRenderKey(report);
  }

  isMatchedSample(label: string): boolean {
    return isHighlightedSample(label, this.facade.activeSampleContextForDetail()?.sampleCode ?? null);
  }

  timelineNodeStatus(report: ExplorerPublication, isFirst: boolean): 'primary' | 'success' | 'info' | 'warning' {
    if (report.stale) return 'warning';
    if (report.archived) return 'info';
    return isFirst ? 'success' : 'primary';
  }
}
