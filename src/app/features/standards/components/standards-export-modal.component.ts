import { CommonModule } from '@angular/common';
import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ReferenceStandard } from '../../../core/models/standard.model';
import { AppButtonComponent } from '../../../shared/components/ui/button/button.component';
import { AppModalShellComponent } from '../../../shared/components/ui/modal-shell/modal-shell.component';
import { StandardTagCatalogService } from '../services/standard-tag-catalog.service';
import {
  EXPORT_COLUMN_GROUP_LABELS,
  STANDARD_EXPORT_COLUMN_MAP,
  isBlankExportColumnKey,
} from '../export/standard-export.columns';
import {
  EXPORT_PRESET_CATALOG,
  MAX_CUSTOM_BLANK_COLUMNS,
  allocateNextBlankColumnKey,
  createPresetConfig,
  normalizeExportConfig,
} from '../export/standard-export.config';
import { StandardExportPresetsService } from '../export/standard-export-presets.service';
import { prepareStandardExportWorkbook } from '../export/standard-export.rows';
import {
  StandardExportColumnConfig,
  StandardExportColumnGroup,
  StandardExportConfig,
  StandardExportDataSource,
  StandardExportExpiryFilter,
  StandardExportLayoutMode,
  StandardExportPreparedWorkbook,
  StandardExportPresetId,
  StandardExportReplacementMode,
  StandardExportRow,
  StandardExportSortField,
} from '../export/standard-export.types';

type ConfigSectionTab = 'basic' | 'columns' | 'layout';

const SORT_FIELD_OPTIONS: readonly { value: StandardExportSortField; label: string; auditSafe: boolean }[] = [
  { value: 'none', label: 'Giữ nguyên thứ tự hiện tại', auditSafe: true },
  { value: 'fefo', label: 'Ưu tiên FEFO (hạn gần & lượng ít)', auditSafe: false },
  { value: 'name', label: 'Tên chất chuẩn', auditSafe: true },
  { value: 'internal_id', label: 'Mã quản lý', auditSafe: true },
  { value: 'expiry_date', label: 'Hạn sử dụng', auditSafe: true },
  { value: 'received_date', label: 'Ngày nhận', auditSafe: false },
  { value: 'current_amount', label: 'Lượng còn lại', auditSafe: false },
  { value: 'location', label: 'Vị trí lưu trữ', auditSafe: false },
  { value: 'storage_condition', label: 'Điều kiện bảo quản', auditSafe: true },
  { value: 'manufacturer', label: 'Nhà sản xuất', auditSafe: true },
];

const EXPIRY_FILTER_OPTIONS: readonly { value: StandardExportExpiryFilter; label: string }[] = [
  { value: 'all', label: 'Tất cả trạng thái hạn' },
  { value: 'has_expiry', label: 'Chỉ chuẩn có hạn sử dụng' },
  { value: 'expired', label: 'Chỉ chuẩn đã hết hạn' },
  { value: 'expired_or_30', label: 'Hết hạn hoặc còn ≤30 ngày' },
  { value: 'expiring_30', label: 'Sắp hết hạn trong 30 ngày' },
  { value: 'expiring_90', label: 'Sắp hết hạn trong 90 ngày' },
];

const MANDATORY_REIMPORT_KEYS = new Set(['internal_id', 'name', 'initial_amount']);

