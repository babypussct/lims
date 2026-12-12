import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  HostListener,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  AppButtonComponent,
  AppDatePickerComponent,
  AppToolbarComponent,
} from '../../../shared/components/ui';
import { ResultExplorerFacade } from '../result-explorer.facade';
import {
  DatePresetKey,
  formatVnDateDisplay,
  MAX_GROUP_LENGTH,
  MAX_GROUP_VALUES,
  MAX_SEARCH_LENGTH,
  parseTokenInput,
  serializeTokenGroup,
  TOKEN_GROUP_LABELS,
  TokenGroupKey,
} from '../result-explorer.utils';

type ManualTokenGroupKey = 'samples' | 'batches';

const DATE_PRESETS: readonly { key: Exclude<DatePresetKey, 'custom'>; label: string }[] = [
  { key: 'today', label: 'Hôm nay' },
  { key: '7d', label: '7 ngày gần nhất' },
  { key: 'this_month', label: 'Tháng này' },
  { key: '30d', label: '30 ngày gần nhất' },
  { key: '90d', label: '90 ngày (tối đa)' },
];

const MANUAL_TOKEN_GROUPS: readonly { key: ManualTokenGroupKey; placeholder: string; icon: string }[] = [
  { key: 'samples', placeholder: 'Nhập / dán mã mẫu…', icon: 'fa-vial' },
  { key: 'batches', placeholder: 'Nhập / dán mã mẻ…', icon: 'fa-layer-group' },
];

function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

