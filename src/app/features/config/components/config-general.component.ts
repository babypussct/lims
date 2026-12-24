import { archiveExportRows } from '../../../shared/utils/excel-export';
import { Component, inject, signal, OnInit, OnDestroy, effect, input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormControl, ReactiveFormsModule, FormsModule } from '@angular/forms';
import { FirebaseService } from '../../../core/services/firebase.service';
import { AuthService, PERMISSIONS } from '../../../core/services/auth.service';
import { ToastService } from '../../../core/services/toast.service';
import { StateService } from '../../../core/services/state.service';
import { ConfirmationService } from '../../../core/services/confirmation.service';
import { CategoryItem, PrintConfig } from '../../../core/models/config.model';
import { InventoryService } from '../../inventory/inventory.service';
import { StandardService } from '../../standards/standard.service';
import { RecyclePreview, canProceedWithRecycle } from '../recycle-preview';
import { collection, getDocsFromServer, documentId, startAfter, writeBatch, doc, query, where, onSnapshot, deleteDoc, orderBy, limit } from 'firebase/firestore';
import { NotificationCenterService } from '../../../core/services/notification-center.service';
import { FirestoreReadMonitor } from '../../../core/services/firestore-read-monitor.service';
import { BackupService, type BackupListItem, type BackupStatusResponse, type BackupCreateResponse, type BackupVerificationResponse, type RestoreResponse, type RestoreCheckpointListItem } from '../../../core/services/backup.service';
import { AppButtonComponent } from '../../../shared/components/ui/button/button.component';
import { AppModalShellComponent } from '../../../shared/components/ui/modal-shell/modal-shell.component';
import { validateCategoriesDraft } from '../../settings/settings-validation.utils';

type RecycleItemType = 'inventory' | 'standard';

interface RecycleItem {
  type: RecycleItemType;
  id: string;
  name: string;
  lastUpdated: any;
  data: Record<string, any>;
}

@Component({
  selector: 'app-config-general',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, FormsModule, AppButtonComponent, AppModalShellComponent],
  templateUrl: './config-general.component.html'
})
export class ConfigGeneralComponent implements OnInit, OnDestroy {
  readonly view = input.required<'system' | 'master' | 'backup'>();
  fb = inject(FirebaseService);
  state = inject(StateService);

  isCategoriesDirty = signal(false);
  isPrintConfigDirty = signal(false);
  isMaintenanceModeDirty = signal(false);
  isShowLockedFeaturesDirty = signal(false);

  constructor() {
    effect(() => {
      const scope = this.recycleScope();
      if ((this.previewScope && this.previewScope !== scope) ||
          (this.pendingPreview && this.pendingPreview.scope !== scope)) this.resetPreview();
    });
    effect(() => {
      const v = this.state.systemVersion();
      if (!this.versionControl.dirty) {
        this.versionControl.setValue(v, { emitEvent: false });
      }
    });
    effect(() => {
      const m = this.state.maintenanceMode();
      if (!this.isMaintenanceModeDirty()) {
        this.maintenanceModeLocal.set(m);
      }
    });
    effect(() => {
      const msg = this.state.maintenanceMessage() || '';
      if (!this.maintenanceMessageLocal.dirty) {
        this.maintenanceMessageLocal.setValue(msg, { emitEvent: false });
      }
    });
    effect(() => {
      const st = this.state.maintenanceScheduledTime() || '';
      if (!this.maintenanceScheduledTimeLocal.dirty) {
        this.maintenanceScheduledTimeLocal.setValue(st, { emitEvent: false });
      }
    });
    effect(() => {
      const s = this.state.showLockedFeatures();
      if (!this.isShowLockedFeaturesDirty()) {
        this.showLockedFeaturesLocal.set(s);
      }
    });
    effect(() => {
      const cats = this.state.categories();
      if (!this.isCategoriesDirty()) {
        this.categoriesLocal.set(JSON.parse(JSON.stringify(cats)));
      }
    });
    effect(() => {
      const cfg = this.state.printConfig();
      if (cfg && !this.isPrintConfigDirty()) {
        this.printConfig.set(JSON.parse(JSON.stringify(cfg)));
      }
    });
  }

  onMaintenanceModeChange() {
    this.isMaintenanceModeDirty.set(true);
  }

  onShowLockedFeaturesChange() {
    this.isShowLockedFeaturesDirty.set(true);
  }

  toast = inject(ToastService);
  auth = inject(AuthService);
  confirmationService = inject(ConfirmationService);
  inventoryService = inject(InventoryService);
  standardService = inject(StandardService);
  notificationCenter = inject(NotificationCenterService);
  backupService = inject(BackupService);
  readMonitor = inject(FirestoreReadMonitor);

  versionControl = new FormControl('');
  maintenanceModeLocal = signal(false);
  maintenanceMessageLocal = new FormControl('');
  maintenanceScheduledTimeLocal = new FormControl('');
  showLockedFeaturesLocal = signal(false);
  categoriesLocal = signal<CategoryItem[]>([]);

