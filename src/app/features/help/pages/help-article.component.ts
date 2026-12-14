import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { HelpService } from '../services/help.service';
import { HelpShellComponent } from '../components/help-shell.component';
import { HelpSearchComponent } from '../components/help-search.component';
import { HelpSidebarComponent } from '../components/help-sidebar.component';
import { HelpArticleContentComponent } from '../components/help-article-content.component';
import { HelpTableOfContentsComponent } from '../components/help-table-of-contents.component';
import { HelpRelatedArticlesComponent } from '../components/help-related-articles.component';
import type { HelpArticle, HelpArticleMeta } from '../models/help-article.model';

type ArticleLoadState = 'loading' | 'ok' | 'not-found' | 'auth-required' | 'forbidden';

@Component({
  selector: 'app-help-article',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CommonModule,
    RouterLink,
    HelpShellComponent,
    HelpSearchComponent,
    HelpSidebarComponent,
    HelpArticleContentComponent,
    HelpTableOfContentsComponent,
    HelpRelatedArticlesComponent,
  ],
  template: `
    <app-help-shell
      [pageTitle]="article()?.title || 'Hướng dẫn sử dụng'"
      [pageSubtitle]="category()?.title || 'Trung tâm hướng dẫn sử dụng LIMS NAFIQPM6'"
      [showBackToHelp]="true">
      <div class="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <!-- Left Category Tree -->
        <div class="lg:col-span-4 xl:col-span-3">
          <app-help-sidebar
            [activeCategorySlug]="category()?.slug ?? null"
            [activeArticleSlug]="articleSlug()" />
        </div>

        <!-- Main Reading Surface -->
        <main class="lg:col-span-8 xl:col-span-6 space-y-4 min-w-0">
          <div class="flex flex-col gap-3">
            <nav aria-label="Đường dẫn" class="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
              <a routerLink="/help" class="hover:text-fuchsia-600 dark:hover:text-fuchsia-400">Trung tâm hướng dẫn</a>
              @if (category(); as cat) {
                <i class="fa-solid fa-chevron-right text-[9px] text-slate-400" aria-hidden="true"></i>
                <a [routerLink]="['/help/danh-muc', cat.slug]" class="hover:text-fuchsia-600 dark:hover:text-fuchsia-400">{{ cat.title }}</a>
              }
              @if (article(); as art) {
                <i class="fa-solid fa-chevron-right text-[9px] text-slate-400" aria-hidden="true"></i>
                <span class="text-slate-800 dark:text-slate-100 truncate">{{ art.title }}</span>
              }
            </nav>

            <app-help-search
              [compact]="true"
              placeholder="Tìm bài hướng dẫn khác…"
              (articleSelected)="openArticle($event)" />
          </div>

          @if (loadState() === 'loading') {
            <div class="soft-ui-panel rounded-2xl border border-[var(--soft-ui-border)] bg-[var(--soft-ui-panel)] p-8 text-center text-xs font-semibold text-slate-400">
              <i class="fa-solid fa-circle-notch fa-spin text-fuchsia-500 mr-2" aria-hidden="true"></i>
              Đang tải nội dung bài hướng dẫn…
            </div>
          } @else if (loadState() === 'ok' && article(); as art) {
            <article class="soft-ui-panel rounded-2xl border border-[var(--soft-ui-border)] bg-[var(--soft-ui-panel)] p-5 sm:p-7">
              <header class="border-b border-[var(--soft-ui-border)] pb-5 mb-6 space-y-2.5">
                <div class="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                  @if (art.applicableVersion) {
                    <span class="rounded-lg bg-[var(--soft-ui-panel-subtle)] border border-[var(--soft-ui-border)] px-2 py-0.5 text-slate-600 dark:text-slate-300">
                      LIMS {{ art.applicableVersion }}
                    </span>
                  }
                  <span class="text-slate-400 dark:text-slate-500 font-medium">
                    Cập nhật ngày {{ formatDate(art.updatedAt) }}
                  </span>
                </div>

                <h1 class="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white leading-snug">
                  {{ art.title }}
                </h1>

                <p class="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                  {{ art.summary }}
                </p>
              </header>

              <app-help-article-content
                [blocks]="art.blocks"
                (actionClicked)="navigateToRoute($event)" />

              <!-- Previous / Next Navigation -->
              @if (adjacent().prev || adjacent().next) {
                <nav aria-label="Chuyển bài viết" class="mt-8 grid grid-cols-1 gap-3 border-t border-[var(--soft-ui-border)] pt-6 sm:grid-cols-2">
                  @if (adjacent().prev; as prev) {
                    <a
                      [routerLink]="['/help/bai-viet', prev.slug]"
                      class="group rounded-2xl border border-[var(--soft-ui-border)] bg-[var(--soft-ui-panel-subtle)] p-3.5 text-left hover:border-fuchsia-300 dark:hover:border-fuchsia-700 transition-colors">
                      <div class="text-[11px] font-bold text-slate-400">
                        <i class="fa-solid fa-arrow-left mr-1" aria-hidden="true"></i> Bài trước
                      </div>
                      <div class="mt-1 text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100 group-hover:text-fuchsia-600 dark:group-hover:text-fuchsia-400">
                        {{ prev.title }}
                      </div>
                    </a>
                  } @else {
                    <div></div>
                  }

                  @if (adjacent().next; as next) {
                    <a
                      [routerLink]="['/help/bai-viet', next.slug]"
                      class="group rounded-2xl border border-[var(--soft-ui-border)] bg-[var(--soft-ui-panel-subtle)] p-3.5 text-right hover:border-fuchsia-300 dark:hover:border-fuchsia-700 transition-colors">
                      <div class="text-[11px] font-bold text-slate-400">
                        Bài tiếp <i class="fa-solid fa-arrow-right ml-1" aria-hidden="true"></i>
                      </div>
                      <div class="mt-1 text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100 group-hover:text-fuchsia-600 dark:group-hover:text-fuchsia-400">
                        {{ next.title }}
                      </div>
                    </a>
                  }
                </nav>
              }

              <app-help-related-articles [articles]="relatedArticles()" />
            </article>
          } @else if (loadState() === 'auth-required') {
            <div class="soft-ui-panel rounded-2xl border border-[var(--soft-ui-border)] bg-[var(--soft-ui-panel)] p-8 text-center space-y-3">
              <div class="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-fuchsia-50 dark:bg-fuchsia-950/40 text-fuchsia-600 dark:text-fuchsia-400">
                <i class="fa-solid fa-lock text-lg" aria-hidden="true"></i>
              </div>
              <h2 class="text-base font-extrabold text-slate-800 dark:text-slate-100">
                Tài liệu dành cho người dùng đã đăng nhập
              </h2>
              <p class="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                Vui lòng đăng nhập LIMS NAFIQPM6 để xem bài hướng dẫn nghiệp vụ này.
              </p>
              <div class="flex flex-wrap items-center justify-center gap-2 pt-1">
                <a routerLink="/" class="rounded-xl bg-gradient-soft px-4 py-2 text-xs font-bold text-white shadow-soft-sm">
                  Đăng nhập LIMS
                </a>
                <a routerLink="/help" class="rounded-xl border border-[var(--soft-ui-border)] bg-[var(--soft-ui-panel-subtle)] px-4 py-2 text-xs font-bold text-slate-700 dark:text-slate-200">
                  Về Trung tâm hướng dẫn
                </a>
              </div>
            </div>
          } @else if (loadState() === 'forbidden') {
            <div class="soft-ui-panel rounded-2xl border border-[var(--soft-ui-border)] bg-[var(--soft-ui-panel)] p-8 text-center space-y-3">
              <div class="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400">
                <i class="fa-solid fa-shield-halved text-lg" aria-hidden="true"></i>
              </div>
              <h2 class="text-base font-extrabold text-slate-800 dark:text-slate-100">
                Bạn chưa có quyền xem bài viết này
              </h2>
              <p class="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                Hãy liên hệ quản trị viên nếu bạn cần bài viết này cho công việc.
              </p>
              <a routerLink="/help" class="inline-flex rounded-xl bg-gradient-soft px-4 py-2 text-xs font-bold text-white shadow-soft-sm">
                Về Trung tâm hướng dẫn
              </a>
            </div>
          } @else {
            <div class="soft-ui-panel rounded-2xl border border-[var(--soft-ui-border)] bg-[var(--soft-ui-panel)] p-8 text-center space-y-3">
              <i class="fa-solid fa-file-circle-question text-3xl text-slate-300 dark:text-slate-600" aria-hidden="true"></i>
              <h2 class="text-base font-extrabold text-slate-800 dark:text-slate-100">
                Không tìm thấy bài hướng dẫn
              </h2>
              <p class="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                Liên kết có thể đã thay đổi. Hãy tìm bài viết khác trong Trung tâm hướng dẫn.
              </p>
              <a routerLink="/help" class="inline-flex rounded-xl bg-gradient-soft px-4 py-2 text-xs font-bold text-white shadow-soft-sm">
                Về Trung tâm hướng dẫn
              </a>
            </div>
          }
        </main>

        <!-- Right Sticky TOC on XL -->
        <div class="hidden xl:block xl:col-span-3">
          @if (article(); as art) {
            <app-help-table-of-contents [blocks]="art.blocks" />
          }
        </div>
      </div>
    </app-help-shell>
  `,
})
export class HelpArticleComponent implements OnInit {
  readonly help = inject(HelpService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly articleSlug = signal('');
  readonly loadState = signal<ArticleLoadState>('loading');
  readonly article = signal<HelpArticle | null>(null);

  readonly category = computed(() => {
    const art = this.article();
    return art ? this.help.getCategoryById(art.categoryId) : undefined;
  });

  readonly adjacent = computed(() => {
    const art = this.article();
    return art ? this.help.getAdjacentArticles(art) : { prev: null, next: null };
  });

  readonly relatedArticles = computed(() => {
    const art = this.article();
    return art ? this.help.getRelatedArticles(art) : [];
  });

  ngOnInit(): void {
    this.route.paramMap.subscribe((params) => {
      const slug = params.get('slug') ?? '';
      this.articleSlug.set(slug);
      void this.loadSlug(slug);
    });
  }

  private async loadSlug(slug: string): Promise<void> {
    this.loadState.set('loading');
    this.article.set(null);

    const result = await this.help.loadArticleBySlug(slug);
    this.loadState.set(result.status);
    this.article.set(result.article);
  }

  openArticle(meta: HelpArticleMeta): void {
    void this.router.navigate(['/help/bai-viet', meta.slug]);
  }

  navigateToRoute(route: string): void {
    void this.router.navigateByUrl(route);
  }

  formatDate(isoDate: string): string {
    const parts = isoDate.split('-');
    if (parts.length !== 3) return isoDate;
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
}
