import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { HelpService } from '../services/help.service';
import { HelpShellComponent } from '../components/help-shell.component';
import { HelpSearchComponent } from '../components/help-search.component';
import { HelpSidebarComponent } from '../components/help-sidebar.component';
import type { HelpArticleMeta } from '../models/help-article.model';

@Component({
  selector: 'app-help-category',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, RouterLink, HelpShellComponent, HelpSearchComponent, HelpSidebarComponent],
  template: `
    <app-help-shell
      [pageTitle]="category()?.title || 'Danh mục hướng dẫn'"
      [pageSubtitle]="category()?.description || 'Danh sách bài viết hướng dẫn sử dụng LIMS NAFIQPM6.'"
      [showBackToHelp]="true">
      <div class="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div class="lg:col-span-4 xl:col-span-3">
          <app-help-sidebar [activeCategorySlug]="categorySlug()" />
        </div>

        <main class="lg:col-span-8 xl:col-span-9 space-y-5 min-w-0">
          <!-- Breadcrumb -->
          <nav aria-label="Đường dẫn" class="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
            <a routerLink="/help" class="hover:text-fuchsia-600 dark:hover:text-fuchsia-400">Trung tâm hướng dẫn</a>
            <i class="fa-solid fa-chevron-right text-[9px] text-slate-400" aria-hidden="true"></i>
            <span class="text-slate-800 dark:text-slate-100">{{ category()?.title || 'Danh mục' }}</span>
          </nav>

          <app-help-search
            [compact]="true"
            placeholder="Tìm bài viết trong Trung tâm hướng dẫn…"
            (articleSelected)="openArticle($event)" />

          @if (category(); as cat) {
            <section class="soft-ui-panel rounded-2xl border border-[var(--soft-ui-border)] bg-[var(--soft-ui-panel)] p-5 sm:p-6">
              <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[var(--soft-ui-border)] pb-4 mb-4">
                <div class="flex items-start gap-3.5 min-w-0">
                  <div class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-fuchsia-50 dark:bg-fuchsia-950/40 text-fuchsia-600 dark:text-fuchsia-400">
                    <i class="fa-solid {{ cat.icon }}" aria-hidden="true"></i>
                  </div>
                  <div class="min-w-0">
                    <h1 class="text-lg sm:text-xl font-extrabold text-slate-800 dark:text-slate-100">
                      {{ cat.title }}
                    </h1>
                    <p class="mt-1 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                      {{ cat.description }}
                    </p>
                  </div>
                </div>

                @if (cat.illustration) {
                  <div class="shrink-0 sm:w-44 overflow-hidden rounded-xl border border-[var(--soft-ui-border)] bg-[var(--soft-ui-panel-subtle)]">
                    <img
                      [src]="cat.illustration"
                      [alt]="cat.illustrationAlt || cat.title"
                      width="1200"
                      height="675"
                      class="aspect-video w-full object-cover block dark:brightness-95"
                      loading="lazy" />
                  </div>
                }
              </div>

              <div class="divide-y divide-slate-100 dark:divide-slate-800">
                @for (article of articles(); track article.id) {
                  <a
                    [routerLink]="['/help/bai-viet', article.slug]"
                    class="group flex items-start justify-between gap-3.5 py-3.5 first:pt-1 last:pb-1">
                    <span class="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--soft-ui-border)] bg-[var(--soft-ui-panel-subtle)] text-fuchsia-600 dark:text-fuchsia-400 group-hover:bg-fuchsia-50 dark:group-hover:bg-fuchsia-950/40 transition-colors">
                      <i class="fa-solid {{ article.icon || 'fa-book-open' }} text-xs" aria-hidden="true"></i>
                    </span>
                    <div class="min-w-0 flex-1">
                      <div class="flex items-center gap-2">
                        <span class="text-sm font-bold text-slate-800 dark:text-slate-100 group-hover:text-fuchsia-600 dark:group-hover:text-fuchsia-400 transition-colors">
                          {{ article.title }}
                        </span>
                      </div>
                      <p class="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                        {{ article.summary }}
                      </p>
                    </div>
                    <i class="fa-solid fa-chevron-right mt-1 shrink-0 text-[11px] text-slate-400 group-hover:text-fuchsia-500 transition-colors" aria-hidden="true"></i>
                  </a>
                }
              </div>
            </section>
          } @else if (help.isLoaded()) {
            <div class="soft-ui-panel rounded-2xl border border-[var(--soft-ui-border)] bg-[var(--soft-ui-panel)] p-8 text-center space-y-3">
              <i class="fa-solid fa-folder-open text-3xl text-slate-300 dark:text-slate-600" aria-hidden="true"></i>
              <h2 class="text-base font-extrabold text-slate-800 dark:text-slate-100">
                Không tìm thấy danh mục hướng dẫn
              </h2>
              <p class="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                Kiểm tra đường dẫn và đăng nhập bằng tài khoản có quyền xem danh mục này.
              </p>
              <a
                routerLink="/help"
                class="inline-flex items-center gap-2 rounded-xl bg-gradient-soft px-4 py-2 text-xs font-bold text-white shadow-soft-sm">
                Quay lại Trung tâm hướng dẫn
              </a>
            </div>
          }
        </main>
      </div>
    </app-help-shell>
  `,
})
export class HelpCategoryComponent implements OnInit {
  readonly help = inject(HelpService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly categorySlug = signal('');

  readonly category = computed(() => this.help.getCategoryBySlug(this.categorySlug()));
  readonly articles = computed(() => {
    const cat = this.category();
    return cat ? this.help.getArticlesByCategory(cat.id) : [];
  });

  ngOnInit(): void {
    void this.help.ensureLoaded();
    this.route.paramMap.subscribe((params) => {
      this.categorySlug.set(params.get('categorySlug') ?? '');
    });
  }

  openArticle(article: HelpArticleMeta): void {
    void this.router.navigate(['/help/bai-viet', article.slug]);
  }
}
