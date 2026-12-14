import { ChangeDetectionStrategy, Component, OnInit, computed, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { HelpService } from '../services/help.service';
import { HelpShellComponent } from '../components/help-shell.component';
import { HelpSearchComponent } from '../components/help-search.component';
import type { HelpArticleMeta } from '../models/help-article.model';
import type { HelpCategoryAccent } from '../models/help-category.model';

@Component({
  selector: 'app-help-center',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, RouterLink, HelpShellComponent, HelpSearchComponent],
  template: `
    <app-help-shell
      pageTitle="Trung tâm hướng dẫn sử dụng"
      pageSubtitle="Tìm hướng dẫn sử dụng LIMS NAFIQPM6 theo công việc của bạn.">
      <!-- Hero Search Panel with Nano Banana Soft UI Illustration -->
      <section class="soft-ui-panel overflow-hidden rounded-2xl border border-[var(--soft-ui-border)] bg-[var(--soft-ui-panel)] p-5 sm:p-7">
        <div class="grid grid-cols-1 items-center gap-6 lg:grid-cols-12">
          <div class="lg:col-span-7 space-y-4 text-center lg:text-left">
            <div class="inline-flex items-center gap-2 rounded-full border border-fuchsia-200/70 dark:border-fuchsia-800/50 bg-fuchsia-50/70 dark:bg-fuchsia-950/30 px-3 py-1 text-[11px] font-bold text-fuchsia-700 dark:text-fuchsia-300">
              <i class="fa-solid fa-book-open text-[10px]" aria-hidden="true"></i>
              <span>{{ help.isAuthenticated() ? 'Hướng dẫn dành cho bạn' : 'Hướng dẫn chung' }}</span>
            </div>

            <h1 class="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-800 dark:text-slate-100">
              Bạn cần hỗ trợ gì khi sử dụng LIMS?
            </h1>

            <p class="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              Bạn có thể tìm có dấu hoặc không dấu, chẳng hạn “quét QR” hoặc “quen mat khau”.
            </p>

            <div class="pt-0.5 text-left">
              <app-help-search
                placeholder="Tìm kiếm hướng dẫn, chức năng hoặc câu hỏi…"
                (articleSelected)="openArticle($event)" />
            </div>

            @if (quickTopics().length > 0) {
              <div class="flex flex-wrap items-center justify-center lg:justify-start gap-2 pt-1">
                <span class="text-[11px] font-semibold text-slate-400 dark:text-slate-500">Gợi ý nhanh:</span>
                @for (topic of quickTopics(); track topic.id) {
                  <a
                    [routerLink]="['/help/bai-viet', topic.slug]"
                    class="inline-flex items-center gap-1.5 rounded-full border border-[var(--soft-ui-border)] bg-[var(--soft-ui-panel-subtle)] px-3 py-1 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:border-fuchsia-300 dark:hover:border-fuchsia-700 hover:text-fuchsia-600 dark:hover:text-fuchsia-400 transition-colors">
                    <i class="fa-solid {{ topic.icon || 'fa-book-open' }} text-[10px] text-fuchsia-500 dark:text-fuchsia-400" aria-hidden="true"></i>
                    <span>{{ topic.title }}</span>
                  </a>
                }
              </div>
            }
          </div>

          <div class="lg:col-span-5">
            <div class="overflow-hidden rounded-2xl border border-[var(--soft-ui-border)] bg-[var(--soft-ui-panel-subtle)] shadow-soft-sm">
              <img
                src="/assets/help/help-hero-lims.jpg"
                alt="Minh họa trung tâm hướng dẫn sử dụng LIMS NAFIQPM6"
                width="1200"
                height="675"
                class="aspect-video w-full object-cover block dark:brightness-95"
                loading="eager" />
            </div>
          </div>
        </div>
      </section>

      <!-- Highlighted Start Guide for Unauthenticated Users -->
      @if (!help.isAuthenticated() && primaryAuthArticle(); as startArticle) {
        <section class="mt-5">
          <a
            [routerLink]="['/help/bai-viet', startArticle.slug]"
            class="group flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl border border-fuchsia-200/80 dark:border-fuchsia-800/60 bg-gradient-to-r from-fuchsia-50/80 via-white to-indigo-50/50 dark:from-fuchsia-950/30 dark:via-slate-900 dark:to-indigo-950/20 p-4 sm:p-5 shadow-soft-sm hover:shadow-soft-md transition-all">
            <div class="flex items-start gap-3.5 min-w-0">
              <div class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-soft text-white shadow-soft-md">
                <i class="fa-solid fa-compass text-base" aria-hidden="true"></i>
              </div>
              <div class="min-w-0">
                <div class="text-[11px] font-extrabold uppercase tracking-wider text-fuchsia-600 dark:text-fuchsia-400">
                  Hướng dẫn nổi bật
                </div>
                <div class="mt-0.5 text-sm sm:text-base font-extrabold text-slate-800 dark:text-slate-100 group-hover:text-fuchsia-700 dark:group-hover:text-fuchsia-300 transition-colors">
                  {{ startArticle.title }}
                </div>
                <p class="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                  {{ startArticle.summary }}
                </p>
              </div>
            </div>
            <span class="inline-flex shrink-0 items-center gap-1.5 self-start sm:self-center rounded-xl bg-white dark:bg-slate-800 border border-[var(--soft-ui-border)] px-3.5 py-2 text-xs font-bold text-fuchsia-700 dark:text-fuchsia-300 shadow-soft-sm">
              <span>Đọc ngay</span>
              <i class="fa-solid fa-arrow-right text-[10px]" aria-hidden="true"></i>
            </span>
          </a>
        </section>
      }

      <!-- Category Cards Grid -->
      <section aria-label="Danh mục hướng dẫn" class="mt-6">
        <div class="mb-3 flex items-center justify-between">
          <h2 class="text-sm sm:text-base font-extrabold text-slate-800 dark:text-slate-100">
            Danh mục hướng dẫn
          </h2>
          <span class="text-xs font-semibold text-slate-400 dark:text-slate-500">
            {{ help.visibleArticles().length }} bài viết
          </span>
        </div>

        @if (help.isLoading() && !help.isLoaded()) {
          <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            @for (skeleton of [1, 2, 3]; track skeleton) {
              <div class="h-36 rounded-2xl border border-[var(--soft-ui-border)] bg-[var(--soft-ui-panel)] p-5 animate-pulse"></div>
            }
          </div>
        } @else {
          <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            @for (category of help.visibleCategories(); track category.id) {
              <a
                [routerLink]="['/help/danh-muc', category.slug]"
                class="group soft-ui-panel flex flex-col justify-between overflow-hidden rounded-2xl border border-[var(--soft-ui-border)] bg-[var(--soft-ui-panel)] hover:border-fuchsia-300 dark:hover:border-fuchsia-700 hover:shadow-soft-md transition-all">
                <div>
                  @if (category.illustration) {
                    <div class="relative h-32 w-full overflow-hidden border-b border-[var(--soft-ui-border)] bg-[var(--soft-ui-panel-subtle)]">
                      <img
                        [src]="category.illustration"
                        [alt]="category.illustrationAlt || category.title"
                        width="1200"
                        height="675"
                        class="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03] dark:brightness-95"
                        loading="lazy" />
                      <span
                        class="absolute left-3 top-3 flex h-9 w-9 items-center justify-center rounded-xl border border-white/80 dark:border-slate-800 text-xs shadow-soft-md backdrop-blur-sm"
                        [ngClass]="accentClasses(category.accent)">
                        <i class="fa-solid {{ category.icon }}" aria-hidden="true"></i>
                      </span>
                      <span class="absolute right-3 top-3 rounded-lg bg-white/90 dark:bg-slate-900/90 border border-[var(--soft-ui-border)] px-2.5 py-0.5 text-[11px] font-bold text-slate-600 dark:text-slate-300 shadow-soft-sm backdrop-blur-sm">
                        {{ help.getArticlesByCategory(category.id).length }} bài
                      </span>
                    </div>
                  }

                  <div class="p-4 sm:p-5">
                    @if (!category.illustration) {
                      <div class="mb-3.5 flex items-center justify-between gap-2">
                        <span
                          class="flex h-11 w-11 items-center justify-center rounded-xl text-sm shadow-soft-sm"
                          [ngClass]="accentClasses(category.accent)">
                          <i class="fa-solid {{ category.icon }}" aria-hidden="true"></i>
                        </span>
                        <span class="rounded-lg bg-[var(--soft-ui-panel-subtle)] border border-[var(--soft-ui-border)] px-2.5 py-1 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                          {{ help.getArticlesByCategory(category.id).length }} bài
                        </span>
                      </div>
                    }

                    <h3 class="text-sm sm:text-[15px] font-extrabold text-slate-800 dark:text-slate-100 group-hover:text-fuchsia-600 dark:group-hover:text-fuchsia-400 transition-colors">
                      {{ category.title }}
                    </h3>
                    <p class="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                      {{ category.description }}
                    </p>
                  </div>
                </div>

                <div class="px-4 sm:px-5 pb-4 inline-flex items-center gap-1.5 text-xs font-bold text-fuchsia-600 dark:text-fuchsia-400">
                  <span>Xem danh mục</span>
                  <i class="fa-solid fa-arrow-right text-[10px] transition-transform group-hover:translate-x-0.5" aria-hidden="true"></i>
                </div>
              </a>
            }
          </div>
        }
      </section>

      <!-- Popular / Featured Guides -->
      @if (help.featuredArticles().length > 0) {
        <section aria-label="Hướng dẫn thường dùng" class="mt-8">
          <h2 class="mb-3 text-sm sm:text-base font-extrabold text-slate-800 dark:text-slate-100">
            Hướng dẫn thường dùng
          </h2>
          <div class="soft-ui-panel divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden rounded-2xl border border-[var(--soft-ui-border)] bg-[var(--soft-ui-panel)]">
            @for (article of help.featuredArticles(); track article.id) {
              <a
                [routerLink]="['/help/bai-viet', article.slug]"
                class="group flex items-center justify-between gap-3.5 px-4 sm:px-5 py-3.5 hover:bg-[var(--soft-ui-panel-subtle)] transition-colors">
                <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--soft-ui-border)] bg-[var(--soft-ui-panel-subtle)] text-fuchsia-600 dark:text-fuchsia-400 group-hover:bg-fuchsia-50 dark:group-hover:bg-fuchsia-950/40 transition-colors">
                  <i class="fa-solid {{ article.icon || 'fa-book-open' }} text-xs" aria-hidden="true"></i>
                </span>
                <div class="min-w-0 flex-1">
                  <div class="flex items-center gap-2">
                    <span class="truncate text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100 group-hover:text-fuchsia-600 dark:group-hover:text-fuchsia-400 transition-colors">
                      {{ article.title }}
                    </span>
                  </div>
                  <p class="mt-0.5 line-clamp-1 text-xs text-slate-500 dark:text-slate-400">
                    {{ article.summary }}
                  </p>
                </div>
                <i class="fa-solid fa-chevron-right shrink-0 text-[11px] text-slate-400 group-hover:text-fuchsia-500 transition-colors" aria-hidden="true"></i>
              </a>
            }
          </div>
        </section>
      }

      @if (!help.isAuthenticated()) {
        <div class="mt-6 rounded-2xl border border-[var(--soft-ui-border)] bg-[var(--soft-ui-panel)] px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-300">
          <div class="flex items-start gap-2.5">
            <i class="fa-solid fa-lock text-fuchsia-600 dark:text-fuchsia-400 mt-0.5 shrink-0" aria-hidden="true"></i>
            <span>Đăng nhập để xem thêm hướng dẫn phù hợp với công việc của bạn.</span>
          </div>
          <a
            routerLink="/"
            class="shrink-0 inline-flex items-center justify-center rounded-xl bg-gradient-soft px-4 py-2 text-xs font-bold text-white shadow-soft-sm hover:opacity-95 transition-opacity">
            Đăng nhập LIMS
          </a>
        </div>
      }
    </app-help-shell>
  `,
})
export class HelpCenterComponent implements OnInit {
  readonly help = inject(HelpService);
  private readonly router = inject(Router);

