import { ChangeDetectionStrategy, Component, inject, computed, effect, signal, HostListener, OnInit, OnDestroy, ElementRef, ViewChild, EventEmitter, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, NavigationEnd } from '@angular/router';
import { filter } from 'rxjs/operators';
import { StateService } from '../services/state.service';
import { AuthService } from '../services/auth.service';
import { QrGlobalService } from '../services/qr-global.service';
import { ChangelogService } from '../services/changelog.service';
import { HelpContextService } from '../../features/help/services/help-context.service';
import { UnifiedSearchItem, UnifiedSearchService } from '../services/unified-search.service';
import { getAvatarUrl } from '../../shared/utils/utils';
import { NotificationBellComponent } from '../../shared/components/notification-bell/notification-bell.component';
import { ROUTE_TITLES } from './navigation.config';
import { appBrandFor } from './app-brand';

@Component({
  selector: 'app-header',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block shrink-0' },
  imports: [CommonModule, FormsModule, NotificationBellComponent],
  template: `
    <!-- ═══════ DESKTOP TOP HEADER BAR ═══════ -->
    <header
      class="soft-ui-desktop-header fixed right-6 top-2 z-[45] hidden h-14 items-center justify-between gap-4 px-4 transition-[left] duration-300 ease-in-out md:flex lg:px-6"
      [style.--soft-ui-header-left]="state.sidebarCollapsed() ? '4rem' : '17rem'">

      <div class="flex min-w-0 flex-1 items-center">
        <!-- ── Sidenav Toggler (Soft UI PRO style) ── -->
        <button
          type="button"
          (click)="state.toggleSidebarCollapse()"
          class="mr-3 hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#756a83] hover:text-[#7928ca] dark:text-[#b8aec9] dark:hover:text-[#e879f9] hover:bg-[var(--soft-ui-nav-item-hover)] transition-all duration-200 active:scale-95 md:flex"
          [attr.aria-label]="state.sidebarCollapsed() ? 'Mở rộng sidebar' : 'Thu gọn sidebar'"
          [title]="state.sidebarCollapsed() ? 'Mở rộng sidebar' : 'Thu gọn sidebar'">
          <span class="flex w-[16px] flex-col gap-[3px]" aria-hidden="true">
            <span class="block h-0.5 rounded-sm bg-current transition-transform duration-200" [class.translate-x-1]="!state.sidebarCollapsed()"></span>
            <span class="block h-0.5 rounded-sm bg-current"></span>
            <span class="block h-0.5 rounded-sm bg-current transition-transform duration-200" [class.translate-x-1]="!state.sidebarCollapsed()"></span>
          </span>
        </button>

        <!-- ── Breadcrumb / Page Title ── -->
        <div class="min-w-0 leading-tight">
          <div class="flex items-center gap-1.5 truncate text-xs text-slate-500 dark:text-white/60">
            <button type="button" (click)="goHome()" class="transition hover:text-slate-700 dark:hover:text-white" [title]="brand().homeLabel" [attr.aria-label]="brand().homeLabel">
              <i class="fa-solid fa-house text-[10px]" aria-hidden="true"></i>
            </button>
            <span>/</span>
            <span class="truncate">{{ pageTitle() }}</span>
          </div>
          <div class="mt-0.5 truncate text-[13px] font-bold text-slate-700 dark:text-white">{{ pageTitle() }}</div>
        </div>
      </div>

      <!-- ── Command Palette Trigger: centered in the desktop navbar ── -->
      <button
        (click)="openPalette()"
        aria-label="Mở tìm kiếm chức năng hoặc mã truy xuất"
        class="absolute left-1/2 top-1/2 hidden h-9 w-56 -translate-x-1/2 -translate-y-1/2 shrink-0 items-center gap-2.5 rounded-lg px-3 lg:flex xl:w-64
               bg-white dark:bg-slate-950
               border border-gray-300 dark:border-slate-700 shadow-none
               text-slate-500 dark:text-slate-300
               hover:border-fuchsia-300 dark:hover:border-fuchsia-700
               hover:text-fuchsia-600 dark:hover:text-fuchsia-400
               transition-all duration-200 group cursor-pointer"
        title="Tìm chức năng hoặc mã truy xuất (Ctrl+K)">
        <i class="fa-solid fa-magnifying-glass text-[11px] group-hover:scale-110 transition-transform"></i>
        <span class="flex-1 truncate text-left text-xs font-medium">{{ brand().searchHint }}</span>
        <kbd class="hidden xl:inline-flex items-center gap-0.5 h-5 px-1.5 rounded-md
                    bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600
                    text-[10px] font-bold text-slate-400 dark:text-slate-500 shadow-sm">
          ⌘K
        </kbd>
      </button>

      <div class="flex min-w-0 items-center justify-end gap-1.5">
        <button type="button" (click)="openPalette()"
                class="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:text-fuchsia-600 dark:text-slate-400 dark:hover:text-fuchsia-400 md:flex lg:hidden"
                aria-label="Tìm chức năng hoặc mã truy xuất" title="Tìm chức năng hoặc mã truy xuất">
          <i class="fa-solid fa-magnifying-glass text-sm" aria-hidden="true"></i>
        </button>
        <!-- ── Contextual Help Trigger ── -->
        <button
          type="button"
          (click)="openContextualHelp()"
          aria-label="Trợ giúp theo màn hình hiện tại"
          [attr.aria-expanded]="helpContext.isOpen()"
          class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg
                 text-slate-500 dark:text-slate-400 hover:text-fuchsia-600 dark:hover:text-fuchsia-400
                 hover:bg-white dark:hover:bg-slate-900 transition-all duration-200 active:scale-95 cursor-pointer"
          title="Trợ giúp">
          <i class="fa-solid fa-circle-question text-sm" aria-hidden="true"></i>
        </button>

        <!-- ── System Info (mirrors Soft UI utility affordance) ── -->
        <button
          type="button"
          (click)="openChangelog()"
          aria-label="Thông tin hệ thống"
          class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg
                 text-slate-500 dark:text-slate-400 hover:text-fuchsia-600 dark:hover:text-fuchsia-400
                 hover:bg-white dark:hover:bg-slate-900 transition-all duration-200 active:scale-95"
          title="Thông tin hệ thống">
          <i class="fa-solid fa-circle-info text-sm" aria-hidden="true"></i>
        </button>

        <!-- ── Dark Mode Toggle ── -->
        <button
          (click)="state.toggleDarkMode()"
          [disabled]="state.themeTransitioning()"
          [attr.aria-pressed]="state.darkMode()"
          [attr.aria-label]="state.darkMode() ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'"
          class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg
                 text-slate-500 dark:text-slate-400
                 hover:text-fuchsia-600 dark:hover:text-fuchsia-400
                 hover:bg-white dark:hover:bg-slate-900
                 transition-all duration-200 active:scale-95 disabled:pointer-events-none"
          [title]="state.darkMode() ? 'Giao diện Sáng' : 'Giao diện Tối'">
          <i class="fa-solid text-sm transition-transform duration-300"
             [class.fa-sun]="state.darkMode()"
             [class.fa-moon]="!state.darkMode()"
             [class.rotate-180]="state.darkMode()"></i>
        </button>

        <!-- ── Notification Bell ── -->
        <app-notification-bell [headerMode]="true"></app-notification-bell>

        <!-- ── Profile Pill ── -->
        <div class="relative">
        @if (profileMenuOpen()) {
          <div class="fixed inset-0 z-[55]" (click)="profileMenuOpen.set(false)"></div>
        }

        <button
          (click)="toggleProfileMenu()"
          aria-controls="profile-menu"
          [attr.aria-expanded]="profileMenuOpen()"
          aria-haspopup="menu"
          aria-label="Mở menu tài khoản"
          class="flex h-9 items-center gap-2 rounded-lg py-0.5 pl-1 pr-2
                 border border-transparent transition-all duration-200 group active:scale-[0.97]"
          [ngClass]="profileMenuOpen()
            ? 'bg-white dark:bg-slate-900 shadow-soft-md'
            : 'bg-transparent hover:bg-white hover:shadow-soft-md dark:hover:bg-slate-900'"
          title="Tài khoản">
          <span class="relative h-7 w-7 shrink-0" [title]="isOnline() ? 'Đang trực tuyến' : 'Đang ngoại tuyến'">
            <img
              [src]="getAvatarUrl(auth.currentUser()?.displayName, state.getCurrentUserAvatarOptions().style, state.getCurrentUserAvatarOptions().photoURL)"
              class="h-7 w-7 rounded-full border border-slate-200/50 bg-white object-cover dark:border-slate-700/50 dark:bg-slate-800"
              alt="User">
            <span class="absolute -right-0.5 -bottom-0.5 w-2.5 h-2.5 rounded-full border-2 border-white dark:border-slate-800"
                  [ngClass]="isOnline() ? 'bg-emerald-500' : 'bg-red-500'"></span>
          </span>
          <div class="hidden min-w-0 text-left 2xl:block">
            <div class="max-w-[90px] truncate text-[11px] font-bold text-slate-700 dark:text-slate-200">
              {{ auth.currentUser()?.displayName }}
            </div>
          </div>
          <i class="fa-solid fa-chevron-down text-[8px] text-slate-400 transition-transform duration-200"
             [class.rotate-180]="profileMenuOpen()"></i>
        </button>

        <!-- ── Profile Dropdown ── -->
        @if (profileMenuOpen()) {
          <div id="profile-menu" role="menu" class="absolute right-0 top-full z-[60] mt-2 w-72 overflow-hidden rounded-2xl border-0 bg-white text-slate-700 shadow-soft-xl fade-in dark:bg-slate-900 dark:text-slate-200">
            <div class="flex items-center gap-3 px-4 py-3">
              <span class="relative w-10 h-10 shrink-0">
                <img
                  [src]="getAvatarUrl(auth.currentUser()?.displayName, state.getCurrentUserAvatarOptions().style, state.getCurrentUserAvatarOptions().photoURL)"
                  class="w-10 h-10 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 object-cover"
                  alt="User">
                <span class="absolute right-0 bottom-0 w-3 h-3 rounded-full border-2 border-white dark:border-slate-900"
                      [ngClass]="isOnline() ? 'bg-emerald-500' : 'bg-red-500'"
                      [title]="isOnline() ? 'Online' : 'Offline'"></span>
              </span>
              <div class="min-w-0 flex-1">
                <div class="text-sm font-bold truncate">{{ auth.currentUser()?.displayName }}</div>
                <div class="text-[11px] text-slate-400 dark:text-slate-500 truncate">{{ auth.currentUser()?.email || auth.currentUser()?.role }}</div>
              </div>
            </div>
            <div class="p-2 space-y-0.5">
              <button role="menuitem" (click)="openAccountSettings()"
                      class="w-full flex items-center gap-3 px-3 py-2.5 text-sm rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors text-left">
                <i class="fa-solid fa-user-gear w-4 text-center text-slate-400"></i>
                <span>Cài Đặt Tài Khoản</span>
              </button>
              <button role="menuitem" (click)="openHelpCenter()"
                      class="w-full flex items-center gap-3 px-3 py-2.5 text-sm rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors text-left">
                <i class="fa-solid fa-circle-question w-4 text-center text-slate-400"></i>
                <span>Trung tâm hướng dẫn</span>
              </button>
              <div class="my-1 h-px bg-gradient-to-r from-transparent via-slate-200 to-transparent dark:via-slate-700"></div>
              <button role="menuitem" (click)="logout()"
                      class="w-full flex items-center gap-3 px-3 py-2.5 text-sm rounded-xl text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors text-left font-semibold">
                <i class="fa-solid fa-arrow-right-from-bracket w-4 text-center"></i>
                <span>Đăng Xuất</span>
              </button>
            </div>
          </div>
        }
        </div>
      </div>
    </header>

    <!-- ═══════ UNIFIED MOBILE TOP NAVIGATION ═══════ -->
    <header class="soft-ui-mobile-header relative z-[45] flex h-14 w-full shrink-0 items-center gap-2 border-b border-white/70 bg-white/90 px-3 shadow-navbar backdrop-blur-xl dark:border-slate-800 dark:bg-slate-900/95 md:hidden">
      <button
        type="button"
        (click)="goHome()"
        class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-soft text-white shadow-soft-md"
        [attr.aria-label]="brand().homeLabel"
        [title]="brand().homeLabel">
        <i class="fa-solid fa-flask-vial text-xs" aria-hidden="true"></i>
      </button>
      <div class="min-w-0 flex-1">
        <div class="truncate text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400">{{ brand().name }} NAFIQPM6</div>
        <div class="truncate text-sm font-bold text-slate-800 dark:text-slate-100">{{ pageTitle() }}</div>
      </div>
      <button
        type="button"
        (click)="openContextualHelp()"
        class="flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 shadow-sm active:scale-95 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
        aria-label="Trợ giúp theo màn hình hiện tại"
        title="Trợ giúp">
        <i class="fa-solid fa-circle-question text-xs" aria-hidden="true"></i>
      </button>
      <button
        type="button"
        (click)="openPalette()"
        class="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 shadow-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
        aria-label="Tìm chức năng hoặc mã truy xuất"
        title="Tìm chức năng hoặc mã truy xuất">
        <i class="fa-solid fa-magnifying-glass text-xs" aria-hidden="true"></i>
      </button>
      <app-notification-bell [headerMode]="true"></app-notification-bell>
      <button
        type="button"
        (click)="mobileMenuRequested.emit()"
        class="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 shadow-sm active:scale-95 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
        aria-label="Mở menu điều hướng"
        title="Menu">
        <i class="fa-solid fa-bars text-xs" aria-hidden="true"></i>
      </button>
    </header>

    <!-- ═══════ COMMAND PALETTE OVERLAY ═══════ -->
    @if (paletteOpen()) {
      <div class="fixed inset-0 z-[200] flex items-start justify-center pt-3 sm:pt-[15vh] px-2 sm:px-4
                  bg-slate-900/60 backdrop-blur-sm fade-in"
           role="dialog"
           aria-modal="true"
           aria-label="Tìm chức năng hoặc mã truy xuất"
           (click)="closePalette()">

        <div class="w-full max-w-lg max-h-[calc(100dvh-1.5rem)] flex flex-col bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden fade-in"
             (click)="$event.stopPropagation()">

          <!-- Search Input -->
          <div class="flex shrink-0 items-center gap-3 px-4 h-14 border-b border-slate-100 dark:border-slate-800">
            <i class="fa-solid fa-magnifying-glass text-indigo-500 text-sm"></i>
            <input
              #paletteInput
              type="text"
              aria-label="Tìm chức năng hoặc nhập mã truy xuất"
              [ngModel]="searchQuery()"
              (ngModelChange)="onSearchInput($event)"
              (keydown)="onPaletteKeydown($event)"
              [placeholder]="brand().searchPlaceholder"
              class="min-w-0 flex-1 bg-transparent text-base sm:text-sm font-medium text-slate-700 dark:text-slate-200 placeholder:text-slate-400 outline-none">
            <kbd class="text-[10px] font-bold text-slate-400 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded-md border border-slate-200 dark:border-slate-700">ESC</kbd>
          </div>

          <div class="shrink-0 px-4 pt-3 flex flex-wrap items-center justify-between gap-2">
            <p class="text-xs text-slate-400 dark:text-slate-500">
              @if (auth.isStandardsAccount()) {
                Hỗ trợ tiếng Việt không dấu, mã nội bộ, số lô và mã truy xuất. Nhấn Enter để mở.
              } @else {
                Hỗ trợ tiếng Việt không dấu, mã truy xuất, SOP, hóa chất và chất chuẩn. Nhấn Enter để mở.
              }
            </p>
            @if (unifiedSearch.canAccessRoute('standards') && !auth.isStandardsAccount()) {
              <div class="inline-flex items-center rounded-lg bg-slate-100 p-0.5 text-[11px] font-semibold dark:bg-slate-800" role="tablist" aria-label="Phạm vi tìm kiếm">
                <button
                  type="button"
                  role="tab"
                  [attr.aria-selected]="unifiedSearch.searchScope() === 'all'"
                  (click)="unifiedSearch.setSearchScope('all')"
                  class="rounded-md px-2 py-0.5 transition"
                  [ngClass]="unifiedSearch.searchScope() === 'all'
                    ? 'bg-white text-indigo-600 shadow-xs dark:bg-slate-700 dark:text-indigo-300'
                    : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'">
                  Tất cả
                </button>
                <button
                  type="button"
                  role="tab"
                  [attr.aria-selected]="unifiedSearch.searchScope() === 'standards'"
                  (click)="unifiedSearch.setSearchScope('standards')"
                  class="rounded-md px-2 py-0.5 transition"
                  [ngClass]="unifiedSearch.searchScope() === 'standards'
                    ? 'bg-white text-indigo-600 shadow-xs dark:bg-slate-700 dark:text-indigo-300'
                    : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'">
                  Chất chuẩn
                </button>
              </div>
            }
          </div>

          @if (searchQuery().trim().length >= 2 && unifiedSearch.standardsSearchState() === 'loading') {
            <div class="shrink-0 mx-4 mt-2 flex items-center gap-2 rounded-lg bg-indigo-50 px-3 py-1.5 text-[11px] font-medium text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300">
              <i class="fa-solid fa-spinner fa-spin text-[10px]" aria-hidden="true"></i>
              <span>Đang tìm chất chuẩn phù hợp...</span>
            </div>
          } @else if (searchQuery().trim().length >= 2 && unifiedSearch.standardsSearchState() === 'error') {
            <div class="shrink-0 mx-4 mt-2 flex items-center justify-between gap-2 rounded-lg bg-amber-50 px-3 py-1.5 text-[11px] font-medium text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
              <span>Chưa tìm được chất chuẩn lúc này. Các kết quả khác vẫn khả dụng.</span>
              <button type="button" (click)="unifiedSearch.retryStandardsSearch()" class="shrink-0 font-bold underline hover:no-underline">Thử lại</button>
            </div>
          } @else if (unifiedSearch.canExpandStandardsSearch()) {
            <div class="shrink-0 mx-4 mt-2 flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-1.5 text-[11px] text-slate-500 dark:bg-slate-800/70 dark:text-slate-400">
              <span>Kết quả hiển thị từ chức năng, SOP và dữ liệu sẵn có.</span>
              <button type="button" (click)="unifiedSearch.searchStandardsNow()" class="shrink-0 font-bold text-indigo-600 hover:underline dark:text-indigo-400">
                Tìm thêm trong Chất chuẩn
              </button>
            </div>
          }

          <!-- Results -->
          <div class="min-h-0 flex-1 max-h-[60dvh] sm:max-h-[50vh] overflow-y-auto overscroll-contain custom-scrollbar py-2">
            @if (filteredItems().length === 0) {
              <div class="px-4 py-8 text-center text-sm text-slate-400">
                <i class="fa-solid fa-search text-2xl mb-2 block opacity-30"></i>
                Không tìm thấy kết quả cho "{{ searchQuery() }}"
              </div>
            } @else {
              @for (item of filteredItems(); track item.id; let i = $index) {
                <button
                  (click)="selectPaletteItem(item)"
                  class="w-full flex items-center gap-3 px-4 py-2.5 text-left
                         transition-colors duration-100"
                  [ngClass]="i === activeIndex()
                    ? 'bg-indigo-50 dark:bg-indigo-900/25 text-indigo-700 dark:text-indigo-300'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'">
                  <span class="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors"
                        [ngClass]="i === activeIndex()
                          ? 'bg-indigo-100 dark:bg-indigo-900/40 text-indigo-600 dark:text-indigo-300'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500'">
                    <i class="fa-solid {{ item.icon }} text-[11px]"></i>
                  </span>
                  <div class="flex-1 min-w-0">
                    <div class="text-sm font-semibold truncate">{{ item.name }}</div>
                    <div class="text-[10px] text-slate-400 dark:text-slate-500">{{ item.category }}</div>
                  </div>
                  @if (i === activeIndex()) {
                    <kbd class="text-[9px] font-bold text-indigo-500 bg-indigo-50 dark:bg-indigo-900/30 px-1.5 py-0.5 rounded border border-indigo-200/50 dark:border-indigo-800/30">↵</kbd>
                  }
                </button>
              }
            }
          </div>
        </div>
      </div>
    }
  `,
  styles: [`
    .soft-ui-mobile-header {
      height: calc(3.5rem + env(safe-area-inset-top, 0px));
      padding-top: env(safe-area-inset-top, 0px);
    }

    .soft-ui-desktop-header {
      left: var(--soft-ui-header-left);
    }

    @media (min-width: 1024px) {
      .soft-ui-desktop-header {
        position: relative;
        inset: auto;
        z-index: 30;
        width: 100%;
        flex: 0 0 auto;
      }
    }
  `]
})
export class AppHeaderComponent implements OnInit, OnDestroy {
  state = inject(StateService);
  auth = inject(AuthService);
  qrService = inject(QrGlobalService);
  changelogService = inject(ChangelogService);
  helpContext = inject(HelpContextService);
  unifiedSearch = inject(UnifiedSearchService);
  private router = inject(Router);
  @Output() mobileMenuRequested = new EventEmitter<void>();

