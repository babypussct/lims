import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { StandardRequest } from '../../../../core/models/standard.model';
import { AuthService } from '../../../../core/services/auth.service';
import { ToastService } from '../../../../core/services/toast.service';
import { AppButtonComponent } from '../../../../shared/components/ui/button/button.component';
import { AppModalShellComponent } from '../../../../shared/components/ui/modal-shell/modal-shell.component';
import { formatIsoToDisplay } from '../../../../shared/utils/date-only';
import {
  BulkRequestGroup, BulkRequestMode, BulkRequestRow, buildBulkRequestRows, bulkRemainingAmount,
  bulkRequestRowError, groupBulkRequestRows, runBulkRequests, selectBulkRequestRows,
} from '../../../../shared/utils/standard-bulk-requests';
import { sanitizeLegacyTagKeys } from '../../services/standard-tag.utils';
import { StandardService } from '../../standard.service';

/** Approve or receive several lots at once. Every lot still goes through its own checked transaction. */
@Component({
  selector: 'app-requests-bulk-modal',
  standalone: true,
  imports: [FormsModule, AppButtonComponent, AppModalShellComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-modal-shell
      [title]="mode() === 'approve' ? 'Duyệt và giao nhiều lọ' : 'Nhận trả nhiều lọ'"
      [description]="mode() === 'approve'
        ? 'Chọn các lọ cần giao. Có thể sửa lượng dự kiến của từng lọ.'
        : 'Chọn các lọ đã nhận lại. Kiểm tra lượng đã dùng của từng lọ trước khi xác nhận.'"
      size="xl"
      [closeDisabled]="running()"
      [closeOnBackdrop]="false"
      (closed)="closed.emit()">
      <div modalBody class="space-y-4" data-testid="bulk-requests">
        @for (group of groups(); track group.requesterUid) {
          <section class="rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden">
            <label class="flex min-h-11 items-center gap-3 px-4 py-2 bg-slate-50 dark:bg-slate-800/60 cursor-pointer">
              <input type="checkbox" class="w-5 h-5 accent-fuchsia-600" [checked]="isGroupSelected(group)"
                     [disabled]="running() || !selectableIds(group).size"
                     (change)="toggleGroup(group)">
              <span class="text-sm font-bold text-slate-700 dark:text-slate-200">{{ group.requesterName }}</span>
              <span class="text-xs text-slate-500 dark:text-slate-400">{{ group.rows.length }} lọ</span>
            </label>
            @for (row of group.rows; track row.requestId) {
              <div class="px-4 py-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                <div class="flex flex-wrap items-center gap-3">
                  <input type="checkbox" class="w-5 h-5 accent-fuchsia-600" [attr.aria-label]="'Chọn ' + row.standardName"
                         [checked]="row.selected" [disabled]="running() || !!row.blockedReason || row.state === 'done'"
                         (change)="toggle(row)">
                  <div class="min-w-0 flex-1 basis-48">
                    <p class="text-sm font-bold text-slate-800 dark:text-slate-100 break-words">
                      @if (row.code) { <span class="text-fuchsia-700 dark:text-fuchsia-300">{{ row.code }}</span> · }{{ row.standardName }}
                    </p>
                    <p class="text-xs text-slate-500 dark:text-slate-400">
                      Lô {{ row.lot || 'N/A' }} · Tồn {{ row.stock }} {{ row.unit }}@if (row.expiryDate) { · Hạn {{ displayDate(row.expiryDate) }} }
                    </p>
                    @if (mode() === 'approve' && row.purpose) {
                      <p class="text-xs italic text-slate-500 dark:text-slate-400 break-words">{{ row.purpose }}</p>
                    }
                  </div>
                  @switch (row.state) {
                    @case ('done') { <span class="text-sm font-bold text-emerald-600 dark:text-emerald-400"><i class="fa-solid fa-check mr-1" aria-hidden="true"></i>Xong</span> }
                    @case ('running') { <span class="text-sm font-bold text-slate-500"><i class="fa-solid fa-spinner fa-spin mr-1" aria-hidden="true"></i>Đang xử lý</span> }
                    @default {
                      <label class="flex items-center gap-2 text-xs font-bold text-slate-500 dark:text-slate-400">
                        {{ mode() === 'approve' ? 'Dự kiến' : 'Đã dùng' }}
                        <input type="number" step="any" [min]="mode() === 'receive' ? row.loggedAmount : 0"
                               [ngModel]="row.amount" (ngModelChange)="patch(row, { amount: $event })"
                               [disabled]="running() || !!row.blockedReason"
                               class="w-28 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base text-slate-800 dark:text-slate-100">
                        {{ row.unit }}
                      </label>
                    }
                  }
                </div>

                @if (mode() === 'receive' && !row.blockedReason && row.state !== 'done') {
                  <div class="flex flex-wrap items-center gap-3 pl-8">
                    <label class="flex min-h-10 items-center gap-2 text-xs font-bold text-amber-700 dark:text-amber-400">
                      <input type="checkbox" class="w-5 h-5 accent-amber-600" [ngModel]="row.isDepleted" [disabled]="running()"
                             (ngModelChange)="patch(row, { isDepleted: $event })">
                      Đã hết hoặc hủy phần còn lại
                    </label>
                    @if (row.isDepleted && remaining(row) > 0) {
                      <input type="text" placeholder="Lý do hủy phần còn lại" aria-label="Lý do hủy phần còn lại"
                             [ngModel]="row.disposalReason" (ngModelChange)="patch(row, { disposalReason: $event })" [disabled]="running()"
                             class="min-w-0 flex-1 basis-48 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base text-slate-800 dark:text-slate-100">
                    }
                  </div>
                }

                @if (row.message) {
                  <p class="pl-8 text-xs font-bold" [class]="row.state === 'failed' ? 'text-rose-600 dark:text-rose-400' : 'text-amber-700 dark:text-amber-400'">{{ row.message }}</p>
                } @else if (row.blockedReason || row.selected) {
                  @if (rowError(row); as error) {
                    <p class="pl-8 text-xs font-bold text-rose-600 dark:text-rose-400">{{ error }}</p>
                  }
                }
              </div>
            }
          </section>
        } @empty {
          <p class="py-10 text-center text-sm text-slate-500 dark:text-slate-400">Không còn yêu cầu nào đang chờ.</p>
        }
      </div>

      <div modalFooter class="flex w-full flex-wrap items-center justify-end gap-3">
        <span role="status" class="mr-auto text-sm font-bold text-slate-600 dark:text-slate-300">
          @if (running()) { Đang xử lý {{ processed() }}/{{ total() }} lọ, vui lòng không đóng trang }
          @else { Đã chọn {{ selectedRows().length }} lọ }
        </span>
        <app-button variant="secondary" [disabled]="running()" (click)="!running() && closed.emit()">Đóng</app-button>
        <app-button [disabled]="!canRun()" [loading]="running()" (click)="run()">
          {{ mode() === 'approve' ? 'Duyệt và giao' : 'Xác nhận nhận trả' }} {{ selectedRows().length || '' }} lọ
        </app-button>
      </div>
    </app-modal-shell>
  `,
})
export class RequestsBulkModalComponent implements OnInit {
  private readonly standards = inject(StandardService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);

  readonly mode = input.required<BulkRequestMode>();
  readonly requests = input.required<StandardRequest[]>();
  readonly closed = output<void>();

  /** Snapshot taken on opening: live updates must not move rows under the user's hand. */
  readonly rows = signal<BulkRequestRow[]>([]);
  readonly running = signal(false);
  readonly processed = signal(0);
  readonly total = signal(0);
  readonly groups = computed(() => groupBulkRequestRows(this.rows()));
  readonly selectedRows = computed(() => this.rows().filter(row => row.selected && row.state !== 'done'));
  readonly canRun = computed(() => !this.running() && this.selectedRows().length > 0 &&
    this.selectedRows().every(row => !this.rowError(row)));

  readonly remaining = bulkRemainingAmount;
  readonly displayDate = formatIsoToDisplay;

  ngOnInit(): void {
    const rows = buildBulkRequestRows(this.mode(), this.requests());
    this.rows.set(this.mode() === 'approve'
      ? rows.map(row => this.auth.canHandOverStandardTo(row.requesterUid)
        ? row
        : { ...row, selected: false, blockedReason: 'Yêu cầu của chính bạn, cần người khác duyệt' })
      : rows);
  }

  rowError(row: BulkRequestRow): string | null {
    return bulkRequestRowError(this.mode(), row);
  }

  selectableIds(group: BulkRequestGroup): Set<string> {
    return new Set(group.rows.filter(row => !row.blockedReason && row.state !== 'done').map(row => row.requestId));
  }

  isGroupSelected(group: BulkRequestGroup): boolean {
    const ids = this.selectableIds(group);
    return ids.size > 0 && group.rows.every(row => row.selected || !ids.has(row.requestId));
  }

  toggleGroup(group: BulkRequestGroup): void {
    this.rows.update(rows => selectBulkRequestRows(rows, this.selectableIds(group), !this.isGroupSelected(group)));
  }

  toggle(row: BulkRequestRow): void {
    this.rows.update(rows => selectBulkRequestRows(rows, new Set([row.requestId]), !row.selected));
  }

  patch(row: BulkRequestRow, change: Partial<BulkRequestRow>): void {
    this.rows.update(rows => rows.map(item => item.requestId === row.requestId
      ? { ...item, ...change, state: item.state === 'failed' ? 'idle' : item.state, message: '' }
      : item));
  }

  async run(): Promise<void> {
    const user = this.auth.currentUser();
    if (!user || !this.canRun()) return;
    const mode = this.mode();
    const rows = this.selectedRows();
    const name = user.displayName || user.email || 'Unknown';
    this.running.set(true);
    this.processed.set(0);
    this.total.set(rows.length);
    try {
      const result = await runBulkRequests(
        rows,
        row => mode === 'approve' ? this.approve(row, user.uid, name) : this.receive(row, user.uid, name),
        (requestId, state, message) => {
          if (state !== 'running') this.processed.update(count => count + 1);
          this.rows.update(items => items.map(item => item.requestId === requestId
            ? { ...item, state, message, selected: state === 'done' ? false : item.selected }
            : item));
        },
        () => this.auth.currentUser()?.uid === user.uid &&
          (mode === 'approve' ? this.auth.canHandOverStandards() : this.auth.canAssignStandards())
      );
      const verb = mode === 'approve' ? 'giao' : 'nhận trả';
      if (result.stopped) {
        this.toast.show(`Đã dừng vì tài khoản thay đổi. Đã ${verb} ${result.done} lọ.`, 'warning');
      } else if (result.failed) {
        this.toast.show(`Đã ${verb} ${result.done} lọ, ${result.failed} lọ chưa được. Xem lý do ở từng dòng.`, 'warning');
      } else {
        this.toast.show(`Đã ${verb} ${result.done} lọ`, 'success');
        this.closed.emit();
      }
    } finally {
      this.running.set(false);
    }
  }

  private approve(row: BulkRequestRow, uid: string, name: string): Promise<void> {
    return this.standards.dispenseStandard(row.requestId, row.standardId, uid, name, false, {
      purpose: row.purpose,
      ...(row.amount === null ? {} : { expectedAmount: row.amount }),
    });
  }

  private async receive(row: BulkRequestRow, uid: string, name: string): Promise<string | void> {
    const reason = row.disposalReason.trim();
    const tags = sanitizeLegacyTagKeys(row.sopTags);
    const result = await this.standards.returnStandard(
      row.requestId, row.standardId, uid, name, row.isDepleted, row.amount ?? undefined, row.unit,
      row.isDepleted && reason ? reason : undefined,
      tags.length ? tags : undefined
    );
    return result.tagMergeStatus === 'SKIPPED_LIMIT'
      ? result.tagMergeWarning || 'Đã nhận trả nhưng chưa gộp được nhãn vì chất chuẩn đã đủ giới hạn.'
      : undefined;
  }
}