  readonly primaryAuthArticle = computed(() =>
    this.help.visibleArticles().find((article) => article.id === 'AUTH-001') ?? null,
  );

  readonly quickTopics = computed(() => {
    const preferredIds = this.help.isAuthenticated()
      ? ['OPS-002', 'OPS-001', 'INV-001', 'STD-001', 'HOME-003']
      : ['AUTH-004', 'AUTH-005', 'PWA-002', 'AUTH-006'];
    const byId = new Map(this.help.visibleArticles().map((item) => [item.id, item]));
    return preferredIds
      .map((id) => byId.get(id))
      .filter((item): item is HelpArticleMeta => Boolean(item))
      .slice(0, 4);
  });

  ngOnInit(): void {
    void this.help.ensureLoaded();
  }

  openArticle(article: HelpArticleMeta): void {
    void this.router.navigate(['/help/bai-viet', article.slug]);
  }

  accentClasses(accent: HelpCategoryAccent): string {
    const map: Record<HelpCategoryAccent, string> = {
      fuchsia: 'bg-fuchsia-50 text-fuchsia-600 dark:bg-fuchsia-950/50 dark:text-fuchsia-400',
      indigo: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/50 dark:text-indigo-400',
      emerald: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-400',
      amber: 'bg-amber-50 text-amber-600 dark:bg-amber-950/50 dark:text-amber-400',
      sky: 'bg-sky-50 text-sky-600 dark:bg-sky-950/50 dark:text-sky-400',
      teal: 'bg-teal-50 text-teal-600 dark:bg-teal-950/50 dark:text-teal-400',
      slate: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
    };
    return map[accent] ?? map.fuchsia;
  }
}