  getAvatarUrl = getAvatarUrl;
  profileMenuOpen = signal(false);
  isOnline = signal(navigator.onLine);
  private currentUrl = signal('');

  // Shared Command Palette signals
  paletteOpen = this.unifiedSearch.paletteOpen;
  searchQuery = this.unifiedSearch.searchQuery;
  activeIndex = this.unifiedSearch.activeIndex;
  filteredItems = this.unifiedSearch.filteredItems;

  @ViewChild('paletteInput') paletteInput!: ElementRef<HTMLInputElement>;

  private onlineListener: (() => void) | undefined;
  private offlineListener: (() => void) | undefined;
  private routerSub: any;

  constructor() {
    effect(() => {
      if (this.paletteOpen()) {
        this.profileMenuOpen.set(false);
        setTimeout(() => this.paletteInput?.nativeElement?.focus(), 50);
      }
    });
  }

  pageTitle = computed(() => {
    const segment = this.currentUrl().split('/')[1]?.split('?')[0] || 'dashboard';
    return ROUTE_TITLES[segment] || 'LIMS Cloud';
  });

  readonly brand = computed(() => appBrandFor(this.auth.isStandardsAccount()));

  goHome() {
    this.router.navigateByUrl(this.brand().home);
  }

  openContextualHelp() {
    this.profileMenuOpen.set(false);
    this.helpContext.toggle();
  }

