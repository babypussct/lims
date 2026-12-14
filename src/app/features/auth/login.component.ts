import { Component, inject, signal, computed, OnInit, OnDestroy, ViewChild, ElementRef, HostListener } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthService, type DeviceMode } from '../../core/services/auth.service';
import { ToastService } from '../../core/services/toast.service';


import { PwaInstallPromptComponent } from '../../shared/components/pwa-install-prompt.component';
import { StateService } from '../../core/services/state.service';
import { ChangelogService } from '../../core/services/changelog.service';
import { LogoComponent } from '../../shared/components/logo.component';
import { ensureQrious } from '../../shared/utils/external-script-loader';
import { AppModalShellComponent } from '../../shared/components/ui/modal-shell/modal-shell.component';

type LoginMode = 'google' | 'password';
type QrSessionStatus = 'creating' | 'waiting' | 'scanned' | 'approved' | 'expired' | 'error';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, FormsModule, PwaInstallPromptComponent, LogoComponent, RouterLink, AppModalShellComponent],
  template: `
    @if (!auth.currentUser()) {
      <div class="min-h-[100dvh] w-full flex items-start sm:items-center justify-center overflow-x-hidden overflow-y-auto px-4 py-5 sm:py-8 relative font-sans selection:bg-fuchsia-500 selection:text-white bg-[var(--soft-ui-app-bg)] text-[var(--soft-ui-text)] login-safe-area">

        <!-- Calm Soft UI laboratory workstation background (static, subtle, no decorative motion) -->
        <div class="absolute inset-0 z-0 overflow-hidden pointer-events-none" aria-hidden="true">
          <div class="absolute inset-x-0 top-0 h-72 bg-gradient-to-b from-fuchsia-50/60 via-indigo-50/20 to-transparent dark:from-fuchsia-950/20 dark:via-indigo-950/10 dark:to-transparent"></div>
          <div class="login-lab-grid absolute inset-0 opacity-55 dark:opacity-35"></div>
        </div>

        <!-- Precision Bento Portal – Refined (1-col compact on <lg, 7/5 Bento on lg+) -->
        <div class="relative z-10 w-[calc(100vw-2rem)] sm:w-full min-w-0 max-w-[440px] lg:max-w-[960px] xl:max-w-[1020px] mx-auto my-auto">
          <div class="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-5 items-stretch min-w-0">

            <!-- BENTO PRIMARY TILE (7 cols on desktop): Auth Terminal -->
            <div class="lg:col-span-7 soft-ui-panel w-full min-w-0 max-w-full border border-[var(--soft-ui-border)] rounded-2xl overflow-hidden flex flex-col justify-between relative">

              <!-- Minimal 4px semantic accent strip reflecting selected device mode -->
              <div class="h-1 w-full transition-colors"
                   [class.bg-amber-400]="auth.isSharedDevice()"
                   [class.dark:bg-amber-500]="auth.isSharedDevice()"
                   [class.bg-gradient-soft]="auth.rememberSession()"
                   aria-hidden="true"></div>

              <!-- Main Auth Surface -->
              <div class="w-full min-w-0 max-w-full p-5 sm:p-8 flex-1 flex flex-col">
                <div class="w-full min-w-0">

                  <!-- Brand Identity Header -->
                  <div class="flex items-center justify-between gap-3 mb-5 sm:mb-6 relative z-10">
                    <div class="flex items-center gap-3.5 min-w-0">
                      <div class="w-14 h-14 rounded-2xl bg-[var(--soft-ui-panel-subtle)] border border-[var(--soft-ui-border)] shadow-soft-sm flex items-center justify-center shrink-0 p-1.5">
                        <app-logo size="46px"></app-logo>
                      </div>
                      <div class="min-w-0 text-left">
                        <h1 class="text-xl sm:text-2xl font-black text-gray-700 dark:text-slate-100 tracking-tight leading-tight">
                          LIMS <span class="font-normal text-slate-400 dark:text-slate-400">NAFIQPM6</span>
                        </h1>
                        <p class="text-slate-500 dark:text-slate-400 text-[13px] mt-0.5 font-medium leading-snug">
                          Hệ thống quản lý thông tin phòng thí nghiệm
                        </p>
                      </div>
                    </div>

                    <!-- Theme toggle -->
                    <button type="button"
                            (click)="state.toggleDarkMode()"
                            [attr.aria-label]="state.darkMode() ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'"
                            class="shrink-0 w-9 h-9 rounded-xl bg-[var(--soft-ui-panel-subtle)] border border-[var(--soft-ui-border)] flex items-center justify-center text-slate-500 dark:text-slate-300 hover:text-gray-700 dark:hover:text-white transition-colors cursor-pointer focus-visible:ring-2 focus-visible:ring-fuchsia-500 focus-visible:outline-none">
                      <i class="fa-solid text-xs"
                         [class.fa-sun]="state.darkMode()"
                         [class.text-amber-400]="state.darkMode()"
                         [class.fa-moon]="!state.darkMode()"
                         aria-hidden="true"></i>
                    </button>
                  </div>

                  <!-- CONTEXTUAL LOGOUT / ACCESS NOTIFICATION -->
                  @if (logoutBanner(); as banner) {
                    <div role="status"
                         aria-live="polite"
                         class="relative z-10 mb-5 p-3.5 rounded-2xl border text-[13px] font-medium flex gap-3 shadow-soft-sm"
                         [class.bg-amber-50/90]="banner.tone === 'warning'"
                         [class.dark:bg-amber-950/40]="banner.tone === 'warning'"
                         [class.border-amber-200]="banner.tone === 'warning'"
                         [class.dark:border-amber-900]="banner.tone === 'warning'"
                         [class.text-amber-900]="banner.tone === 'warning'"
                         [class.dark:text-amber-200]="banner.tone === 'warning'"
                         [class.bg-red-50/90]="banner.tone === 'danger'"
                         [class.dark:bg-red-950/40]="banner.tone === 'danger'"
                         [class.border-red-200]="banner.tone === 'danger'"
                         [class.dark:border-red-900]="banner.tone === 'danger'"
                         [class.text-red-900]="banner.tone === 'danger'"
                         [class.dark:text-red-200]="banner.tone === 'danger'"
                         [class.bg-emerald-50/90]="banner.tone === 'success'"
                         [class.dark:bg-emerald-950/35]="banner.tone === 'success'"
                         [class.border-emerald-200]="banner.tone === 'success'"
                         [class.dark:border-emerald-900]="banner.tone === 'success'"
                         [class.text-emerald-900]="banner.tone === 'success'"
                         [class.dark:text-emerald-200]="banner.tone === 'success'">
                      <div class="shrink-0 text-base mt-0.5"
                           [class.text-amber-600]="banner.tone === 'warning'"
                           [class.dark:text-amber-400]="banner.tone === 'warning'"
                           [class.text-red-600]="banner.tone === 'danger'"
                           [class.dark:text-red-400]="banner.tone === 'danger'"
                           [class.text-emerald-600]="banner.tone === 'success'"
                           [class.dark:text-emerald-400]="banner.tone === 'success'"
                           aria-hidden="true">
                        <i class="fa-solid" [class]="banner.icon"></i>
                      </div>
                      <div class="flex-1 text-left min-w-0">
                        <div class="font-bold mb-0.5">{{ banner.title }}</div>
                        <div class="text-[12px] leading-relaxed opacity-90">{{ banner.message }}</div>
                      </div>
                      <button type="button"
                              (click)="logoutReason.set(null)"
                              aria-label="Đóng thông báo"
                              class="shrink-0 self-start p-1 rounded-lg opacity-60 hover:opacity-100 transition cursor-pointer focus-visible:ring-2 focus-visible:ring-fuchsia-500 focus-visible:outline-none">
                        <i class="fa-solid fa-xmark" aria-hidden="true"></i>
                      </button>
                    </div>
                  }

                  <!-- TAB SWITCHER: ACCESSIBLE SOFT UI SEGMENTED TABLIST -->
                  <div role="tablist"
                       aria-label="Phương thức đăng nhập"
                       class="relative z-10 w-full min-w-0 overflow-hidden bg-slate-100/90 dark:bg-slate-800/80 p-1 rounded-2xl flex items-center mb-5 border border-slate-200/60 dark:border-slate-700/50 shadow-inner h-10 select-none">
                    <!-- Sliding highlight indicator -->
                    <div class="absolute top-1 bottom-1 rounded-xl bg-white dark:bg-slate-700 shadow-soft-sm transition-all duration-300 ease-out pointer-events-none"
                         [style.width]="'calc(50% - 4px)'"
                         [style.left]="mode() === 'google' ? '4px' : '50%'"
                         aria-hidden="true">
                    </div>

                    <button type="button"
                            role="tab"
                            id="login-tab-google"
                            aria-controls="login-panel-google"
                            [attr.aria-selected]="mode() === 'google'"
                            [attr.tabindex]="mode() === 'google' ? 0 : -1"
                            (click)="switchMode('google')"
                            (keydown)="handleModeKeyNav($event, 'google')"
                            class="flex-1 min-w-0 py-1.5 text-center text-xs font-bold transition-all relative z-10 cursor-pointer select-none rounded-xl focus-visible:ring-2 focus-visible:ring-fuchsia-500 focus-visible:outline-none"
                            [class.text-fuchsia-600]="mode() === 'google'"
                            [class.dark:text-fuchsia-400]="mode() === 'google'"
                            [class.text-slate-500]="mode() !== 'google'"
                            [class.dark:text-slate-400]="mode() !== 'google'">
                      <i class="fa-brands fa-google mr-1" aria-hidden="true"></i> Google
                    </button>
                    <button type="button"
                            role="tab"
                            id="login-tab-password"
                            aria-controls="login-panel-password"
                            [attr.aria-selected]="mode() === 'password'"
                            [attr.tabindex]="mode() === 'password' ? 0 : -1"
                            (click)="switchMode('password')"
                            (keydown)="handleModeKeyNav($event, 'password')"
                            class="flex-1 min-w-0 py-1.5 text-center text-xs font-bold transition-all relative z-10 cursor-pointer select-none rounded-xl focus-visible:ring-2 focus-visible:ring-fuchsia-500 focus-visible:outline-none"
                            [class.text-fuchsia-600]="mode() === 'password'"
                            [class.dark:text-fuchsia-400]="mode() === 'password'"
                            [class.text-slate-500]="mode() !== 'password'"
                            [class.dark:text-slate-400]="mode() !== 'password'">
                      <i class="fa-solid fa-shield-halved mr-1" aria-hidden="true"></i> Tài khoản
                    </button>
                  </div>

                  <!-- TEMPLATE: THIẾT BỊ ĐĂNG NHẬP (SINGLE UNIFIED RADIOGROUP - SOFT UI) -->
                  <ng-template #deviceModeSwitch>
                    <div class="relative z-10 select-none">
                      <div class="flex items-center justify-between gap-2 mb-2 px-0.5">
                        <span id="device-mode-heading" class="text-[12px] font-bold text-slate-600 dark:text-slate-300">
                          Thiết bị đăng nhập
                        </span>
                        <button type="button"
                                aria-label="Hướng dẫn bảo mật đăng nhập"
                                aria-controls="session-help"
                                [attr.aria-expanded]="showSessionHelp()"
                                (click)="showSessionHelp.set(true)"
                                class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg text-[11px] font-semibold text-slate-400 hover:text-fuchsia-600 dark:hover:text-fuchsia-400 hover:bg-slate-100/80 dark:hover:bg-slate-800/70 transition-colors cursor-pointer focus-visible:ring-2 focus-visible:ring-fuchsia-500 focus-visible:outline-none">
                          <i class="fa-regular fa-circle-question text-[12px]" aria-hidden="true"></i>
                          <span>Bảo mật đăng nhập</span>
                        </button>
                      </div>

                      <div role="radiogroup"
                           aria-labelledby="device-mode-heading"
                           aria-describedby="device-mode-caption"
                           class="relative w-full min-w-0 overflow-hidden bg-slate-100/90 dark:bg-slate-800/90 p-1 rounded-2xl border border-slate-200/70 dark:border-slate-700/60 inset-soft-well flex items-center h-11">

                        <!-- Sliding Highlight Thumb -->
                        <div class="absolute top-1 bottom-1 left-1 device-mode-thumb rounded-xl bg-white dark:bg-slate-700 thumb-transition pointer-events-none z-0 border"
                             [class.pill-thumb-amber]="auth.isSharedDevice()"
                             [class.border-amber-200/80]="auth.isSharedDevice()"
                             [class.dark:border-amber-600/50]="auth.isSharedDevice()"
                             [class.pill-thumb-fuchsia]="auth.rememberSession()"
                             [class.border-fuchsia-200/80]="auth.rememberSession()"
                             [class.dark:border-fuchsia-600/50]="auth.rememberSession()"
                             [style.transform]="auth.isSharedDevice() ? 'translateX(0)' : 'translateX(100%)'"
                             aria-hidden="true">
                        </div>

                        <!-- Option 1: Máy dùng chung (Default) -->
                        <button type="button"
                                role="radio"
                                id="device-mode-shared"
                                [attr.aria-checked]="auth.isSharedDevice()"
                                [attr.tabindex]="auth.isSharedDevice() ? 0 : -1"
                                (click)="selectDeviceMode('shared')"
                                (keydown)="handleDeviceModeKeyNav($event, 'shared')"
                                class="device-mode-option flex-1 py-1.5 px-2 sm:px-3 rounded-xl flex items-center justify-center gap-1.5 sm:gap-2 text-xs font-bold transition-colors relative z-10 cursor-pointer min-w-0 focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:outline-none"
                                [class.text-amber-800]="auth.isSharedDevice()"
                                [class.dark:text-amber-300]="auth.isSharedDevice()"
                                [class.text-slate-500]="!auth.isSharedDevice()"
                                [class.dark:text-slate-400]="!auth.isSharedDevice()"
                                [class.hover:text-slate-700]="!auth.isSharedDevice()"
                                [class.dark:hover:text-slate-300]="!auth.isSharedDevice()">
                          <div class="device-mode-icon w-6 h-6 rounded-lg flex items-center justify-center shrink-0 transition-colors"
                               [class.bg-amber-100]="auth.isSharedDevice()"
                               [class.dark:bg-amber-950/70]="auth.isSharedDevice()"
                               [class.bg-transparent]="!auth.isSharedDevice()">
                            <i class="fa-solid fa-users text-[12px]"
                               [class.text-amber-600]="auth.isSharedDevice()"
                               [class.dark:text-amber-400]="auth.isSharedDevice()"
                               [class.text-slate-400]="!auth.isSharedDevice()"
                               [class.dark:text-slate-500]="!auth.isSharedDevice()"
                               aria-hidden="true"></i>
                          </div>
                          <span class="device-mode-option-label tracking-tight">Máy dùng chung</span>
                        </button>

                        <!-- Option 2: Máy cá nhân -->
                        <button type="button"
                                role="radio"
                                id="device-mode-personal"
                                [attr.aria-checked]="auth.rememberSession()"
                                [attr.tabindex]="auth.rememberSession() ? 0 : -1"
                                (click)="selectDeviceMode('personal')"
                                (keydown)="handleDeviceModeKeyNav($event, 'personal')"
                                class="device-mode-option flex-1 py-1.5 px-2 sm:px-3 rounded-xl flex items-center justify-center gap-1.5 sm:gap-2 text-xs font-bold transition-colors relative z-10 cursor-pointer min-w-0 focus-visible:ring-2 focus-visible:ring-fuchsia-500 focus-visible:outline-none"
                                [class.text-fuchsia-700]="auth.rememberSession()"
                                [class.dark:text-fuchsia-300]="auth.rememberSession()"
                                [class.text-slate-500]="!auth.rememberSession()"
                                [class.dark:text-slate-400]="!auth.rememberSession()"
                                [class.hover:text-slate-700]="!auth.rememberSession()"
                                [class.dark:hover:text-slate-300]="!auth.rememberSession()">
                          <div class="device-mode-icon w-6 h-6 rounded-lg flex items-center justify-center shrink-0 transition-colors"
                               [class.bg-fuchsia-100]="auth.rememberSession()"
                               [class.dark:bg-fuchsia-950/70]="auth.rememberSession()"
                               [class.bg-transparent]="!auth.rememberSession()">
                            <i class="fa-solid fa-user-lock text-[12px]"
                               [class.text-fuchsia-600]="auth.rememberSession()"
                               [class.dark:text-fuchsia-400]="auth.rememberSession()"
                               [class.text-slate-400]="!auth.rememberSession()"
                               [class.dark:text-slate-500]="!auth.rememberSession()"
                               aria-hidden="true"></i>
                          </div>
                          <span class="device-mode-option-label tracking-tight">Máy cá nhân</span>
                        </button>
                      </div>

                      <!-- Concise, Accurate Policy Caption (synced with IdleTimeoutService) -->
                      <div id="device-mode-caption"
                           aria-live="polite"
                           class="mt-2 px-1 flex items-start gap-2 text-[12px] leading-relaxed text-left">
                        @if (auth.isSharedDevice()) {
                          <i class="fa-solid mt-0.5 text-[11px] shrink-0 text-amber-600 dark:text-amber-400"
                             [class.fa-clock-rotate-left]="!isMobileIdleExempt()"
                             [class.fa-circle-info]="isMobileIdleExempt()"
                             aria-hidden="true"></i>
                          <span class="text-slate-600 dark:text-slate-300">
                            @if (!isMobileIdleExempt()) {
                              Tự đăng xuất sau <strong class="text-amber-800 dark:text-amber-300">30 phút không hoạt động</strong> trên máy tính.
                            } @else {
                              Hãy đăng xuất sau khi sử dụng thiết bị dùng chung.
                            }
                          </span>
                        } @else {
                          <i class="fa-solid fa-lock mt-0.5 text-[11px] shrink-0 text-fuchsia-600 dark:text-fuchsia-400" aria-hidden="true"></i>
                          <span class="text-slate-600 dark:text-slate-300">
                            Duy trì đăng nhập khi mở lại trình duyệt. Chỉ chọn trên thiết bị của bạn.
                          </span>
                        }
                      </div>
                    </div>
                  </ng-template>

                  <!-- TABPANEL: GOOGLE (PRIMARY) -->
                  @if (mode() === 'google') {
                    <div id="login-panel-google" role="tabpanel" aria-labelledby="login-tab-google" class="relative z-10 space-y-5">

                      <button type="button" (click)="loginGoogle()" [disabled]="isLoading()"
                              class="w-full min-h-[50px] py-3.5 px-4 bg-gradient-soft hover:opacity-95 text-white rounded-xl font-bold text-[15px] shadow-[0_6px_16px_-4px_rgba(203,12,159,0.38)] hover:shadow-[0_10px_22px_-6px_rgba(203,12,159,0.48)] hover:-translate-y-px transition-all flex items-center justify-center gap-3 active:scale-[0.99] disabled:opacity-70 disabled:cursor-not-allowed disabled:transform-none cursor-pointer focus-visible:ring-2 focus-visible:ring-fuchsia-500 focus-visible:ring-offset-2 focus-visible:outline-none">
                        @if (isGoogleLoading()) {
                          <i class="fa-solid fa-spinner fa-spin text-white/90" aria-hidden="true"></i>
                          <span>Đang chuyển đến Google…</span>
                        } @else {
                          <span class="w-7 h-7 rounded-lg bg-white flex items-center justify-center shrink-0 shadow-sm" aria-hidden="true">
                            <i class="fa-brands fa-google text-red-500 text-[14px]"></i>
                          </span>
                          <span>Đăng nhập bằng Google</span>
                        }
                      </button>

                      @if (errorMsg() || auth.googleRedirectError()) {
                        <div role="alert" aria-live="polite" class="px-4 py-3 rounded-xl bg-red-50/90 dark:bg-red-950/35 border border-red-200/80 dark:border-red-900/60 text-red-700 dark:text-red-300 text-[13px] font-medium flex items-center gap-2.5 animate-shake">
                          <i class="fa-solid fa-circle-exclamation text-red-500 shrink-0" aria-hidden="true"></i>
                          <span>{{ errorMsg() || auth.googleRedirectError() }}</span>
                        </div>
                      }

                      @if (auth.pendingGoogleLinkEmail()) {
                        <div class="p-4 rounded-2xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 text-left">
                          <div class="text-xs font-bold text-amber-900 dark:text-amber-200 mb-1">Liên kết tài khoản Google</div>
                          <p class="text-[12px] text-amber-800 dark:text-amber-300 leading-relaxed mb-3">
                            Email <strong>{{ auth.pendingGoogleLinkEmail() }}</strong> đã được đăng ký trên LIMS. Nhập mật khẩu LIMS để liên kết với tài khoản Google của bạn.
                          </p>
                          <input type="password" [(ngModel)]="pendingLinkPassword" (keyup.enter)="linkGoogleAccount()"
                                 class="w-full px-3.5 py-2.5 rounded-xl border border-amber-200 dark:border-amber-800 bg-white dark:bg-slate-900/70 text-base sm:text-sm outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20"
                                 placeholder="Nhập mật khẩu LIMS hiện tại" [disabled]="isLinkLoading()" autocomplete="current-password">
                          <button type="button" (click)="linkGoogleAccount()" [disabled]="isLinkLoading()"
                                  class="w-full mt-2.5 min-h-[42px] py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer">
                            @if (isLinkLoading()) { <i class="fa-solid fa-circle-notch fa-spin" aria-hidden="true"></i> Đang liên kết… }
                            @else { <i class="fa-solid fa-link" aria-hidden="true"></i> Xác nhận liên kết }
                          </button>
                        </div>
                      }
                    </div>
                  }

                  <!-- TABPANEL: PASSWORD -->
                  @if (mode() === 'password') {
                    <div id="login-panel-password" role="tabpanel" aria-labelledby="login-tab-password" class="relative z-10">
                      <div class="space-y-4">
                        <div class="group">
                          <label for="login-email" class="block text-[12px] font-bold text-slate-600 dark:text-slate-300 mb-1.5">Email hoặc tên đăng nhập</label>
                          <div class="relative">
                            <div class="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
                              <i class="fa-regular fa-user text-slate-400 group-focus-within:text-fuchsia-500 transition-colors" aria-hidden="true"></i>
                            </div>
                            <input id="login-email" name="email" type="text" [(ngModel)]="email" (keyup.enter)="login()"
                                   autocomplete="username"
                                   class="w-full pl-10 pr-24 py-3 bg-[var(--soft-ui-panel-subtle)] border border-slate-200/90 dark:border-slate-700/70 rounded-xl text-base sm:text-sm font-semibold text-gray-700 dark:text-slate-100 outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-fuchsia-400 dark:focus:border-fuchsia-500 focus:ring-4 focus:ring-fuchsia-500/10 transition-all shadow-soft-sm placeholder:font-normal placeholder:text-slate-400 dark:placeholder:text-slate-500"
                                   [class.border-red-400]="errorMsg()"
                                   [class.bg-red-50]="errorMsg()"
                                   placeholder="Nhập email hoặc tên đăng nhập"
                                   [disabled]="isLoading()">

                            @if (!email.includes('@')) {
                              <span class="absolute right-3.5 top-3 text-slate-400 font-medium text-sm pointer-events-none select-none tracking-tight">
                                &#64;lims.com
                              </span>
                            }
                          </div>
                        </div>

                        <div class="group">
                          <div class="flex justify-between items-center mb-1.5">
                            <label for="login-password" class="block text-[12px] font-bold text-slate-600 dark:text-slate-300">Mật khẩu</label>
                            <button type="button" (click)="auth.openForgotPassword()"
                                    class="inline-flex items-center text-[12px] font-bold text-fuchsia-600 dark:text-fuchsia-400 hover:underline rounded focus-visible:ring-2 focus-visible:ring-fuchsia-500 focus-visible:outline-none">
                              Quên mật khẩu?
                            </button>
                          </div>
                          <div class="relative">
                            <div class="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
                              <i class="fa-solid fa-lock text-slate-400 group-focus-within:text-fuchsia-500 transition-colors" aria-hidden="true"></i>
                            </div>
                            <input id="login-password" name="password" [type]="showPassword() ? 'text' : 'password'" [(ngModel)]="password" (keyup.enter)="login()"
                                   autocomplete="current-password"
                                   class="w-full pl-10 pr-12 py-3 bg-[var(--soft-ui-panel-subtle)] border border-slate-200/90 dark:border-slate-700/70 rounded-xl text-base sm:text-sm font-semibold text-gray-700 dark:text-slate-100 outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-fuchsia-400 dark:focus:border-fuchsia-500 focus:ring-4 focus:ring-fuchsia-500/10 transition-all shadow-soft-sm placeholder:font-normal placeholder:text-slate-400 dark:placeholder:text-slate-500"
                                   [class.border-red-400]="errorMsg()"
                                   [class.bg-red-50]="errorMsg()"
                                   placeholder="••••••••"
                                   [disabled]="isLoading()">
                            <button type="button"
                                    (click)="showPassword.set(!showPassword())"
                                    [attr.aria-label]="showPassword() ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'"
                                    [attr.aria-pressed]="showPassword()"
                                    class="absolute inset-y-0 right-0 min-w-[44px] px-3.5 flex items-center justify-center text-slate-400 hover:text-fuchsia-600 dark:hover:text-fuchsia-400 transition-colors rounded-r-xl focus-visible:ring-2 focus-visible:ring-fuchsia-500 focus-visible:outline-none">
                              <i class="fa-solid" [class.fa-eye]="!showPassword()" [class.fa-eye-slash]="showPassword()" aria-hidden="true"></i>
                            </button>
                          </div>
                        </div>

                        @if (errorMsg()) {
                          <div role="alert" aria-live="polite" class="px-4 py-3 rounded-xl bg-red-50/90 dark:bg-red-950/35 border border-red-200/80 dark:border-red-900/60 text-red-700 dark:text-red-300 text-[13px] font-medium flex items-center gap-2.5 animate-shake">
                            <i class="fa-solid fa-circle-exclamation text-red-500 shrink-0" aria-hidden="true"></i>
                            <span>{{ errorMsg() }}</span>
                          </div>
                        }


                        <button type="button" (click)="login()" [disabled]="isLoading()"
                                class="w-full min-h-[50px] py-3.5 bg-gradient-soft hover:opacity-95 text-white rounded-xl font-bold text-[15px] shadow-[0_6px_16px_-4px_rgba(203,12,159,0.38)] hover:shadow-[0_10px_22px_-6px_rgba(203,12,159,0.48)] hover:-translate-y-px transition-all active:scale-[0.99] disabled:opacity-70 disabled:cursor-not-allowed disabled:transform-none flex items-center justify-center gap-2 cursor-pointer focus-visible:ring-2 focus-visible:ring-fuchsia-500 focus-visible:ring-offset-2 focus-visible:outline-none">
                          @if (isLoading() && !isGoogleLoading()) {
                            <i class="fa-solid fa-circle-notch fa-spin" aria-hidden="true"></i>
                            <span>Đang đăng nhập…</span>
                          } @else {
                            <span>Đăng nhập</span>
                          }
                        </button>
                      </div>
                    </div>
                  }

                  <div class="mt-5 pt-4 border-t border-[var(--soft-ui-border)]">
                    <ng-container *ngTemplateOutlet="deviceModeSwitch"></ng-container>
                  </div>
                </div>
              </div>
            </div>

            <!-- BENTO SECONDARY COLUMN (5 cols on desktop): QR, Google linking and system information -->
            <div class="lg:col-span-5 flex flex-col gap-4 min-w-0">

              <section aria-label="Đăng nhập bằng mã QR" class="soft-ui-panel rounded-2xl border border-[var(--soft-ui-border)] bg-[var(--soft-ui-panel)] p-4 sm:p-5 flex flex-col gap-4 lg:flex-1 lg:justify-center">
                <div class="space-y-1.5">
                  <h2 class="flex items-center gap-2 text-sm font-bold text-gray-700 dark:text-slate-100">
                    <i class="fa-solid fa-qrcode text-fuchsia-600 dark:text-fuchsia-400" aria-hidden="true"></i>
                    Đăng nhập bằng mã QR
                  </h2>
                  <p class="text-slate-600 dark:text-slate-300 text-[13px] leading-relaxed">
                    @if (isMobileIdleExempt()) {
                      Dùng thiết bị khác đã đăng nhập LIMS để quét mã và xác nhận đăng nhập.
                    } @else {
                      Mở LIMS trên điện thoại, quét mã và xác nhận đăng nhập.
                    }
                  </p>
                </div>
                @if (qrOpen()) {
                <div id="login-qr" class="flex flex-col items-center text-center gap-3">
                  <div class="bg-white dark:bg-slate-900 p-3 rounded-2xl shadow-soft-md border border-slate-200/80 dark:border-slate-700 relative w-56 h-56 sm:w-60 sm:h-60 mx-auto flex items-center justify-center overflow-hidden">
                    <canvas #qrCanvas class="w-48 h-48 sm:w-52 sm:h-52 relative z-10"></canvas>

                    <!-- Static scanner guide while actively waiting/scanned -->
                    @if (qrStatus() === 'waiting' || qrStatus() === 'scanned') {
                      <div class="absolute left-4 right-4 top-1/2 h-px bg-gradient-to-r from-transparent via-fuchsia-500/60 to-transparent z-20" aria-hidden="true"></div>
                    }

                    <!-- Creating overlay -->
                    @if (qrStatus() === 'creating') {
                      <div class="absolute inset-0 bg-white/95 dark:bg-slate-900/95 flex flex-col items-center justify-center rounded-2xl z-30">
                        <i class="fa-solid fa-circle-notch fa-spin text-2xl text-fuchsia-600 dark:text-fuchsia-400 mb-2.5" aria-hidden="true"></i>
                        <span class="text-xs font-bold text-slate-600 dark:text-slate-300">Đang tạo mã QR…</span>
                      </div>
                    }

                    <!-- Approved overlay -->
                    @if (qrStatus() === 'approved') {
                      <div class="absolute inset-0 bg-white/95 dark:bg-slate-900/95 flex flex-col items-center justify-center rounded-2xl z-30">
                        <div class="w-12 h-12 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 rounded-full flex items-center justify-center text-2xl mb-2.5"><i class="fa-solid fa-check" aria-hidden="true"></i></div>
                        <span class="font-bold text-emerald-700 dark:text-emerald-400 text-sm">Đăng nhập thành công</span>
                        <span class="text-[12px] text-emerald-600/80 dark:text-emerald-400/80 font-medium mt-1">Đang mở LIMS…</span>
                      </div>
                    }

                    <!-- Expired overlay -->
                    @if (qrStatus() === 'expired') {
                      <button type="button" aria-label="Tạo mã QR mới" class="absolute inset-0 w-full bg-white/95 dark:bg-slate-900/95 flex flex-col items-center justify-center rounded-2xl cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/80 transition-colors z-30" (click)="generateSession()">
                        <div class="w-12 h-12 bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 rounded-full flex items-center justify-center text-xl mb-2.5"><i class="fa-solid fa-rotate-right" aria-hidden="true"></i></div>
                        <span class="font-bold text-gray-700 dark:text-slate-200 text-sm">Mã QR đã hết hạn</span>
                        <span class="text-[12px] text-fuchsia-600 dark:text-fuchsia-400 font-bold mt-1">Tạo mã mới</span>
                      </button>
                    }

                    <!-- Error overlay -->
                    @if (qrStatus() === 'error') {
                      <div class="absolute inset-0 bg-white/95 dark:bg-slate-900/95 flex flex-col items-center justify-center rounded-2xl p-5 text-center z-30">
                        <div class="w-11 h-11 bg-red-50 dark:bg-red-950/50 text-red-500 rounded-full flex items-center justify-center text-lg mb-2.5"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i></div>
                        <span class="font-bold text-red-700 dark:text-red-400 text-sm">Không thể tạo mã QR</span>
                        <span class="text-[11px] text-slate-500 dark:text-slate-400 mt-1 mb-3">{{ qrError() || 'Vui lòng thử lại.' }}</span>
                        <button type="button" aria-label="Thử tạo lại mã QR" (click)="generateSession()" class="px-4 py-1.5 bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 border border-red-200/70 dark:border-red-900/50 rounded-xl text-xs font-bold hover:bg-red-100 dark:hover:bg-red-900/60 transition-colors cursor-pointer">Thử lại</button>
                      </div>
                    }
                  </div>

                  @if (qrStatus() === 'waiting' || qrStatus() === 'scanned') {
                    <div role="status" aria-live="polite" class="w-full flex items-center gap-2 justify-center text-[12px] font-semibold text-slate-600 dark:text-slate-300 bg-[var(--soft-ui-panel-subtle)] py-2 px-3.5 rounded-xl border border-[var(--soft-ui-border)]">
                      <span class="w-2 h-2 rounded-full shrink-0"
                            [class.bg-fuchsia-500]="qrStatus() === 'creating' || qrStatus() === 'waiting' || qrStatus() === 'scanned'"
                            [class.bg-emerald-500]="qrStatus() === 'approved'"
                            aria-hidden="true"></span>
                      <span>{{ qrViewState() }}</span>
                    </div>
                  }
                </div>
                }
                <button type="button" (click)="toggleQr()" [attr.aria-expanded]="qrOpen()"
                        [disabled]="isLoading() || isLinkLoading() || (qrOpen() && qrStatus() === 'approved')"
                        class="w-full min-h-[44px] rounded-xl border border-[var(--soft-ui-border)] bg-[var(--soft-ui-panel-subtle)] text-sm font-semibold text-fuchsia-700 dark:text-fuchsia-300 hover:shadow-soft-sm cursor-pointer disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-fuchsia-500 focus-visible:outline-none">
                  {{ qrOpen() ? 'Đóng mã QR' : 'Hiển thị mã QR' }}
                </button>
              </section>

              @if (mode() === 'google' && auth.pendingGoogleLinkEmail()) {
                <div class="hidden lg:flex soft-ui-panel border border-[var(--soft-ui-border)] rounded-2xl p-6 flex-col justify-between bg-[var(--soft-ui-panel)]/95">
                  <div>
                    <div class="flex items-center gap-3 mb-3">
                      <div class="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200/70 dark:border-amber-800/50 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                        <i class="fa-solid fa-link text-sm" aria-hidden="true"></i>
                      </div>
                      <h2 class="text-sm font-bold text-gray-700 dark:text-slate-100">Liên kết tài khoản</h2>
                    </div>
                    <p class="text-[13px] text-slate-500 dark:text-slate-400 leading-relaxed">
                      Sau khi xác nhận mật khẩu LIMS một lần, bạn có thể đăng nhập bằng cả Google lẫn mật khẩu trên cùng một hồ sơ.
                    </p>
                  </div>
                </div>
              }

              <section class="soft-ui-panel border border-[var(--soft-ui-border)] rounded-2xl p-4 sm:p-5 flex flex-col gap-3">
                <h2 class="text-sm font-bold text-gray-700 dark:text-slate-100">Thông tin hệ thống</h2>
                  <button type="button"
                          (click)="changelogService.open()"
                          class="w-full flex items-center justify-between gap-2 min-h-[44px] px-3 py-2 rounded-xl bg-[var(--soft-ui-panel-subtle)] hover:bg-slate-100/90 dark:hover:bg-slate-800/80 border border-[var(--soft-ui-border)] text-xs font-semibold text-gray-700 dark:text-slate-200 transition-colors cursor-pointer focus-visible:ring-2 focus-visible:ring-fuchsia-500 focus-visible:outline-none">
                    <span class="inline-flex items-center gap-2">
                      <i class="fa-solid fa-scroll text-slate-400 dark:text-slate-500 text-[12px]" aria-hidden="true"></i>
                      <span>Nhật ký cập nhật</span>
                    </span>
                    <i class="fa-solid fa-chevron-right text-[10px] text-slate-400" aria-hidden="true"></i>
                  </button>
                <app-pwa-install-prompt></app-pwa-install-prompt>
              </section>
            </div>
          </div>

          <footer class="mt-4 sm:mt-5 text-center space-y-1">
            <nav aria-label="Tài liệu và chính sách" class="flex flex-wrap items-center justify-center gap-x-1 sm:gap-x-2 text-xs">
              <a routerLink="/privacy-policy" class="inline-flex items-center min-h-[36px] px-1.5 font-semibold text-slate-600 dark:text-slate-300 hover:underline hover:text-fuchsia-600 dark:hover:text-fuchsia-400 transition-colors cursor-pointer">Chính sách bảo mật</a>
              <span class="hidden sm:inline text-slate-300 dark:text-slate-600 select-none" aria-hidden="true">&bull;</span>
              <a routerLink="/terms-of-service" class="inline-flex items-center min-h-[36px] px-1.5 font-semibold text-slate-600 dark:text-slate-300 hover:underline hover:text-fuchsia-600 dark:hover:text-fuchsia-400 transition-colors cursor-pointer">Điều khoản sử dụng</a>
              <span class="hidden sm:inline text-slate-300 dark:text-slate-600 select-none" aria-hidden="true">&bull;</span>
              <button type="button" aria-haspopup="dialog" (click)="showUserGuide.set(true)" class="inline-flex items-center min-h-[36px] px-1.5 font-semibold text-slate-600 dark:text-slate-300 hover:underline hover:text-fuchsia-600 dark:hover:text-fuchsia-400 transition-colors cursor-pointer">Hướng dẫn sử dụng</button>
            </nav>
            <p class="text-xs leading-relaxed text-slate-500 dark:text-slate-400">&copy; {{ year }} NAFIQPM6 LIMS &bull; Thiết kế &amp; Phát triển bởi Otada &bull; Sử dụng nội bộ</p>
            <p class="text-[11px] leading-relaxed text-slate-500/90 dark:text-slate-400/90">NAFIQPM6 Laboratory Information Management System Cloud &bull; <span class="whitespace-nowrap font-semibold text-slate-600 dark:text-slate-300">{{ state.systemVersion() }}</span></p>
          </footer>
        </div>

        @if (showUserGuide()) {
          <app-modal-shell
            id="user-guide"
            title="Hướng dẫn đăng nhập LIMS"
            description="Chọn phương thức đăng nhập phù hợp với thiết bị của bạn."
            size="md"
            [showFooter]="true"
            (closed)="showUserGuide.set(false)">
            <div modalBody class="space-y-4 text-xs sm:text-[13px] leading-relaxed text-slate-600 dark:text-slate-300">
              <div class="flex items-start gap-3">
                <div class="w-8 h-8 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200/70 dark:border-amber-800/50 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0 mt-0.5">
                  <i class="fa-solid fa-desktop text-xs" aria-hidden="true"></i>
                </div>
                <div>
                  <h3 class="font-bold text-gray-700 dark:text-slate-100 text-[13px] mb-0.5">Chọn thiết bị đăng nhập</h3>
                  <p>Chọn <strong>Máy dùng chung</strong> khi sử dụng máy tính tại phòng thí nghiệm. Chỉ chọn <strong>Máy cá nhân</strong> trên thiết bị của bạn.</p>
                </div>
              </div>

              <div class="flex items-start gap-3">
                <div class="w-8 h-8 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200/70 dark:border-red-900/50 text-red-500 dark:text-red-400 flex items-center justify-center shrink-0 mt-0.5">
                  <i class="fa-brands fa-google text-xs" aria-hidden="true"></i>
                </div>
                <div>
                  <h3 class="font-bold text-gray-700 dark:text-slate-100 text-[13px] mb-0.5">Đăng nhập bằng Google</h3>
                  <p>Chọn <strong>Đăng nhập bằng Google</strong>, sau đó chọn tài khoản Google đã được đăng ký với LIMS.</p>
                </div>
              </div>

              <div class="flex items-start gap-3">
                <div class="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0 mt-0.5">
                  <i class="fa-regular fa-user text-xs" aria-hidden="true"></i>
                </div>
                <div>
                  <h3 class="font-bold text-gray-700 dark:text-slate-100 text-[13px] mb-0.5">Đăng nhập bằng tài khoản</h3>
                  <p>Chuyển sang mục <strong>Tài khoản</strong>, nhập email hoặc tên đăng nhập cùng mật khẩu rồi chọn <strong>Đăng nhập</strong>.</p>
                </div>
              </div>

              <div class="flex items-start gap-3">
                <div class="w-8 h-8 rounded-xl bg-fuchsia-50 dark:bg-fuchsia-950/40 border border-fuchsia-200/70 dark:border-fuchsia-800/50 text-fuchsia-600 dark:text-fuchsia-400 flex items-center justify-center shrink-0 mt-0.5">
                  <i class="fa-solid fa-qrcode text-xs" aria-hidden="true"></i>
                </div>
                <div>
                  <h3 class="font-bold text-gray-700 dark:text-slate-100 text-[13px] mb-1">Đăng nhập bằng mã QR</h3>
                  <ol class="list-decimal pl-4 space-y-1">
                    <li>Chọn <strong>Hiển thị mã QR</strong>.</li>
                    <li>Mở LIMS trên điện thoại đã đăng nhập.</li>
                    <li>Quét mã và xác nhận đăng nhập trên điện thoại.</li>
                  </ol>
                </div>
              </div>

              <div class="rounded-xl border border-amber-200/80 dark:border-amber-800/60 bg-amber-50/50 dark:bg-amber-950/25 px-3.5 py-2.5 flex items-start gap-2.5 text-amber-900 dark:text-amber-200">
                <i class="fa-solid fa-circle-info text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" aria-hidden="true"></i>
                <span>Hãy đăng xuất khi sử dụng xong máy tính dùng chung để bảo vệ dữ liệu kiểm nghiệm và tài khoản của bạn.</span>
              </div>
            </div>

            <div modalFooter class="w-full flex items-center justify-end">
              <button type="button"
                      (click)="showUserGuide.set(false)"
                      class="px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white dark:bg-slate-100 dark:hover:bg-white dark:text-slate-900 text-xs font-bold transition-all shadow-sm active:scale-95 cursor-pointer">
                Đã hiểu
              </button>
            </div>
          </app-modal-shell>
        }


        <!-- Device Mode Security Help Modal -->
        @if (showSessionHelp()) {
          <app-modal-shell
            id="session-help"
            [title]="'Bảo mật đăng nhập'"
            [description]="'Chọn đúng loại thiết bị để bảo vệ dữ liệu kiểm nghiệm và tài khoản của bạn'"
            size="md"
            [showFooter]="true"
            (closed)="showSessionHelp.set(false)">
            <div modalBody class="space-y-4 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              <p id="session-help-description" class="text-[12px] text-slate-500 dark:text-slate-400 leading-relaxed">
                Lựa chọn đúng thiết bị đăng nhập giúp hệ thống áp dụng chính sách phiên phù hợp, hạn chế rủi ro truy cập nhầm tài khoản trên máy dùng chung.
              </p>

              <div class="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <!-- Cột 1: Máy dùng chung -->
                <div class="rounded-2xl border border-amber-200/80 dark:border-amber-800/60 bg-amber-50/40 dark:bg-amber-950/20 p-4 flex flex-col justify-between">
                  <div>
                    <div class="flex items-center gap-2 mb-2">
                      <div class="w-7 h-7 rounded-xl bg-amber-100 dark:bg-amber-900/50 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
                        <i class="fa-solid fa-users text-xs" aria-hidden="true"></i>
                      </div>
                      <h3 class="font-bold text-amber-900 dark:text-amber-200 text-sm">Máy dùng chung</h3>
                    </div>
                    <div class="text-[11px] font-semibold text-amber-800/90 dark:text-amber-300/90 mb-2.5">
                      Khuyến nghị cho máy tính tại phòng thí nghiệm, khu vực nhận mẫu hoặc máy nhiều người cùng sử dụng.
                    </div>
                    <ul class="space-y-1.5 text-[11px] text-slate-700 dark:text-slate-300 pl-4 list-disc marker:text-amber-500">
                      <li>Phiên đăng nhập chỉ duy trì trong phiên trình duyệt hiện tại.</li>
                      <li>Trên máy tính, hệ thống tự đăng xuất sau <strong>30 phút không hoạt động</strong> (không có thao tác chuột hoặc bàn phím).</li>
                      <li>Khi đăng xuất khỏi LIMS, hệ thống đồng thời đăng xuất tài khoản Google khỏi trình duyệt để tránh người sau truy cập nhầm Gmail, Drive hoặc tài khoản của bạn.</li>
                      <li>Trên điện thoại và màn hình nhỏ, cơ chế tự đăng xuất sau 30 phút không áp dụng; vui lòng chủ động đăng xuất sau khi dùng xong.</li>
                    </ul>
                  </div>
                </div>

                <!-- Cột 2: Máy cá nhân -->
                <div class="rounded-2xl border border-fuchsia-200/80 dark:border-fuchsia-800/60 bg-fuchsia-50/40 dark:bg-fuchsia-950/20 p-4 flex flex-col justify-between">
                  <div>
                    <div class="flex items-center gap-2 mb-2">
                      <div class="w-7 h-7 rounded-xl bg-fuchsia-100 dark:bg-fuchsia-900/50 text-fuchsia-700 dark:text-fuchsia-400 flex items-center justify-center shrink-0">
                        <i class="fa-solid fa-user-lock text-xs" aria-hidden="true"></i>
                      </div>
                      <h3 class="font-bold text-fuchsia-900 dark:text-fuchsia-200 text-sm">Máy cá nhân</h3>
                    </div>
                    <div class="text-[11px] font-semibold text-fuchsia-800/90 dark:text-fuchsia-300/90 mb-2.5">
                      Chỉ chọn trên máy tính hoặc điện thoại cá nhân có mật khẩu bảo vệ.
                    </div>
                    <ul class="space-y-1.5 text-[11px] text-slate-700 dark:text-slate-300 pl-4 list-disc marker:text-fuchsia-500">
                      <li>Duy trì đăng nhập trên trình duyệt này sau khi đóng và mở lại.</li>
                      <li>Không tự đăng xuất sau 30 phút không hoạt động trên máy tính.</li>
                      <li>Không chọn chế độ này trên máy tính dùng chung tại phòng thí nghiệm.</li>
                    </ul>
                  </div>
                </div>
              </div>
            </div>

            <div modalFooter class="w-full flex items-center justify-end">
              <button type="button"
                      (click)="showSessionHelp.set(false)"
                      class="px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white dark:bg-slate-100 dark:hover:bg-white dark:text-slate-900 text-xs font-bold transition-all shadow-sm active:scale-95 cursor-pointer">
                Đã hiểu
              </button>
            </div>
          </app-modal-shell>
        }
      </div>
    }
  `,
  styles: [
    `
    .login-safe-area {
      padding-top: max(1.25rem, env(safe-area-inset-top, 0px));
      padding-bottom: max(1.5rem, env(safe-area-inset-bottom, 0px));
    }
    .login-lab-grid {
      background-image:
        linear-gradient(to right, rgba(120, 100, 145, 0.045) 1px, transparent 1px),
        linear-gradient(to bottom, rgba(120, 100, 145, 0.045) 1px, transparent 1px);
      background-size: 24px 24px;
    }
    :host-context(.dark) .login-lab-grid, .dark .login-lab-grid {
      background-image:
        linear-gradient(to right, rgba(196, 181, 253, 0.045) 1px, transparent 1px),
        linear-gradient(to bottom, rgba(196, 181, 253, 0.045) 1px, transparent 1px);
    }

    @keyframes shake { 0%, 100% { transform: translateX(0); } 25% { transform: translateX(-5px); } 75% { transform: translateX(5px); } }
    .animate-shake { animation: shake 0.3s ease-in-out; }

    .inset-soft-well {
      box-shadow: inset 0 2px 4px 0 rgba(0, 0, 0, 0.05), inset 0 1px 2px 0 rgba(0, 0, 0, 0.04);
    }
    .device-mode-thumb {
      width: calc(50% - 0.5rem);
    }
    .device-mode-option-label {
      white-space: nowrap;
    }
    @media (max-width: 400px) {
      .device-mode-option {
        gap: 0.25rem;
        padding-left: 0.25rem;
        padding-right: 0.5rem;
        font-size: 0.6875rem;
      }
      .device-mode-icon {
        width: 1.25rem;
        height: 1.25rem;
      }
      .device-mode-icon i {
        font-size: 0.6875rem;
      }
    }
    @media (max-width: 360px) {
      .device-mode-option {
        gap: 0.25rem;
        padding-left: 0.375rem;
        padding-right: 0.375rem;
        font-size: 0.625rem;
      }
      .device-mode-icon {
        width: 1.25rem;
        height: 1.25rem;
      }
      .device-mode-icon i {
        font-size: 0.625rem;
      }
    }
    .pill-thumb-amber {
      box-shadow: 0 4px 14px -2px rgba(217, 119, 6, 0.22), 0 2px 6px -1px rgba(0, 0, 0, 0.06);
    }
    :host-context(.dark) .pill-thumb-amber, .dark .pill-thumb-amber {
      box-shadow: 0 4px 16px -2px rgba(245, 158, 11, 0.28), 0 2px 6px -1px rgba(0, 0, 0, 0.5);
    }
    .pill-thumb-fuchsia {
      box-shadow: 0 4px 14px -2px rgba(203, 12, 159, 0.25), 0 2px 6px -1px rgba(0, 0, 0, 0.06);
    }
    :host-context(.dark) .pill-thumb-fuchsia, .dark .pill-thumb-fuchsia {
      box-shadow: 0 4px 16px -2px rgba(203, 12, 159, 0.35), 0 2px 6px -1px rgba(0, 0, 0, 0.5);
    }
    .thumb-transition {
      transition: transform 0.32s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.32s ease, border-color 0.32s ease;
    }
    @media (prefers-reduced-motion: reduce) {
      .thumb-transition,
      .animate-shake {
        transition: none !important;
        animation: none !important;
      }
    }
  `]
})
export class LoginComponent implements OnInit, OnDestroy {
  auth = inject(AuthService);
  toast = inject(ToastService);
  state = inject(StateService);
  changelogService = inject(ChangelogService);

