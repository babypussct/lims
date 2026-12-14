import { ChangeDetectionStrategy, Component, OnInit, computed, effect, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { ROUTE_TITLES } from '../../../core/layout/navigation.config';
import { AppModalShellComponent } from '../../../shared/components/ui/modal-shell/modal-shell.component';
import { HelpContextService } from '../services/help-context.service';
import { HelpService } from '../services/help.service';
import { HelpSearchComponent } from './help-search.component';
import { HelpArticleContentComponent } from './help-article-content.component';
import type { HelpArticle, HelpArticleMeta } from '../models/help-article.model';

@Component({
  selector: 'app-help-context-drawer',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, AppModalShellComponent, HelpSearchComponent, HelpArticleContentComponent],
  template: `
    @if (helpContext.isOpen()) {
      <app-modal-shell
        id="help-context-drawer"
        placement="drawer"
        size="md"
        [title]="selectedArticle() ? selectedArticle()!.title : 'Trợ giúp nhanh'"
        [description]="selectedArticle() ? selectedArticle()!.summary : currentScreenTitle()"
        [showFooter]="true"
        (closed)="close()">

        <div modalBody class="space-y-4">
          @if (selectedArticle(); as article) {
            <!-- Inline article view inside drawer: preserves active screen & unsaved form inputs -->
            <div class="flex items-center justify-between gap-2 pb-2 border-b border-[var(--soft-ui-border)]">
              <button
                type="button"
                (click)="backToList()"
                class="inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-[var(--soft-ui-panel-subtle)] transition-colors cursor-pointer">
                <i class="fa-solid fa-arrow-left text-[11px]" aria-hidden="true"></i>
                <span>Quay lại gợi ý</span>
              </button>
            </div>

            <app-help-article-content
              [blocks]="article.blocks"
              [compact]="true"
              (actionClicked)="navigateFromDrawer($event)" />
          } @else {
            <app-help-search
              [compact]="true"
              placeholder="Tìm kiếm hướng dẫn nhanh…"
              (articleSelected)="openInlineArticle($event)" />

            @if (isArticleLoading() || help.isLoading()) {
              <div class="flex items-center justify-center gap-2 py-8 text-xs font-semibold text-slate-400">
                <i class="fa-solid fa-circle-notch fa-spin text-fuchsia-500" aria-hidden="true"></i>
                <span>Đang tải hướng dẫn…</span>
              </div>
            } @else {
              <section aria-label="Hướng dẫn cho màn hình này" class="space-y-2">
                <div class="text-[11px] font-extrabold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Hướng dẫn cho màn hình này
                </div>

                <div class="space-y-2">
                  @for (item of contextArticles(); track item.id) {
                    <button
                      type="button"
                      (click)="openInlineArticle(item)"
                      class="w-full flex items-start justify-between gap-3 rounded-2xl border border-[var(--soft-ui-border)] bg-[var(--soft-ui-panel-subtle)] px-3.5 py-3 text-left hover:border-fuchsia-300 dark:hover:border-fuchsia-700 hover:bg-white dark:hover:bg-slate-800/70 transition-all cursor-pointer">
                      <span class="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[var(--soft-ui-border)] bg-white dark:bg-slate-900 text-fuchsia-600 dark:text-fuchsia-400">
                        <i class="fa-solid {{ item.icon || 'fa-book-open' }} text-xs" aria-hidden="true"></i>
                      </span>
                      <div class="min-w-0 flex-1">
                        <div class="text-xs sm:text-[13px] font-bold text-slate-800 dark:text-slate-100">
                          {{ item.title }}
                        </div>
                        <p class="mt-0.5 line-clamp-2 text-[11px] text-slate-500 dark:text-slate-400">
                          {{ item.summary }}
                        </p>
                      </div>
                      <i class="fa-solid fa-chevron-right mt-1 shrink-0 text-[10px] text-slate-400" aria-hidden="true"></i>
                    </button>
                  }
                </div>
              </section>

              @if (quickSupportArticles().length > 0) {
                <section aria-label="Hỗ trợ nhanh" class="space-y-2 pt-2 border-t border-[var(--soft-ui-border)]">
                  <div class="text-[11px] font-extrabold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    Thường dùng
                  </div>
                  <div class="space-y-1.5">
                    @for (item of quickSupportArticles(); track item.id) {
                      <button
                        type="button"
                        (click)="openInlineArticle(item)"
                        class="w-full flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-[var(--soft-ui-panel-subtle)] hover:text-fuchsia-600 dark:hover:text-fuchsia-400 transition-colors cursor-pointer">
                        <span class="inline-flex items-center gap-2 min-w-0">
                          <i class="fa-solid {{ item.icon || 'fa-book-open' }} shrink-0 text-[11px] text-fuchsia-500 dark:text-fuchsia-400" aria-hidden="true"></i>
                          <span class="truncate">{{ item.title }}</span>
                        </span>
                        <i class="fa-solid fa-chevron-right shrink-0 text-[10px] text-slate-400" aria-hidden="true"></i>
                      </button>
                    }
                  </div>
                </section>
              }
            }
          }
        </div>

        <div modalFooter class="w-full flex items-center justify-between gap-2">
          <button
            type="button"
            (click)="openFullHelpCenter()"
            class="inline-flex items-center gap-2 rounded-xl border border-fuchsia-200/80 dark:border-fuchsia-800/60 bg-fuchsia-50/70 dark:bg-fuchsia-950/30 px-3.5 py-2 text-xs font-bold text-fuchsia-700 dark:text-fuchsia-300 hover:bg-fuchsia-100/70 dark:hover:bg-fuchsia-900/40 transition-colors cursor-pointer">
            <span>{{ selectedArticle() ? 'Mở bài viết đầy đủ' : 'Mở Trung tâm hướng dẫn' }}</span>
            <i class="fa-solid fa-arrow-up-right-from-square text-[10px]" aria-hidden="true"></i>
          </button>

          <button
            type="button"
            (click)="close()"
            class="rounded-xl bg-slate-900 hover:bg-slate-800 text-white dark:bg-slate-100 dark:hover:bg-white dark:text-slate-900 px-4 py-2 text-xs font-bold transition-colors cursor-pointer">
            Đóng
          </button>
        </div>
      </app-modal-shell>
    }
  `,
})
export class HelpContextDrawerComponent implements OnInit {
  readonly helpContext = inject(HelpContextService);
  readonly help = inject(HelpService);
  private readonly router = inject(Router);