@Component({
  selector: 'app-standards-export-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, AppModalShellComponent, AppButtonComponent],
  template: `
    @if (isOpen()) {
      <app-modal-shell
        title="Xuất Excel chất chuẩn"
        [description]="filterDescription()"
        size="xl"
        [closeOnBackdrop]="!isExporting()"
        [closeDisabled]="isExporting()"
        (closed)="closeModal.emit()"
      >
        <div modalBody class="space-y-4">
          <!-- Preset Bar -->
          <div class="space-y-2">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="text-[11px] font-black uppercase tracking-wider text-slate-400">
                <i class="fa-solid fa-wand-magic-sparkles mr-1 text-fuchsia-500"></i> Mẫu xuất nhanh
              </span>
              <div class="flex flex-wrap items-center gap-2">
                @if (lastExportConfig()) {
                  <button
                    type="button"
                    (click)="applyLastConfig()"
                    class="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:border-fuchsia-300 hover:text-fuchsia-600 transition"
                  >
                    <i class="fa-solid fa-clock-rotate-left text-[10px]"></i> Dùng lại lần trước
                  </button>
                }
                <button
                  type="button"
                  (click)="showSavePresetForm.set(!showSavePresetForm())"
                  class="inline-flex items-center gap-1.5 rounded-lg border border-fuchsia-200 dark:border-fuchsia-800 bg-fuchsia-50 dark:bg-fuchsia-950/30 px-2.5 py-1 text-[11px] font-bold text-fuchsia-700 dark:text-fuchsia-300 hover:bg-fuchsia-100 transition"
                >
                  <i class="fa-solid fa-bookmark text-[10px]"></i> Lưu mẫu của tôi
                </button>
              </div>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-2">
              @for (preset of visiblePresets(); track preset.id) {
                <button
                  type="button"
                  (click)="selectPreset(preset.id)"
                  class="group text-left rounded-xl border p-2.5 transition flex items-start gap-2.5"
                  [class]="config().presetId === preset.id
                    ? 'border-fuchsia-500 bg-fuchsia-50/70 dark:bg-fuchsia-950/30 ring-2 ring-fuchsia-500/15'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/60 hover:border-fuchsia-300'"
                >
                  <div
                    class="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 text-xs"
                    [class]="config().presetId === preset.id
                      ? 'bg-fuchsia-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-300'"
                  >
                    <i [class]="preset.icon"></i>
                  </div>
                  <div class="min-w-0 flex-1">
                    <div class="text-xs font-black text-slate-800 dark:text-slate-100 truncate">{{ preset.name }}</div>
                    <div class="text-[10px] text-slate-500 dark:text-slate-400 leading-snug line-clamp-2 mt-0.5">{{ preset.shortDesc }}</div>
                  </div>
                </button>
              }
            </div>

            @if (showSavePresetForm()) {
              <div class="flex flex-wrap items-center gap-2 rounded-xl border border-fuchsia-200 dark:border-fuchsia-800 bg-fuchsia-50/40 dark:bg-fuchsia-950/20 p-2.5">
                <input
                  type="text"
                  [ngModel]="newPresetName()"
                  (ngModelChange)="newPresetName.set($event)"
                  placeholder="Tên mẫu cá nhân (VD: Kiểm kê Tủ A hằng tháng)..."
                  class="min-w-0 flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium outline-none focus:border-fuchsia-500"
                />
                <app-button size="sm" (click)="saveCurrentAsPreset()" [disabled]="!newPresetName().trim()">
                  Lưu mẫu
                </app-button>
                <button
                  type="button"
                  (click)="showSavePresetForm.set(false)"
                  class="px-2.5 py-1.5 text-xs font-bold text-slate-500 hover:text-slate-700"
                >
                  Hủy
                </button>
              </div>
            }

            @if (savedPresets().length > 0) {
              <div class="flex flex-wrap items-center gap-1.5 pt-0.5">
                <span class="text-[10px] font-bold text-slate-400 mr-1">Mẫu đã lưu:</span>
                @for (saved of savedPresets(); track saved.id) {
                  <div class="inline-flex items-center rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 pl-2.5 pr-1 py-0.5 text-[11px] font-bold text-slate-700 dark:text-slate-200">
                    <button type="button" (click)="applySavedPreset(saved.config)" class="hover:text-fuchsia-600 transition mr-1">
                      {{ saved.name }}
                    </button>
                    <button
                      type="button"
                      (click)="deleteSavedPreset(saved.id)"
                      aria-label="Xóa mẫu đã lưu"
                      class="w-4 h-4 rounded-full inline-flex items-center justify-center text-slate-400 hover:bg-red-50 hover:text-red-600"
                    >
                      <i class="fa-solid fa-xmark text-[9px]"></i>
                    </button>
                  </div>
                }
              </div>
            }
          </div>

          <!-- Two-column Configurator + Live Preview -->
          <div class="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <!-- Left: Configuration Tabs -->
            <div class="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/40 overflow-hidden">
              <div class="flex border-b border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 px-2 pt-2 gap-1">
                <button
                  type="button"
                  (click)="activeTab.set('basic')"
                  class="px-3 py-2 rounded-t-xl text-xs font-black transition border-b-2"
                  [class]="activeTab() === 'basic'
                    ? 'border-fuchsia-600 text-fuchsia-700 dark:text-fuchsia-400 bg-fuchsia-50/40 dark:bg-fuchsia-950/20'
                    : 'border-transparent text-slate-500 hover:text-slate-700'"
                >
                  <i class="fa-solid fa-filter mr-1.5"></i>1. Dữ liệu & Sắp xếp
                </button>
                <button
                  type="button"
                  (click)="activeTab.set('columns')"
                  class="px-3 py-2 rounded-t-xl text-xs font-black transition border-b-2"
                  [class]="activeTab() === 'columns'
                    ? 'border-fuchsia-600 text-fuchsia-700 dark:text-fuchsia-400 bg-fuchsia-50/40 dark:bg-fuchsia-950/20'
                    : 'border-transparent text-slate-500 hover:text-slate-700'"
                >
                  <i class="fa-solid fa-table-columns mr-1.5"></i>2. Cột xuất ({{ prepared().columns.length }})
                </button>
                <button
                  type="button"
                  (click)="activeTab.set('layout')"
                  class="px-3 py-2 rounded-t-xl text-xs font-black transition border-b-2"
                  [class]="activeTab() === 'layout'
                    ? 'border-fuchsia-600 text-fuchsia-700 dark:text-fuchsia-400 bg-fuchsia-50/40 dark:bg-fuchsia-950/20'
                    : 'border-transparent text-slate-500 hover:text-slate-700'"
                >
                  <i class="fa-solid fa-print mr-1.5"></i>3. Trình bày & In
                </button>
              </div>

              <div class="p-4 space-y-4">
                @if (activeTab() === 'basic') {
                  <!-- Data Source -->
                  <div class="space-y-1.5">
                    <div class="text-[11px] font-black uppercase tracking-wider text-slate-500">Nguồn dữ liệu</div>
                    <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      @if (selectedItems().length > 0) {
                        <button
                          type="button"
                          (click)="setDataSource('selected')"
                          class="rounded-xl border px-3 py-2 text-left transition"
                          [class]="config().dataSource === 'selected'
                            ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'"
                        >
                          <div class="text-xs font-black">{{ selectedItems().length }} chuẩn đã chọn</div>
                          <div class="text-[10px] opacity-80">Các dòng vừa tick</div>
                        </button>
                      }
                      <button
                        type="button"
                        (click)="setDataSource('filtered')"
                        class="rounded-xl border px-3 py-2 text-left transition"
                        [class]="config().dataSource === 'filtered'
                          ? 'border-fuchsia-500 bg-fuchsia-50 dark:bg-fuchsia-950/30 text-fuchsia-800 dark:text-fuchsia-300'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'"
                      >
                        <div class="text-xs font-black">{{ filteredItems().length }} kết quả đang lọc</div>
                        <div class="text-[10px] opacity-80">Theo bộ lọc màn hình</div>
                      </button>
                      @if (!auditMode()) {
                        <button
                          type="button"
                          (click)="setDataSource('all')"
                          class="rounded-xl border px-3 py-2 text-left transition"
                          [class]="config().dataSource === 'all'
                            ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/30 text-indigo-800 dark:text-indigo-300'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'"
                        >
                          <div class="text-xs font-black">{{ activeInventoryCount() }} toàn kho</div>
                          <div class="text-[10px] opacity-80">Bỏ qua bộ lọc hiện tại</div>
                        </button>
                      }
                    </div>
                  </div>

                  <!-- Quick Filters -->
                  <div class="space-y-2">
                    <div class="text-[11px] font-black uppercase tracking-wider text-slate-500">Lọc nhanh trước khi xuất</div>
                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <label class="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-semibold cursor-pointer">
                        <input type="checkbox" [ngModel]="config().filters.excludeDepleted" (ngModelChange)="updateFilter('excludeDepleted', $event)" class="rounded text-fuchsia-600">
                        <span>Bỏ chuẩn đã dùng hết</span>
                      </label>
                      <label class="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-semibold cursor-pointer" [class.opacity-60]="isReimportMode()">
                        <input type="checkbox" [ngModel]="config().filters.excludeReleased" [disabled]="isReimportMode()" (ngModelChange)="updateFilter('excludeReleased', $event)" class="rounded text-fuchsia-600">
                        <span>Bỏ hồ sơ đã trả mã</span>
                      </label>
                      @if (!auditMode()) {
                        <label class="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-semibold cursor-pointer">
                          <input type="checkbox" [ngModel]="config().filters.missingCoaOnly" (ngModelChange)="updateFilter('missingCoaOnly', $event)" class="rounded text-fuchsia-600">
                          <span>Chỉ chuẩn thiếu CoA</span>
                        </label>
                        <label class="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-semibold cursor-pointer">
                          <input type="checkbox" [ngModel]="config().filters.lowStockOnly" (ngModelChange)="updateFilter('lowStockOnly', $event)" class="rounded text-fuchsia-600">
                          <span>Chỉ tồn kho thấp (≤20%)</span>
                        </label>
                      }
                    </div>
                    <div class="flex items-center gap-2">
                      <span class="text-xs font-bold text-slate-600 dark:text-slate-300 shrink-0">Lọc hạn dùng:</span>
                      <select
                        [ngModel]="config().filters.expiryFilter"
                        (ngModelChange)="updateFilter('expiryFilter', $event)"
                        class="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-bold outline-none focus:border-fuchsia-500"
                      >
                        @for (opt of expiryFilterOptions; track opt.value) {
                          <option [value]="opt.value">{{ opt.label }}</option>
                        }
                      </select>
                    </div>
                  </div>

                  <!-- Replacement mode -->
                  @if (!auditMode() && !isReimportMode()) {
                    <div class="space-y-1.5">
                      <div class="text-[11px] font-black uppercase tracking-wider text-slate-500">Hiển thị chuẩn thay thế trong kho</div>
                      <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <button
                          type="button"
                          (click)="setReplacementMode('flat')"
                          class="rounded-xl border px-3 py-2 text-left transition"
                          [class]="config().replacementMode === 'flat'
                            ? 'border-fuchsia-500 bg-fuchsia-50 dark:bg-fuchsia-950/30 text-fuchsia-800 dark:text-fuchsia-300'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800'"
                        >
                          <div class="text-xs font-black">Phẳng (1 lọ/dòng)</div>
                          <div class="text-[10px] text-slate-500">Chuẩn cho Pivot & lọc</div>
                        </button>
                        <button
                          type="button"
                          (click)="setReplacementMode('flat_with_backups')"
                          class="rounded-xl border px-3 py-2 text-left transition"
                          [class]="config().replacementMode === 'flat_with_backups'
                            ? 'border-fuchsia-500 bg-fuchsia-50 dark:bg-fuchsia-950/30 text-fuchsia-800 dark:text-fuchsia-300'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800'"
                        >
                          <div class="text-xs font-black">Phẳng + Cột dự phòng</div>
                          <div class="text-[10px] text-slate-500">Hiện lô thay thế khả dụng</div>
                        </button>
                        <button
                          type="button"
                          (click)="setReplacementMode('grouped')"
                          class="rounded-xl border px-3 py-2 text-left transition"
                          [class]="config().replacementMode === 'grouped'
                            ? 'border-fuchsia-500 bg-fuchsia-50 dark:bg-fuchsia-950/30 text-fuchsia-800 dark:text-fuchsia-300'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800'"
                        >
                          <div class="text-xs font-black">Gom nhóm +/− (Outline)</div>
                          <div class="text-[10px] text-slate-500">Thu gọn lô phụ không trùng</div>
                        </button>
                      </div>
                    </div>
                  }

                  <!-- 2-level Sort -->
                  <div class="space-y-2">
                    <div class="text-[11px] font-black uppercase tracking-wider text-slate-500">Sắp xếp dòng xuất (2 cấp)</div>
                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div class="flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5">
                        <span class="text-[10px] font-black text-slate-400">Cấp 1</span>
                        <select
                          [ngModel]="config().sortPrimary.field"
                          (ngModelChange)="updateSort('sortPrimary', 'field', $event)"
                          class="min-w-0 flex-1 bg-transparent text-xs font-bold outline-none"
                        >
                          @for (opt of visibleSortOptions(); track opt.value) {
                            <option [value]="opt.value">{{ opt.label }}</option>
                          }
                        </select>
                        @if (config().sortPrimary.field !== 'none' && config().sortPrimary.field !== 'fefo') {
                          <button
                            type="button"
                            (click)="toggleSortDir('sortPrimary')"
                            class="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-[10px] font-black"
                            title="Đổi chiều sắp xếp"
                          >
                            {{ config().sortPrimary.direction === 'asc' ? '↑ Tăng' : '↓ Giảm' }}
                          </button>
                        }
                      </div>

                      <div class="flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5">
                        <span class="text-[10px] font-black text-slate-400">Cấp 2</span>
                        <select
                          [ngModel]="config().sortSecondary.field"
                          (ngModelChange)="updateSort('sortSecondary', 'field', $event)"
                          class="min-w-0 flex-1 bg-transparent text-xs font-bold outline-none"
                        >
                          @for (opt of visibleSortOptions(); track opt.value) {
                            <option [value]="opt.value">{{ opt.label }}</option>
                          }
                        </select>
                        @if (config().sortSecondary.field !== 'none' && config().sortSecondary.field !== 'fefo') {
                          <button
                            type="button"
                            (click)="toggleSortDir('sortSecondary')"
                            class="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-[10px] font-black"
                            title="Đổi chiều sắp xếp"
                          >
                            {{ config().sortSecondary.direction === 'asc' ? '↑ Tăng' : '↓ Giảm' }}
                          </button>
                        }
                      </div>
                    </div>
                  </div>
                }

                @if (activeTab() === 'columns') {
                  <p class="text-xs text-slate-500 dark:text-slate-400">
                    Dữ liệu chưa ghi nhận được để trống. Thiết bị, phòng PTN và quyết định được suy ra từ nhãn phương pháp; các cột kiểm kê và cột trống dùng để điền sau khi xuất.
                  </p>
                  @if (isReimportMode()) {
                    <div class="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-xs font-semibold text-amber-800 dark:text-amber-200">
                      <i class="fa-solid fa-lock mr-1.5"></i>
                      Mẫu <b>Xuất để sửa & nhập lại</b> tự khóa tên cột khớp 100% với bộ nhập LIMS và giữ 3 cột bắt buộc (Số nhận diện, Tên chuẩn, Khối lượng chai). Lưu ý: khi nhập lại, LIMS chỉ cập nhật thông tin mô tả an toàn, không ghi đè tồn kho hay CoA.
                    </div>
                  }

                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="flex items-center gap-1.5">
                      <button
                        type="button"
                        (click)="columnFilterMode.set('enabled')"
                        class="px-2.5 py-1 rounded-lg text-[11px] font-bold transition"
                        [class]="columnFilterMode() === 'enabled' ? 'bg-fuchsia-600 text-white' : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600'"
                      >
                        Đang bật ({{ enabledColumnCount() }})
                      </button>
                      <button
                        type="button"
                        (click)="columnFilterMode.set('all')"
                        class="px-2.5 py-1 rounded-lg text-[11px] font-bold transition"
                        [class]="columnFilterMode() === 'all' ? 'bg-fuchsia-600 text-white' : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600'"
                      >
                        Tất cả cột ({{ editableColumns().length }})
                      </button>
                    </div>

                    @if (!isReimportMode()) {
                      <button
                        type="button"
                        (click)="addBlankColumn()"
                        [disabled]="config().blankColumns.length >= maxBlankColumns"
                        class="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/30 px-2.5 py-1 text-[11px] font-bold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 disabled:opacity-40 transition"
                      >
                        <i class="fa-solid fa-plus text-[10px]"></i> Thêm cột trống ({{ config().blankColumns.length }}/{{ maxBlankColumns }})
                      </button>
                    }
                  </div>

                  <div class="max-h-72 overflow-y-auto pr-1 space-y-1.5 custom-scrollbar">
                    @for (entry of displayedColumns(); track entry.col.key; let i = $index) {
                      <div class="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5">
                        <input
                          type="checkbox"
                          [ngModel]="entry.col.enabled"
                          [disabled]="isColumnToggleLocked(entry.col.key)"
                          (ngModelChange)="toggleColumn(entry.col.key, $event)"
                          class="rounded text-fuchsia-600 shrink-0"
                        />
                        <span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-slate-500 shrink-0">
                          {{ entry.groupLabel }}
                        </span>
                        <input
                          type="text"
                          [ngModel]="entry.displayHeader"
                          [disabled]="isReimportMode()"
                          (ngModelChange)="renameColumn(entry.col.key, $event)"
                          [title]="entry.defaultHeader"
                          class="min-w-0 flex-1 bg-transparent border-b border-transparent focus:border-fuchsia-400 px-1 py-0.5 text-xs font-bold text-slate-800 dark:text-slate-100 outline-none disabled:text-slate-500"
                        />
                        <div class="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            (click)="moveColumn(entry.col.key, -1)"
                            [disabled]="entry.fullIndex === 0"
                            aria-label="Đưa cột lên"
                            class="w-6 h-6 rounded hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-500 disabled:opacity-25 text-[11px]"
                          >
                            <i class="fa-solid fa-arrow-up"></i>
                          </button>
                          <button
                            type="button"
                            (click)="moveColumn(entry.col.key, 1)"
                            [disabled]="entry.fullIndex === config().columns.length - 1"
                            aria-label="Đưa cột xuống"
                            class="w-6 h-6 rounded hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-500 disabled:opacity-25 text-[11px]"
                          >
                            <i class="fa-solid fa-arrow-down"></i>
                          </button>
                          @if (entry.isBlank) {
                            <button
                              type="button"
                              (click)="removeBlankColumn(entry.col.key)"
                              aria-label="Xóa cột trống"
                              class="w-6 h-6 rounded hover:bg-red-50 text-red-500 text-[11px]"
                            >
                              <i class="fa-solid fa-trash-can"></i>
                            </button>
                          }
                        </div>
                      </div>
                    }
                  </div>
                }

                @if (activeTab() === 'layout') {
                  @if (isReimportMode()) {
                    <div class="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-xs font-semibold text-amber-800 dark:text-amber-200">
                      Mẫu nhập lại LIMS bắt buộc dùng <b>Bảng thuần 1 sheet</b> (không có dòng tiêu đề gộp ở trên, khóa dòng tiêu đề để tránh sửa nhầm tên cột).
                    </div>
                  } @else {
                    <div class="space-y-1.5">
                      <div class="text-[11px] font-black uppercase tracking-wider text-slate-500">Kiểu trình bày</div>
                      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <button
                          type="button"
                          (click)="setLayoutMode('table')"
                          class="rounded-xl border px-3 py-2 text-left transition"
                          [class]="config().layoutMode === 'table'
                            ? 'border-fuchsia-500 bg-fuchsia-50 dark:bg-fuchsia-950/30 text-fuchsia-800 dark:text-fuchsia-300'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800'"
                        >
                          <div class="text-xs font-black">Bảng dữ liệu thuần</div>
                          <div class="text-[10px] text-slate-500">Tiêu đề ở dòng 1, tối ưu lọc & Pivot</div>
                        </button>
                        <button
                          type="button"
                          (click)="setLayoutMode('form')"
                          class="rounded-xl border px-3 py-2 text-left transition"
                          [class]="config().layoutMode === 'form'
                            ? 'border-fuchsia-500 bg-fuchsia-50 dark:bg-fuchsia-950/30 text-fuchsia-800 dark:text-fuchsia-300'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800'"
                        >
                          <div class="text-xs font-black">Biểu mẫu in ấn</div>
                          <div class="text-[10px] text-slate-500">Có tiêu đề biểu mẫu, người xuất & chữ ký</div>
                        </button>
                      </div>
                    </div>

                    @if (config().layoutMode === 'form') {
                      <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <div class="sm:col-span-2">
                          <label class="block text-[10px] font-black uppercase text-slate-400 mb-1">Tên biểu mẫu</label>
                          <input
                            type="text"
                            [ngModel]="config().formTitle"
                            (ngModelChange)="updateProp('formTitle', $event)"
                            class="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-bold outline-none focus:border-fuchsia-500"
                          />
                        </div>
                        <div>
                          <label class="block text-[10px] font-black uppercase text-slate-400 mb-1">Mã hiệu</label>
                          <input
                            type="text"
                            [ngModel]="config().formCode"
                            (ngModelChange)="updateProp('formCode', $event)"
                            class="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-bold outline-none focus:border-fuchsia-500"
                          />
                        </div>
                      </div>
                    }
                  }

                  <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <label class="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-semibold cursor-pointer">
                      <input type="checkbox" [ngModel]="config().freezeHeader" (ngModelChange)="updateProp('freezeHeader', $event)" class="rounded text-fuchsia-600">
                      <span>Cố định hàng tiêu đề khi cuộn</span>
                    </label>
                    <label class="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-semibold cursor-pointer">
                      <input type="checkbox" [ngModel]="config().autoFilter" (ngModelChange)="updateProp('autoFilter', $event)" class="rounded text-fuchsia-600">
                      <span>Bật bộ lọc AutoFilter</span>
                    </label>
                    <label class="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-semibold cursor-pointer">
                      <input type="checkbox" [ngModel]="config().landscapeA4Fit" (ngModelChange)="updateProp('landscapeA4Fit', $event)" class="rounded text-fuchsia-600">
                      <span>In A4 ngang vừa bề rộng 1 trang</span>
                    </label>
                    <label class="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-semibold cursor-pointer">
                      <input type="checkbox" [ngModel]="config().repeatHeaderOnPrint" (ngModelChange)="updateProp('repeatHeaderOnPrint', $event)" class="rounded text-fuchsia-600">
                      <span>Lặp lại tiêu đề ở mỗi trang in</span>
                    </label>
                    @if (!isReimportMode()) {
                      <label class="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-semibold cursor-pointer">
                        <input type="checkbox" [ngModel]="config().includeSummarySheet" (ngModelChange)="updateProp('includeSummarySheet', $event)" class="rounded text-fuchsia-600">
                        <span>Kèm trang tính "Tổng hợp"</span>
                      </label>
                      <label class="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-semibold cursor-pointer">
                        <input type="checkbox" [ngModel]="config().includeSignatureBlock" (ngModelChange)="updateProp('includeSignatureBlock', $event)" class="rounded text-fuchsia-600">
                        <span>Thêm khung chữ ký cuối bảng</span>
                      </label>
                    }
                  </div>
                }
              </div>
            </div>

            <!-- Right: Live Preview + Preflight Warnings -->
            <div class="lg:col-span-5 space-y-3">
              <div class="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/70 p-3.5 space-y-2.5">
                <div class="flex items-center justify-between gap-2">
                  <span class="text-xs font-black text-slate-800 dark:text-slate-100">
                    <i class="fa-solid fa-eye mr-1.5 text-fuchsia-500"></i>Xem trước trước khi xuất
                  </span>
                  <span class="text-[11px] font-bold text-fuchsia-600 dark:text-fuchsia-400">
                    {{ prepared().preflight.totalRowCount }} dòng · {{ prepared().columns.length }} cột · {{ prepared().preflight.sheetCount }} sheet
                  </span>
                </div>

                @if (prepared().preflight.warnings.length > 0) {
                  <div class="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 p-2.5 space-y-1">
                    @for (warn of prepared().preflight.warnings; track warn) {
                      <div class="text-[11px] font-semibold text-amber-800 dark:text-amber-200 flex items-start gap-1.5">
                        <i class="fa-solid fa-triangle-exclamation mt-0.5 shrink-0 text-amber-500"></i>
                        <span>{{ warn }}</span>
                      </div>
                    }
                  </div>
                }

                @if (previewRows().length > 0 && previewColumns().length > 0) {
                  <div class="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
                    <table class="min-w-full text-[11px]">
                      <thead>
                        <tr class="bg-indigo-700 text-white">
                          @for (col of previewColumns(); track col.key) {
                            <th class="px-2 py-1.5 font-bold whitespace-nowrap text-left border-r border-indigo-600 last:border-r-0">
                              {{ col.header }}
                            </th>
                          }
                          @if (hiddenPreviewColCount() > 0) {
                            <th class="px-2 py-1.5 font-bold whitespace-nowrap text-indigo-200">+{{ hiddenPreviewColCount() }} cột</th>
                          }
                        </tr>
                      </thead>
                      <tbody class="divide-y divide-slate-100 dark:divide-slate-700">
                        @for (row of previewRows(); track $index) {
                          <tr
                            [class]="row.kind === 'depleted'
                              ? 'bg-slate-100 text-slate-400 italic'
                              : row.kind === 'replacement'
                                ? 'bg-amber-50/60 text-amber-900'
                                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200'"
                          >
                            @for (col of previewColumns(); track col.key) {
                              <td class="px-2 py-1.5 whitespace-nowrap max-w-[160px] truncate border-r border-slate-100 dark:border-slate-800 last:border-r-0">
                                {{ cellDisplayText(row, col.key) }}
                              </td>
                            }
                            @if (hiddenPreviewColCount() > 0) {
                              <td class="px-2 py-1.5 text-slate-400">…</td>
                            }
                          </tr>
                        }
                      </tbody>
                    </table>
                  </div>
                  @if (prepared().rows.length > 5) {
                    <div class="text-[10px] text-slate-400 text-right">
                      Hiển thị 5 / {{ prepared().rows.length }} dòng đầu tiên
                    </div>
                  }
                } @else {
                  <div class="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 p-6 text-center text-xs text-slate-400">
                    Không có dữ liệu hoặc cột để xem trước.
                  </div>
                }
              </div>

              @if (exportCompleted()) {
                <div class="p-3.5 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-2xl flex items-center gap-3">
                  <div class="w-9 h-9 shrink-0 rounded-xl bg-emerald-500 text-white flex items-center justify-center text-sm">
                    <i class="fa-solid fa-check-double"></i>
                  </div>
                  <div>
                    <div class="text-xs font-black text-emerald-700 dark:text-emerald-300">Hoàn tất! Tệp Excel đã được tải xuống.</div>
                    <div class="text-[11px] text-emerald-600 dark:text-emerald-400">Hãy kiểm tra thư mục Tải xuống trên thiết bị.</div>
                  </div>
                </div>
              }
            </div>
          </div>
        </div>

        <div modalFooter class="flex w-full flex-wrap items-center justify-between gap-2">
          <div class="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            {{ prepared().summary.exportedPrimaryCount }} chuẩn · {{ prepared().columns.length }} cột · {{ prepared().preflight.sheetCount }} trang tính
          </div>
          <div class="flex items-center gap-2 ml-auto">
            <app-button variant="secondary" size="sm" [disabled]="isExporting()" (click)="closeModal.emit()">
              Đóng
            </app-button>
            <app-button
              size="sm"
              [loading]="isExporting()"
              [disabled]="prepared().rows.length === 0 || prepared().columns.length === 0"
              (click)="triggerExport()"
            >
              <i class="fa-solid fa-cloud-arrow-down"></i>
              {{ exportCompleted() ? 'Xuất lại tệp .xlsx' : 'Xuất tệp .xlsx' }}
            </app-button>
          </div>
        </div>
      </app-modal-shell>
    }
  `,
})
export class StandardsExportModalComponent {
  private readonly tagCatalog = inject(StandardTagCatalogService);
  private readonly presetsService = inject(StandardExportPresetsService);

