import { Component, Input, Output, EventEmitter, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { StandardRequest } from '../../../../core/models/standard.model';
import { AuthService } from '../../../../core/services/auth.service';
import { formatNum } from '../../../../shared/utils/utils';
import { isStandardExpired } from '../../../../shared/utils/standard-fefo';

@Component({
  selector: 'app-requests-table',
  standalone: true,
  imports: [CommonModule],
  template: `
    <!-- Mobile Cards View (< md) -->
    <div class="md:hidden p-3 space-y-3">
        @if (isLoading) {
            @for(i of [1,2,3]; track i) {
                <div class="h-28 rounded-2xl bg-slate-100 dark:bg-slate-800/50 animate-pulse"></div>
            }
        } @else {
            @for (req of visibleRequests(); track req.id) {
                <div class="rounded-2xl border border-slate-200/80 dark:border-slate-700 bg-white dark:bg-slate-900/60 p-3.5 space-y-3 shadow-xs">
                    <div class="flex items-start justify-between gap-2">
                        <div class="min-w-0">
                            <div class="flex flex-wrap items-center gap-1.5 mb-1">
                                @if (req.standardDetails?.internal_id) {
                                    <span class="px-2 py-0.5 bg-fuchsia-100 dark:bg-fuchsia-900/40 text-fuchsia-700 dark:text-fuchsia-300 text-xs font-black rounded-md border border-fuchsia-200 dark:border-fuchsia-700/50 uppercase">
                                        {{req.standardDetails?.internal_id}}
                                    </span>
                                }
                                @if (req.status === 'IN_PROGRESS' && isExpOverdue(req.standardDetails?.expiry_date)) {
                                    <span class="px-2 py-0.5 rounded-md bg-rose-100 dark:bg-rose-900/30 text-rose-700 dark:text-rose-300 text-[11px] font-bold">Hết hạn, cần trả</span>
                                }
                                @if (req.isBackfill) {
                                    <span class="px-2 py-0.5 rounded-md bg-fuchsia-100 dark:bg-fuchsia-900/30 text-fuchsia-700 dark:text-fuchsia-300 text-[10px] font-black uppercase">Nhập bù</span>
                                }
                            </div>
                            <button type="button" class="text-left font-black text-slate-800 dark:text-slate-100 text-sm leading-snug hover:text-fuchsia-600 dark:hover:text-fuchsia-400" (click)="navigateToStandard.emit(req.standardId)">
                                {{req.standardName}}
                            </button>
                        </div>
                        <span class="inline-flex shrink-0 items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black uppercase border" [ngClass]="getStatusClass(req.status)">
                            <i [class]="getStatusIcon(req.status)"></i>
                            {{getStatusLabel(req.status)}}
                        </span>
                    </div>

                    <div class="grid grid-cols-2 gap-2 text-xs">
                        <div class="px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                            <span class="text-[10px] font-bold text-slate-400 uppercase block">Người mượn</span>
                            <span class="font-bold text-slate-700 dark:text-slate-200 truncate block">{{req.requestedByName}}</span>
                        </div>
                        <div class="px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                            <span class="text-[10px] font-bold text-slate-400 uppercase block">Số lô · Tồn</span>
                            <span class="font-bold text-slate-700 dark:text-slate-200 truncate block">{{req.lotNumber || 'N/A'}} · {{formatNum(req.standardDetails?.current_amount ?? 0)}}{{req.standardDetails?.unit}}</span>
                        </div>
                    </div>

                    @if (req.purpose) {
                        <p class="text-xs italic text-slate-500 dark:text-slate-400 line-clamp-2">{{req.purpose}}</p>
                    }

                    <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                        <span class="text-[11px] font-semibold text-slate-400">{{req.requestDate | date:'dd/MM/yyyy HH:mm'}}</span>
                        <div class="flex flex-wrap items-center gap-1.5 ml-auto">
                            @if(req.status === 'PENDING_APPROVAL' && canHandOverRequest(req)) {
                                <button type="button" (click)="actionApprove.emit(req)" class="min-h-[40px] px-3 bg-emerald-600 text-white rounded-xl text-xs font-bold flex items-center gap-1.5" title="Duyệt & Giao"><i class="fa-solid fa-check"></i> Duyệt</button>
                                <button type="button" (click)="actionReject.emit(req)" class="w-10 h-10 bg-rose-100 text-rose-600 rounded-xl flex items-center justify-center" aria-label="Từ chối" title="Từ chối"><i class="fa-solid fa-xmark"></i></button>
                            }
                            @if(req.status === 'IN_PROGRESS') {
                                @if(isCurrentUser(req.requestedBy)) {
                                    <button type="button" (click)="actionLogUsage.emit(req)" class="min-h-[40px] px-3 bg-teal-600 text-white rounded-xl text-xs font-bold flex items-center gap-1.5" title="Ghi nhận dùng"><i class="fa-solid fa-pen-nib"></i> Dùng</button>
                                    <button type="button" (click)="actionReturn.emit({req, isForce: false})" class="min-h-[40px] px-3 bg-amber-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5" title="Báo cáo trả"><i class="fa-solid fa-reply"></i> Trả</button>
                                }
                                @if(canApproveAndNotRequestedBySelf(req)) {
                                    <button type="button" (click)="actionReturn.emit({req, isForce: true})" class="w-10 h-10 bg-slate-100 text-slate-600 rounded-xl flex items-center justify-center" aria-label="Thu hồi trực tiếp" title="Thu hồi trực tiếp"><i class="fa-solid fa-hand-holding-hand"></i></button>
                                }
                            }
                            @if(req.status === 'PENDING_RETURN') {
                                @if(isCurrentUser(req.requestedBy)) {
                                    <button type="button" (click)="actionUndoReturn.emit(req)" class="w-10 h-10 bg-amber-50 text-amber-600 rounded-xl flex items-center justify-center" aria-label="Hủy báo cáo trả" title="Hủy báo cáo trả và nhập lại"><i class="fa-solid fa-rotate-left"></i></button>
                                }
                                @if(canApproveRequest(req)) {
                                    <button type="button" (click)="actionAdminReceive.emit(req)" class="min-h-[40px] px-3 bg-fuchsia-600 text-white rounded-xl text-xs font-black flex items-center gap-1" title="Tiếp nhận trả"><i class="fa-solid fa-check-to-slot"></i> NHẬN TRẢ</button>
                                }
                            }
                            @if(canDeleteRequest(req)) {
                                <button type="button" (click)="actionDelete.emit(req)" class="w-10 h-10 text-rose-500 bg-rose-50 dark:bg-rose-900/20 rounded-xl flex items-center justify-center" aria-label="Xóa yêu cầu" title="Xóa yêu cầu & Hoàn tác tồn kho"><i class="fa-solid fa-trash-can"></i></button>
                            }
                        </div>
                    </div>
                </div>
            } @empty {
                <div class="py-16 text-center text-slate-400 font-bold text-xs uppercase tracking-widest">Không tìm thấy yêu cầu nào</div>
            }
        }
    </div>

    <!-- Desktop Table View (md+) -->
    <div class="hidden md:block flex-1 min-h-0 overflow-auto custom-scrollbar">
        <table class="w-full text-left border-separate border-spacing-0">
            <thead class="bg-white dark:bg-slate-800 sticky top-0 z-30">
                <tr>
                    <th class="px-6 py-4 text-xs font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest border-b border-slate-50 dark:border-slate-700">Thông tin chuẩn đối chiếu</th>
                    <th class="px-6 py-4 text-xs font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest border-b border-slate-50 dark:border-slate-700">Người mượn & Hoạt động</th>
                    <th class="px-6 py-4 text-xs font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest border-b border-slate-50 dark:border-slate-700">Mốc thời gian</th>
                    <th class="px-6 py-4 text-xs font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest border-b border-slate-50 dark:border-slate-700 text-center">Trạng thái</th>
                    <th class="px-6 py-4 text-xs font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest border-b border-slate-50 dark:border-slate-700 text-center">Xác nhận</th>
                    <th class="px-6 py-4 text-xs font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest border-b border-slate-50 dark:border-slate-700 text-center">Thao tác</th>
                </tr>
            </thead>
            <tbody class="divide-y divide-slate-50 dark:divide-slate-800/50">
                @if (isLoading) {
                    @for(i of [1,2,3,4,5]; track i) {
                        <tr class="animate-pulse">
                            <td colspan="6" class="px-6 py-4"><div class="h-12 bg-slate-50 dark:bg-slate-800/50 rounded-2xl w-full"></div></td>
                        </tr>
                    }
                } @else {
                    @for (req of visibleRequests(); track req.id) {
                        <tr class="group hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-all">
                            <td class="px-6 py-5">
                                    <div class="flex flex-col gap-3">
                                        <div class="flex items-start gap-3">
                                            <div class="w-10 h-10 rounded-2xl bg-slate-50 dark:bg-slate-900/50 text-fuchsia-600 dark:text-fuchsia-400 flex items-center justify-center shrink-0 border border-slate-100 dark:border-slate-800 shadow-sm">
                                                <i class="fa-solid fa-vial-circle-check text-base font-bold"></i>
                                            </div>
                                            <div>
                                                <div class="flex items-center gap-2 mb-1">
                                                    <button type="button" class="text-left font-black text-slate-800 dark:text-slate-100 text-base leading-tight cursor-pointer hover:text-fuchsia-600 dark:hover:text-fuchsia-400 hover:underline transition-colors" (click)="navigateToStandard.emit(req.standardId); $event.stopPropagation()">{{req.standardName}}</button>
                                                    @if(req.isBackfill) {
                                                        <span class="px-2 py-0.5 rounded-md bg-fuchsia-100 dark:bg-fuchsia-900/30 text-fuchsia-700 dark:text-fuchsia-300 border border-fuchsia-200 dark:border-fuchsia-800 text-[9px] font-black uppercase tracking-wider whitespace-nowrap">Nhập bù</span>
                                                    }
                                                </div>
                                                <div class="flex items-center gap-2">
                                                    <span class="px-2.5 py-1 bg-fuchsia-100 dark:bg-fuchsia-900/40 text-fuchsia-700 dark:text-fuchsia-300 text-sm font-black rounded-lg border border-fuchsia-200 dark:border-fuchsia-700/50 shadow-sm uppercase tracking-wide">
                                                        {{req.standardDetails?.internal_id}}
                                                    </span>
                                                    <span class="text-xs font-bold text-slate-400 dark:text-slate-500 line-clamp-1 italic max-w-[150px]">
                                                        {{req.standardDetails?.manufacturer}}
                                                    </span>
                                                </div>
                                            </div>
                                        </div>
                                        
                                        <!-- Standard Meta Grid (Rich Identity) -->
                                        <div class="grid grid-cols-2 gap-2 mt-1">
                                            <div class="px-2.5 py-1.5 bg-slate-50/50 dark:bg-slate-900/30 rounded-xl border border-slate-100 dark:border-slate-800/50 flex flex-col gap-0.5">
                                                <span class="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Số lô</span>
                                                <span class="text-sm font-black text-blue-600 dark:text-blue-400 truncate">{{req.lotNumber || 'N/A'}}</span>
                                            </div>
                                            <div class="px-2.5 py-1.5 bg-slate-50/50 dark:bg-slate-900/30 rounded-xl border border-slate-100 dark:border-slate-800/50 flex flex-col gap-0.5">
                                                <span class="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">CAS Number</span>
                                                <span class="text-sm font-black text-teal-600 dark:text-teal-400 truncate">{{req.standardDetails?.cas_number || 'N/A'}}</span>
                                            </div>
                                            <div class="px-2.5 py-1.5 rounded-xl border flex flex-col gap-0.5" 
                                                    [class]="isExpOverdue(req.standardDetails?.expiry_date) ? 'bg-rose-50/50 border-rose-100 dark:bg-rose-900/20 dark:border-rose-800/30' : 'bg-slate-50/50 border-slate-100 dark:bg-slate-900/30 dark:border-slate-800/50'">
                                                <span class="text-[10px] font-black uppercase tracking-widest" [class.text-rose-500]="isExpOverdue(req.standardDetails?.expiry_date)" [class.text-slate-400]="!isExpOverdue(req.standardDetails?.expiry_date)">Hạn dùng (EXP)</span>
                                                <span class="text-sm font-black" [class.text-rose-600]="isExpOverdue(req.standardDetails?.expiry_date)" [class.text-slate-700]="!isExpOverdue(req.standardDetails?.expiry_date)">{{req.standardDetails?.expiry_date | date:'dd/MM/yyyy'}}</span>
                                            </div>
                                            <div class="px-2.5 py-1.5 bg-slate-50/50 dark:bg-slate-900/30 rounded-xl border border-slate-100 dark:border-slate-800/50 flex flex-col gap-1">
                                                <span class="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Tồn kho / Vị trí</span>
                                                <div class="text-sm leading-snug">
                                                    <span class="font-black text-slate-700 dark:text-slate-300">{{formatNum(req.standardDetails?.current_amount ?? 0)}}{{req.standardDetails?.unit}}</span>
                                                    <span class="text-slate-400 mx-1">•</span>
                                                    <span class="font-bold text-slate-600 dark:text-slate-400 break-words">{{req.standardDetails?.location || '?'}}</span>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                </td>
                            <td class="px-6 py-5">
                                <div class="flex items-start gap-3">
                                    <div class="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 uppercase font-black text-xs shrink-0 border border-placeholder">
                                        {{req.requestedByName.charAt(0)}}
                                    </div>
                                    <div>
                                        <div class="font-black text-slate-700 dark:text-slate-300 text-sm mb-0.5">{{req.requestedByName}}</div>
                                        <div class="text-sm text-slate-500 dark:text-slate-400 font-medium italic line-clamp-1 max-w-[200px]" [title]="req.purpose">{{req.purpose}}</div>
                                        @if(req.totalAmountUsed) {
                                            <div class="mt-2 flex items-center gap-2 bg-rose-50/80 dark:bg-rose-900/10 px-2.5 py-1.5 rounded-xl border border-rose-100/50 dark:border-rose-900/30 w-fit min-w-[120px] shadow-sm justify-between">
                                                <span class="text-[11px] font-black text-rose-500/80 dark:text-rose-400/80 uppercase tracking-widest"><i class="fa-solid fa-droplet mr-1.5"></i>Tổng đã dùng</span>
                                                <span class="text-sm font-black text-rose-600 dark:text-rose-400">{{req.totalAmountUsed}} {{req.standardDetails?.unit || ''}}</span>
                                            </div>
                                        }
                                    </div>
                                </div>
                            </td>
                            <td class="px-6 py-5">
                                <div class="space-y-1.5">
                                    <div class="flex items-center gap-2 text-xs">
                                        <span class="w-12 text-slate-400 dark:text-slate-500 font-black uppercase">Yêu cầu:</span>
                                        <span class="text-slate-700 dark:text-slate-300 font-bold whitespace-nowrap">{{req.requestDate | date:'dd/MM/yyyy HH:mm'}}</span>
                                    </div>
                                </div>
                            </td>
                            <td class="px-6 py-5 text-center">
                                <div class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-2xl text-[11px] font-black uppercase tracking-widest border shadow-sm" [ngClass]="getStatusClass(req.status)">
                                    <i [class]="getStatusIcon(req.status)"></i>
                                    {{getStatusLabel(req.status)}}
                                </div>
                                @if (req.status === 'IN_PROGRESS' && isExpOverdue(req.standardDetails?.expiry_date)) {
                                    <div class="mt-2"><span class="px-2 py-0.5 rounded-md bg-rose-100 dark:bg-rose-900/30 text-rose-700 dark:text-rose-300 text-[11px] font-bold">Hết hạn, cần trả</span></div>
                                }
                            </td>
                            <td class="px-6 py-5 text-center">
                                <div class="flex flex-col gap-1 items-center">
                                    @if(req.approvedByName) {
                                        <div class="px-2 py-0.5 bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400 text-[11px] font-black rounded-lg border border-emerald-100/50 dark:border-emerald-800/30 whitespace-nowrap">
                                            <i class="fa-solid fa-stamp mr-1"></i>Duyệt: {{req.approvedByName}}
                                        </div>
                                    }
                                    @if(req.receivedByName) {
                                        <div class="px-2 py-0.5 bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 text-[11px] font-black rounded-lg border border-blue-100/50 dark:border-blue-800/30 whitespace-nowrap">
                                            <i class="fa-solid fa-check-double mr-1"></i>Nhận: {{req.receivedByName}}
                                        </div>
                                    }
                                    @if(!req.approvedByName && !req.receivedByName) {
                                        <span class="text-xs text-slate-300 dark:text-slate-600 font-black italic">Trống</span>
                                    }
                                </div>
                            </td>
                            <td class="px-6 py-5 text-center">
                                <!-- Quick Actions -->
                                <div class="flex items-center justify-center gap-1">
                                    @if(req.status === 'PENDING_APPROVAL' && canHandOverRequest(req)) {
                                        <button (click)="actionApprove.emit(req)" 
                                                class="p-2 bg-emerald-600 text-white rounded-xl hover:bg-emerald-700 transition shadow-lg shadow-emerald-500/20 active:scale-90" 
                                                title="Duyệt & Giao"><i class="fa-solid fa-check"></i></button>
                                        <button (click)="actionReject.emit(req)" 
                                                class="p-2 bg-rose-100 text-rose-600 rounded-xl hover:bg-rose-200 transition active:scale-90" 
                                                title="Từ chối"><i class="fa-solid fa-xmark"></i></button>
                                    }
                                    @if(req.status === 'IN_PROGRESS') {
                                        @if(isCurrentUser(req.requestedBy)) {
                                            <button (click)="actionLogUsage.emit(req)" 
                                                    class="p-2 bg-teal-600 text-white rounded-xl hover:bg-teal-700 transition shadow-lg shadow-teal-500/20 active:scale-90" 
                                                    title="Ghi nhận dùng"><i class="fa-solid fa-pen-nib"></i></button>
                                            <button (click)="actionReturn.emit({req, isForce: false})" 
                                                    class="p-2 bg-amber-500 text-white rounded-xl hover:bg-amber-600 transition shadow-lg shadow-amber-500/20 active:scale-90 ml-1" 
                                                    title="Báo cáo trả"><i class="fa-solid fa-reply"></i></button>
                                        }
                                        @if(canApproveAndNotRequestedBySelf(req)) {
                                            <button (click)="actionReturn.emit({req, isForce: true})" 
                                                    class="p-2 bg-slate-100 text-slate-600 rounded-xl hover:bg-slate-200 transition active:scale-90 ml-1" 
                                                    title="Thu hồi trực tiếp"><i class="fa-solid fa-hand-holding-hand"></i></button>
                                        }
                                    }
                                    @if(req.status === 'PENDING_RETURN') {
                                        @if(isCurrentUser(req.requestedBy)) {
                                            <button (click)="actionUndoReturn.emit(req)" 
                                                    class="p-2 bg-amber-50 text-amber-600 rounded-xl hover:bg-amber-100 transition shadow-lg shadow-amber-500/20 active:scale-90 mr-1" 
                                                    title="Hủy báo cáo trả và nhập lại"><i class="fa-solid fa-rotate-left"></i></button>
                                        }
                                        @if(canApproveRequest(req)) {
                                            <button (click)="actionAdminReceive.emit(req)" 
                                                    class="px-3 py-1.5 bg-fuchsia-600 text-white rounded-xl hover:bg-fuchsia-700 transition shadow-lg shadow-fuchsia-500/20 active:scale-90 text-xs font-black"
                                                    title="Tiếp nhận trả"><i class="fa-solid fa-check-to-slot mr-1"></i>NHẬN TRẢ</button>
                                        }
                                    }
                                    @if(req.status === 'COMPLETED' || req.status === 'REJECTED') {
                                        <button class="p-2 text-slate-300 dark:text-slate-600 bg-slate-50 dark:bg-slate-900/50 rounded-xl cursor-default" title="Đã khóa"><i class="fa-solid fa-lock"></i></button>
                                    }
                                    @if(canDeleteRequest(req)) {
                                        <button (click)="actionDelete.emit(req)" 
                                                class="p-2 text-rose-300 hover:text-rose-600 bg-rose-50/50 dark:bg-rose-900/20 rounded-xl transition active:scale-90 ml-1" 
                                                title="Xóa yêu cầu & Hoàn tác tồn kho"><i class="fa-solid fa-trash-can"></i></button>
                                    }
                                </div>
                            </td>
                        </tr>
                    } 
                    @if (requests.length === 0) {
                        <tr>
                            <td colspan="6" class="px-6 py-24 text-center">
                                <div class="w-20 h-20 bg-slate-50 dark:bg-slate-900 rounded-2xl flex items-center justify-center mx-auto mb-4 text-slate-200 dark:text-slate-800 border-2 border-dashed border-slate-100 dark:border-slate-800">
                                    <i class="fa-solid fa-box-open text-3xl"></i>
                                </div>
                                <p class="text-slate-400 dark:text-slate-500 font-black uppercase text-sm tracking-[0.2em]">Không tìm thấy yêu cầu nào</p>
                            </td>
                        </tr> 
                    }
                }
            </tbody>
        </table>
    </div>
    @if (!isLoading && requests.length > 0) {
        <div class="shrink-0 border-t border-slate-100 dark:border-slate-700 bg-white/95 dark:bg-slate-800/95 backdrop-blur-sm px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs" data-testid="request-table-footer">
            <span class="font-bold text-slate-500 dark:text-slate-400">
                Đang hiển thị <strong class="text-slate-700 dark:text-slate-200">{{visibleRequests().length}}</strong>/<strong class="text-slate-700 dark:text-slate-200">{{requests.length}}</strong> yêu cầu
            </span>
            @if (requests.length > visibleRequests().length) {
                <button type="button" (click)="loadMore()" class="px-4 py-2 rounded-xl border border-fuchsia-200 dark:border-fuchsia-800 bg-fuchsia-50 dark:bg-fuchsia-900/20 text-xs font-black text-fuchsia-600 dark:text-fuchsia-400 hover:bg-fuchsia-100 dark:hover:bg-fuchsia-900/40 transition" data-testid="request-table-more">
                    <i class="fa-solid fa-angles-down mr-1"></i>
                    Xem thêm {{Math.min(tableLimitStep, requests.length - visibleRequests().length)}} dòng
                    <span class="font-bold opacity-70">(còn {{requests.length - visibleRequests().length}})</span>
                </button>
            } @else {
                <span class="text-emerald-600 dark:text-emerald-400 font-black"><i class="fa-solid fa-check mr-1"></i>Đã hiển thị toàn bộ</span>
            }
        </div>
    }
  `
})
export class RequestsTableComponent {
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
    this._requests.set(value || []);
    this.tableLimit.set(this.tableLimitStep);
  }
  get requests(): StandardRequest[] {
    return this._requests();
  }
  @Input() isLoading = false;
  readonly Math = Math;
  readonly tableLimitStep = 80;
  tableLimit = signal(this.tableLimitStep);
  private _requests = signal<StandardRequest[]>([]);
  visibleRequests = computed(() => this._requests().slice(0, this.tableLimit()));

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


  loadMore(): void {
    this.tableLimit.update(limit => limit + this.tableLimitStep);
  }



  isExpOverdue(expiryDate?: string | null): boolean {
    return isStandardExpired(expiryDate);
  }

  getStatusClass(status: string): string {
    switch (status) {
        case 'PENDING_APPROVAL': return 'bg-amber-50 text-amber-600 border-amber-200 dark:bg-amber-900/20 dark:border-amber-800/30';
        case 'IN_PROGRESS': return 'bg-emerald-50 text-emerald-600 border-emerald-200 dark:bg-emerald-900/20 dark:border-emerald-800/30';
        case 'PENDING_RETURN': return 'bg-fuchsia-50 text-fuchsia-600 border-fuchsia-200 dark:bg-fuchsia-900/20 dark:border-fuchsia-800/30';
        case 'COMPLETED': return 'bg-slate-100 text-slate-600 border-slate-300 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300';
        case 'REJECTED': return 'bg-rose-50 text-rose-600 border-rose-200 dark:bg-rose-900/20 dark:border-rose-800/30';
        default: return 'bg-slate-100 text-slate-600';
    }
  }

  getStatusIcon(status: string): string {
    switch (status) {
        case 'PENDING_APPROVAL': return 'fa-solid fa-hourglass-half';
        case 'IN_PROGRESS': return 'fa-solid fa-flask';
        case 'PENDING_RETURN': return 'fa-solid fa-box-open';
        case 'COMPLETED': return 'fa-solid fa-check-circle';
        case 'REJECTED': return 'fa-solid fa-ban';
        default: return 'fa-solid fa-circle';
    }
  }

  getStatusLabel(status: string): string {
    switch (status) {
        case 'PENDING_APPROVAL': return 'Chờ duyệt';
        case 'IN_PROGRESS': return 'Đang dùng';
        case 'PENDING_RETURN': return 'Chờ trả';
        case 'COMPLETED': return 'Hoàn thành';
        case 'REJECTED': return 'Đã từ chối';
        default: return status;
    }
  }
}
