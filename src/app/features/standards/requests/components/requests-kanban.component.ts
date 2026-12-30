import { Component, Input, Output, EventEmitter, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { StandardRequest } from '../../../../core/models/standard.model';
import { AuthService } from '../../../../core/services/auth.service';
import { formatNum } from '../../../../shared/utils/utils';
import { isStandardExpired } from '../../../../shared/utils/standard-fefo';

@Component({
  selector: 'app-requests-kanban',
  standalone: true,
  imports: [CommonModule],
  styles: [`
    .kanban-board {
      display: flex;
      gap: 1rem;
      height: 100%;
      padding: 0.5rem;
      overflow-x: auto;
      align-items: stretch;
      position: relative;
      min-height: 500px;
      -webkit-overflow-scrolling: touch;
    }
    .kanban-col {
      flex: 1;
      min-width: 300px;
      max-width: 380px;
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }
    /* Mobile: xếp dọc cột theo filter hiện tại để cuộn tự nhiên, không cắt chiều cao */
    @media (max-width: 767px) {
      .kanban-board {
        flex-direction: column;
        height: auto;
        min-height: 0;
        overflow-x: visible;
        padding: 0.75rem;
        gap: 0.875rem;
      }
      .kanban-col {
        flex: none;
        width: 100%;
        min-width: unset;
        max-width: unset;
        height: auto;
      }
    }
    /* Tablet: 2 cột nhìn thấy */
    @media (min-width: 768px) and (max-width: 1023px) {
      .kanban-board {
        scroll-snap-type: x mandatory;
        padding: 0.5rem 0.75rem;
        gap: 0.75rem;
      }
      .kanban-col {
        scroll-snap-align: start;
        flex: 0 0 calc(50vw - 1.5rem);
        min-width: unset;
        max-width: unset;
      }
    }
  `],
  template: `
    <!-- Tablet swipe hint -->
    <div class="hidden md:flex lg:hidden items-center justify-center gap-1.5 py-1.5 text-slate-400">
      <i class="fa-solid fa-left-right text-xs"></i>
      <span class="text-xs font-bold uppercase tracking-widest">Vuốt ngang để xem tất cả cột</span>
    </div>

    <div class="kanban-board custom-scrollbar">
      
      <!-- COLUMN 1: PENDING_APPROVAL -->
      @if (currentFilter === 'ALL' || currentFilter === 'PENDING_APPROVAL') {
      <div class="kanban-col bg-slate-50/50 dark:bg-slate-800/20 rounded-2xl border border-slate-100 dark:border-slate-800/50 shadow-sm overflow-hidden">
        <div class="p-3 sm:p-4 border-b border-slate-100 dark:border-slate-800/50 flex items-center justify-between bg-amber-50/50 dark:bg-amber-900/10 shrink-0">
          <div class="flex items-center gap-2">
            <div class="w-2 h-2 rounded-full bg-amber-500 animate-pulse"></div>
            <h3 class="font-black text-amber-700 dark:text-amber-500 text-base">Chờ Duyệt</h3>
          </div>
          <span class="px-2 py-0.5 bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-500 rounded-lg text-sm font-black">{{ pendingApprovalReqs().length }}</span>
        </div>
        <div class="flex-1 overflow-y-auto p-2 sm:p-3 space-y-2 sm:space-y-3 custom-scrollbar">
          @for (req of visiblePendingApprovalReqs(); track req.id) {
            <ng-container *ngTemplateOutlet="cardTemplate; context: { $implicit: req }"></ng-container>
          }
          @if (pendingApprovalReqs().length > visiblePendingApprovalReqs().length) {
            <ng-container *ngTemplateOutlet="showMoreTemplate; context: { hidden: pendingApprovalReqs().length - visiblePendingApprovalReqs().length }"></ng-container>
          }
          @if (pendingApprovalReqs().length === 0) {
            <div class="p-6 text-center text-slate-400 text-sm font-bold italic border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-2xl">Không có yêu cầu</div>
          }
        </div>
      </div>
      }

      <!-- COLUMN 2: IN_PROGRESS -->
      @if (currentFilter === 'ALL' || currentFilter === 'IN_PROGRESS') {
      <div class="kanban-col bg-slate-50/50 dark:bg-slate-800/20 rounded-2xl border border-slate-100 dark:border-slate-800/50 shadow-sm overflow-hidden">
        <div class="p-3 sm:p-4 border-b border-slate-100 dark:border-slate-800/50 flex items-center justify-between bg-emerald-50/50 dark:bg-emerald-900/10 shrink-0">
          <div class="flex items-center gap-2">
            <div class="w-2 h-2 rounded-full bg-emerald-500"></div>
            <h3 class="font-black text-emerald-700 dark:text-emerald-500 text-base">Đang Dùng</h3>
          </div>
          <span class="px-2 py-0.5 bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-500 rounded-lg text-sm font-black">{{ inProgressReqs().length }}</span>
        </div>
        <div class="flex-1 overflow-y-auto p-2 sm:p-3 space-y-2 sm:space-y-3 custom-scrollbar">
          @for (req of visibleInProgressReqs(); track req.id) {
            <ng-container *ngTemplateOutlet="cardTemplate; context: { $implicit: req }"></ng-container>
          }
          @if (inProgressReqs().length > visibleInProgressReqs().length) {
            <ng-container *ngTemplateOutlet="showMoreTemplate; context: { hidden: inProgressReqs().length - visibleInProgressReqs().length }"></ng-container>
          }
          @if (inProgressReqs().length === 0) {
            <div class="p-6 text-center text-slate-400 text-sm font-bold italic border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-2xl">Không có yêu cầu</div>
          }
        </div>
      </div>
      }

      <!-- COLUMN 3: PENDING_RETURN -->
      @if (currentFilter === 'ALL' || currentFilter === 'PENDING_RETURN') {
      <div class="kanban-col bg-slate-50/50 dark:bg-slate-800/20 rounded-2xl border border-slate-100 dark:border-slate-800/50 shadow-sm overflow-hidden">
        <div class="p-3 sm:p-4 border-b border-slate-100 dark:border-slate-800/50 flex items-center justify-between bg-fuchsia-50/50 dark:bg-fuchsia-900/10 shrink-0">
          <div class="flex items-center gap-2">
            <div class="w-2 h-2 rounded-full bg-fuchsia-500 animate-pulse"></div>
            <h3 class="font-black text-fuchsia-700 dark:text-fuchsia-400 text-base">Chờ Nhận Trả</h3>
          </div>
          <span class="px-2 py-0.5 bg-fuchsia-100 dark:bg-fuchsia-900/30 text-fuchsia-700 dark:text-fuchsia-400 rounded-lg text-sm font-black">{{ pendingReturnReqs().length }}</span>
        </div>
        <div class="flex-1 overflow-y-auto p-2 sm:p-3 space-y-2 sm:space-y-3 custom-scrollbar">
          @for (req of visiblePendingReturnReqs(); track req.id) {
            <ng-container *ngTemplateOutlet="cardTemplate; context: { $implicit: req }"></ng-container>
          }
          @if (pendingReturnReqs().length > visiblePendingReturnReqs().length) {
            <ng-container *ngTemplateOutlet="showMoreTemplate; context: { hidden: pendingReturnReqs().length - visiblePendingReturnReqs().length }"></ng-container>
          }
          @if (pendingReturnReqs().length === 0) {
            <div class="p-6 text-center text-slate-400 text-sm font-bold italic border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-2xl">Không có yêu cầu</div>
          }
        </div>
      </div>
      }

      <!-- COLUMN 4: COMPLETED / REJECTED -->
      @if (currentFilter === 'ALL' || currentFilter === 'COMPLETED') {
      <div class="kanban-col bg-slate-50/50 dark:bg-slate-800/20 rounded-2xl border border-slate-100 dark:border-slate-800/50 overflow-hidden opacity-80 hover:opacity-100 transition-opacity">
        <div class="p-3 sm:p-4 border-b border-slate-100 dark:border-slate-800/50 flex items-center justify-between bg-slate-100 dark:bg-slate-800/50 shrink-0">
          <div class="flex items-center gap-2">
            <div class="w-2 h-2 rounded-full bg-slate-400"></div>
            <h3 class="font-black text-slate-600 dark:text-slate-400 text-base">Đã Hoàn Tất</h3>
          </div>
          <span class="px-2 py-0.5 bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 rounded-lg text-sm font-black">{{ completedReqs().length }}</span>
        </div>
        <div class="flex-1 overflow-y-auto p-2 sm:p-3 space-y-2 sm:space-y-3 custom-scrollbar">
          @for (req of limitedCompletedReqs(); track req.id) {
            <ng-container *ngTemplateOutlet="cardTemplate; context: { $implicit: req }"></ng-container>
          }
          @if (completedReqs().length > 30) {
            <div class="p-4 text-center">
               <span class="text-xs font-bold text-slate-400 uppercase tracking-widest bg-slate-100 dark:bg-slate-800/50 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 block">
                 Đang ẩn {{ completedReqs().length - 30 }} thẻ cũ
               </span>
               <p class="text-[11px] text-slate-400 mt-2 italic">Hãy dùng tính năng Cột Table hoặc Tìm kiếm để tra cứu thẻ cũ.</p>
            </div>
          }
          @if (completedReqs().length === 0) {
            <div class="p-6 text-center text-slate-400 text-sm font-bold italic border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-2xl">Không có yêu cầu</div>
          }
        </div>
      </div>
      }

    </div>

    <ng-template #showMoreTemplate let-hidden="hidden">
      <button type="button"
              (click)="showMoreCards()"
              class="w-full rounded-2xl border border-dashed border-fuchsia-200 dark:border-fuchsia-800 bg-fuchsia-50/60 dark:bg-fuchsia-900/20 px-3 py-3 text-xs font-black text-fuchsia-600 dark:text-fuchsia-400 hover:bg-fuchsia-100 dark:hover:bg-fuchsia-900/40 transition">
        <i class="fa-solid fa-angles-down mr-1"></i>
        Xem thêm — còn {{hidden}} thẻ
      </button>
    </ng-template>

    <!-- REUSABLE CARD TEMPLATE -->
    <ng-template #cardTemplate let-req>
      <div class="bg-white dark:bg-slate-900 rounded-2xl p-4 shadow-sm hover:shadow-md border border-slate-100 dark:border-slate-800 transition-all duration-300 flex flex-col gap-3 group relative cursor-default hover:-translate-y-1 hover:border-fuchsia-200 dark:hover:border-fuchsia-800/50">
        
        <!-- Header: User & Time -->
        <div class="flex justify-between items-start gap-2">
          <div class="flex items-center gap-2">
            <div class="w-7 h-7 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 uppercase font-black text-xs shrink-0 border border-slate-200 dark:border-slate-700">
                {{req.requestedByName.charAt(0)}}
            </div>
            <div class="flex flex-col">
              <span class="font-black text-slate-700 dark:text-slate-200 text-sm">{{req.requestedByName}}</span>
              <span class="text-[11px] text-slate-400 font-bold">{{req.requestDate | date:'dd/MM/yyyy HH:mm'}}</span>
            </div>
          </div>
          @if(req.isBackfill) {
            <span class="px-2 py-0.5 rounded-md bg-fuchsia-100 dark:bg-fuchsia-900/30 text-fuchsia-700 dark:text-fuchsia-300 border border-fuchsia-200 dark:border-fuchsia-800 text-[9px] font-black uppercase tracking-wider whitespace-nowrap">Nhập bù</span>
          }
        </div>
        
        <!-- Center: Standard Name -->
        <div>
          @if (req.status === 'IN_PROGRESS' && isExpOverdue(req.standardDetails?.expiry_date)) {
            <span class="px-2 py-0.5 rounded-md bg-rose-100 dark:bg-rose-900/30 text-rose-700 dark:text-rose-300 text-[11px] font-bold">Hết hạn, cần trả</span>
          }
          <h4 class="font-black text-base text-slate-800 dark:text-slate-100 leading-tight mb-1 cursor-pointer hover:text-fuchsia-600 dark:hover:text-fuchsia-400 hover:underline transition-colors" (click)="navigateToStandard.emit(req.standardId); $event.stopPropagation()">{{req.standardName}}</h4>
          <p class="text-xs text-slate-500 dark:text-slate-400 font-medium italic line-clamp-2" [title]="req.purpose">{{req.purpose}}</p>
        </div>

        <!-- Detail Grid -->
        <div class="grid grid-cols-2 gap-1.5 mt-1 bg-slate-50/50 dark:bg-slate-800/30 p-2 rounded-xl border border-slate-100/50 dark:border-slate-800/50">
          <div class="flex flex-col">
              <span class="text-[10px] font-black text-slate-400 uppercase tracking-widest">Số lô</span>
              <span class="text-xs font-bold text-blue-600 dark:text-blue-400 truncate">{{req.lotNumber || 'N/A'}}</span>
          </div>
          <div class="flex flex-col">
              <span class="text-[10px] font-black text-slate-400 uppercase tracking-widest">Hạn dùng (EXP)</span>
              <span class="text-xs font-bold text-slate-600 dark:text-slate-300 truncate" [class.text-rose-500]="isExpOverdue(req.standardDetails?.expiry_date)">{{req.standardDetails?.expiry_date ? (req.standardDetails?.expiry_date | date:'dd/MM/yyyy') : 'N/A'}}</span>
          </div>
          <div class="flex flex-col col-span-2 mt-1">
              <span class="text-[10px] font-black text-slate-400 uppercase tracking-widest">Kho / Vị trí</span>
              <div class="text-xs leading-snug flex items-center flex-wrap gap-x-1">
                  @if(req.standardDetails?.internal_id) {
                    <span class="px-2 py-0.5 bg-fuchsia-100 dark:bg-fuchsia-900/40 text-fuchsia-700 dark:text-fuchsia-300 rounded-md font-black text-xs border border-fuchsia-200 dark:border-fuchsia-700 shadow-sm shrink-0 uppercase">{{req.standardDetails.internal_id}}</span>
                  }
                  <span class="font-black text-slate-700 dark:text-slate-300">{{formatNum(req.standardDetails?.current_amount ?? 0)}}{{req.standardDetails?.unit}}</span>
                  <span class="text-slate-400">•</span>
                  <span class="font-bold text-slate-600 dark:text-slate-400 break-words">{{req.standardDetails?.location || '?'}}</span>
              </div>
          </div>
        </div>

        <!-- Amount Used Bar (If any) -->
        @if(req.totalAmountUsed) {
          <div class="flex items-center justify-between gap-2 bg-rose-50/80 dark:bg-rose-900/10 px-3 py-2 rounded-xl border border-rose-100/80 dark:border-rose-900/40 mt-1 shadow-sm">
              <span class="text-xs font-black tracking-widest text-rose-500/80 dark:text-rose-400/80 uppercase"><i class="fa-solid fa-droplet mr-1.5"></i>Tổng đã dùng</span>
              <span class="text-sm font-black text-rose-600 dark:text-rose-400">{{formatNum(req.totalAmountUsed)}} {{req.standardDetails?.unit || ''}}</span>
          </div>
        }

        <!-- Actions -->
        <div class="flex flex-wrap items-center justify-end gap-1 mt-1 pt-2 border-t border-slate-100 dark:border-slate-800/50">
          @if(req.status === 'PENDING_APPROVAL' && canHandOverRequest(req)) {
              <button (click)="actionApprove.emit(req)" class="h-10 w-10 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 transition shadow-sm active:scale-95 flex items-center justify-center sm:h-8 sm:w-8" title="Duyệt & Giao" aria-label="Duyệt và giao yêu cầu"><i class="fa-solid fa-check text-xs"></i></button>
              <button (click)="actionReject.emit(req)" class="h-10 w-10 bg-rose-100 text-rose-600 rounded-lg hover:bg-rose-200 transition active:scale-95 flex items-center justify-center sm:h-8 sm:w-8" title="Từ chối" aria-label="Từ chối yêu cầu"><i class="fa-solid fa-xmark text-xs"></i></button>
          }
          @if(req.status === 'IN_PROGRESS') {
              @if(isCurrentUser(req.requestedBy)) {
                  <button (click)="actionLogUsage.emit(req)" class="min-h-10 px-3 py-2 bg-teal-600 text-white rounded-lg hover:bg-teal-700 transition shadow-sm active:scale-95 text-[11px] font-bold sm:min-h-0 sm:px-2 sm:py-1" title="Ghi nhận dùng"><i class="fa-solid fa-pen-nib mr-1"></i> GHI NHẬN</button>
                  <button (click)="actionReturn.emit({req: req, isForce: false})" class="min-h-10 px-3 py-2 bg-amber-500 text-white rounded-lg hover:bg-amber-600 transition shadow-sm active:scale-95 text-[11px] font-bold sm:min-h-0 sm:px-2 sm:py-1" title="Báo cáo trả"><i class="fa-solid fa-reply mr-1"></i> BÁO TRẢ</button>
              }
              @if(canApproveAndNotRequestedBySelf(req)) {
                  <button (click)="actionReturn.emit({req: req, isForce: true})" class="min-h-10 px-3 py-2 bg-slate-100 text-slate-600 rounded-lg hover:bg-slate-200 transition active:scale-95 text-[11px] font-bold sm:min-h-0 sm:px-2 sm:py-1" title="Thu hồi trực tiếp"><i class="fa-solid fa-hand-holding-hand mr-1"></i> THU HỒI</button>
              }
          }
          @if(req.status === 'PENDING_RETURN') {
              @if(isCurrentUser(req.requestedBy)) {
                  <button (click)="actionUndoReturn.emit(req)" class="min-h-10 px-3 py-2 bg-amber-50 text-amber-600 border border-amber-200 dark:bg-amber-900/20 dark:border-amber-800/30 rounded-lg hover:bg-amber-100 dark:hover:bg-amber-900/40 transition shadow-sm active:scale-95 text-[11px] font-bold mr-1 sm:min-h-0 sm:px-2 sm:py-1" title="Hủy báo cáo trả và nhập lại"><i class="fa-solid fa-rotate-left mr-1"></i> HỦY BÁO CÁO</button>
              }
              @if(canApproveRequest(req)) {
                  <button (click)="actionAdminReceive.emit(req)" class="min-h-10 px-3 py-2 bg-fuchsia-600 text-white rounded-lg hover:bg-fuchsia-700 transition shadow-sm active:scale-95 text-[11px] font-bold sm:min-h-0 sm:px-2 sm:py-1"><i class="fa-solid fa-check-to-slot mr-1"></i> NHẬN TRẢ</button>
              }
          }
          @if(req.status === 'COMPLETED' || req.status === 'REJECTED') {
              <div class="text-[11px] font-bold text-slate-400 flex items-center gap-1 px-1"><i class="fa-solid fa-lock"></i> Đã khóa</div>
          }
          @if(canDeleteRequest(req)) {
              <button (click)="actionDelete.emit(req)" class="h-10 w-10 text-rose-300 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-900/20 rounded-lg transition active:scale-95 ml-auto flex items-center justify-center sm:h-8 sm:w-8" title="Xóa yêu cầu" aria-label="Xóa yêu cầu"><i class="fa-solid fa-trash-can text-xs"></i></button>
          }
        </div>
      </div>
    </ng-template>
  `
})
export class RequestsKanbanComponent {
  private auth = inject(AuthService);

  canApproveRequest(req: StandardRequest): boolean {
    return this.auth.canAssignStandards();
  }

  canHandOverRequest(req: StandardRequest): boolean {
    return this.auth.canHandOverStandardTo(req.requestedBy);
  }

  canDeleteRequest(req: StandardRequest): boolean {
    return this.auth.canDeleteStandardLogs();
  }

  isCurrentUser(uid: string): boolean {
    const user = this.auth.currentUser();
    return !!user && uid === user.uid;
  }

  canApproveAndNotRequestedBySelf(req: StandardRequest): boolean {
    const user = this.auth.currentUser();
    return this.auth.canAssignStandards() && !!user && req.requestedBy !== user.uid;
  }

  @Input() set requests(value: StandardRequest[]) {
    this._requests.set(value);
  }
  get requests() {
    return this._requests();
  }
  private _requests = signal<StandardRequest[]>([]);

  @Output() navigateToStandard = new EventEmitter<string>();
  @Output() actionApprove = new EventEmitter<StandardRequest>();
  @Output() actionReject = new EventEmitter<StandardRequest>();
  @Output() actionLogUsage = new EventEmitter<StandardRequest>();
  @Output() actionReturn = new EventEmitter<{req: StandardRequest, isForce: boolean}>();
  @Output() actionUndoReturn = new EventEmitter<StandardRequest>();
  @Output() actionAdminReceive = new EventEmitter<StandardRequest>();
  @Output() actionDelete = new EventEmitter<StandardRequest>();

  Date = Date;
  formatNum = formatNum;
  @Input() currentFilter = 'ALL';
  cardLimit = signal(60);

  pendingApprovalReqs = computed(() => this._requests().filter(r => r.status === 'PENDING_APPROVAL'));
  inProgressReqs = computed(() => this._requests().filter(r => r.status === 'IN_PROGRESS'));
  pendingReturnReqs = computed(() => this._requests().filter(r => r.status === 'PENDING_RETURN'));
  completedReqs = computed(() => this._requests().filter(r => ['COMPLETED', 'REJECTED'].includes(r.status)));
  visiblePendingApprovalReqs = computed(() => this.pendingApprovalReqs().slice(0, this.cardLimit()));
  visibleInProgressReqs = computed(() => this.inProgressReqs().slice(0, this.cardLimit()));
  visiblePendingReturnReqs = computed(() => this.pendingReturnReqs().slice(0, this.cardLimit()));
  
  // Chỉ lấy 30 thẻ hoàn tất mới nhất (sắp xếp descending by returnDate / updatedAt)
  limitedCompletedReqs = computed(() => {
    const sorted = [...this.completedReqs()].sort((a, b) => {
        const timeA = a.returnDate || a.updatedAt || a.requestDate || 0;
        const timeB = b.returnDate || b.updatedAt || b.requestDate || 0;
        return timeB - timeA;
    });
    return sorted.slice(0, 30);
  });

  isExpOverdue(expiryDate?: string | null): boolean {
    return isStandardExpired(expiryDate);
  }

  showMoreCards(): void {
    this.cardLimit.update(limit => limit + 60);
  }
}
