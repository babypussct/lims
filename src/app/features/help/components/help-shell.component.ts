import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { StateService } from '../../../core/services/state.service';
import { LogoComponent } from '../../../shared/components/logo.component';
import { AppButtonComponent } from '../../../shared/components/ui/button/button.component';
import { AppPageHeaderComponent } from '../../../shared/components/ui/page-header/page-header.component';
import { HelpService } from '../services/help.service';

@Component({
  selector: 'app-help-shell',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, RouterLink, LogoComponent, AppButtonComponent, AppPageHeaderComponent],
  template: `
    <div
      [class]="help.isAuthenticated()
        ? 'w-full p-4 md:p-6'
        : 'min-h-screen w-full bg-[var(--soft-ui-app-bg)] text-[var(--soft-ui-text)] p-4 md:p-6 transition-colors duration-300'">
      <div class="mx-auto w-full max-w-6xl">
        @if (!help.isAuthenticated()) {
          <!-- Public shell header matching /privacy-policy & /terms-of-service -->
          <header class="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--soft-ui-border)] bg-[var(--soft-ui-panel)] px-4 py-3 shadow-soft-sm">
            <a routerLink="/help" class="flex items-center gap-3 min-w-0">
              <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--soft-ui-border)] bg-[var(--soft-ui-panel-subtle)] p-1">
                <app-logo size="32px"></app-logo>
              </div>
              <div class="min-w-0">
                <div class="text-sm sm:text-base font-black tracking-tight text-slate-800 dark:text-slate-100 leading-tight">
                  LIMS <span class="font-normal text-slate-400">NAFIQPM6</span>
                </div>
                <div class="text-[11px] font-semibold text-slate-500 dark:text-slate-400 truncate">
                  Trung tâm hướng dẫn sử dụng
                </div>
              </div>
            </a>

            <div class="flex items-center gap-2">
              <button
                type="button"
                (click)="state.toggleDarkMode()"
                [attr.aria-label]="state.darkMode() ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'"
                class="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--soft-ui-border)] bg-[var(--soft-ui-panel-subtle)] text-slate-500 dark:text-slate-300 hover:text-fuchsia-600 dark:hover:text-fuchsia-400 transition-colors cursor-pointer">
                <i
                  class="fa-solid text-xs"
                  [class.fa-sun]="state.darkMode()"
                  [class.text-amber-400]="state.darkMode()"
                  [class.fa-moon]="!state.darkMode()"
                  aria-hidden="true"></i>
              </button>

              <app-button variant="secondary" size="sm" (click)="goToLogin()">
                <i class="fa-solid fa-arrow-left" aria-hidden="true"></i> Về đăng nhập
              </app-button>
            </div>
          </header>
        } @else {
          <!-- Authenticated header: inherits transparent elevated workspace canvas -->
          <app-page-header
            class="mb-6 block shrink-0"
            [title]="pageTitle()"
            [subtitle]="pageSubtitle()"
            icon="fa-circle-question">
            @if (showBackToHelp()) {
              <app-button pageHeaderActions variant="secondary" size="sm" (click)="goToHelpHome()">
                <i class="fa-solid fa-arrow-left" aria-hidden="true"></i> Trung tâm hướng dẫn
              </app-button>
            }
          </app-page-header>
        }

        <ng-content />

        @if (!help.isAuthenticated()) {
          <footer class="mt-10 border-t border-[var(--soft-ui-border)] pt-5 text-center space-y-1">
            <nav aria-label="Liên kết công khai" class="flex flex-wrap items-center justify-center gap-x-1 sm:gap-x-2 text-xs">
              <a routerLink="/privacy-policy" class="inline-flex items-center min-h-[36px] px-1.5 font-semibold text-slate-600 dark:text-slate-300 hover:underline hover:text-fuchsia-600 dark:hover:text-fuchsia-400">Chính sách bảo mật</a>
              <span class="hidden sm:inline text-slate-300 dark:text-slate-600 select-none" aria-hidden="true">&bull;</span>
              <a routerLink="/terms-of-service" class="inline-flex items-center min-h-[36px] px-1.5 font-semibold text-slate-600 dark:text-slate-300 hover:underline hover:text-fuchsia-600 dark:hover:text-fuchsia-400">Điều khoản sử dụng</a>
              <span class="hidden sm:inline text-slate-300 dark:text-slate-600 select-none" aria-hidden="true">&bull;</span>
              <a routerLink="/" class="inline-flex items-center min-h-[36px] px-1.5 font-semibold text-slate-600 dark:text-slate-300 hover:underline hover:text-fuchsia-600 dark:hover:text-fuchsia-400">Đăng nhập</a>
            </nav>
            <p class="text-xs text-slate-500 dark:text-slate-400">&copy; {{ year }} NAFIQPM6 LIMS &bull; Thiết kế &amp; Phát triển bởi Otada &bull; Sử dụng nội bộ</p>
            <p class="text-[11px] text-slate-500/90 dark:text-slate-400/90">NAFIQPM6 Laboratory Information Management System Cloud &bull; <span class="whitespace-nowrap font-semibold text-slate-600 dark:text-slate-300">{{ state.systemVersion() }}</span></p>
          </footer>
        }
      </div>
    </div>
  `,
})
export class HelpShellComponent {
  readonly help = inject(HelpService);
  readonly state = inject(StateService);
  private readonly router = inject(Router);

  pageTitle = input('Trung tâm hướng dẫn sử dụng');
  pageSubtitle = input('Tìm hướng dẫn sử dụng LIMS NAFIQPM6.');
  showBackToHelp = input(false);

  readonly year = new Date().getFullYear();

  goToLogin(): void {
    void this.router.navigate(['/']);
  }

  goToHelpHome(): void {
    void this.router.navigate(['/help']);
  }
}