  archiverData = signal<any>(null);
  archiverStatus = signal<'idle' | 'fetching' | 'exporting' | 'ready'>('idle');
  archiverDays = signal(180);
  printConfig = signal<PrintConfig>({
    showSignature: true,
    footerText: ''
  });
  isRecycling = signal(false);
  showRecycleBin = signal(false);
  recycleItems = signal<RecycleItem[]>([]);
  selectedRecycleItem = signal<RecycleItem | null>(null);
  private xlsxLoader?: Promise<typeof import('xlsx')>;

  backupStatus = signal<BackupStatusResponse | null>(null);
  backupList = signal<BackupListItem[]>([]);
  backupSelectedId = signal('');
  backupBusy = signal<'idle' | 'oauth' | 'status' | 'list' | 'create' | 'verify' | 'dry-run' | 'restore'>('idle');
  backupLastCreate = signal<BackupCreateResponse | null>(null);
  backupLastVerification = signal<BackupVerificationResponse | null>(null);
  backupLastRestore = signal<RestoreResponse | null>(null);
  backupRestoreDrive = signal(true);
  backupRestoreAuth = signal(true);

  readonly firestoreRulesNotice =
    'Quy tắc bảo vệ dữ liệu được quản lý tập trung cùng hệ thống. Màn hình này chỉ hiển thị trạng thái cần thiết cho vận hành.';

  newUpdateContent = '';
  newUpdateType = 'info';
  newUpdateActionUrl = '';
  systemUpdates = signal<any[]>([]);
  systemUpdatesSub: any;

  ngOnInit() {
    this.versionControl.setValue(this.state.systemVersion());
    this.maintenanceModeLocal.set(this.state.maintenanceMode());
    this.maintenanceMessageLocal.setValue(this.state.maintenanceMessage());
    this.maintenanceScheduledTimeLocal.setValue(this.state.maintenanceScheduledTime() || '');
    this.showLockedFeaturesLocal.set(this.state.showLockedFeatures());
    this.categoriesLocal.set(JSON.parse(JSON.stringify(this.state.categories())));
    this.printConfig.set(this.state.printConfig() || {
      showSignature: true,
      footerText: ''
    });
    if (this.view() === 'system') {
      this.listenSystemUpdates();
    }
    if (this.view() === 'backup') {
      void this.loadBackupStatus();
    }
  }

  ngOnDestroy() {
    this.resetPreview();
      if (this.systemUpdatesSub) this.systemUpdatesSub();
  }

  listenSystemUpdates() {
      const updatesRef = collection(this.fb.db, `artifacts/${this.fb.APP_ID}/system_updates`);
      const q = query(updatesRef, orderBy('timestamp', 'desc'), limit(50));
      this.systemUpdatesSub = onSnapshot(q, (snap) => {
          this.systemUpdates.set(snap.docs.map(d => {
              const data = d.data();
              return {
                  id: d.id,
                  content: data['content'],
                  type: data['type'] || 'info',
                  actionUrl: data['actionUrl'] || '',
                  timestamp: data['timestamp'] ? data['timestamp'].toDate() : new Date()
              };
          }));
      });
  }

  async postSystemUpdate() {
      if (!this.newUpdateContent.trim()) return;
      const content = this.newUpdateContent.trim();
      const actionUrl = this.newUpdateActionUrl.trim();
      try {
        await this.state.postSystemUpdate(content, this.newUpdateType, actionUrl);
        this.newUpdateContent = '';
        this.newUpdateActionUrl = '';
        this.toast.show('Đã đăng thông báo hệ thống!', 'success');
      } catch (e: any) {
        this.toast.show(`Không thể đăng thông báo hệ thống: ${e?.message || e}`, 'error');
      }
  }

  async deleteSystemUpdate(id: string) {
      if (!await this.confirmationService.confirm({
          message: 'Xóa bài đăng này và thu hồi thông báo trong Hộp thư? (Lưu ý: Thông báo đẩy đã phát trên thiết bị không thể thu hồi)',
          confirmText: 'Xóa & Thu hồi',
          isDangerous: true
      })) return;

      try {
        await this.notificationCenter.deleteBroadcastByGroupId(id);
      } catch (e) {
        console.error('Revoke broadcast error:', e);
        this.toast.show('Không thể thu hồi thông báo. Bài đăng hệ thống CHƯA bị xóa để bạn có thể thử lại.', 'error');
        return;
      }

      try {
        await deleteDoc(doc(this.fb.db, `artifacts/${this.fb.APP_ID}/system_updates/${id}`));
        this.toast.show('Đã xóa bài đăng hệ thống và thu hồi thông báo trong Hộp thư thành công.', 'success');
      } catch (e: any) {
        console.error('deleteDoc error:', e);
        this.toast.show(`Đã thu hồi thông báo Hộp thư nhưng không thể xóa bài đăng khỏi dữ liệu hệ thống: ${e?.message || e}`, 'error');
      }
  }

  async saveAvatarStyle(event: any) {
      const style = typeof event === 'string' ? event : event?.target?.value;
      if (style) {
          try {
            await this.state.saveAvatarStyle(style);
            this.toast.show('Đã cập nhật avatar mặc định toàn hệ thống.', 'success');
          } catch (e: any) {
            this.toast.show(`Không thể cập nhật kiểu avatar: ${e?.message || e}`, 'error');
          }
      }
  }