  mode = signal<LoginMode>('google');
  logoutReason = signal<string | null>(null);
  showSessionHelp = signal(false);
  showUserGuide = signal(false);
  isMobileIdleExempt = signal<boolean>(this.computeMobileIdleExempt());


  readonly logoutBanner = computed(() => {
    const reason = this.logoutReason();
    if (!reason) return null;
    if (reason === 'idle') {
      return {
        tone: 'warning' as const,
        icon: 'fa-clock-rotate-left',
        title: 'Phiên đăng nhập đã hết hạn',
        message: 'Bạn đã không thao tác trong 30 phút. Vui lòng đăng nhập lại để tiếp tục.',
      };
    }
    if (reason === 'permission-denied') {
      return {
        tone: 'danger' as const,
        icon: 'fa-lock',
        title: 'Không có quyền truy cập',
        message: 'Tài khoản của bạn chưa được phép truy cập LIMS. Vui lòng liên hệ quản trị viên.',
      };
    }
    return {
      tone: 'success' as const,
      icon: 'fa-circle-check',
      title: 'Đã đăng xuất',
      message: 'Bạn đã đăng xuất thành công.',
    };
  });

  readonly qrViewState = computed(() => this.qrStatus() === 'scanned'
    ? 'Vui lòng xác nhận trên điện thoại nếu bạn đang đăng nhập trên thiết bị này.'
    : 'Đang chờ quét mã…');