@Component({
  selector: 'app-explorer-toolbar',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    AppToolbarComponent,
    AppButtonComponent,
    AppDatePickerComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form
      (ngSubmit)="submitCurrentMode()"
      class="relative z-20 rounded-2xl border border-slate-200/80 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">

      <!-- Row 1: Primary Search Input + Advanced Toggle + Submit (never squishes on 1024px laptop widths) -->
      <app-toolbar class="block !mb-0">
        <!-- Search Input -->
        <div toolbarSearch class="relative min-w-0">
          <span class="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400">
            <i class="fa-solid text-xs" [ngClass]="facade.mode() === 'sample' ? 'fa-vial' : 'fa-magnifying-glass'" aria-hidden="true"></i>
          </span>
          @if (facade.mode() === 'batches') {
            <input
              #primaryInput
              type="text"
              name="batchSearch"
              [ngModel]="facade.batchDraft().search"
              (ngModelChange)="facade.updateBatchSearch($event)"
              placeholder="Từ khóa chung: mã mẻ, mã mẫu, SOP, chỉ tiêu, kiểm nghiệm viên…"
              aria-label="Tìm kiếm mẻ phân tích theo từ khóa"
              class="h-10 w-full min-w-0 rounded-xl border border-slate-200/80 bg-slate-50 py-2 pl-9 pr-12 text-xs font-semibold text-slate-800 transition placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-950/40 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-slate-900"
              [class.border-rose-400]="!!facade.batchValidation().fieldErrors.search"
              [class.dark:border-rose-500]="!!facade.batchValidation().fieldErrors.search" />
            @if (facade.batchDraft().search) {
              <button
                type="button"
                (click)="facade.updateBatchSearch('')"
                aria-label="Xóa từ khóa tìm kiếm"
                class="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-slate-400 transition hover:text-slate-700 dark:hover:text-slate-200">
                <i class="fa-solid fa-circle-xmark text-xs" aria-hidden="true"></i>
              </button>
            } @else {
              <kbd class="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 items-center rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-400 sm:inline-flex dark:border-slate-700 dark:bg-slate-800">/</kbd>
            }
          } @else {
            <input
              #primaryInput
              type="text"
              name="sampleExact"
              [ngModel]="facade.sampleDraft().sample"
              (ngModelChange)="facade.updateSampleQuery($event)"
              placeholder="Nhập chính xác 1 mã số mẫu (VD: L2207 hoặc 26-0451)…"
              aria-label="Mã số mẫu khớp chính xác"
              class="h-10 w-full min-w-0 rounded-xl border border-slate-200/80 bg-slate-50 py-2 pl-9 pr-12 text-xs font-semibold text-slate-800 transition placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-950/40 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-slate-900"
              [class.border-rose-400]="!!facade.sampleValidation().fieldErrors.sample && facade.sampleDraft().sample.length > 0"
              [class.dark:border-rose-500]="!!facade.sampleValidation().fieldErrors.sample && facade.sampleDraft().sample.length > 0" />
            @if (facade.sampleDraft().sample) {
              <button
                type="button"
                (click)="facade.updateSampleQuery('')"
                aria-label="Xóa mã số mẫu"
                class="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-slate-400 transition hover:text-slate-700 dark:hover:text-slate-200">
                <i class="fa-solid fa-circle-xmark text-xs" aria-hidden="true"></i>
              </button>
            } @else {
              <kbd class="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 items-center rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-400 sm:inline-flex dark:border-slate-700 dark:bg-slate-800">/</kbd>
            }
          }
        </div>

        <!-- Advanced Toggle -->
        <div toolbarFilters class="flex shrink-0 items-center gap-2">
          @if (facade.mode() === 'batches') {
            <button
              type="button"
              (click)="facade.toggleAdvanced()"
              [attr.aria-expanded]="facade.advancedOpen()"
              class="relative inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border px-3 text-xs font-bold shadow-sm transition sm:h-9"
              [ngClass]="facade.advancedOpen() || facade.batchActiveAdvancedCount() > 0
                ? 'border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300'
                : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'">
              <i class="fa-solid fa-sliders text-[11px]" aria-hidden="true"></i>
              <span>Bộ lọc nâng cao</span>
              @if (facade.batchActiveAdvancedCount() > 0) {
                <span class="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-indigo-600 px-1 text-[10px] font-black text-white tabular-nums">
                  {{ facade.batchActiveAdvancedCount() }}
                </span>
              }
              <i class="fa-solid fa-chevron-down text-[9px] transition-transform" [class.rotate-180]="facade.advancedOpen()" aria-hidden="true"></i>
            </button>
          }
        </div>

        <!-- Primary Submit -->
        <div toolbarActions class="flex w-full shrink-0 items-center gap-2 sm:w-auto">
          <app-button
            type="submit"
            size="sm"
            class="w-full shrink-0 sm:w-auto"
            [fullWidth]="true"
            [disabled]="!canSubmitCurrentMode()"
            [loading]="isPrimaryLoading()">
            <i class="fa-solid fa-magnifying-glass shrink-0 text-[11px]" aria-hidden="true"></i>
            <span class="whitespace-nowrap">{{ facade.mode() === 'sample' ? 'Tìm phiếu' : 'Tìm kiếm' }}</span>
          </app-button>
        </div>
      </app-toolbar>

      <!-- Row 2: Effective Date Range Bar (dedicated row so search & CTA never collide on 1024px laptops) -->
      <div class="flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-100 bg-slate-50/50 px-3 py-2.5 sm:px-5 dark:border-slate-800/80 dark:bg-slate-950/20">
        <div class="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <!-- Preset Dropdown -->
          <div class="relative shrink-0" #presetMenuHost>
            <button
              type="button"
              (click)="togglePresetMenu($event)"
              [attr.aria-expanded]="presetMenuOpen()"
              aria-haspopup="menu"
              title="Khoảng ngày hiệu lực của mẻ (ưu tiên Ngày phân tích → Ngày duyệt → Ngày tạo, UTC+7)"
              class="inline-flex h-10 items-center justify-between gap-2 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 transition hover:bg-slate-50 sm:h-9 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800">
              <span class="flex items-center gap-1.5">
                <i class="fa-solid fa-calendar-day text-indigo-500" aria-hidden="true"></i>
                <span>{{ currentDatePresetLabel() }}</span>
              </span>
              <i class="fa-solid fa-chevron-down text-[10px] text-slate-400 transition-transform" [class.rotate-180]="presetMenuOpen()" aria-hidden="true"></i>
            </button>

            @if (presetMenuOpen()) {
              <div
                role="menu"
                aria-label="Chọn nhanh khoảng ngày hiệu lực của mẻ"
                class="absolute left-0 top-full z-40 mt-1.5 w-56 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-xl dark:border-slate-700 dark:bg-slate-800">
                <div class="border-b border-slate-100 bg-slate-50 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-400">
                  Ngày hiệu lực mẻ (≤ 90 ngày)
                </div>
                @for (preset of datePresets; track preset.key) {
                  <button
                    type="button"
                    role="menuitem"
                    (click)="selectDatePreset(preset.key)"
                    class="flex min-h-9 w-full items-center justify-between px-3.5 py-1.5 text-left text-xs font-semibold text-slate-700 transition hover:bg-indigo-50 hover:text-indigo-700 dark:text-slate-200 dark:hover:bg-indigo-950/40 dark:hover:text-indigo-300">
                    <span>{{ preset.label }}</span>
                    @if (currentDatePreset() === preset.key) {
                      <i class="fa-solid fa-check text-[11px] text-indigo-600 dark:text-indigo-400" aria-hidden="true"></i>
                    }
                  </button>
                }
              </div>
            }
          </div>

          <!-- From / To Date Pickers (stacked on mobile so dd/MM/yyyy never truncates) -->
          <div class="flex w-full min-w-0 flex-col items-stretch gap-1.5 rounded-xl border border-slate-200 bg-white p-1.5 sm:w-auto sm:flex-row sm:items-center sm:gap-1 sm:p-1 dark:border-slate-700 dark:bg-slate-900">
            <div class="w-full min-w-0 sm:w-36 sm:flex-none">
              <app-date-picker
                size="sm"
                align="left"
                [required]="true"
                placeholder="Từ ngày"
                ariaLabel="Từ ngày hiệu lực của mẻ"
                [max]="facade.todayIso()"
                [value]="currentDates().from"
                (valueChange)="updateFromDate($event)" />
            </div>
            <i class="fa-solid fa-arrow-right hidden shrink-0 px-0.5 text-[10px] text-slate-400 sm:inline-block" aria-hidden="true"></i>
            <div class="w-full min-w-0 sm:w-36 sm:flex-none">
              <app-date-picker
                size="sm"
                align="right"
                [required]="true"
                placeholder="Đến ngày"
                ariaLabel="Đến ngày hiệu lực của mẻ"
                [max]="facade.todayIso()"
                [value]="currentDates().to"
                (valueChange)="updateToDate($event)" />
            </div>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
          <span class="inline-flex items-center gap-1.5">
            <i class="fa-solid fa-circle-info text-[10px] text-slate-400" aria-hidden="true"></i>
            <span>Theo <strong>ngày hiệu lực của mẻ</strong> (Ngày PT → Ngày duyệt → Ngày tạo, UTC+7 · ≤ 90 ngày).</span>
          </span>
          @if (facade.mode() === 'batches' && facade.batchDraft().search.trim().length > 80) {
            <span
              class="font-mono text-[11px] font-semibold tabular-nums"
              [class.text-rose-600]="facade.batchDraft().search.trim().length > maxSearchLength"
              [class.dark:text-rose-400]="facade.batchDraft().search.trim().length > maxSearchLength">
              Từ khóa: {{ facade.batchDraft().search.trim().length }}/{{ maxSearchLength }}
            </span>
          }
        </div>
      </div>

      <!-- Contextual Banners: Validation Errors, Smart Client Hints, Dirty Notice -->
      @if (currentValidationError(); as err) {
        <div role="alert" class="flex flex-wrap items-center justify-between gap-2 border-t border-rose-200/80 bg-rose-50/90 px-4 py-2.5 text-xs font-semibold text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-200">
          <span class="inline-flex items-center gap-2">
            <i class="fa-solid fa-triangle-exclamation text-rose-500" aria-hidden="true"></i>
            <span>{{ err }}</span>
          </span>
          @if (facade.mode() === 'sample' && facade.sampleValidation().multiSampleSuggestion.length > 1) {
            <app-button
              size="sm"
              variant="secondary"
              (click)="facade.transferMultiSamplesToBatches(facade.sampleValidation().multiSampleSuggestion)">
              <i class="fa-solid fa-arrow-right-arrow-left text-[10px]" aria-hidden="true"></i>
              Chuyển {{ facade.sampleValidation().multiSampleSuggestion.length }} mã sang Theo mẻ
            </app-button>
          }
        </div>
      }

      @if (facade.mode() === 'batches' && facade.batchSingleSampleHint(); as sampleHint) {
        <div class="flex flex-wrap items-center justify-between gap-2 border-t border-indigo-100 bg-indigo-50/60 px-4 py-2 text-xs text-indigo-800 dark:border-indigo-900/40 dark:bg-indigo-950/30 dark:text-indigo-200">
          <span class="inline-flex items-center gap-2">
            <i class="fa-solid fa-lightbulb text-indigo-500" aria-hidden="true"></i>
            <span>Muốn mở nhanh phiếu kết quả của riêng mẫu <strong class="font-mono">{{ sampleHint }}</strong>?</span>
          </span>
          <button
            type="button"
            (click)="facade.transferSingleSampleToSampleMode(sampleHint)"
            class="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-[11px] font-bold text-indigo-700 transition hover:bg-indigo-50 dark:border-indigo-800 dark:bg-slate-900 dark:text-indigo-300">
            <i class="fa-solid fa-vial text-[10px]" aria-hidden="true"></i>
            <span>Chuyển sang chế độ Theo mã mẫu</span>
          </button>
        </div>
      }

      @if (isCurrentModeDirty()) {
        <div role="status" class="flex flex-wrap items-center justify-between gap-2 border-t border-amber-200/80 bg-amber-50/80 px-4 py-2 text-xs font-semibold text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
          <span class="inline-flex items-center gap-2">
            <i class="fa-solid fa-pen-to-square text-amber-600 dark:text-amber-400" aria-hidden="true"></i>
            <span>Điều kiện đã thay đổi — bấm <strong>{{ facade.mode() === 'sample' ? 'Tìm phiếu' : 'Tìm kiếm' }}</strong> để áp dụng. Nút <em>Quét tiếp</em> vẫn dùng điều kiện của kết quả đang hiển thị.</span>
          </span>
        </div>
      }

      <!-- Collapsible Advanced Filters Panel (Batches Mode) -->
      @if (facade.mode() === 'batches' && facade.advancedOpen()) {
        <div class="space-y-4 border-t border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/30">
          <!-- Scope (only for Manager / sop_view) -->
          @if (facade.canViewUnfinished()) {
            <fieldset class="space-y-1.5">
              <legend class="text-xs font-bold text-slate-700 dark:text-slate-200">Phạm vi mẻ phân tích</legend>
              <div class="flex flex-wrap gap-2">
                @for (option of ['completed', 'unfinished']; track option) {
                  <label
                    class="inline-flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold transition"
                    [ngClass]="facade.batchDraft().scope === option
                      ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-500 dark:bg-indigo-950/50 dark:text-indigo-200'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'">
                    <input
                      type="radio"
                      name="explorerScope"
                      class="accent-indigo-600"
                      [value]="option"
                      [ngModel]="facade.batchDraft().scope"
                      (ngModelChange)="facade.updateBatchScope($event)" />
                    <span>{{ option === 'completed' ? facade.scopeLabels.completed : facade.scopeLabels.unfinished }}</span>
                  </label>
                }
              </div>
              @if (facade.batchDraft().scope === 'unfinished') {
                <p class="text-[11px] text-amber-700 dark:text-amber-300">
                  Phạm vi này chỉ hiển thị metadata của mẻ ở trạng thái đã duyệt (approved), chưa có phiếu PDF, số liệu hay lịch sử.
                </p>
              }
            </fieldset>
          }

          <!-- Row A: List-Only Catalog Pickers (SOP & Master Chỉ tiêu — NO free-text manual entry) -->
          <div class="grid gap-3 md:grid-cols-2">
            <!-- SOP List Picker -->
            <div
              class="flex min-w-0 flex-col rounded-xl border bg-white p-3 dark:bg-slate-900"
              [ngClass]="facade.batchValidation().fieldErrors.sops
                ? 'border-rose-300 dark:border-rose-700'
                : 'border-slate-200 dark:border-slate-700'">
              <div class="mb-1.5 flex items-center justify-between gap-2">
                <label for="explorer-sop-filter" class="text-xs font-bold text-slate-700 dark:text-slate-200">
                  <i class="fa-solid fa-book mr-1 text-indigo-500" aria-hidden="true"></i>
                  SOP <span class="font-normal text-slate-400">(chọn từ danh mục)</span>
                </label>
                <div class="flex shrink-0 items-center gap-2">
                  <span
                    class="whitespace-nowrap font-mono text-[10px] font-semibold tabular-nums text-slate-500 dark:text-slate-400"
                    [class.text-rose-600]="isGroupOverLimit('sops')"
                    [class.dark:text-rose-400]="isGroupOverLimit('sops')">
                    {{ facade.batchDraft().sops.length }}/{{ maxGroupValues }}
                  </span>
                  @if (facade.batchDraft().sops.length) {
                    <button
                      type="button"
                      (click)="facade.clearBatchGroup('sops')"
                      class="text-[10px] font-bold text-slate-400 transition hover:text-rose-600 dark:hover:text-rose-300">
                      Xóa hết
                    </button>
                  }
                </div>
              </div>

              <div class="relative" #sopPickerHost>
                <div class="relative">
                  <i class="fa-solid fa-magnifying-glass pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[10px] text-slate-400" aria-hidden="true"></i>
                  <input
                    id="explorer-sop-filter"
                    type="text"
                    name="sopCatalogFilter"
                    autocomplete="off"
                    [ngModel]="sopSearchText()"
                    (ngModelChange)="onSopSearchInput($event)"
                    (focus)="openSopDropdown()"
                    (keydown.enter)="$event.preventDefault()"
                    placeholder="Chọn SOP từ danh sách (gõ để lọc)…"
                    class="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 pl-7 pr-8 text-xs font-semibold text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-950/40 dark:text-slate-100" />
                  <button
                    type="button"
                    (click)="toggleSopDropdown($event)"
                    aria-label="Mở danh sách SOP"
                    class="absolute inset-y-0 right-0 flex w-8 items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
                    <i class="fa-solid fa-chevron-down text-[10px] transition-transform" [class.rotate-180]="sopDropdownOpen()" aria-hidden="true"></i>
                  </button>
                </div>

                @if (sopDropdownOpen()) {
                  <div
                    role="listbox"
                    aria-label="Danh mục SOP"
                    aria-multiselectable="true"
                    class="absolute left-0 top-full z-40 mt-1 max-h-56 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-xl dark:border-slate-700 dark:bg-slate-800">
                    @if (facade.sopCatalogLoading()) {
                      <p class="px-3 py-2.5 text-xs text-slate-500 dark:text-slate-400">
                        <i class="fa-solid fa-spinner fa-spin mr-1.5" aria-hidden="true"></i>Đang tải danh mục SOP…
                      </p>
                    } @else if (facade.sopCatalogError()) {
                      <p class="px-3 py-2.5 text-xs font-semibold text-rose-600 dark:text-rose-400">{{ facade.sopCatalogError() }}</p>
                    } @else if (!filteredCatalogSops().length) {
                      <p class="px-3 py-2.5 text-xs text-slate-500 dark:text-slate-400">
                        {{ facade.sopCatalog().length ? 'Không có SOP nào khớp từ khóa lọc.' : 'Chưa có danh mục SOP khả dụng.' }}
                      </p>
                    } @else {
                      @for (sop of filteredCatalogSops(); track sop.id) {
                        @let selected = isCatalogSelected('sops', sop.id);
                        <button
                          type="button"
                          role="option"
                          [attr.aria-selected]="selected"
                          (click)="facade.toggleBatchCatalogSelection('sops', sop.id)"
                          class="flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs transition hover:bg-indigo-50 dark:hover:bg-indigo-950/40"
                          [class.bg-indigo-50/60]="selected"
                          [class.dark:bg-indigo-950/30]="selected">
                          <span
                            class="flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[9px] transition"
                            [ngClass]="selected
                              ? 'border-indigo-600 bg-indigo-600 text-white'
                              : 'border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-900'">
                            @if (selected) { <i class="fa-solid fa-check" aria-hidden="true"></i> }
                          </span>
                          <span class="min-w-0 flex-1">
                            <span class="block truncate font-bold text-slate-800 dark:text-slate-100">{{ sop.name || sop.id }}</span>
                            @if (sop.name && sop.name !== sop.id) {
                              <span class="block truncate font-mono text-[10px] text-slate-400 dark:text-slate-400">{{ sop.id }}</span>
                            }
                          </span>
                        </button>
                      }
                    }
                  </div>
                }
              </div>

              @if (facade.batchDraft().sops.length) {
                <div class="mt-2 flex min-w-0 max-h-24 flex-wrap gap-1.5 overflow-y-auto">
                  @for (sopId of facade.batchDraft().sops; track sopId; let i = $index) {
                    <span
                      [title]="sopId + ' · ' + sopDisplayLabel(sopId)"
                      class="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-200">
                      <span class="min-w-0 truncate">{{ sopDisplayLabel(sopId) }}</span>
                      <button
                        type="button"
                        (click)="facade.removeBatchToken('sops', i)"
                        [attr.aria-label]="'Bỏ SOP ' + sopId"
                        class="shrink-0 text-indigo-400 transition hover:text-rose-600 dark:hover:text-rose-300">
                        <i class="fa-solid fa-xmark text-[10px]" aria-hidden="true"></i>
                      </button>
                    </span>
                  }
                </div>
              }
              @if (facade.batchValidation().fieldErrors.sops; as sopErr) {
                <p class="mt-1.5 text-[11px] font-semibold text-rose-600 dark:text-rose-400">{{ sopErr }}</p>
              }
            </div>

            <!-- Master Analyte (Chỉ tiêu) List Picker -->
            <div
              class="flex min-w-0 flex-col rounded-xl border bg-white p-3 dark:bg-slate-900"
              [ngClass]="facade.batchValidation().fieldErrors.targets
                ? 'border-rose-300 dark:border-rose-700'
                : 'border-slate-200 dark:border-slate-700'">
              <div class="mb-1.5 flex items-center justify-between gap-2">
                <label for="explorer-target-filter" class="text-xs font-bold text-slate-700 dark:text-slate-200">
                  <i class="fa-solid fa-flask mr-1 text-indigo-500" aria-hidden="true"></i>
                  Chỉ tiêu <span class="font-normal text-slate-400">(chọn từ danh mục)</span>
                </label>
                <div class="flex shrink-0 items-center gap-2">
                  <span
                    class="whitespace-nowrap font-mono text-[10px] font-semibold tabular-nums text-slate-500 dark:text-slate-400"
                    [class.text-rose-600]="isGroupOverLimit('targets')"
                    [class.dark:text-rose-400]="isGroupOverLimit('targets')">
                    {{ facade.batchDraft().targets.length }}/{{ maxGroupValues }}
                  </span>
                  @if (facade.batchDraft().targets.length) {
                    <button
                      type="button"
                      (click)="facade.clearBatchGroup('targets')"
                      class="text-[10px] font-bold text-slate-400 transition hover:text-rose-600 dark:hover:text-rose-300">
                      Xóa hết
                    </button>
                  }
                </div>
              </div>

              <div class="relative" #targetPickerHost>
                <div class="relative">
                  <i class="fa-solid fa-magnifying-glass pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[10px] text-slate-400" aria-hidden="true"></i>
                  <input
                    id="explorer-target-filter"
                    type="text"
                    name="targetCatalogFilter"
                    autocomplete="off"
                    [ngModel]="targetSearchText()"
                    (ngModelChange)="onTargetSearchInput($event)"
                    (focus)="openTargetDropdown()"
                    (keydown.enter)="$event.preventDefault()"
                    placeholder="Chọn chỉ tiêu từ danh sách (gõ để lọc)…"
                    class="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 pl-7 pr-8 text-xs font-semibold text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-950/40 dark:text-slate-100" />
                  <button
                    type="button"
                    (click)="toggleTargetDropdown($event)"
                    aria-label="Mở danh sách chỉ tiêu"
                    class="absolute inset-y-0 right-0 flex w-8 items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
                    <i class="fa-solid fa-chevron-down text-[10px] transition-transform" [class.rotate-180]="targetDropdownOpen()" aria-hidden="true"></i>
                  </button>
                </div>

                @if (targetDropdownOpen()) {
                  <div
                    role="listbox"
                    aria-label="Danh mục chỉ tiêu"
                    aria-multiselectable="true"
                    class="absolute left-0 top-full z-40 mt-1 max-h-56 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-xl dark:border-slate-700 dark:bg-slate-800">
                    @if (facade.analyteCatalogLoading()) {
                      <p class="px-3 py-2.5 text-xs text-slate-500 dark:text-slate-400">
                        <i class="fa-solid fa-spinner fa-spin mr-1.5" aria-hidden="true"></i>Đang tải danh mục chỉ tiêu…
                      </p>
                    } @else if (!filteredCatalogAnalytes().length) {
                      <p class="px-3 py-2.5 text-xs text-slate-500 dark:text-slate-400">
                        {{ facade.analyteCatalog().length ? 'Không có chỉ tiêu nào khớp từ khóa lọc.' : 'Chưa có danh mục chỉ tiêu khả dụng.' }}
                      </p>
                    } @else {
                      @for (analyte of filteredCatalogAnalytes(); track analyte.id) {
                        @let selected = isCatalogSelected('targets', analyte.id);
                        <button
                          type="button"
                          role="option"
                          [attr.aria-selected]="selected"
                          (click)="facade.toggleBatchCatalogSelection('targets', analyte.id)"
                          class="flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs transition hover:bg-indigo-50 dark:hover:bg-indigo-950/40"
                          [class.bg-indigo-50/60]="selected"
                          [class.dark:bg-indigo-950/30]="selected">
                          <span
                            class="flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[9px] transition"
                            [ngClass]="selected
                              ? 'border-indigo-600 bg-indigo-600 text-white'
                              : 'border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-900'">
                            @if (selected) { <i class="fa-solid fa-check" aria-hidden="true"></i> }
                          </span>
                          <span class="min-w-0 flex-1">
                            <span class="block truncate font-bold text-slate-800 dark:text-slate-100">{{ analyte.name }}</span>
                            <span class="block truncate font-mono text-[10px] text-slate-400 dark:text-slate-400">
                              {{ analyte.id }}@if (analyte.casNumber) { · CAS {{ analyte.casNumber }} }@if (analyte.unit) { · {{ analyte.unit }} }
                            </span>
                          </span>
                        </button>
                      }
                    }
                  </div>
                }
              </div>

              @if (facade.batchDraft().targets.length) {
                <div class="mt-2 flex min-w-0 max-h-24 flex-wrap gap-1.5 overflow-y-auto">
                  @for (targetId of facade.batchDraft().targets; track targetId; let i = $index) {
                    <span
                      [title]="targetId + ' · ' + analyteDisplayLabel(targetId)"
                      class="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-200">
                      <span class="min-w-0 truncate">{{ analyteDisplayLabel(targetId) }}</span>
                      <button
                        type="button"
                        (click)="facade.removeBatchToken('targets', i)"
                        [attr.aria-label]="'Bỏ chỉ tiêu ' + analyteDisplayLabel(targetId)"
                        class="shrink-0 text-indigo-400 transition hover:text-rose-600 dark:hover:text-rose-300">
                        <i class="fa-solid fa-xmark text-[10px]" aria-hidden="true"></i>
                      </button>
                    </span>
                  }
                </div>
              }
              @if (facade.batchValidation().fieldErrors.targets; as targetErr) {
                <p class="mt-1.5 text-[11px] font-semibold text-rose-600 dark:text-rose-400">{{ targetErr }}</p>
              }
            </div>
          </div>

          <!-- Row B: Manual Entry / Excel Paste ONLY for Mã số mẫu & Mã mẻ -->
          <div class="grid gap-3 md:grid-cols-2">
            @for (group of manualTokenGroups; track group.key) {
              <div
                class="flex min-w-0 flex-col rounded-xl border bg-white p-3 dark:bg-slate-900"
                [ngClass]="facade.batchValidation().fieldErrors[group.key]
                  ? 'border-rose-300 dark:border-rose-700'
                  : 'border-slate-200 dark:border-slate-700'">
                <div class="mb-1.5 flex items-center justify-between gap-2">
                  <label [for]="'explorer-token-' + group.key" class="text-xs font-bold text-slate-700 dark:text-slate-200">
                    <i class="fa-solid mr-1 text-slate-400" [ngClass]="group.icon" aria-hidden="true"></i>
                    {{ tokenGroupLabels[group.key] }} <span class="font-normal text-slate-400">(nhập tay / dán Excel)</span>
                  </label>
                  <div class="flex shrink-0 items-center gap-2">
                    <span
                      class="whitespace-nowrap font-mono text-[10px] font-semibold tabular-nums text-slate-500 dark:text-slate-400"
                      [class.text-rose-600]="isGroupOverLimit(group.key)"
                      [class.dark:text-rose-400]="isGroupOverLimit(group.key)">
                      {{ facade.batchDraft()[group.key].length }}/{{ maxGroupValues }}
                    </span>
                    @if (facade.batchDraft()[group.key].length) {
                      <button
                        type="button"
                        (click)="facade.clearBatchGroup(group.key)"
                        class="text-[10px] font-bold text-slate-400 transition hover:text-rose-600 dark:hover:text-rose-300">
                        Xóa hết
                      </button>
                    }
                  </div>
                </div>

                <div class="flex gap-1.5">
                  <input
                    [id]="'explorer-token-' + group.key"
                    type="text"
                    [name]="'tokenInput-' + group.key"
                    [ngModel]="groupDraftInputs()[group.key]"
                    (ngModelChange)="setGroupDraftInput(group.key, $event)"
                    (keydown.enter)="commitGroupInput($event, group.key)"
                    (blur)="commitGroupInput(null, group.key)"
                    (paste)="onGroupPaste($event, group.key)"
                    [placeholder]="group.placeholder"
                    class="h-8 min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-950/40 dark:text-slate-100" />
                  <button
                    type="button"
                    (click)="commitGroupInput(null, group.key)"
                    [disabled]="!groupDraftInputs()[group.key].trim()"
                    class="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-[11px] font-bold text-slate-700 transition hover:bg-indigo-50 hover:text-indigo-700 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                    Thêm
                  </button>
                </div>

                @if (facade.batchDraft()[group.key].length) {
                  <div class="mt-2 flex min-w-0 max-h-24 flex-wrap gap-1 overflow-y-auto">
                    @for (token of facade.batchDraft()[group.key]; track token; let i = $index) {
                      <span class="inline-flex min-w-0 max-w-full items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                        <span class="min-w-0 truncate">{{ token }}</span>
                        <button
                          type="button"
                          (click)="facade.removeBatchToken(group.key, i)"
                          [attr.aria-label]="'Bỏ ' + token"
                          class="shrink-0 text-slate-400 transition hover:text-rose-600 dark:hover:text-rose-300">
                          <i class="fa-solid fa-xmark text-[10px]" aria-hidden="true"></i>
                        </button>
                      </span>
                    }
                  </div>
                }

                @if (pasteFeedback()[group.key]; as feedback) {
                  <p class="mt-1.5 text-[10px] font-semibold text-slate-500 dark:text-slate-400">{{ feedback }}</p>
                }
                @if (facade.batchValidation().fieldErrors[group.key]; as gErr) {
                  <p class="mt-1.5 text-[11px] font-semibold text-rose-600 dark:text-rose-400">{{ gErr }}</p>
                }
              </div>
            }
          </div>

          <!-- Logic Explanation & Reset -->
          <div class="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 pt-3 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
            <p>
              <strong>Quy tắc khớp:</strong> Từ khóa chung tìm chứa (không phân biệt hoa thường, <strong>AND</strong>). Các nhóm <em>SOP / Chỉ tiêu / Mã mẫu / Mã mẻ</em> khớp chính xác — <strong>OR</strong> trong cùng nhóm, <strong>AND</strong> giữa các nhóm.
            </p>
            <app-button size="sm" variant="ghost" (click)="resetCurrentMode()">
              <i class="fa-solid fa-rotate-left text-[10px]" aria-hidden="true"></i>
              Đặt lại bộ lọc
            </app-button>
          </div>
        </div>
      }

      <!-- Row 4: Applied Filters Summary Strip (always visible once a search has been applied) -->
      @if (appliedSummaryChips().length) {
        <div class="flex flex-wrap items-center gap-1.5 border-t border-slate-100 bg-slate-50/50 px-4 py-2 text-[11px] dark:border-slate-800 dark:bg-slate-900/50">
          <span class="font-bold text-slate-500 dark:text-slate-400">Đang áp dụng:</span>
          @for (chip of appliedSummaryChips(); track chip.label + chip.value) {
            <span class="inline-flex max-w-full items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
              <span class="text-slate-400 dark:text-slate-400">{{ chip.label }}:</span>
              <span class="truncate font-bold">{{ chip.value }}</span>
            </span>
          }
        </div>
      }
    </form>
  `,
})
export class ExplorerToolbarComponent {
  readonly facade = inject(ResultExplorerFacade);

  readonly datePresets = DATE_PRESETS;
  readonly manualTokenGroups = MANUAL_TOKEN_GROUPS;
  readonly tokenGroupLabels = TOKEN_GROUP_LABELS;
  readonly maxGroupValues = MAX_GROUP_VALUES;
  readonly maxGroupLength = MAX_GROUP_LENGTH;
  readonly maxSearchLength = MAX_SEARCH_LENGTH;

  readonly presetMenuOpen = signal(false);
  readonly sopDropdownOpen = signal(false);
  readonly targetDropdownOpen = signal(false);
  readonly sopSearchText = signal('');
  readonly targetSearchText = signal('');
  readonly groupDraftInputs = signal<Record<ManualTokenGroupKey, string>>({
    samples: '',
    batches: '',
  });
  readonly pasteFeedback = signal<Partial<Record<ManualTokenGroupKey, string>>>({});

  private readonly primaryInput = viewChild<ElementRef<HTMLInputElement>>('primaryInput');
  private readonly presetMenuHost = viewChild<ElementRef<HTMLElement>>('presetMenuHost');
  private readonly sopPickerHost = viewChild<ElementRef<HTMLElement>>('sopPickerHost');
  private readonly targetPickerHost = viewChild<ElementRef<HTMLElement>>('targetPickerHost');

  readonly currentDates = computed(() =>
    this.facade.mode() === 'batches'
      ? { from: this.facade.batchDraft().from, to: this.facade.batchDraft().to }
      : { from: this.facade.sampleDraft().from, to: this.facade.sampleDraft().to }
  );

  readonly currentDatePreset = computed<DatePresetKey>(() =>
    this.facade.mode() === 'batches' ? this.facade.batchDatePreset() : this.facade.sampleDatePreset()
  );

  readonly currentDatePresetLabel = computed(() => {
    const key = this.currentDatePreset();
    return DATE_PRESETS.find(item => item.key === key)?.label ?? 'Tùy chỉnh';
  });

  readonly currentValidationError = computed(() => {
    if (this.facade.mode() === 'batches') {
      return this.facade.batchValidation().firstError;
    }
    const sampleDraft = this.facade.sampleDraft();
    const validation = this.facade.sampleValidation();
    if (!sampleDraft.sample.trim() && !validation.fieldErrors.dates) return '';
    return validation.firstError;
  });

  readonly canSubmitCurrentMode = computed(() =>
    this.facade.mode() === 'batches'
      ? this.facade.batchValidation().valid
      : this.facade.sampleValidation().valid
  );

  readonly isPrimaryLoading = computed(() =>
    this.facade.mode() === 'batches'
      ? this.facade.batchStatus() === 'loading'
      : this.facade.sampleStatus() === 'loading'
  );

  readonly isCurrentModeDirty = computed(() =>
    this.facade.mode() === 'batches' ? this.facade.batchDirty() : this.facade.sampleDirty()
  );

  readonly filteredCatalogSops = computed(() => {
    const needle = normalizeSearch(this.sopSearchText());
    const all = this.facade.sopCatalog();
    if (!needle) return all.slice(0, 50);
    return all
      .filter(sop =>
        normalizeSearch(sop.id).includes(needle)
        || normalizeSearch(sop.name).includes(needle)
      )
      .slice(0, 50);
  });

  readonly filteredCatalogAnalytes = computed(() => {
    const needle = normalizeSearch(this.targetSearchText());
    const all = this.facade.analyteCatalog();
    if (!needle) return all.slice(0, 60);
    return all
      .filter(item =>
        normalizeSearch(item.name).includes(needle)
        || normalizeSearch(item.id).includes(needle)
        || (item.casNumber && normalizeSearch(item.casNumber).includes(needle))
        || item.aliases.some(alias => normalizeSearch(alias).includes(needle))
      )
      .slice(0, 60);
  });

  readonly appliedSummaryChips = computed<{ label: string; value: string }[]>(() => {
    if (this.facade.mode() === 'sample') {
      const applied = this.facade.sampleApplied();
      if (!applied) return [];
      return [
        { label: 'Mã mẫu', value: applied.sample },
        { label: 'Ngày hiệu lực', value: `${formatVnDateDisplay(applied.from)} – ${formatVnDateDisplay(applied.to)}` },
      ];
    }

    const applied = this.facade.batchApplied();
    if (!applied) return [];
    const chips: { label: string; value: string }[] = [
      { label: 'Phạm vi', value: this.facade.scopeLabels[applied.scope || 'completed'] },
      { label: 'Ngày hiệu lực', value: `${formatVnDateDisplay(applied.from)} – ${formatVnDateDisplay(applied.to)}` },
    ];
    if (applied.search) chips.push({ label: 'Từ khóa', value: applied.search });
    if (applied.sops) {
      const labels = parseTokenInput(applied.sops).tokens.map(id => this.sopDisplayLabel(id));
      chips.push({ label: 'SOP', value: labels.join(', ') });
    }
    if (applied.targets) {
      const labels = parseTokenInput(applied.targets).tokens.map(id => this.analyteDisplayLabel(id));
      chips.push({ label: 'Chỉ tiêu', value: labels.join(', ') });
    }
    if (applied.samples) chips.push({ label: 'Mã mẫu', value: applied.samples });
    if (applied.batches) chips.push({ label: 'Mã mẻ', value: applied.batches });
    return chips;
  });

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    const target = event.target as Node | null;
    if (this.presetMenuOpen() && !this.presetMenuHost()?.nativeElement.contains(target)) {
      this.presetMenuOpen.set(false);
    }
    if (this.sopDropdownOpen() && !this.sopPickerHost()?.nativeElement.contains(target)) {
      this.sopDropdownOpen.set(false);
    }
    if (this.targetDropdownOpen() && !this.targetPickerHost()?.nativeElement.contains(target)) {
      this.targetDropdownOpen.set(false);
    }
  }

  @HostListener('document:keydown', ['$event'])
  onDocumentKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      this.presetMenuOpen.set(false);
      this.sopDropdownOpen.set(false);
      this.targetDropdownOpen.set(false);
      return;
    }
    if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      event.preventDefault();
      this.primaryInput()?.nativeElement.focus();
    }
  }

  togglePresetMenu(event: MouseEvent): void {
    event.stopPropagation();
    this.presetMenuOpen.update(open => !open);
  }

  selectDatePreset(preset: Exclude<DatePresetKey, 'custom'>): void {
    this.presetMenuOpen.set(false);
    if (this.facade.mode() === 'batches') {
      this.facade.applyBatchDatePreset(preset);
    } else {
      this.facade.applySampleDatePreset(preset);
    }
  }

  updateFromDate(from: string): void {
    const to = this.currentDates().to;
    if (this.facade.mode() === 'batches') this.facade.updateBatchDates(from, to);
    else this.facade.updateSampleDates(from, to);
  }

  updateToDate(to: string): void {
    const from = this.currentDates().from;
    if (this.facade.mode() === 'batches') this.facade.updateBatchDates(from, to);
    else this.facade.updateSampleDates(from, to);
  }

  openSopDropdown(): void {
    this.sopDropdownOpen.set(true);
    this.targetDropdownOpen.set(false);
    void this.facade.ensureCatalogsLoaded();
  }

  toggleSopDropdown(event: MouseEvent): void {
    event.stopPropagation();
    const next = !this.sopDropdownOpen();
    this.sopDropdownOpen.set(next);
    if (next) {
      this.targetDropdownOpen.set(false);
      void this.facade.ensureCatalogsLoaded();
    }
  }

  onSopSearchInput(value: string): void {
    this.sopSearchText.set(value);
    this.openSopDropdown();
  }

  openTargetDropdown(): void {
    this.targetDropdownOpen.set(true);
    this.sopDropdownOpen.set(false);
    void this.facade.ensureCatalogsLoaded();
  }

  toggleTargetDropdown(event: MouseEvent): void {
    event.stopPropagation();
    const next = !this.targetDropdownOpen();
    this.targetDropdownOpen.set(next);
    if (next) {
      this.sopDropdownOpen.set(false);
      void this.facade.ensureCatalogsLoaded();
    }
  }

  onTargetSearchInput(value: string): void {
    this.targetSearchText.set(value);
    this.openTargetDropdown();
  }

  isCatalogSelected(group: 'sops' | 'targets', id: string): boolean {
    const key = id.toLocaleLowerCase('vi');
    return this.facade.batchDraft()[group].some(item => item.toLocaleLowerCase('vi') === key);
  }

  sopDisplayLabel(sopId: string): string {
    const found = this.facade.sopCatalog().find(s => s.id.toLocaleLowerCase('vi') === sopId.toLocaleLowerCase('vi'));
    return found?.name || sopId;
  }

  analyteDisplayLabel(targetId: string): string {
    const found = this.facade.analyteCatalog().find(a => a.id.toLocaleLowerCase('vi') === targetId.toLocaleLowerCase('vi'));
    return found?.name || targetId;
  }

  setGroupDraftInput(group: ManualTokenGroupKey, value: string): void {
    this.groupDraftInputs.update(state => ({ ...state, [group]: value }));
  }

  commitGroupInput(event: Event | null, group: ManualTokenGroupKey): void {
    if (event) event.preventDefault();
    const raw = this.groupDraftInputs()[group].trim();
    if (!raw) return;
    const result = this.facade.addBatchTokens(group, raw);
    this.setGroupDraftInput(group, '');
    this.setGroupFeedback(group, result.addedCount, result.duplicateCount);
  }

  onGroupPaste(event: ClipboardEvent, group: ManualTokenGroupKey): void {
    const text = event.clipboardData?.getData('text') ?? '';
    if (!text || !/[\r\n\t,]/.test(text)) return;
    event.preventDefault();
    const result = this.facade.addBatchTokens(group, text);
    this.setGroupDraftInput(group, '');
    this.setGroupFeedback(group, result.addedCount, result.duplicateCount);
  }

  groupSerializedLength(group: TokenGroupKey): number {
    return serializeTokenGroup(this.facade.batchDraft()[group]).length;
  }

  isGroupOverLimit(group: TokenGroupKey): boolean {
    return (
      this.facade.batchDraft()[group].length > MAX_GROUP_VALUES
      || this.groupSerializedLength(group) > MAX_GROUP_LENGTH
    );
  }

  resetCurrentMode(): void {
    this.pasteFeedback.set({});
    this.sopSearchText.set('');
    this.targetSearchText.set('');
    this.groupDraftInputs.set({ samples: '', batches: '' });
    if (this.facade.mode() === 'batches') this.facade.resetBatchDraft();
    else this.facade.resetSampleDraft();
  }

  submitCurrentMode(): void {
    this.presetMenuOpen.set(false);
    this.sopDropdownOpen.set(false);
    this.targetDropdownOpen.set(false);
    // Commit only manual token inputs (Mã số mẫu & Mã mẻ); SOP & Chỉ tiêu are list-selected only
    if (this.facade.mode() === 'batches') {
      for (const group of ['samples', 'batches'] as const) {
        if (this.groupDraftInputs()[group].trim()) {
          this.commitGroupInput(null, group);
        }
      }
      this.facade.submitBatchSearch();
    } else {
      this.facade.submitSampleSearch();
    }
  }

  private setGroupFeedback(group: ManualTokenGroupKey, addedCount: number, duplicateCount: number): void {
    const parts: string[] = [];
    if (addedCount > 0) parts.push(`Đã thêm ${addedCount} mã`);
    if (duplicateCount > 0) parts.push(`bỏ qua ${duplicateCount} trùng lặp`);
    this.pasteFeedback.update(prev => ({ ...prev, [group]: parts.join(', ') }));
  }
}