  readonly selectedArticle = signal<HelpArticle | null>(null);
  readonly isArticleLoading = signal(false);

  readonly currentUrl = computed(() => {
    // Re-read Router.url whenever drawer opens
    this.helpContext.isOpen();
    return this.router.url || '/dashboard';
  });

  readonly currentScreenTitle = computed(() => {
    const segment = this.currentUrl().replace(/^\//, '').split(/[/?#]/)[0] || 'dashboard';
    return ROUTE_TITLES[segment] || 'Không gian làm việc LIMS';
  });

  readonly contextArticles = computed(() =>
    this.help.getContextArticles(this.currentUrl()).slice(0, 5),
  );

  readonly quickSupportArticles = computed(() => {
    const shownIds = new Set(this.contextArticles().map((item) => item.id));
    return this.help
      .featuredArticles()
      .filter((item) => !shownIds.has(item.id))
      .slice(0, 3);
  });

  constructor() {
    effect(() => {
      if (this.helpContext.isOpen()) {
        const slug = this.helpContext.requestedArticleSlug();
        void this.help.ensureLoaded().then(() => {
          if (slug) {
            void this.loadArticleSlug(slug);
          } else {
            this.selectedArticle.set(null);
          }
        });
      }
    });
  }

  ngOnInit(): void {
    void this.help.ensureLoaded();
  }

  async openInlineArticle(meta: HelpArticleMeta): Promise<void> {
    await this.loadArticleSlug(meta.slug);
  }

  private async loadArticleSlug(slug: string): Promise<void> {
    this.isArticleLoading.set(true);
    try {
      const result = await this.help.loadArticleBySlug(slug);
      if (result.status === 'ok' && result.article) {
        this.selectedArticle.set(result.article);
      }
    } finally {
      this.isArticleLoading.set(false);
    }
  }

  backToList(): void {
    this.selectedArticle.set(null);
  }

  openFullHelpCenter(): void {
    const active = this.selectedArticle();
    this.close();
    if (active) {
      void this.router.navigate(['/help/bai-viet', active.slug]);
    } else {
      void this.router.navigate(['/help']);
    }
  }

  navigateFromDrawer(route: string): void {
    this.close();
    void this.router.navigateByUrl(route);
  }

  close(): void {
    this.selectedArticle.set(null);
    this.helpContext.close();
  }
}
