import { Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { getAuth } from 'firebase/auth';
import { AuthService } from '../../../core/services/auth.service';
import { ConfirmationService } from '../../../core/services/confirmation.service';
import { ToastService } from '../../../core/services/toast.service';
import { AppButtonComponent } from '../../../shared/components/ui/button/button.component';
import { SettingsSectionComponent } from '../components/settings-section.component';

@Component({
  selector: 'app-account-privacy-settings',
  standalone: true,
  imports: [RouterLink, AppButtonComponent, SettingsSectionComponent],
  template: `
    <div class="space-y-5 fade-in">
      <app-settings-section
        title="Quyền riêng tư"
        description="Xem chính sách và cách thức hệ thống LIMS lưu trữ thông tin nhận dạng tài khoản."
        icon="fa-user-shield">
        <div class="space-y-3">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-100 dark:border-slate-700/50">
            <div>
              <div class="text-sm font-bold text-slate-800 dark:text-slate-200">Chính sách bảo mật dữ liệu</div>
              <div class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Tìm hiểu chi tiết về cam kết bảo vệ dữ liệu và quyền cá nhân của bạn.</div>
            </div>
            <a routerLink="/privacy-policy" class="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-xs font-bold text-fuchsia-600 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-fuchsia-300 dark:hover:bg-slate-700">
              <i class="fa-solid fa-arrow-up-right-from-square" aria-hidden="true"></i>Xem chính sách
            </a>
          </div>
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-100 dark:border-slate-700/50">
            <div>
              <div class="text-sm font-bold text-slate-800 dark:text-slate-200">Điều khoản sử dụng</div>
              <div class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Xem quy định sử dụng tài khoản, dữ liệu và các dịch vụ liên kết.</div>
            </div>
            <a routerLink="/terms-of-service" class="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-xs font-bold text-fuchsia-600 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-fuchsia-300 dark:hover:bg-slate-700">
              <i class="fa-solid fa-arrow-up-right-from-square" aria-hidden="true"></i>Xem điều khoản
            </a>
          </div>
        </div>
      </app-settings-section>

      <app-settings-section
        title="Vùng thao tác nhạy cảm"
        description="Ẩn danh hóa email, ảnh đại diện, gỡ liên kết đăng nhập và vô hiệu hóa quyền truy cập tài khoản. Tên hiển thị và mã tài khoản được giữ cho nhật ký truy vết."
        icon="fa-triangle-exclamation"
        variant="danger">
        <div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between p-2">
          <div class="max-w-xl text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            Thao tác này sẽ thay email chính bằng địa chỉ kỹ thuật, xóa ảnh đại diện và mã nhận thông báo đẩy trên mọi thiết bị, gỡ phương thức đăng nhập liên kết, thu hồi toàn bộ phiên và vô hiệu hóa tài khoản. Tên hiển thị, mã tài khoản, nhật ký nghiệp vụ và bản sao lưu lịch sử vẫn được giữ cho mục đích kiểm toán. Nếu cần xóa dữ liệu còn lưu khác, hãy liên hệ quản trị viên.
          </div>
          <app-button variant="danger" [loading]="anonymizing()" (click)="anonymizeAccount()">
            <i class="fa-solid fa-user-slash" aria-hidden="true"></i>Ẩn danh hóa tài khoản
          </app-button>
        </div>
      </app-settings-section>
    </div>
  `,
})
export class AccountPrivacySettingsComponent {
  private readonly auth = inject(AuthService);
  private readonly confirmation = inject(ConfirmationService);
  private readonly toast = inject(ToastService);
  readonly anonymizing = signal(false);

  async anonymizeAccount(): Promise<void> {
    if (this.anonymizing()) return;
    const confirmed = await this.confirmation.confirm({
      message: 'Email chính, ảnh đại diện và mã thông báo đẩy trên mọi thiết bị sẽ bị xóa; các phiên đăng nhập sẽ bị thu hồi và tài khoản sẽ bị vô hiệu hóa (không thể đăng nhập lại). Tên hiển thị và mã tài khoản vẫn được giữ trong nhật ký truy vết. Tiếp tục?',
      confirmText: 'Ẩn danh hóa tài khoản',
      isDangerous: true,
    });
    if (!confirmed) return;

    this.anonymizing.set(true);
    try {
      const user = getAuth().currentUser;
      if (!user) throw new Error('Chưa đăng nhập');
      const idToken = await user.getIdToken();
      const response = await fetch('/api/account/delete-request', {
        method: 'POST',
        headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' },
      });
      if (!response.ok) {
        const body = await response.json();
        throw new Error(body.error || 'Lỗi máy chủ');
      }
      try {
        localStorage.removeItem('lims_fcm_token');
      } catch { /* ignore storage restrictions */ }
      const result = await response.json();
      if (result.sessionsRevoked === false || result.providersUnlinked === false) {
        this.toast.show('Tài khoản đã bị vô hiệu hóa. Một số bước thu hồi phiên hoặc gỡ liên kết chưa hoàn tất; vui lòng liên hệ quản trị viên.', 'warning', true);
      } else {
        this.toast.show('Đã ẩn danh hóa và vô hiệu hóa tài khoản.', 'success');
      }
      await this.auth.logout();
    } catch (error: any) {
      console.error('[AccountPrivacy] Không thể lưu thay đổi:', error);
      this.toast.show('Không thể lưu thay đổi. Vui lòng thử lại.', 'error');
    } finally {
      this.anonymizing.set(false);
    }
  }
}