  @HostListener('window:resize')
  onWindowResize(): void {
    this.isMobileIdleExempt.set(this.computeMobileIdleExempt());
  }

  private computeMobileIdleExempt(): boolean {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
    const isMobileUa = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
    return isMobileUa || window.innerWidth <= 768;
  }

  email = '';
  password = '';
  showPassword = signal(false);
  pendingLinkPassword = '';
  errorMsg = signal('');
  isPWA = signal<boolean>(false);

  ngOnInit() {
    this.isMobileIdleExempt.set(this.computeMobileIdleExempt());
    const reason = localStorage.getItem('lims_logout_reason');
    if (reason) {
      this.logoutReason.set(reason);
      localStorage.removeItem('lims_logout_reason');
    }

    if (window.matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone) {
      this.isPWA.set(true);
    }
  }

  selectDeviceMode(mode: DeviceMode): void {
    this.auth.setDeviceMode(mode);
  }

  handleModeKeyNav(event: KeyboardEvent, currentMode: LoginMode): void {
    const order: LoginMode[] = ['google', 'password'];
    const idx = order.indexOf(currentMode);
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      const nextMode = order[(idx + (event.key === 'ArrowRight' ? 1 : order.length - 1)) % order.length];
      this.switchMode(nextMode);
      document.getElementById(`login-tab-${nextMode}`)?.focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      this.switchMode(order[0]);
      document.getElementById(`login-tab-${order[0]}`)?.focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      this.switchMode(order[order.length - 1]);
      document.getElementById(`login-tab-${order[order.length - 1]}`)?.focus();
    }
  }

  handleDeviceModeKeyNav(event: KeyboardEvent, fromMode: DeviceMode): void {
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      const nextMode: DeviceMode = fromMode === 'shared' ? 'personal' : 'shared';
      this.selectDeviceMode(nextMode);
      const targetId = nextMode === 'shared' ? 'device-mode-shared' : 'device-mode-personal';
      document.getElementById(targetId)?.focus();
    } else if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      this.selectDeviceMode(fromMode);
    }
  }

  isLoading = signal(false);
  isGoogleLoading = signal(false);
  isLinkLoading = signal(false);
  isResetLoading = signal(false);
  year = new Date().getFullYear();


  // QR Handshake State (Secure Redesign)
  // Desktop tạo session qua /api/qr/create, Mobile approve qua /api/qr/approve,
  // Desktop nhận customToken từ /api/qr/status và signInWithCustomToken().
  @ViewChild('qrCanvas') qrCanvas!: ElementRef;
  qrStatus = signal<QrSessionStatus>('creating');
  currentSessionId: string | null = null;
  private currentPollToken: string | null = null;
  private pollInterval: any = null;
  private expiryTimer: any;

  ngOnDestroy() {
      this.cleanupSession();
  }

  private qrGeneration = 0;
  private qrStartTimer?: ReturnType<typeof setTimeout>;

  readonly qrOpen = signal(false);
  readonly qrError = signal('');

  switchMode(m: LoginMode) {
    this.mode.set(m);
    this.errorMsg.set('');
    this.auth.clearGoogleRedirectError();
  }

  toggleQr() {
    if (this.qrOpen()) {
      this.closeQr();
      return;
    }
    this.qrOpen.set(true);
    this.qrStatus.set('creating');
    this.qrStartTimer = setTimeout(() => this.generateSession(), 100);
  }

  private closeQr() {
    if (!this.qrOpen()) return;
    this.qrOpen.set(false);
    this.cleanupSession();
  }

  async generateSession() {
      if (!this.qrOpen()) return;
      this.cleanupSession();
      const generation = this.qrGeneration;
      this.qrError.set('');
      this.qrStatus.set('creating');

      try {
          // 1. Tạo session bằng Admin SDK qua Vercel serverless function
          const createRes = await fetch('/api/qr/create', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({})
          });

          if (!createRes.ok) {
              throw new Error(`Không thể tạo phiên đăng nhập (mã lỗi ${createRes.status}).`);
          }

          const { sessionId, nonce, pollToken, expiresAt } = await createRes.json();
          if (typeof pollToken !== 'string' || !pollToken) {
              throw new Error('Máy chủ không cấp mã xác thực cho phiên QR.');
          }
          if (generation !== this.qrGeneration) {
              this.auth.deleteAuthSession(sessionId, pollToken).catch(() => {});
              return;
          }
          this.currentSessionId = sessionId;
          this.currentPollToken = pollToken;

          // 2. Hiển thị QR với format mới: LIMS_QR|sessionId|nonce
          // Mobile đọc QR này và gửi lên /api/qr/approve kèm Firebase ID Token
          try {
              const QRious = await ensureQrious();
              if (generation !== this.qrGeneration) return;
              const qrData = `LIMS_QR|${sessionId}|${nonce}`;
              new QRious({
                  element: this.qrCanvas.nativeElement,
                  value: qrData,
                  size: 256,
                  level: 'M'
              });
              this.qrStatus.set('waiting');
          } catch (e) {
              if (generation !== this.qrGeneration) return;
              console.error('QR library load error:', e);
              this.qrError.set('Không thể tải thư viện tạo mã QR. Vui lòng kiểm tra kết nối mạng.');
              this.qrStatus.set('error');
              return;
          }

          // 3. Poll /api/qr/status mỗi 3 giây để chờ Mobile approve
          this.pollInterval = setInterval(async () => {
              if (!this.currentSessionId || !this.currentPollToken) return;
              try {
                  const statusRes = await fetch(`/api/qr/status?sessionId=${encodeURIComponent(this.currentSessionId)}`, {
                      headers: { 'X-QR-Poll-Token': this.currentPollToken }
                  });
                  if (!statusRes.ok) return;

                  const statusData = await statusRes.json();
                  if (generation !== this.qrGeneration) return;

                  if (statusData.status === 'scanned') {
                      this.qrStatus.set('scanned');
                  } else if (statusData.status === 'approved' && statusData.customToken) {
                      this.qrStatus.set('approved');
                      this.cleanupSession(false);
                      await this.handleApproval(statusData.customToken);
                  } else if (statusData.status === 'expired') {
                      this.qrStatus.set('expired');
                      this.cleanupSession(false);
                  }
              } catch {
                  // Lỗi mạng tạm thời — tiếp tục poll
              }
          }, 3000);

          // 4. Bộ đếm hết hạn dựa trên expiresAt từ server
          const remainingMs = Math.max((expiresAt - Date.now()), 0);
          this.expiryTimer = setTimeout(() => {
              this.qrStatus.set('expired');
              this.cleanupSession(false);
          }, remainingMs);

      } catch (e: any) {
          if (generation !== this.qrGeneration) return;
          console.error('[QR generateSession] Error:', e);
          this.qrError.set('Không thể tạo phiên kết nối. Vui lòng thử lại.');
          this.qrStatus.set('error');
      }
  }

  cleanupSession(clearId = true) {
      this.qrGeneration++;
      clearTimeout(this.qrStartTimer);
      if (this.pollInterval) { clearInterval(this.pollInterval); this.pollInterval = null; }
      if (this.expiryTimer) { clearTimeout(this.expiryTimer); this.expiryTimer = null; }
      const sessionId = this.currentSessionId;
      const pollToken = this.currentPollToken;
      this.currentSessionId = null;
      this.currentPollToken = null;
      if (sessionId && pollToken && clearId) {
          this.auth.deleteAuthSession(sessionId, pollToken).catch(() => {});
      }
  }

  async handleApproval(customToken: string) {
      // Desktop nhận customToken từ /api/qr/status, dùng signInWithCustomToken() để đăng nhập.
      // Không có password nào được truyền trong quá trình này.
      try {
          await this.auth.ensurePersistenceReady();
          const { getAuth, signInWithCustomToken } = await import('firebase/auth');
          const auth = getAuth();
          await signInWithCustomToken(auth, customToken);
          this.toast.show('Đăng nhập qua QR thành công!', 'success');
      } catch (e) {
          console.error('[QR handleApproval] Error:', e);
          this.toast.show('Lỗi xác thực phiên đăng nhập.', 'error');
          this.generateSession(); // Thử lại
      }
  }

  async login() {
    if (!this.email || !this.password) { this.errorMsg.set('Vui lòng nhập đầy đủ thông tin.'); return; }
    this.closeQr();
    this.isLoading.set(true); this.isGoogleLoading.set(false); this.errorMsg.set('');
    
    // SMART DOMAIN APPEND LOGIC
    let finalEmail = this.email.trim();
    if (!finalEmail.includes('@')) {
        finalEmail += '@lims.com';
    }

    try { 
        await this.auth.login(finalEmail, this.password); 
    } catch (e: any) { 
        this.handleError(e, false); 
    } finally { 
        this.isLoading.set(false); 
    }
  }

  loginGoogle() {
    this.closeQr();
    this.errorMsg.set('');
    this.auth.clearGoogleRedirectError();
    this.isLoading.set(true);
    this.isGoogleLoading.set(true);

    // Redirect navigates away from this document on success. Only reset the
    // button state when Firebase reports that the redirect could not start.
    void this.auth.loginWithGoogle().catch((e: any) => {
        if (e) {
            this.errorMsg.set(this.auth.googleRedirectError() || 'Không thể bắt đầu đăng nhập Google.');
        }
        this.isLoading.set(false);
        this.isGoogleLoading.set(false);
    });
  }

  async linkGoogleAccount(): Promise<void> {
    this.closeQr();
    if (!this.pendingLinkPassword) {
      this.errorMsg.set('Vui lòng nhập mật khẩu LIMS hiện tại.');
      return;
    }
    this.errorMsg.set('');
    this.isLinkLoading.set(true);
    try {
      await this.auth.linkPendingGoogleAccount(this.pendingLinkPassword);
      this.pendingLinkPassword = '';
      this.toast.show('Đã liên kết Google với tài khoản LIMS.', 'success');
    } catch (error: any) {
      this.handleError(error, false);
    } finally {
      this.isLinkLoading.set(false);
    }
  }

  async sendPasswordReset(): Promise<void> {
    if (!this.email.trim()) {
      this.errorMsg.set('Vui lòng nhập Gmail hoặc email trước.');
      return;
    }
    this.errorMsg.set('');
    this.isResetLoading.set(true);
    try {
      await this.auth.sendPasswordReset(this.email);
      this.toast.show('Đã gửi email khôi phục mật khẩu. Hãy kiểm tra hộp thư.', 'success');
    } catch (error: any) {
      this.handleError(error, false);
    } finally {
      this.isResetLoading.set(false);
    }
  }

  private handleError(e: any, isGoogle: boolean) {
      const code = e.code || '';
      const msg = e.message || '';

      if (code === 'auth/invalid-credential' || msg.includes('invalid-credential')) {
          this.errorMsg.set('Thông tin đăng nhập không chính xác.');
      } else if (code === 'auth/user-not-found' || code === 'auth/wrong-password') {
          this.errorMsg.set('Email hoặc mật khẩu không đúng.');
          this.password = '';
      } else if (code === 'auth/too-many-requests') {
          this.errorMsg.set('Tạm khóa do đăng nhập sai nhiều lần. Thử lại sau.');
      } else if (code === 'auth/network-request-failed') {
          this.errorMsg.set('Lỗi kết nối mạng.');
      } else if (code === 'auth/popup-blocked') {
          this.errorMsg.set('Trình duyệt đã chặn cửa sổ Popup.');
      } else if (code === 'permission-denied') {
          this.errorMsg.set('Tài khoản không có quyền truy cập hệ thống.');
      } else if (code === 'auth/weak-password') {
          this.errorMsg.set(msg || 'Mật khẩu chưa đủ mạnh.');
      } else if (code === 'auth/requires-recent-login') {
          this.errorMsg.set('Phiên đăng nhập đã cũ. Vui lòng đăng nhập lại rồi thử lại.');
      } else {
          this.errorMsg.set('Không thể hoàn tất đăng nhập. Vui lòng kiểm tra thông tin và thử lại.');
      }
  }
}