  isOpen = input(false);
  selectedItems = input<readonly ReferenceStandard[]>([]);
  filteredItems = input<readonly ReferenceStandard[]>([]);
  allStandards = input<readonly ReferenceStandard[]>([]);
  filterDescription = input('');
  exportedBy = input('');
  auditMode = input(false);
  isExporting = input(false);
  exportCompleted = input(false);

  closeModal = output<void>();
  executeExport = output<StandardExportPreparedWorkbook>();

  readonly maxBlankColumns = MAX_CUSTOM_BLANK_COLUMNS;
  readonly expiryFilterOptions = EXPIRY_FILTER_OPTIONS;

  activeTab = signal<ConfigSectionTab>('basic');
  columnFilterMode = signal<'enabled' | 'all'>('enabled');
  showSavePresetForm = signal(false);
  newPresetName = signal('');
  config = signal<StandardExportConfig>(createPresetConfig('full'));

  readonly savedPresets = this.presetsService.savedPresets;
  readonly lastExportConfig = this.presetsService.lastExportConfig;

  readonly visiblePresets = computed(() =>
    this.auditMode()
      ? EXPORT_PRESET_CATALOG.filter(item => item.id !== 'reimport')
      : EXPORT_PRESET_CATALOG
  );

  readonly visibleSortOptions = computed(() =>
    this.auditMode()
      ? SORT_FIELD_OPTIONS.filter(item => item.auditSafe)
      : SORT_FIELD_OPTIONS
  );

