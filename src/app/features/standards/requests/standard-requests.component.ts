import { ChangeDetectionStrategy, Component, inject, signal, computed, OnDestroy, effect, untracked } from '@angular/core';
import { CommonModule, DatePipe } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule, ReactiveFormsModule, FormBuilder } from '@angular/forms';
import { StateService } from '../../../core/services/state.service';
import { StandardService } from '../standard.service';
import { StandardRequest, StandardRequestStatus, ReferenceStandard, PurchaseRequest } from '../../../core/models/standard.model';
import { ToastService } from '../../../core/services/toast.service';
import { ExportModalComponent } from '../../../shared/components/export-modal/export-modal.component';
import { ConfirmationService } from '../../../core/services/confirmation.service';
import { AuthService } from '../../../core/services/auth.service';
import { Unsubscribe } from 'firebase/firestore';
import { StandardRequestService } from '../services/standard-request.service';
import { PERMISSIONS } from '../../../core/auth/permission-catalog';
import { getFefoUnavailableReason, isFefoCandidate } from '../../../shared/utils/standard-fefo';
import { RequestsKanbanComponent } from './components/requests-kanban.component';
import { RequestsTableComponent } from './components/requests-table.component';
import { CreateRequestDrawerComponent } from './components/create-request-drawer.component';
import { RequestsActionModalsComponent } from './components/requests-action-modals.component';
import { RequestsBulkModalComponent } from './components/requests-bulk-modal.component';
import { BulkRequestMode, findExpiredHeldRequests } from '../../../shared/utils/standard-bulk-requests';
import { StandardsPurchaseModalComponent } from '../components/standards-purchase-modal.component';
import { LockPermissionDirective } from '../../../shared/directives/lock-permission.directive';
import { AppButtonComponent } from '../../../shared/components/ui/button/button.component';
import { AppModalShellComponent } from '../../../shared/components/ui/modal-shell/modal-shell.component';
import { AppPageHeaderComponent } from '../../../shared/components/ui/page-header/page-header.component';
import { AppToolbarComponent } from '../../../shared/components/ui/toolbar/toolbar.component';
import { DateRangeFilterComponent } from '../../../shared/components/date-range-filter/date-range-filter.component';
import { parseLocalDateKey } from '../../../shared/utils/date-range';
import { formatIsoToDisplay } from '../../../shared/utils/date-only';

function removeAccents(str: string): string {
    if (!str) return '';
    return str.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
}

type ActionModalMode = 'approve' | 'reject' | 'return' | 'logUsage' | 'adminReceive' | null;

