import { Component, HostListener, Input, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';

type OsType = 'ios' | 'mac_safari' | 'android' | 'desktop';
interface InstallPrompt extends Event {
  prompt(): Promise<unknown>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

@Component({
  selector: 'app-pwa-install-prompt',
  standalone: true,
  imports: [CommonModule],
  template: `
    @if (!isStandalone()) {
      @if (menuTile) {
        <button
          type="button"
          (click)="triggerInstall(guide)"
          class="flex flex-col items-center gap-1.5 group active:scale-90 transition-transform relative"
          [attr.aria-label]="deferredPrompt ? 'Cài ứng dụng LIMS' : 'Hướng dẫn cài đặt ứng dụng LIMS'">
          <span class="w-14 h-14 rounded-2xl flex items-center justify-center text-xl transition-all border bg-gradient-to-tr shadow-sm from-teal-500/15 to-cyan-500/15 text-teal-600 dark:text-teal-400 border-teal-200/50 dark:border-teal-800/30">
            <i class="fa-solid fa-download" aria-hidden="true"></i>
          </span>
          <span class="text-[10px] font-bold text-center leading-tight px-0.5 text-slate-500 dark:text-slate-400">Cài ứng dụng</span>
        </button>
      } @else {
        <div class="w-full">
            <button type="button" (click)="triggerInstall(guide)" class="w-full flex items-center justify-between gap-2 min-h-[44px] px-3 py-2 rounded-xl bg-[var(--soft-ui-panel-subtle)] hover:bg-slate-100/90 dark:hover:bg-slate-800/80 text-gray-700 dark:text-slate-200 font-semibold text-xs transition-colors border border-[var(--soft-ui-border)] cursor-pointer focus-visible:ring-2 focus-visible:ring-fuchsia-500 focus-visible:outline-none">
                <span class="inline-flex items-center gap-2">
                  <i class="fa-solid fa-download text-slate-400 dark:text-slate-500 text-[12px]" aria-hidden="true"></i>
                  <span>{{ deferredPrompt ? 'Cài đặt ứng dụng' : 'Hướng dẫn cài đặt ứng dụng' }}</span>
                </span>
                <i class="fa-solid fa-chevron-right text-[10px] text-slate-400" aria-hidden="true"></i>
            </button>
        </div>
      }

      <dialog #guide aria-label="Hướng dẫn cài đặt ứng dụng"
              (click)="$event.target === guide && guide.close()"
              class="m-auto w-[calc(100%-2rem)] max-w-md max-h-[85dvh] overflow-y-auto rounded-2xl bg-[var(--soft-ui-panel)] text-slate-800 dark:text-slate-100 shadow-xl backdrop:bg-black/50">
        <div class="p-5 sm:p-6 text-left">
          <h2 class="text-base font-bold">Cài đặt LIMS NAFIQPM6</h2>
          <ol class="my-4 list-decimal pl-5 space-y-2 text-sm leading-relaxed">
            @switch (osType()) {
              @case ('ios') {
                <li>Mở trang này trong <strong>Safari</strong>.</li>
                <li>Chọn <strong>Chia sẻ</strong>, rồi chọn <strong>Thêm vào Màn hình chính</strong>.</li>
                <li>Bật <strong>Mở dưới dạng ứng dụng web</strong> nếu có, rồi chọn <strong>Thêm</strong>.</li>
              }
              @case ('android') {
                <li>Mở trang này trong <strong>Chrome</strong> và chọn trình đơn <strong>⋮</strong>.</li>
                <li>Chọn <strong>Cài đặt và tạo lối tắt → Cài đặt</strong> hoặc <strong>Thêm vào màn hình chính</strong>, tùy phiên bản Chrome.</li>
                <li>Xác nhận theo hướng dẫn trên màn hình.</li>
              }
              @case ('mac_safari') {
                <li>Trong Safari trên macOS Sonoma trở lên, chọn <strong>Chia sẻ → Thêm vào Dock</strong>.</li>
                <li>Kiểm tra tên ứng dụng và chọn <strong>Thêm</strong>.</li>
              }
              @default {
                <li>Mở trang này bằng <strong>Chrome</strong> hoặc <strong>Edge</strong>.</li>
                <li>Chọn biểu tượng cài đặt trên thanh địa chỉ, rồi chọn <strong>Cài đặt</strong>.</li>
              }
            }
          </ol>
          <p class="text-xs leading-relaxed text-slate-600 dark:text-slate-300">Nếu không thấy tùy chọn cài đặt, bạn vẫn có thể sử dụng LIMS trong trình duyệt.</p>
          <button type="button" (click)="guide.close()" class="mt-5 w-full min-h-[44px] rounded-xl bg-[var(--soft-ui-panel-subtle)] border border-[var(--soft-ui-border)] text-sm font-semibold cursor-pointer">Đã hiểu</button>
        </div>
      </dialog>
    }
  `,
  styles: [':host { display: contents; }']
})
export class PwaInstallPromptComponent implements OnInit {
  @Input() menuTile = false;

  osType = signal<OsType>('desktop');
  private prompting = false;
  isStandalone = signal(false);
  deferredPrompt: InstallPrompt | null = null;

  ngOnInit() {
    this.checkStandaloneMode();
    this.checkDeviceOS();
  }

  // Lắng nghe sự kiện cài đặt gốc của Chrome/Android/Desktop
  @HostListener('window:beforeinstallprompt', ['$event'])
  onBeforeInstallPrompt(e: Event) {
    e.preventDefault();
    this.deferredPrompt = e as InstallPrompt;
  }

  @HostListener('window:appinstalled')
  onAppInstalled() {
    this.deferredPrompt = null;
    this.isStandalone.set(true);
  }

  checkStandaloneMode() {
    // Nếu người dùng đang mở trang từ PWA App thì ẩn nút đi
    const isPwa = window.matchMedia('(display-mode: standalone)').matches || (window.navigator as any).standalone === true;
    this.isStandalone.set(isPwa);
  }

  checkDeviceOS() {
    const ua = window.navigator.userAgent.toLowerCase();
    if (/iphone|ipod|ipad/.test(ua) || (/macintosh/.test(ua) && navigator.maxTouchPoints > 1)) {
      this.osType.set('ios');
    } else if (/android/.test(ua)) {
      this.osType.set('android');
    } else if (/macintosh/.test(ua) && /version\/.*safari/.test(ua)) {
      this.osType.set('mac_safari');
    }
  }

  async triggerInstall(guide: HTMLDialogElement) {
    if (this.isStandalone() || this.prompting) return;
    this.checkStandaloneMode();
    if (this.isStandalone()) return;

    const request = this.deferredPrompt;
    if (request) {
      this.prompting = true;
      this.deferredPrompt = null;
      try {
        await request.prompt();
        await request.userChoice;
        return;
      } catch {
        // The browser may have invalidated the one-use prompt.
      } finally {
        this.prompting = false;
      }
    }
    if (guide.isConnected && !this.isStandalone()) guide.showModal();
  }
}