  openHelpCenter() {
    this.profileMenuOpen.set(false);
    this.helpContext.close();
    void this.router.navigate(['/help']);
  }

  ngOnInit() {
    this.currentUrl.set(this.router.url);
    this.routerSub = this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd)
    ).subscribe(event => this.currentUrl.set(event.urlAfterRedirects));

    this.onlineListener = () => this.isOnline.set(true);
    this.offlineListener = () => this.isOnline.set(false);
    window.addEventListener('online', this.onlineListener);
    window.addEventListener('offline', this.offlineListener);
  }

  ngOnDestroy() {
    if (this.routerSub) this.routerSub.unsubscribe();
    if (this.onlineListener) window.removeEventListener('online', this.onlineListener);
    if (this.offlineListener) window.removeEventListener('offline', this.offlineListener);
  }

  @HostListener('window:keydown', ['$event'])
  handleKeyboardEvent(event: KeyboardEvent) {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      this.openPalette();
    }
  }

  @HostListener('document:keydown.escape')
  onEscape() {
    if (this.paletteOpen()) {
      this.closePalette();
    } else {
      this.profileMenuOpen.set(false);
    }
  }

  // ── Command Palette ──
  openPalette() {
    this.profileMenuOpen.set(false);
    this.unifiedSearch.openPalette('');
  }

  closePalette() {
    this.unifiedSearch.closePalette();
  }

  onSearchInput(value: string) {
    this.unifiedSearch.onSearchInput(value);
  }

  onPaletteKeydown(event: KeyboardEvent) {
    if (event.isComposing) return;
    const items = this.filteredItems();
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      this.activeIndex.update(i => Math.max(0, Math.min(i + 1, items.length - 1)));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      this.activeIndex.update(i => Math.max(0, i - 1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const selected = items[this.activeIndex()];
      if (selected) this.selectPaletteItem(selected);
    }
  }

  selectPaletteItem(item: UnifiedSearchItem) {
    this.unifiedSearch.selectItem(item);
  }

  // ── Profile ──
  toggleProfileMenu() {
    this.profileMenuOpen.update(v => !v);
  }

  openAccountSettings() {
    this.profileMenuOpen.set(false);
    this.router.navigate(['/settings/account/profile']);
  }

  openChangelog() {
    this.profileMenuOpen.set(false);
    this.changelogService.open();
  }

  logout() {
    this.profileMenuOpen.set(false);
    this.auth.logout();
  }
}