  addCategory() {
      this.isCategoriesDirty.set(true);
      this.categoriesLocal.update(c => [...c, { id: '', name: '' }]);
  }
  removeCategory(index: number) {
      this.isCategoriesDirty.set(true);
      this.categoriesLocal.update(c => c.filter((_, i) => i !== index));
  }
  onCategoryChange() {
      this.isCategoriesDirty.set(true);
  }
  onPrintConfigChange() {
      this.isPrintConfigDirty.set(true);
  }
  async saveCategories() {
      const validation = validateCategoriesDraft(this.categoriesLocal());
      if (!validation.ok) {
        this.toast.show(validation.message, 'error');
        return;
      }
      try {
        await this.state.saveCategoriesConfig(validation.value);
        this.categoriesLocal.set(validation.value);
        this.isCategoriesDirty.set(false);
        this.toast.show('Đã cập nhật danh mục phân loại.', 'success');
      } catch (e: any) {
        this.toast.show(`Không thể lưu danh mục phân loại: ${e?.message || e}`, 'error');
      }
  }

  async fetchArchiverData() {
    if (['fetching', 'exporting'].includes(this.archiverStatus())) return;
    const days = this.archiverDays();
    this.archiverStatus.set('fetching');
    try {
      const logs = await this.fb.fetchOldData('logs', days);
      const requests = await this.fb.fetchOldData('requests', days);
      this.archiverData.set({logs, requests});
      if (logs.length === 0 && requests.length === 0) {
        this.toast.show('Không có dữ liệu cũ nào được tìm thấy.', 'info');
        this.archiverStatus.set('idle');
        return;
      }
      await this.exportArchiverToExcel(logs, requests, days);
    } catch (e) {
      this.toast.show('Lỗi khi tải dữ liệu cũ.', 'error');
      this.archiverStatus.set('idle');
    }
  }