  readonly activeInventoryCount = computed(
    () => this.allStandards().filter(item => !item._isDeleted && (item.status as any) !== 'DELETED').length
  );

  readonly isReimportMode = computed(() => this.config().presetId === 'reimport' && !this.auditMode());

  readonly editableColumns = computed(() => {
    const cfg = this.config();
    const auditMode = this.auditMode();
    const reimportMode = this.isReimportMode();
    const blankMap = new Map(cfg.blankColumns.map(b => [b.key, b]));

    return cfg.columns
      .map((col, fullIndex) => {
        const isBlank = isBlankExportColumnKey(col.key);
        if (isBlank) {
          if (reimportMode) return null;
          const blank = blankMap.get(col.key);
          return {
            col,
            fullIndex,
            isBlank: true,
            defaultHeader: blank?.header || 'Ghi chú',
            displayHeader: col.customHeader ?? blank?.header ?? 'Ghi chú',
            groupLabel: EXPORT_COLUMN_GROUP_LABELS.blank,
          };
        }
        const def = STANDARD_EXPORT_COLUMN_MAP.get(col.key);
        if (!def) return null;
        if (auditMode && !def.auditSafe) return null;
        if (reimportMode && !def.importField) return null;
        if (def.groupedOnly && cfg.replacementMode !== 'grouped') return null;

        return {
          col,
          fullIndex,
          isBlank: false,
          defaultHeader: def.defaultHeader,
          displayHeader: col.customHeader ?? def.defaultHeader,
          groupLabel: EXPORT_COLUMN_GROUP_LABELS[def.group as StandardExportColumnGroup],
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
  });

  readonly enabledColumnCount = computed(
    () => this.editableColumns().filter(item => item.col.enabled).length
  );

  readonly displayedColumns = computed(() => {
    const mode = this.columnFilterMode();
    const all = this.editableColumns();
    return mode === 'enabled' ? all.filter(item => item.col.enabled) : all;
  });

  readonly prepared = computed(() =>
    prepareStandardExportWorkbook({
      config: this.config(),
      selectedItems: this.selectedItems(),
      filteredItems: this.filteredItems(),
      allStandards: this.allStandards(),
      resolveTag: key => this.tagCatalog.resolveTag(key),
      deriveDeviceCodes: keys => this.tagCatalog.deriveDeviceCodes(keys),
      appOrigin: typeof window !== 'undefined' ? window.location.origin : '',
      exportedBy: this.exportedBy(),
      filterDescription: this.filterDescription(),
      auditMode: this.auditMode(),
    })
  );

  readonly previewColumns = computed(() => this.prepared().columns.slice(0, 7));
  readonly hiddenPreviewColCount = computed(() => Math.max(0, this.prepared().columns.length - 7));
  readonly previewRows = computed(() => this.prepared().rows.slice(0, 5));

  private wasOpen = false;

  constructor() {
    effect(() => {
      const open = this.isOpen();
      if (open && !this.wasOpen) {
        untracked(() => {
          const hasSelection = this.selectedItems().length > 0;
          const initial = createPresetConfig(this.auditMode() ? 'audit_iso' : 'full', {
            hasSelection,
            auditMode: this.auditMode(),
          });
          this.config.set(initial);
          this.activeTab.set('basic');
          this.showSavePresetForm.set(false);
        });
      }
      this.wasOpen = open;
    });
  }

  cellDisplayText(row: StandardExportRow, key: string): string {
    return row.cells[key]?.displayText || '—';
  }

  selectPreset(presetId: Exclude<StandardExportPresetId, 'custom'>): void {
    const next = createPresetConfig(presetId, {
      hasSelection: this.selectedItems().length > 0,
      auditMode: this.auditMode(),
    });
    next.dataSource = this.config().dataSource;
    this.config.set(this.normalize(next));
  }

  applyLastConfig(): void {
    const last = this.lastExportConfig();
    if (!last) return;
    this.config.set(this.normalize(last));
  }

  applySavedPreset(savedConfig: StandardExportConfig): void {
    this.config.set(this.normalize(savedConfig));
  }

  saveCurrentAsPreset(): void {
    const name = this.newPresetName().trim();
    if (!name) return;
    this.presetsService.savePreset(name, this.config());
    this.newPresetName.set('');
    this.showSavePresetForm.set(false);
  }

  deleteSavedPreset(id: string): void {
    this.presetsService.deletePreset(id);
  }

  setDataSource(source: StandardExportDataSource): void {
    this.patchConfig({ dataSource: source });
  }

  setReplacementMode(mode: StandardExportReplacementMode): void {
    const next = { ...this.config(), replacementMode: mode, presetId: 'custom' as const };
    if (mode === 'flat_with_backups') {
      next.columns = next.columns.map(col => (col.key === 'backup_lots' ? { ...col, enabled: true } : col));
    }
    this.config.set(this.normalize(next));
  }

  setLayoutMode(layoutMode: StandardExportLayoutMode): void {
    this.patchConfig({ layoutMode, presetId: 'custom' });
  }

  updateFilter<K extends keyof StandardExportConfig['filters']>(
    key: K,
    value: StandardExportConfig['filters'][K]
  ): void {
    const current = this.config();
    this.patchConfig({
      filters: { ...current.filters, [key]: value },
    });
  }

  updateSort(
    target: 'sortPrimary' | 'sortSecondary',
    part: 'field',
    value: StandardExportSortField
  ): void {
    const current = this.config();
    this.patchConfig({
      [target]: { ...current[target], [part]: value },
    });
  }

  toggleSortDir(target: 'sortPrimary' | 'sortSecondary'): void {
    const current = this.config();
    const dir = current[target].direction === 'asc' ? 'desc' : 'asc';
    this.patchConfig({
      [target]: { ...current[target], direction: dir },
    });
  }

  updateProp<K extends keyof StandardExportConfig>(key: K, value: StandardExportConfig[K]): void {
    this.patchConfig({ [key]: value } as Partial<StandardExportConfig>);
  }

  isColumnToggleLocked(key: string): boolean {
    return this.isReimportMode() && MANDATORY_REIMPORT_KEYS.has(key);
  }

  toggleColumn(key: string, enabled: boolean): void {
    if (this.isColumnToggleLocked(key)) return;
    const current = this.config();
    this.config.set(
      this.normalize({
        ...current,
        presetId: current.presetId === 'reimport' ? 'reimport' : 'custom',
        columns: current.columns.map(c => (c.key === key ? { ...c, enabled } : c)),
      })
    );
  }

  renameColumn(key: string, nextHeader: string): void {
    if (this.isReimportMode()) return;
    const current = this.config();
    const cleaned = nextHeader.trim();
    const blankColumns = isBlankExportColumnKey(key)
      ? current.blankColumns.map(b => (b.key === key ? { ...b, header: cleaned || 'Ghi chú' } : b))
      : current.blankColumns;

    this.config.set(
      this.normalize({
        ...current,
        presetId: 'custom',
        blankColumns,
        columns: current.columns.map(c => (c.key === key ? { ...c, customHeader: cleaned || undefined } : c)),
      })
    );
  }

  moveColumn(key: string, delta: -1 | 1): void {
    const current = this.config();
    const list = [...current.columns];
    const index = list.findIndex(c => c.key === key);
    const target = index + delta;
    if (index < 0 || target < 0 || target >= list.length) return;
    [list[index], list[target]] = [list[target], list[index]];
    this.config.set(
      this.normalize({
        ...current,
        presetId: current.presetId === 'reimport' ? 'reimport' : 'custom',
        columns: list,
      })
    );
  }

  addBlankColumn(): void {
    if (this.isReimportMode()) return;
    const current = this.config();
    const nextKey = allocateNextBlankColumnKey(current.blankColumns);
    if (!nextKey) return;
    const nextIndex = current.blankColumns.length + 1;
    const header = nextIndex === 1 ? 'Ghi chú' : `Ghi chú ${nextIndex}`;
    const blankColumns = [...current.blankColumns, { key: nextKey, header, width: 22 }];
    const columns: StandardExportColumnConfig[] = [
      ...current.columns,
      { key: nextKey, enabled: true, customHeader: header },
    ];
    this.config.set(this.normalize({ ...current, presetId: 'custom', blankColumns, columns }));
  }

  removeBlankColumn(key: string): void {
    const current = this.config();
    this.config.set(
      this.normalize({
        ...current,
        presetId: 'custom',
        blankColumns: current.blankColumns.filter(b => b.key !== key),
        columns: current.columns.filter(c => c.key !== key),
      })
    );
  }

  triggerExport(): void {
    if (this.isExporting()) return;
    const snapshot = this.prepared();
    this.presetsService.recordLastConfig(snapshot.config);
    this.executeExport.emit(snapshot);
  }

  private patchConfig(patch: Partial<StandardExportConfig>): void {
    this.config.set(this.normalize({ ...this.config(), ...patch }));
  }

  private normalize(raw: StandardExportConfig): StandardExportConfig {
    return normalizeExportConfig(raw, {
      hasSelection: this.selectedItems().length > 0,
      auditMode: this.auditMode(),
    });
  }
}