@Component({
  selector: 'app-standard-requests',
  standalone: true,
  imports: [CommonModule, FormsModule, ReactiveFormsModule, RequestsKanbanComponent, RequestsTableComponent, CreateRequestDrawerComponent, RequestsActionModalsComponent, RequestsBulkModalComponent, StandardsPurchaseModalComponent, ExportModalComponent, LockPermissionDirective, AppButtonComponent, AppModalShellComponent, AppPageHeaderComponent, AppToolbarComponent, DateRangeFilterComponent],
  providers: [DatePipe],
  templateUrl: './standard-requests.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class StandardRequestsComponent implements OnDestroy {
  stdService = inject(StandardService);
  requestService = inject(StandardRequestService);
  state = inject(StateService);
  toast = inject(ToastService);
  confirmationService = inject(ConfirmationService);
  private auth = inject(AuthService);
  fb = inject(FormBuilder);
  router = inject(Router);
  private route = inject(ActivatedRoute, { optional: true });
  preselectedStandardId = signal<string | null>(null);
  private pendingLauncherRequest = signal<{ standardId: string | null } | null>(null);
  private standardsReady = signal(false);
  private launcherLookupGeneration = 0;
  private launcherStandard: ReferenceStandard | null = null;
  datePipe = inject(DatePipe);

  requests = signal<StandardRequest[]>([]);
  availableStandards = computed(() => {
      const activeRequestStdIds = new Set(
          this.requests()
              .filter(r => ['PENDING_APPROVAL', 'IN_PROGRESS', 'PENDING_RETURN'].includes(r.status))
              .map(r => r.standardId)
      );
      return this.allStandards().filter(s => s.status !== 'IN_USE' && !s.has_pending_request && !activeRequestStdIds.has(s.id));
  });
  allStandards = signal<ReferenceStandard[]>([]);
  
  searchTerm = signal('');
  statusFilter = signal<string>('ALL');
  viewMode = signal<'kanban' | 'table'>('kanban');
  
  isLoading = signal(true);

  // Export
  showExportModal = signal(false);
  exportType = signal<'raw' | 'standard' | 'user'>('raw');
  isExporting = signal(false);
  exportCompleted = signal(false);
  dateRangeFilter = signal<{ from: string; to: string }>({ from: '', to: '' });
  isProcessing = signal(false);
  showModal = signal(false);
  
  showPurchaseModal = signal(false);
  selectedPurchaseStd = signal<ReferenceStandard | null>(null);
  
  selectedRequest = signal<StandardRequest | null>(null);
  activeModal = signal<ActionModalMode>(null);
  isForceReturn = signal(false);
  canOperateStandards = computed(() => this.auth.canAssignStandards());
  canHandOverStandards = computed(() => this.auth.canHandOverStandards());
  bulkMode = signal<BulkRequestMode | null>(null);

  /** Every request in the list, independent of the search box and status tab. */
  requestsWithStandard = computed(() => {
      const standards = new Map(this.allStandards().map(s => [s.id, s]));
      return this.requests().map(r => ({ ...r, standardDetails: standards.get(r.standardId) }));
  });
  private readonly expiredHeld = computed(() => findExpiredHeldRequests(this.requestsWithStandard()));
  myExpiredLots = computed(() => this.expiredHeld().filter(r => r.requestedBy === this.auth.currentUser()?.uid));
  othersExpiredLots = computed(() => this.canOperateStandards()
      ? this.expiredHeld().filter(r => r.requestedBy !== this.auth.currentUser()?.uid)
      : []);

  currentStandard = computed(() => {
      const req = this.selectedRequest();
      if (!req) return null;
      return this.allStandards().find(s => s.id === req.standardId) || null;
  });

  // Admin Purchase Requests
  showPurchaseRequestsAdminModal = signal(false);
  loadingAdminRequests = signal(false);
  adminPurchaseRequests = signal<PurchaseRequest[]>([]);
  pendingPurchaseRequestsCount = signal(0);
  private purchaseReqUnsub?: Unsubscribe;
  
  /** Hàm bỏ đăng ký khỏi singleton listener — KHÔNG hủy listener */
  private unregisterRequests?: () => void;
  /** Hàm bỏ đăng ký khỏi live listener singleton cho standards — KHÔNG hủy listener */
  private unregisterLiveListener?: () => void;
  private currentListenerRoleKey = '';

  constructor() {
      this.route?.queryParamMap
          .pipe(takeUntilDestroyed())
          .subscribe(params => {
              this.launcherLookupGeneration++;
              if (params.get('action') === 'request') {
                  this.pendingLauncherRequest.set({
                      standardId: params.get('standardId')?.trim() || null
                  });
              } else {
                  this.pendingLauncherRequest.set(null);
              }
          });

      // Đảm bảo listener hoạt động đúng kể cả khi PWA tải siêu nhanh
      // và auth state chưa được nạp xong.
      effect(() => {
          const isAuthReady = this.auth.isAuthReady();
          const user = this.auth.currentUser();
          
          if (!isAuthReady) return;
          if (!user) {
              if (this.currentListenerRoleKey) this.resetListenerScope();
              return;
          }
          if (user) {
              const isAdmin = this.auth.canAssignStandards();
              const roleKey = JSON.stringify([this.auth.getDeltaCacheScope(), user.uid, isAdmin]);
              
              if (this.currentListenerRoleKey !== roleKey) {
                  if (this.currentListenerRoleKey) this.resetListenerScope();
                  this.currentListenerRoleKey = roleKey;
                  untracked(() => this.startStandardsListener(roleKey));
                  
                  // 1. Lắng nghe Standard Requests (singleton — chỉ register callback)
                  if (this.unregisterRequests) this.unregisterRequests();
                  this.isLoading.set(true);
                  this.unregisterRequests = this.requestService.startRequestsListener((reqs) => {
                      if (this.currentListenerRoleKey !== roleKey || this.auth.currentUser()?.uid !== user.uid) return;
                      this.requests.set(reqs.filter(r => !(r as any)._isDeleted));
                      this.isLoading.set(false);
                  });
                  
                  // 2. Lắng nghe Purchase Requests (chỉ dành cho Admin)
                  if (isAdmin) {
                      if (this.purchaseReqUnsub) this.purchaseReqUnsub();
                      this.purchaseReqUnsub = this.stdService.listenToPendingPurchaseRequests((reqs) => {
                          if (this.currentListenerRoleKey !== roleKey || this.auth.currentUser()?.uid !== user.uid) return;
                          this.adminPurchaseRequests.set(reqs);
                          this.pendingPurchaseRequestsCount.set(reqs.length);
                          this.loadingAdminRequests.set(false);
                      });
                  } else {
                      if (this.purchaseReqUnsub) {
                          this.purchaseReqUnsub();
                          this.purchaseReqUnsub = undefined;
                      }
                  }
              }
          }
      });
      // One-shot Guided Launcher consumption: validate specific STANDARD_REQUEST permission,
      // Audit Mode, availability, and FEFO eligibility before opening the modal once.
      effect(() => {
          const pending = this.pendingLauncherRequest();
          if (!pending || !this.auth.isAuthReady() || !this.auth.currentUser()) return;
          if (!pending.standardId && (this.isLoading() || !this.standardsReady())) return;

          this.pendingLauncherRequest.set(null);
          const generation = this.launcherLookupGeneration;
          const uid = this.auth.currentUser()?.uid;
          void this.openLauncherRequest(pending.standardId, generation, uid);
      });
  }

  private resetListenerScope() {
      this.currentListenerRoleKey = '';
      this.launcherLookupGeneration++;
      this.pendingLauncherRequest.set(null);
      this.closeModal();
      this.closePurchaseModal();
      this.showPurchaseRequestsAdminModal.set(false);
      this.selectedRequest.set(null);
      this.activeModal.set(null);
      this.bulkMode.set(null);
      this.unregisterRequests?.();
      this.unregisterRequests = undefined;
      this.unregisterLiveListener?.();
      this.unregisterLiveListener = undefined;
      this.purchaseReqUnsub?.();
      this.purchaseReqUnsub = undefined;
      this.requests.set([]);
      this.allStandards.set([]);
      this.adminPurchaseRequests.set([]);
      this.pendingPurchaseRequestsCount.set(0);
      this.standardsReady.set(false);
      this.isLoading.set(true);
  }

  private async openLauncherRequest(standardId: string | null, generation: number, uid: string | undefined) {
      const canCreateRequest = () => this.auth.hasPermission(PERMISSIONS.STANDARD_REQUEST) && !this.auth.isStandardAuditMode();
      const scope = this.auth.getDeltaCacheScope();
      const isCurrent = () => !!uid && generation === this.launcherLookupGeneration && this.auth.currentUser()?.uid === uid && this.auth.getDeltaCacheScope() === scope;
      try {
          if (!isCurrent()) return;
          if (!canCreateRequest()) {
              this.toast.show('Bạn không có quyền tạo yêu cầu mượn chất chuẩn.', 'warning');
              return;
          }
          if (standardId) {
              const target = await this.stdService.getStandardForBorrow(standardId);
              if (!isCurrent() || !canCreateRequest()) return;
              if (!target) {
                  this.toast.show('Không tìm thấy lô chất chuẩn được chọn.', 'warning');
                  return;
              }
              if (!isFefoCandidate(target)) {
                  this.toast.show(getFefoUnavailableReason(target) || 'Lô chất chuẩn không còn sẵn sàng để mượn.', 'warning');
                  return;
              }
              this.launcherStandard = target;
              this.allStandards.update(rows => [...rows.filter(s => s.id !== target.id), target]);
              if (!this.availableStandards().some(s => s.id === target.id)) {
                  this.launcherStandard = null;
                  this.toast.show('Lô chất chuẩn đang được sử dụng hoặc đã có yêu cầu đang chờ.', 'warning');
                  return;
              }
              this.preselectedStandardId.set(target.id);
          } else {
              this.preselectedStandardId.set(null);
          }
          if (isCurrent() && canCreateRequest()) this.openRequestModal();
      } catch {
          if (isCurrent()) this.toast.show('Không thể xác minh lô chất chuẩn. Vui lòng thử lại khi có kết nối.', 'warning');
      } finally {
          if (isCurrent()) {
              void this.router.navigate([], {
                  relativeTo: this.route ?? undefined,
                  queryParams: { action: null, standardId: null },
                  queryParamsHandling: 'merge',
                  replaceUrl: true
              });
          }
      }
  }

  filteredRequests = computed(() => {
    const reqs = this.requests();
    const term = removeAccents(this.searchTerm().toLowerCase());
    const status = this.statusFilter();
    const stdsMap = new Map(this.allStandards().map(s => [s.id, s]));
    const currentUser = this.auth.currentUser();
    const isAdmin = this.auth.canAssignStandards();

    // Filter for non-admins to only see their own requests (for the main list)
    let displayReqs = [...reqs];
    if (!isAdmin && currentUser) {
        displayReqs = displayReqs.filter(r => r.requestedBy === currentUser.uid);
    }

    if (status !== 'ALL') {
        displayReqs = displayReqs.filter(r => r.status === status);
    }

    if (term) {
        displayReqs = displayReqs.filter(r => 
            removeAccents((r.standardName || '').toLowerCase()).includes(term) ||
            removeAccents((r.requestedByName || '').toLowerCase()).includes(term) ||
            removeAccents((r.lotNumber || '').toLowerCase()).includes(term)
        );
    }
    
    return displayReqs.map(r => ({
        ...r,
        standardDetails: stdsMap.get(r.standardId)
    }));
  });

  clearFilters() {
      this.searchTerm.set('');
      this.statusFilter.set('ALL');
  }

  // Status Counts for Tabs (Admin views all, Users view theirs)
  statusCounts = computed(() => {
      const reqs = this.requests();
      const currentUser = this.auth.currentUser();
      const isAdmin = this.auth.canAssignStandards();
      
      const filtered = isAdmin ? reqs : reqs.filter(r => r.requestedBy === currentUser?.uid);
      
      return {
          ALL: filtered.length,
          PENDING_APPROVAL: filtered.filter(r => r.status === 'PENDING_APPROVAL').length,
          APPROVED: filtered.filter(r => r.status === 'IN_PROGRESS').length,
          IN_PROGRESS: filtered.filter(r => r.status === 'IN_PROGRESS').length,
          PENDING_RETURN: filtered.filter(r => r.status === 'PENDING_RETURN').length,
          COMPLETED: filtered.filter(r => r.status === 'COMPLETED').length,
          REJECTED: filtered.filter(r => r.status === 'REJECTED').length
      };
  });

  private startStandardsListener(roleKey: string) {
    const cachedRequests = this.requestService.getRequestsFromCache();
    if (cachedRequests.length > 0 && this.requests().length === 0) {
        this.requests.set(cachedRequests.filter(r => !(r as any)._isDeleted));
        this.isLoading.set(false);
    }

    const stds = this.stdService.getAllStandardsFromCache();
    if (stds && stds.length > 0) {
        this.allStandards.set(stds);
        this.standardsReady.set(true);
    }

    const uid = this.auth.currentUser()?.uid;
    this.unregisterLiveListener = this.stdService.listenToStandards((stds) => {
        if (this.currentListenerRoleKey !== roleKey || this.auth.currentUser()?.uid !== uid) return;
        if (stds) {
            const pinned = this.launcherStandard;
            this.allStandards.set(pinned && !stds.some(s => s.id === pinned.id) ? [...stds, pinned] : [...stds]);
            if (pinned) this.launcherStandard = stds.find(s => s.id === pinned.id) ?? pinned;
            this.standardsReady.set(true);
        }
    });
  }

  ngOnDestroy() {
    this.launcherLookupGeneration++;
    this.launcherStandard = null;
    if (this.unregisterRequests) this.unregisterRequests();
    if (this.unregisterLiveListener) this.unregisterLiveListener();
    if (this.purchaseReqUnsub) this.purchaseReqUnsub();
  }

  // --- Purchase Requests Logic (Admin) ---
  openAdminPurchaseRequests() {
      if (!this.auth.canAssignStandards()) return;
      this.showPurchaseRequestsAdminModal.set(true);
  }

  closeAdminPurchaseRequests() {
      this.showPurchaseRequestsAdminModal.set(false);
  }

  async markPurchaseRequestCompleted(req: PurchaseRequest) {
      if (!req.id) return;
      this.confirmationService.confirm({
          message: `Xác nhận bạn đã MUA và NHẬN ĐƯỢC chuẩn "${req.standardName}"? Cần cập nhật số lượng tồn kho theo số liệu thực tế sau khi nhận.`,
          confirmText: 'Đã nhận',
          cancelText: 'Hủy'
      }).then(async (confirmed) => {
          if (confirmed) {
              this.isProcessing.set(true);
              try {
                  const uid = this.auth.currentUser()?.uid || '';
                  const uname = this.auth.currentUser()?.displayName || this.auth.currentUser()?.email || 'Admin';
                  const reqId = req.id as string;
                  await this.stdService.completePurchaseRequest(reqId, req.standardId, uid, uname);
                  this.toast.show('Đã hoàn thành yêu cầu mua sắm. Vui lòng cập nhật số lượng tồn kho của chuẩn!', 'success');
              } catch (e: any) {
                  this.toast.show('Lỗi: ' + e.message, 'error');
              } finally {
                  this.isProcessing.set(false);
              }
          }
      });
  }

  async markPurchaseRequestOrdered(req: PurchaseRequest) {
      if (!req.id || this.isProcessing()) return;
      this.isProcessing.set(true);
      try {
          await this.stdService.updatePurchaseRequestStatus(req.id, req.standardId, 'ORDERED');
          this.toast.show('Đã chuyển yêu cầu sang trạng thái đã đặt hàng.', 'success');
      } catch (error: any) {
          this.toast.show('Lỗi: ' + error.message, 'error');
      } finally {
          this.isProcessing.set(false);
      }
  }

  async rejectPurchaseRequest(req: PurchaseRequest) {
      if (!req.id || this.isProcessing()) return;
      const confirmed = await this.confirmationService.confirm({
          message: `Từ chối yêu cầu mua chuẩn "${req.standardName}"?`,
          confirmText: 'Từ chối',
          cancelText: 'Hủy',
          isDangerous: true
      });
      if (!confirmed) return;
      this.isProcessing.set(true);
      try {
          await this.stdService.updatePurchaseRequestStatus(req.id, req.standardId, 'REJECTED');
          this.toast.show('Đã từ chối yêu cầu mua.', 'success');
      } catch (error: any) {
          this.toast.show('Lỗi: ' + error.message, 'error');
      } finally {
          this.isProcessing.set(false);
      }
  }

  openRequestModal() {
      this.showModal.set(true);
  }

  closeModal() {
      this.launcherLookupGeneration++;
      this.pendingLauncherRequest.set(null);
      const pinned = this.launcherStandard;
      this.launcherStandard = null;
      if (pinned && !this.stdService.getAllStandardsFromCache().some(std => std.id === pinned.id)) {
          this.allStandards.update(rows => rows.filter(std => std.id !== pinned.id));
      }
      this.showModal.set(false);
      this.preselectedStandardId.set(null);
  }

  openPurchaseModal(std: ReferenceStandard) {
      this.selectedPurchaseStd.set(std);
      this.showPurchaseModal.set(true);
  }

  closePurchaseModal() {
      this.showPurchaseModal.set(false);
      this.selectedPurchaseStd.set(null);
  }

  async submitRequest(event: { standardIds: string[], purpose: string }) {
      if (event.standardIds.length === 0 || this.isProcessing()) return;
      
      const user = this.auth.currentUser();
      if (!user) {
          this.toast.show('Bạn cần đăng nhập để thực hiện', 'error');
          return;
      }
      
      this.isProcessing.set(true);
      let createdCount = 0;
      let skippedCount = 0;
      try {
          for (const stdId of event.standardIds) {
              const std = this.availableStandards().find(s => s.id === stdId);
              if (!std) continue;

              if (!isFefoCandidate(std)) {
                  this.toast.show(`Lô "${std.internal_id || std.lot_number || std.name}" không còn sẵn sàng, đã bỏ qua.`, 'info');
                  skippedCount++;
                  continue;
              }

              // Kiểm tra request trùng lặp: bất kỳ ai đã có yêu cầu đang hoạt động cho chuẩn này chưa
              const hasActiveRequest = this.requests().some(r =>
                  r.standardId === stdId &&
                  ['PENDING_APPROVAL', 'IN_PROGRESS', 'PENDING_RETURN'].includes(r.status)
              );
              if (hasActiveRequest) {
                  this.toast.show(`"${std.name}" đã có yêu cầu của bạn đang hoạt động, bỏ qua.`, 'info');
                  skippedCount++;
                  continue;
              }
              
              const req: StandardRequest = {
                  standardId: std.id,
                  standardName: std.name,
                  lotNumber: std.lot_number,
                  requestedBy: user.uid,
                  requestedByName: user.displayName || user.email || 'Unknown',
                  requestDate: Date.now(),
                  purpose: event.purpose,
                  status: 'PENDING_APPROVAL',
                  totalAmountUsed: 0
              };
              

              
              await this.stdService.createRequest(req);
              createdCount++;
          }
          
          if (createdCount > 0) {
              this.toast.show(`Đã gửi ${createdCount} yêu cầu thành công${skippedCount > 0 ? ` (bỏ qua ${skippedCount} trùng lặp)` : ''}`, 'success');
          } else if (skippedCount > 0) {
              this.toast.show('Tất cả chuẩn đã chọn đều đã có yêu cầu đang hoạt động.', 'info');
          }
          this.closeModal();
      } catch (e: any) {
          this.toast.show('Lỗi: ' + (e.message || e), 'error');
      } finally {
          this.isProcessing.set(false);
      }
  }

  async hardDeleteHistory(req: StandardRequest) {
      this.confirmationService.confirm({
          message: `XÓA YÊU CẦU: Thao tác này sẽ dọn dẹp các bản ghi nhật ký tự động và HOÀN TÁC dư lượng của chuẩn "${req.standardName}". Dữ liệu bị xóa không thể khôi phục!`,
          confirmText: 'Đồng ý xóa & Fallback',
          cancelText: 'Hủy',
          isDangerous: true
      }).then(async (confirmed) => {
          if (confirmed) {
              this.isProcessing.set(true);
              try {
                  await this.stdService.hardDeleteRequest(req);
                  this.toast.show('Đã xóa vĩnh viễn lịch sử và hoàn tác dữ liệu thành công', 'success');
              } catch (e: any) {
                  this.toast.show('Lỗi khi xóa: ' + (e.message || e), 'error');
              } finally {
                  this.isProcessing.set(false);
              }
          }
      });
  }

  closeActionModal() {
      this.activeModal.set(null);
      this.selectedRequest.set(null);
  }

  approveRequest(req: StandardRequest) {
      if (this.isProcessing()) return;
      this.selectedRequest.set(req);
      this.activeModal.set('approve');
  }

  async confirmApprove(data: { expectedAmount: number | null, purpose: string }) {
      const req = this.selectedRequest();
      if (!req || !req.id || this.isProcessing()) return;
      const user = this.auth.currentUser();
      if (!user) return;

      this.isProcessing.set(true);
      try {

          await this.stdService.dispenseStandard(
              req.id,
              req.standardId,
              user.uid,
              user.displayName || user.email || 'Unknown',
              false,
              {
                  purpose: data.purpose,
                  ...(data.expectedAmount === null ? {} : { expectedAmount: data.expectedAmount })
              }
          );
          
          this.toast.show('Đã duyệt và giao chuẩn thành công', 'success');
          this.closeActionModal();
      } catch (e: any) {
          this.toast.show('Lỗi: ' + e.message, 'error');
      } finally {
          this.isProcessing.set(false);
      }
  }

  openRejectModal(req: StandardRequest) {
      if (this.isProcessing()) return;
      this.selectedRequest.set(req);
      this.activeModal.set('reject');
  }

  async confirmReject(data: { reason: string }) {
      const req = this.selectedRequest();
      if (!req || !req.id || this.isProcessing()) return;

      this.isProcessing.set(true);
      try {
          await this.stdService.updateRequestStatus(req.id, 'REJECTED', { rejectionReason: data.reason });
          this.toast.show('Đã từ chối yêu cầu', 'success');
          this.closeActionModal();
      } catch (e: any) {
          this.toast.show('Lỗi: ' + e.message, 'error');
      } finally {
          this.isProcessing.set(false);
      }
  }

  openReturnModal(req: StandardRequest, isForce: boolean) {
      if (this.isProcessing()) return;
      this.selectedRequest.set(req);
      this.isForceReturn.set(isForce);
      this.activeModal.set('return');
  }

  async confirmReturn(data: { amount: number, isDepleted: boolean, sopTags: string[] }) {
      const req = this.selectedRequest();
      if (!req || !req.id || this.isProcessing()) return;
      
      const isForce = this.isForceReturn();

      this.isProcessing.set(true);
      try {
          if (isForce) {
              const user = this.auth.currentUser();
              const result = await this.stdService.returnStandard(
                  req.id, 
                  req.standardId, 
                  user?.uid || '', 
                  user?.displayName || user?.email || 'Unknown', 
                  data.isDepleted, 
                  data.amount, 
                  req.standardDetails?.unit || 'mg',
                  undefined,
                  data.sopTags
              );
              this.toast.show('Đã thu hồi chuẩn thành công', 'success');
              if (result.tagMergeStatus === 'SKIPPED_LIMIT') {
                  this.toast.show(result.tagMergeWarning || 'Đã hoàn trả kho nhưng chưa gộp được nhãn vì chất chuẩn đã đủ giới hạn.', 'info');
              }
          } else {
              // Employee -> Pending Admin Receive
              await this.stdService.updateRequestStatus(req.id, 'PENDING_RETURN', { 
                  reportedAmountUsed: data.amount,
                  reportedUnit: req.standardDetails?.unit || 'mg',
                  reportedDepleted: data.isDepleted,
                  sopTags: data.sopTags
              });
              this.toast.show('Đã báo cáo trả chuẩn', 'success');
          }
          this.closeActionModal();
      } catch (e: any) {
          this.toast.show('Lỗi: ' + e.message, 'error');
      } finally {
          this.isProcessing.set(false);
      }
  }

  async undoReturn(req: StandardRequest) {
      if (this.isProcessing() || req.status !== 'PENDING_RETURN') return;
      
      this.confirmationService.confirm({
          message: `Hủy báo cáo trả và quay lại trạng thái "Đang sử dụng" cho chuẩn "${req.standardName}"?`,
          confirmText: 'Đồng ý hủy báo cáo',
          cancelText: 'Quay lại'
      }).then(async (confirmed) => {
          if (confirmed) {
              this.isProcessing.set(true);
              try {
                  await this.stdService.updateRequestStatus(req.id!, 'IN_PROGRESS');
                  this.toast.show('Đã hủy báo cáo trả', 'success');
              } catch (e: any) {
                  this.toast.show('Lỗi: ' + e.message, 'error');
              } finally {
                  this.isProcessing.set(false);
              }
          }
      });
  }

  openLogUsageModal(req: StandardRequest) {
      if (this.isProcessing()) return;
      this.selectedRequest.set(req);
      this.activeModal.set('logUsage');
  }

  openBulkModal(mode: BulkRequestMode) {
      if (this.isProcessing() || !this.canOperateStandards()) return;
      this.bulkMode.set(mode);
  }

  returnInsteadOfUsage() {
      const req = this.selectedRequest();
      if (req) this.openReturnModal(req, false);
  }

  async confirmLogUsage(data: { amount: number, purpose: string }) {
      const req = this.selectedRequest();
      if (!req || !req.id || this.isProcessing()) return;

      this.isProcessing.set(true);
      try {
          const user = this.auth.currentUser();
          await this.stdService.logUsageForRequest(
              req.id, 
              req.standardId, 
              data.amount, 
              req.standardDetails?.unit || 'mg', 
              data.purpose.trim(), 
              user?.uid || '', 
              user?.displayName || user?.email || 'Unknown'
          );
          
          this.toast.show('Đã ghi nhận sử dụng (Dùng dần) thành công', 'success');
          this.closeActionModal();
      } catch (e: any) {
          this.toast.show('Lỗi: ' + e.message, 'error');
      } finally {
          this.isProcessing.set(false);
      }
  }

  openAdminReceiveModal(req: StandardRequest) {
      if (this.isProcessing()) return;
      this.selectedRequest.set(req);
      this.activeModal.set('adminReceive');
  }

  async confirmAdminReceive(data: { amount: number, isDepleted: boolean, disposalReason: string, finalSopTags: string[] }) {
      const req = this.selectedRequest();
      if (!req || !req.id || this.isProcessing()) return;
      const user = this.auth.currentUser();
      if (!user) return;

      this.isProcessing.set(true);
      try {
          const reason = data.disposalReason.trim();
          const result = await this.stdService.returnStandard(
              req.id,
              req.standardId,
              user.uid,
              user.displayName || user.email || 'Unknown',
              data.isDepleted,
              data.amount,
              req.standardDetails?.unit || 'mg',
              data.isDepleted && reason ? reason : undefined,
              data.finalSopTags
          );
          this.toast.show('Đã xác nhận nhận lại chuẩn thành công', 'success');
          if (result.tagMergeStatus === 'SKIPPED_LIMIT') {
              this.toast.show(result.tagMergeWarning || 'Đã nhập kho trả nhưng chưa gộp được nhãn vì chất chuẩn đã đủ giới hạn.', 'info');
          }
          this.closeActionModal();
      } catch (e: any) {
          this.toast.show('Lỗi: ' + e.message, 'error');
      } finally {
          this.isProcessing.set(false);
      }
  }

  getStatusLabel(status: StandardRequestStatus): string {
      switch(status) {
          case 'PENDING_APPROVAL': return 'Chờ duyệt';
          case 'IN_PROGRESS': return 'Đang sử dụng';
          case 'PENDING_RETURN': return 'Chờ trả';
          case 'COMPLETED': return 'Hoàn thành';
          case 'REJECTED': return 'Từ chối';
          default: return status;
      }
  }

  openExportModal() {
      this.exportCompleted.set(false);
      this.isExporting.set(false);
      this.exportType.set('raw');
      this.showExportModal.set(true);
  }

  closeExportModal() {
      this.showExportModal.set(false);
  }

  onExportDateRangeChange(event: { start: string; end: string; label: string }): void {
      this.dateRangeFilter.set({ from: event.start, to: event.end });
  }

  getExportDateRangeText(): string {
      const dr = this.dateRangeFilter();
      if (!dr.from && !dr.to) return '';
      const fromStr = dr.from ? formatIsoToDisplay(dr.from) : '...';
      const toStr = dr.to ? formatIsoToDisplay(dr.to) : '...';
      return `${fromStr} → ${toStr}`;
  }

  getExportableRequests(sourceRequests?: StandardRequest[]): any[] {
      let reqs = sourceRequests
          ? sourceRequests.map(r => ({
              ...r,
              standardDetails: this.allStandards().find(s => s.id === r.standardId)
          }))
          : this.filteredRequests();

      if (sourceRequests) {
          const term = removeAccents(this.searchTerm().toLowerCase());
          const status = this.statusFilter();
          const currentUser = this.auth.currentUser();
          const isAdmin = this.auth.canAssignStandards();

          if (!isAdmin && currentUser) {
              reqs = reqs.filter(r => r.requestedBy === currentUser.uid);
          }
          if (status !== 'ALL') {
              reqs = reqs.filter(r => r.status === status);
          }
          if (term) {
              reqs = reqs.filter(r =>
                  removeAccents((r.standardName || '').toLowerCase()).includes(term) ||
                  removeAccents((r.requestedByName || '').toLowerCase()).includes(term) ||
                  removeAccents((r.lotNumber || '').toLowerCase()).includes(term)
              );
          }
      }

      // Date range filter (from export modal) using local date boundary
      const dr = this.dateRangeFilter();
      if (dr.from) {
          const fromDate = parseLocalDateKey(dr.from);
          if (fromDate) {
              const fromTs = fromDate.getTime();
              reqs = reqs.filter(r => r.requestDate >= fromTs);
          }
      }
      if (dr.to) {
          const toDate = parseLocalDateKey(dr.to);
          if (toDate) {
              toDate.setHours(23, 59, 59, 999);
              const toTs = toDate.getTime();
              reqs = reqs.filter(r => r.requestDate <= toTs);
          }
      }

      return reqs;
  }

  async runExport() {
      this.isExporting.set(true);
      this.exportCompleted.set(false);

      try {
          const history = await this.requestService.getRequestsForExport();
          const reqs = this.getExportableRequests(history);
          if (reqs.length === 0) {
              this.toast.show('Không có dữ liệu để xuất.', 'info');
              return;
          }

          const XLSX = await import('xlsx');
          const wb = XLSX.utils.book_new();

          if (this.exportType() === 'raw') {
              const exportData = reqs.map((r, i) => ({
                  'STT': i + 1,
                  'Tên chuẩn': r.standardName,
                  'Tên hóa học': r.standardDetails?.chemical_name || '',
                  'Số lô': r.lotNumber || '',
                  'Mã quản lý': r.standardDetails?.internal_id || '',
                  'Mã catalog (mã sản phẩm)': r.standardDetails?.product_code || '',
                  'Số CAS': r.standardDetails?.cas_number || '',
                  'Độ tinh khiết': r.standardDetails?.purity || '',
                  'Hãng sản xuất': r.standardDetails?.manufacturer || '',
                  'Quy cách đóng gói': r.standardDetails?.pack_size || '',
                  'Người yêu cầu': r.requestedByName,
                  'Nguồn hồ sơ': r.isBackfill ? 'Nhập bù lịch sử' : 'Mượn thực tế',
                  'Ngày yêu cầu': this.datePipe.transform(r.requestDate, 'dd/MM/yyyy HH:mm'),
                  'Mục đích': r.purpose || '',
                  'Lượng dự kiến': r.expectedAmount ?? '',
                  'Trạng thái': this.getStatusLabel(r.status),
                  'Người duyệt': r.approvedByName || '',
                  'Ngày duyệt': r.approvalDate ? this.datePipe.transform(r.approvalDate, 'dd/MM/yyyy HH:mm') : '',
                  'Lượng đã dùng': r.totalAmountUsed || 0,
                  'Đơn vị': r.standardDetails?.unit || 'mg',
                  'Ngày trả': r.returnDate ? this.datePipe.transform(r.returnDate, 'dd/MM/yyyy HH:mm') : '',
                  'Người nhận lại': r.receivedByName || '',
                  'Đã hết chuẩn': r.reportedDepleted ? 'Có' : '',
                  'Hạn sử dụng': r.standardDetails?.expiry_date || '',
                  'Ngày nhận': r.standardDetails?.received_date || '',
                  'Ngày mở nắp': r.standardDetails?.date_opened || '',
                  'Vị trí lưu trữ': r.standardDetails?.location || '',
                  'Điều kiện bảo quản': r.standardDetails?.storage_condition || '',
                  'Link CoA / Chứng chỉ': r.standardDetails?.certificate_ref || '',
                  'Lý do từ chối': r.rejectionReason || '',
                  'Lý do hủy/tiêu hủy': r.disposalReason || ''
              }));
              const ws = XLSX.utils.json_to_sheet(exportData);
              // Auto-width columns
              const colWidths = Object.keys(exportData[0]).map(key => ({
                  wch: Math.max(key.length, ...exportData.map(row => String((row as any)[key] || '').length)) + 2
              }));
              ws['!cols'] = colWidths;
              XLSX.utils.book_append_sheet(wb, ws, 'Chi tiết yêu cầu');
          }
          else if (this.exportType() === 'standard') {
              const summary: Record<string, { name: string; lot: string; internalId: string; manufacturer: string; count: number; totalUsed: number; unit: string; pending: number; inProgress: number; pendingReturn: number; completed: number; rejected: number }> = {};
              reqs.forEach(r => {
                  const key = r.standardId;
                  if (!summary[key]) {
                      summary[key] = {
                          name: r.standardName,
                          lot: r.lotNumber || '',
                          internalId: r.standardDetails?.internal_id || '',
                          manufacturer: r.standardDetails?.manufacturer || '',
                          count: 0,
                          totalUsed: 0,
                          unit: r.standardDetails?.unit || 'mg',
                          pending: 0,
                           inProgress: 0,
                           pendingReturn: 0,
                          completed: 0,
                          rejected: 0
                      };
                  }
                  summary[key].count++;
                  summary[key].totalUsed += (r.totalAmountUsed || 0);
                  if (r.status === 'PENDING_APPROVAL') summary[key].pending++;
                   else if (r.status === 'IN_PROGRESS') summary[key].inProgress++;
                   else if (r.status === 'PENDING_RETURN' || r.status === 'PENDING_DEPLETION') summary[key].pendingReturn++;
                  else if (r.status === 'COMPLETED') summary[key].completed++;
                  else if (r.status === 'REJECTED') summary[key].rejected++;
              });
              const exportData = Object.values(summary).map((s, i) => ({
                  'STT': i + 1,
                  'Tên chuẩn': s.name,
                  'Số lô': s.lot,
                  'Mã quản lý': s.internalId,
                  'Hãng sản xuất': s.manufacturer,
                  'Tổng yêu cầu': s.count,
                  'Chờ duyệt': s.pending,
                   'Đang dùng': s.inProgress,
                   'Chờ trả': s.pendingReturn,
                  'Hoàn thành': s.completed,
                  'Từ chối': s.rejected,
                  'Tổng lượng đã dùng': s.totalUsed,
                  'Đơn vị': s.unit
              }));
              const ws = XLSX.utils.json_to_sheet(exportData);
              ws['!cols'] = Object.keys(exportData[0]).map(key => ({
                  wch: Math.max(key.length, ...exportData.map(row => String((row as any)[key] || '').length)) + 2
              }));
              XLSX.utils.book_append_sheet(wb, ws, 'Theo Chất chuẩn');
          }
          else if (this.exportType() === 'user') {
              const summary: Record<string, { name: string; total: number; totalsByUnit: Record<string, number>; pending: number; inProgress: number; pendingReturn: number; completed: number; rejected: number; standards: Set<string> }> = {};
              reqs.forEach(r => {
                  const key = r.requestedBy;
                  if (!summary[key]) {
                      summary[key] = {
                          name: r.requestedByName,
                          total: 0,
                           totalsByUnit: {},
                          pending: 0,
                           inProgress: 0,
                           pendingReturn: 0,
                          completed: 0,
                          rejected: 0,
                          standards: new Set()
                      };
                  }
                  summary[key].total++;
                  const unit = r.confirmedUnit || r.standardDetails?.unit || 'không rõ';
                  summary[key].totalsByUnit[unit] = (summary[key].totalsByUnit[unit] || 0) + (r.totalAmountUsed || 0);
                  summary[key].standards.add(r.standardName);
                  if (r.status === 'PENDING_APPROVAL') summary[key].pending++;
                   else if (r.status === 'IN_PROGRESS') summary[key].inProgress++;
                   else if (r.status === 'PENDING_RETURN' || r.status === 'PENDING_DEPLETION') summary[key].pendingReturn++;
                  else if (r.status === 'COMPLETED') summary[key].completed++;
                  else if (r.status === 'REJECTED') summary[key].rejected++;
              });
              const exportData = Object.values(summary).map((s, i) => ({
                  'STT': i + 1,
                  'Nhân viên': s.name,
                  'Tổng yêu cầu': s.total,
                  'Số chuẩn sử dụng': s.standards.size,
                  'Chờ duyệt': s.pending,
                   'Đang dùng': s.inProgress,
                   'Chờ trả': s.pendingReturn,
                  'Hoàn thành': s.completed,
                  'Từ chối': s.rejected,
                   'Tổng lượng đã dùng theo đơn vị': Object.entries(s.totalsByUnit)
                       .map(([unit, amount]) => `${amount} ${unit}`)
                       .join(' · ')
              }));
              const ws = XLSX.utils.json_to_sheet(exportData);
              ws['!cols'] = Object.keys(exportData[0]).map(key => ({
                  wch: Math.max(key.length, ...exportData.map(row => String((row as any)[key] || '').length)) + 2
              }));
              XLSX.utils.book_append_sheet(wb, ws, 'Theo Nhân viên');
          }

          const statusSuffix = this.statusFilter() !== 'ALL' ? `_${this.statusFilter()}` : '';
          const typeSuffix = this.exportType();
          XLSX.writeFile(wb, `YeuCauChuan_${typeSuffix}${statusSuffix}_${this.datePipe.transform(Date.now(), 'yyyyMMdd_HHmm')}.xlsx`);

          this.exportCompleted.set(true);
      } catch (err) {
          console.error('Lỗi xuất Excel:', err);
          this.toast.show('Lỗi xuất tệp Excel', 'error');
      } finally {
          this.isExporting.set(false);
      }
  }
}