  private async exportArchiverToExcel(logs: any[], requests: any[], days: number) {
    this.archiverStatus.set('exporting');
    try {
      const XLSX = await this.loadXlsx();
      const wb = XLSX.utils.book_new();
      if (logs.length > 0) {
        const serialized = archiveExportRows(logs);
        const wsLogs = XLSX.utils.json_to_sheet(serialized.rows);
        if (serialized.details.length) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(serialized.details), "Logs_JSON");
        XLSX.utils.book_append_sheet(wb, wsLogs, "Logs");
      }
      if (requests.length > 0) {
        const serialized = archiveExportRows(requests);
        const wsReqs = XLSX.utils.json_to_sheet(serialized.rows);
        if (serialized.details.length) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(serialized.details), "Requests_JSON");
        XLSX.utils.book_append_sheet(wb, wsReqs, "Requests");
      }
      const fileName = `LIMS_Archive_${days}days_${new Date().getTime()}.xlsx`;
      XLSX.writeFile(wb, fileName);
      this.archiverStatus.set('ready');
    } catch (e) {
      this.toast.show('Lỗi khi tạo tệp Excel.', 'error');
      this.archiverStatus.set('idle');
    }
  }

  cancelArchiver() {
      this.archiverStatus.set('idle');
      this.archiverData.set({logs: [], requests: []});
  }

  private loadXlsx(): Promise<typeof import('xlsx')> {
    this.xlsxLoader ??= import('xlsx');
    return this.xlsxLoader;
  }

  private backupErrorMessage(error: any): string {
    return error?.message || error?.error || 'Không thể thực hiện thao tác sao lưu.';
  }

  canBackupCreate(): boolean {
    return this.auth.hasPermission(PERMISSIONS.BACKUP_CREATE);
  }

  canBackupVerify(): boolean {
    return this.auth.hasPermission(PERMISSIONS.BACKUP_VERIFY);
  }

  canBackupRestore(): boolean {
    return this.auth.hasPermission(PERMISSIONS.BACKUP_RESTORE);
  }

  canManageRecycleBin(): boolean {
    return this.auth.isManager();
  }

  missingBackupPermissionLabel(permission: 'create' | 'verify' | 'restore'): string {
    const permissionCode = permission === 'create'
      ? PERMISSIONS.BACKUP_CREATE
      : permission === 'verify'
        ? PERMISSIONS.BACKUP_VERIFY
        : PERMISSIONS.BACKUP_RESTORE;
    return `Bạn cần quyền “${this.auth.getPermissionName(permissionCode)}”.`;
  }

  async loadBackupStatus(showError = false) {
    this.backupBusy.set('status');
    try {
      const status = await this.backupService.getStatus();
      this.backupStatus.set(status);
      if (status.drive.accessAvailable && status.drive.backupFolderConfigured && status.encryption.configured) {
        await this.refreshBackupList(false);
      }
    } catch (error) {
      if (showError) this.toast.show(this.backupErrorMessage(error), 'error');
    } finally {
      if (this.backupBusy() === 'status') this.backupBusy.set('idle');
    }
  }

  async refreshBackupList(showError = true) {
    this.backupBusy.set('list');
    try {
      const result = await this.backupService.listBackups();
      this.backupList.set(result.backups);
      const selected = this.backupSelectedId();
      if (!selected || !result.backups.some(item => item.backupFolderId === selected)) {
        const firstValid = result.backups.find(item => item.status === 'COMPLETED' || item.status === 'COMPLETED_WITH_WARNINGS');
        this.backupSelectedId.set(firstValid?.backupFolderId || result.backups[0]?.backupFolderId || '');
      }
    } catch (error) {
      if (showError) this.toast.show(this.backupErrorMessage(error), 'error');
    } finally {
      if (this.backupBusy() === 'list') this.backupBusy.set('idle');
    }
  }

  async connectBackupDrive() {
    if (this.backupBusy() !== 'idle') return;
    const returnTo = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    this.backupBusy.set('oauth');
    try {
      const { authUrl } = await this.backupService.startBackupDriveOAuth(returnTo);
      if (!authUrl || !authUrl.startsWith('https://accounts.google.com/')) {
        throw new Error('Máy chủ không trả về liên kết xác thực Google hợp lệ.');
      }
      window.location.assign(authUrl);
    } catch (error) {
      this.toast.show(this.backupErrorMessage(error), 'error');
      if (this.backupBusy() === 'oauth') this.backupBusy.set('idle');
    }
  }

  async createComprehensiveBackup() {
    if (!await this.confirmationService.confirm({
      message: 'Tạo bản sao lưu toàn diện gồm dữ liệu nghiệp vụ, tài khoản người dùng, tệp Google Drive, CoA, tài liệu, bảng tính và PDF. Dữ liệu sẽ được mã hóa trước khi lưu. Tiếp tục?',
      confirmText: 'Tạo bản sao lưu'
    })) return;
    this.backupBusy.set('create');
    try {
      const result = await this.backupService.createBackup(this.state.systemVersion(), undefined, true);
      this.backupLastCreate.set(result);
      await this.refreshBackupList(false);
      const label = result.status === 'COMPLETED' ? 'Bản sao lưu toàn diện đã hoàn tất.' : `Sao lưu kết thúc với trạng thái: ${this.backupStatusLabel(result.status)}.`;
      const detail = result.errors?.[0] ? ` Lỗi: ${result.errors[0]}` : '';
      this.toast.show(`${label} Đã xử lý ${result.summary.firestoreDocuments} mục dữ liệu và ${result.summary.driveAssets} tệp Google Drive.${detail}`, result.status === 'COMPLETED' ? 'success' : result.status === 'FAILED' ? 'error' : 'info');
    } catch (error) {
      this.toast.show(this.backupErrorMessage(error), 'error');
    } finally {
      this.backupBusy.set('idle');
    }
  }

  async resumeSelectedBackup() {
    const backupFolderId = this.backupSelectedId();
    if (!backupFolderId) {
      this.toast.show('Chưa chọn bản sao lưu dở dang để tiếp tục.', 'info');
      return;
    }
    const selectedBackup = this.backupList().find(item => item.backupFolderId === backupFolderId);
    const rebuildFirestorePayload = Boolean(selectedBackup?.manifestFileId && (
      selectedBackup.status === 'COMPLETED'
      || selectedBackup.status === 'COMPLETED_WITH_WARNINGS'
      || selectedBackup.status === 'FAILED'
    ));
    if (!await this.confirmationService.confirm({
      message: rebuildFirestorePayload
        ? 'Bản sao lưu đang chọn có thể được hoàn thiện trên thư mục hiện có. Hệ thống sẽ loại các bản sao hoàn toàn giống nhau, giữ nguyên dữ liệu nghiệp vụ và kiểm tra tính toàn vẹn lại sau khi hoàn tất. Tiếp tục?'
        : 'Tiếp tục bản sao lưu đang chọn từ điểm đã lưu gần nhất. Hệ thống sẽ tiếp tục trên bản hiện tại thay vì tạo bản mới. Tiếp tục?',
      confirmText: 'Tiếp tục sao lưu'
    })) return;
    this.backupBusy.set('create');
    try {
      const result = await this.backupService.createBackup(this.state.systemVersion(), backupFolderId, false, rebuildFirestorePayload);
      this.backupLastCreate.set(result);
      await this.refreshBackupList(false);
      const label = result.status === 'COMPLETED' ? 'Bản sao lưu dở dang đã hoàn tất.' : `Quá trình sao lưu kết thúc với trạng thái: ${this.backupStatusLabel(result.status)}.`;
      const detail = result.errors?.[0] ? ` Lỗi: ${result.errors[0]}` : '';
      this.toast.show(`${label} Đã xử lý ${result.summary.firestoreDocuments} mục dữ liệu và ${result.summary.driveAssets} tệp Google Drive.${detail}`, result.status === 'COMPLETED' ? 'success' : result.status === 'FAILED' ? 'error' : 'info');
    } catch (error) {
      this.toast.show(this.backupErrorMessage(error), 'error');
    } finally {
      this.backupBusy.set('idle');
    }
  }

  private selectedBackupFolderId(): string {
    return this.backupSelectedId() || this.backupList().find(item => item.status === 'COMPLETED' || item.status === 'COMPLETED_WITH_WARNINGS')?.backupFolderId || '';
  }

  async verifySelectedBackup() {
    const backupFolderId = this.selectedBackupFolderId();
    if (!backupFolderId) {
      this.toast.show('Chưa có bản sao lưu để kiểm tra.', 'info');
      return;
    }
    this.backupBusy.set('verify');
    try {
      const result = await this.backupService.verifyBackup(backupFolderId);
      this.backupLastVerification.set(result);
      this.toast.show(result.verified ? `Kiểm tra toàn vẹn đạt: ${result.checkedParts} phần dữ liệu, ${result.checkedAssets} tệp Google Drive.` : `Kiểm tra toàn vẹn không đạt: ${result.errors.length} lỗi.`, result.verified ? 'success' : 'error');
    } catch (error) {
      this.toast.show(this.backupErrorMessage(error), 'error');
    } finally {
      this.backupBusy.set('idle');
    }
  }

  async dryRunSelectedBackup() {
    const backupFolderId = this.selectedBackupFolderId();
    if (!backupFolderId) {
      this.toast.show('Chưa có bản sao lưu để đối chiếu.', 'info');
      return;
    }
    this.backupBusy.set('dry-run');
    try {
      const result = await this.backupService.restoreBackup({
        backupFolderId,
        mode: 'DRY_RUN',
        restoreDrive: false,
        restoreAuth: false,
      });
      this.backupLastRestore.set(result);
      const report = result.report.firestore;
      this.toast.show(`Đối chiếu xong: thiếu ${report.missing}, khác ${report.different}, không đổi ${report.unchanged}.`, 'info');
    } catch (error) {
      this.toast.show(this.backupErrorMessage(error), 'error');
    } finally {
      this.backupBusy.set('idle');
    }
  }

  resumableRestoreCheckpoint(): RestoreCheckpointListItem | null {
    const selected = this.backupList().find(item => item.backupFolderId === this.selectedBackupFolderId());
    const checkpoint = selected?.restoreCheckpoints?.find(item => item.mode === 'RECOVER_MISSING' && item.phase !== 'COMPLETED');
    return checkpoint || null;
  }

  async recoverMissingFromSelectedBackup(resumeRestoreId?: string) {
    const backupFolderId = this.selectedBackupFolderId();
    if (!backupFolderId) {
      this.toast.show('Chưa có bản sao lưu để phục hồi.', 'info');
      return;
    }
    if (!await this.confirmationService.confirm({
      message: resumeRestoreId
        ? 'Tiếp tục quá trình phục hồi an toàn từ điểm đã lưu. Hệ thống sẽ kiểm tra lại từng bước và không ghi đè dữ liệu nghiệp vụ hiện có, ngoại trừ việc sửa liên kết tệp bị thay đổi. Tiếp tục?'
        : 'Phục hồi an toàn chỉ bổ sung dữ liệu, tài khoản và tệp Google Drive đang bị thiếu; dữ liệu hiện có không bị ghi đè. Nên chạy bước đối chiếu trước. Tiếp tục?',
      confirmText: resumeRestoreId ? 'Tiếp tục phục hồi' : 'Khôi phục phần thiếu'
    })) return;
    this.backupBusy.set('restore');
    try {
      const result = await this.backupService.restoreBackup({
        backupFolderId,
        mode: 'RECOVER_MISSING',
        restoreDrive: this.backupRestoreDrive(),
        restoreAuth: this.backupRestoreAuth(),
        resumeRestoreId,
      });
      this.backupLastRestore.set(result);
      const report = result.report.firestore;
      this.toast.show(`Phục hồi xong: thêm ${report.created} mục dữ liệu, tạo lại ${result.report.drive.recreated} tệp/thư mục Google Drive và phục hồi ${result.report.auth.imported} tài khoản.`, result.success ? 'success' : 'error');
      await this.refreshBackupList(false);
    } catch (error) {
      this.toast.show(this.backupErrorMessage(error), 'error');
    } finally {
      this.backupBusy.set('idle');
    }
  }

  async resumeMissingRestore() {
    const checkpoint = this.resumableRestoreCheckpoint();
    if (checkpoint) await this.recoverMissingFromSelectedBackup(checkpoint.restoreId);
  }

  backupBusyLabel(): string {
    switch (this.backupBusy()) {
      case 'oauth': return 'Đang mở xác thực Google Drive...';
      case 'status': return 'Đang kiểm tra cấu hình...';
      case 'list': return 'Đang đọc danh sách bản sao lưu...';
      case 'create': return 'Đang tạo bản sao lưu toàn diện...';
      case 'verify': return 'Đang kiểm tra tính toàn vẹn...';
      case 'dry-run': return 'Đang đối chiếu, chưa ghi dữ liệu...';
      case 'restore': return 'Đang phục hồi an toàn...';
      default: return '';
    }
  }

  backupDate(value?: string | null): string {
    if (!value) return 'Chưa ghi nhận';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? 'Chưa ghi nhận' : date.toLocaleString('vi-VN');
  }

  backupStatusLabel(status: string): string {
    switch (status) {
      case 'COMPLETED': return 'Hoàn tất';
      case 'COMPLETED_WITH_WARNINGS': return 'Hoàn tất, có cảnh báo';
      case 'FAILED': return 'Thất bại';
      case 'INVALID': return 'Không hợp lệ';
      default: return status;
    }
  }

  async savePrintConfig() {
      try {
          await this.state.savePrintConfig(this.printConfig());
          this.isPrintConfigDirty.set(false);
          this.toast.show('Đã lưu cấu hình in thành công.', 'success');
      } catch (e: any) {
          this.toast.show(`Không thể lưu cấu hình in: ${e?.message || e}`, 'error');
      }
  }
  async saveMaintenanceConfig() {
      const msg = this.maintenanceMessageLocal.value || 'Hệ thống đang được bảo trì. Vui lòng quay lại sau ít phút.';
      const scheduledVal = this.maintenanceScheduledTimeLocal.value || null;
      try {
        await this.state.saveMaintenanceConfig(this.maintenanceModeLocal(), msg, scheduledVal);
        this.isMaintenanceModeDirty.set(false);
        this.maintenanceMessageLocal.markAsPristine();
        this.maintenanceScheduledTimeLocal.markAsPristine();

        if (this.maintenanceModeLocal()) {
            this.toast.show('Đã BẬT chế độ bảo trì! Người dùng thông thường sẽ bị chặn.', 'info', true);
        } else if (scheduledVal) {
            const formatted = new Date(scheduledVal).toLocaleString('vi-VN');
            this.toast.show(`Đã hẹn giờ bảo trì vào lúc ${formatted}`, 'info');
        } else {
            this.toast.show('Đã cập nhật cấu hình bảo trì thành công!', 'success');
        }
      } catch (e: any) {
        this.toast.show(`Không thể lưu cấu hình bảo trì: ${e?.message || e}`, 'error');
      }
  }

  private pendingPreview?: RecyclePreview;
  private previewScope = '';

  private recycleScope() {
    return this.fb.APP_ID + '|' + this.auth.getDeltaCacheScope();
  }

  private resetPreview() {
    this.pendingPreview = undefined;
    this.previewScope = '';
    this.showRecycleBin.set(false);
    this.recycleItems.set([]);
    this.selectedRecycleItem.set(null);
  }

  private async verifyPreview(items: RecycleItem[]) {
    const current = () => this.canManageRecycleBin() && this.showRecycleBin() && this.previewScope === this.recycleScope()
      && items.every(item => this.recycleItems().includes(item));
    const allowed = await canProceedWithRecycle(this.fb.db, 'artifacts/' + this.fb.APP_ID, items, current);
    if (!allowed) this.toast.show('Dữ liệu đã thay đổi hoặc còn tham chiếu. Hãy kiểm tra lại Thùng rác.', 'error');
    return allowed;
  }

  async openRecycleBin() {
      if (this.isRecycling() || !this.canManageRecycleBin()) return;
      const scope = this.recycleScope();
      const preview = this.pendingPreview?.scope === scope ? this.pendingPreview : new RecyclePreview(scope);
      this.pendingPreview = preview;
      this.previewScope = '';
      this.isRecycling.set(true);
      this.showRecycleBin.set(true);
      this.recycleItems.set([]);
      this.selectedRecycleItem.set(null);
      const current = () => this.pendingPreview === preview && this.showRecycleBin() && this.recycleScope() === scope;
      try {
          const rows = await preview.load(async (name, field, value, after) => {
              const path = 'artifacts/' + this.fb.APP_ID + '/' + name;
              const snap = await getDocsFromServer(query(collection(this.fb.db, path),
                  where(field, '==', value), orderBy(documentId()), ...(after ? [startAfter(after)] : []), limit(100)));
              this.readMonitor?.record?.('getDocs', path, snap.size, { phase: 'batch' });
              return snap.docs.map(row => ({ id: row.id, data: row.data() }));
          }, current);
          if (!current()) return;
          this.previewScope = scope;
          this.pendingPreview = undefined;
          const results: RecycleItem[] = [];
          for (const { type, id, data } of rows) {
              results.push({
                  type, id, name: String(data['name'] || ''),
                  lastUpdated: data['lastUpdated'] || null,
                  data,
              });
          }
          results.sort((a, b) => (b.lastUpdated?.toMillis?.() || 0) - (a.lastUpdated?.toMillis?.() || 0));
          this.recycleItems.set(results);
          this.selectedRecycleItem.set(results[0] || null);
      } catch (e) {
          console.error("Lỗi khi tải dữ liệu thùng rác:", e);
          this.toast.show('Không thể tải dữ liệu thùng rác. Vui lòng thử lại hoặc liên hệ quản trị viên.', 'error');
      } finally {
          this.isRecycling.set(false);
      }
  }

  recycleItemKey(item: RecycleItem): string {
      return `${item.type}:${item.id}`;
  }

  recycleTypeLabel(item: RecycleItem): string {
      return item.type === 'inventory' ? 'Hóa chất trong kho' : 'Chất chuẩn đối chiếu';
  }

  selectRecycleItem(item: RecycleItem): void {
      this.selectedRecycleItem.set(item);
  }

  recycleDetailEntries(item: RecycleItem): { key: string; value: string }[] {
      return this.recycleDisplayEntries(item);
  }

  /**
   * Hiển thị dữ liệu thùng rác theo ngữ nghĩa nghiệp vụ.
   * Không render trực tiếp object Firestore vì người quản trị cần thấy thông tin
   * của bản ghi (tên, mã, tồn kho, hạn dùng...) thay vì tên field kỹ thuật.
   */
  recycleDisplayEntries(item: RecycleItem): { key: string; value: string }[] {
      const data = item.data || {};
      const entries: { key: string; value: string }[] = [];

      const field = (...keys: string[]) => keys.map(key => data[key]).find(value => value !== undefined && value !== null && value !== '');

      const add = (key: string, value: any) => {
          if (value !== undefined && value !== null && value !== '') {
              entries.push({ key, value: this.formatRecycleFieldValue(value) });
          }
      };

      if (item.type === 'inventory') {
          add('Tên hóa chất / vật tư', field('name'));
          add('Mã vật tư', field('code', 'ref_code', 'itemCode'));
          add('Số lô', field('lotNumber', 'lot', 'batch'));
          add('Số lượng tồn', field('stock'));
          add('Đơn vị tính', field('unit'));
          add('Ngày hết hạn', field('expiryDate', 'expiry'));
          add('Vị trí lưu trữ', field('location'));
          add('Nhà cung cấp', field('supplier', 'vendor'));
          add('Ghi chú', field('note', 'notes'));
      } else {
          add('Tên chất chuẩn', field('name'));
          add('Mã chất chuẩn', field('code', 'internalId', 'standardCode'));
          add('Số CAS', field('cas', 'casNumber'));
          add('Hãng sản xuất', field('manufacturer', 'brand'));
          add('Số lô', field('lotNumber', 'lot', 'batch'));
          add('Nồng độ', field('concentration'));
          add('Đơn vị nồng độ', field('concentrationUnit'));
          add('Ngày hết hạn', field('expiryDate', 'expiry'));
          add('Ghi chú', field('note', 'notes'));
      }

      add('Người xóa', field('deletedBy', '_deletedBy'));
      add('Thời điểm xóa', field('deletedAt', '_deletedAt'));
      add('Cập nhật gần nhất', field('lastUpdated'));

      return entries.length ? entries : [{ key: 'Thông tin', value: 'Không có dữ liệu hiển thị.' }];
  }

  formatRecycleTimestamp(value: any): string {
      if (!value) return 'Không có';
      try {
          const date = typeof value?.toDate === 'function' ? value.toDate() : new Date(value);
          if (!Number.isNaN(date.getTime())) return date.toLocaleString('vi-VN');
      } catch {
          // Fall through to the raw value when the stored value is not date-like.
      }
      return this.formatRecycleFieldValue(value);
  }

  private formatRecycleFieldValue(value: any): string {
      const normalized = this.normalizeRecycleValue(value);
      if (typeof normalized === 'string') return normalized || '""';
      if (normalized === undefined) return 'undefined';
      return JSON.stringify(normalized, null, 2);
  }

  private normalizeRecycleValue(value: any): any {
      if (value === null || value === undefined || typeof value !== 'object') return value;
      if (value instanceof Date) return value.toISOString();

      if (typeof value?.toDate === 'function') {
          try {
              const timestamp: Record<string, any> = { date: value.toDate().toISOString() };
              if (typeof value.seconds === 'number') timestamp['seconds'] = value.seconds;
              if (typeof value.nanoseconds === 'number') timestamp['nanoseconds'] = value.nanoseconds;
              return timestamp;
          } catch {
              // Continue with normal object serialization below.
          }
      }

      if (Array.isArray(value)) return value.map(entry => this.normalizeRecycleValue(entry));

      return Object.fromEntries(
          Object.entries(value).map(([key, entry]) => [key, this.normalizeRecycleValue(entry)])
      );
  }

  private recycleDocumentPath(item: RecycleItem): string {
      return item.type === 'inventory'
          ? `artifacts/${this.fb.APP_ID}/inventory/${item.id}`
          : `artifacts/${this.fb.APP_ID}/reference_standards/${item.id}`;
  }

  private needsCodeRecallBeforePermanentDeletion(item: RecycleItem): boolean {
      if (item.type !== 'standard') return false;
      const code = item.data['internal_id'];
      const lifecycle = item.data['lifecycle_status'] || 'ACTIVE';
      return code !== undefined && code !== null && code !== '' && code !== 'SDHET' &&
          lifecycle !== 'RELEASED' && lifecycle !== 'CLOSED';
  }

  private removeRecycleItemFromState(item: RecycleItem): void {
      const nextItems = this.recycleItems().filter(entry => this.recycleItemKey(entry) !== this.recycleItemKey(item));
      this.recycleItems.set(nextItems);

      if (this.selectedRecycleItem() && this.recycleItemKey(this.selectedRecycleItem()!) === this.recycleItemKey(item)) {
          this.selectedRecycleItem.set(nextItems[0] || null);
      }
  }

  async saveShowLockedFeaturesConfig() {
      try {
        await this.state.saveShowLockedFeaturesConfig(this.showLockedFeaturesLocal());
        this.isShowLockedFeaturesDirty.set(false);
        this.toast.show(
          this.showLockedFeaturesLocal()
            ? 'Đã BẬT chế độ hiển thị tính năng bị khóa (🔒) cho toàn hệ thống!'
            : 'Đã TẮT chế độ hiển thị tính năng bị khóa (quay lại chế độ ẩn mặc định).',
          'info'
        );
      } catch (e: any) {
        this.toast.show(`Không thể lưu cấu hình hiển thị tính năng khóa: ${e?.message || e}`, 'error');
      }
  }

  clearScheduledTime() {
      this.maintenanceScheduledTimeLocal.setValue('');
      this.maintenanceScheduledTimeLocal.markAsDirty();
      this.toast.show('Đã xóa thời gian hẹn giờ bảo trì. Nhấn Lưu để áp dụng.', 'info');
  }

  async restoreRecycleItem(item: RecycleItem) {
      if (!await this.confirmationService.confirm({ message: `Bạn muốn khôi phục dữ liệu: ${item.name}?`, confirmText: 'Khôi phục' })) return;
      this.isRecycling.set(true);
      try {
          if (item.type === 'inventory') {
              await this.inventoryService.restoreItem(item.id);
          } else {
              await this.standardService.restoreStandard(item.id, item.name);
          }
          this.toast.show('Đã khôi phục thành công!');
          this.removeRecycleItemFromState(item);

          if (item.type === 'inventory') await this.fb.updateMetadata('inventory');
          if (item.type === 'standard') await this.fb.updateMetadata('standards');
      } catch (e) {
          console.error(e);
          this.toast.show('Lỗi khi khôi phục.', 'error');
      } finally {
          this.isRecycling.set(false);
      }
  }

  async permanentlyDeleteRecycleItem(item: RecycleItem) {
      if (this.needsCodeRecallBeforePermanentDeletion(item)) {
          this.toast.show(`Chất chuẩn “${item.name || item.id}” chưa kết thúc vòng đời mã. Hãy đồng bộ mã (nếu cần) và thu hồi mã chuẩn đã ẩn trước khi xóa vĩnh viễn.`, 'error');
          return;
      }
      if (!await this.confirmationService.confirm({
        title: 'Xóa vĩnh viễn bản ghi',
        message: `Bạn đang xóa vĩnh viễn “${item.name || item.id}” (${this.recycleTypeLabel(item)}). Thao tác này KHÔNG THỂ PHỤC HỒI.`,
        confirmText: 'XÓA VĨNH VIỄN',
        isDangerous: true,
        requiredText: 'XAC NHAN XOA',
      })) return;
      if (this.isRecycling() || !this.canManageRecycleBin()) return;

      this.isRecycling.set(true);
      try {
          if (!await this.verifyPreview([item])) return;
          await deleteDoc(doc(this.fb.db, this.recycleDocumentPath(item)));
          await this.fb.adminForceSyncCache();
          if (item.type === 'inventory') await this.fb.updateMetadata('inventory');
          if (item.type === 'standard') await this.fb.updateMetadata('standards');

          this.removeRecycleItemFromState(item);
          this.toast.show(`Đã xóa vĩnh viễn “${item.name || item.id}”.`, 'success');
      } catch (e) {
          console.error(e);
          this.toast.show('Không thể xóa vĩnh viễn bản ghi.', 'error');
      } finally {
          this.isRecycling.set(false);
      }
  }

  async emptyRecycleBin() {
      const items = [...this.recycleItems()];
      const awaitingRecall = items.filter(item => this.needsCodeRecallBeforePermanentDeletion(item));
      if (awaitingRecall.length > 0) {
          this.toast.show(`Có ${awaitingRecall.length} chất chuẩn đã ẩn chưa kết thúc vòng đời mã. Hãy đồng bộ và thu hồi mã trước khi dọn Thùng rác.`, 'error');
          return;
      }
      if (!await this.confirmationService.confirm({
        title: 'Xóa vĩnh viễn dữ liệu trong Thùng rác',
        message: `Thao tác này KHÔNG THỂ PHỤC HỒI. ${this.recycleItems().length} bản ghi sẽ bị xóa khỏi đám mây và hệ thống sẽ yêu cầu các thiết bị tải lại dữ liệu.`,
        confirmText: 'DỌN RÁC NGAY',
        isDangerous: true,
        requiredText: 'XAC NHAN XOA',
      })) return;
      if (this.isRecycling() || !this.canManageRecycleBin()) return;

      this.isRecycling.set(true);
      try {
          if (!await this.verifyPreview(items)) return;
          const BATCH_SIZE = 400;
          let batch = writeBatch(this.fb.db);
          let opCount = 0;

          for (const item of items) {
              if (opCount === 0 && (!this.canManageRecycleBin() || this.previewScope !== this.recycleScope()
                  || !this.showRecycleBin())) throw new Error('RECYCLE_SCOPE_CHANGED');
              batch.delete(doc(this.fb.db, this.recycleDocumentPath(item)));
              opCount++;

              if (opCount >= BATCH_SIZE) { await batch.commit(); batch = writeBatch(this.fb.db); opCount = 0; }
          }
          if (opCount > 0) await batch.commit();

          await this.fb.adminForceSyncCache();

          this.toast.show('Đã xóa vĩnh viễn rác và phát tín hiệu F5.');
          this.recycleItems.set([]);
          this.selectedRecycleItem.set(null);
          setTimeout(() => this.showRecycleBin.set(false), 500);

      } catch (e) {
          console.error(e);
          this.toast.show('Lỗi dọn rác.', 'error');
      } finally {
          this.isRecycling.set(false);
      }
  }

}
