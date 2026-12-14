import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { HelpService } from '../services/help.service';

@Component({
  selector: 'app-help-sidebar',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, RouterLink],
  template: `
    <aside aria-label="Danh mục hướng dẫn" class="w-full">
      <!-- Mobile collapsible trigger -->
      <button
        type="button"
        (click)="mobileOpen.set(!mobileOpen())"
        [attr.aria-expanded]="mobileOpen()"
        class="mb-3 flex w-full items-center justify-between rounded-2xl border border-[var(--soft-ui-border)] bg-[var(--soft-ui-panel)] px-4 py-3 text-xs font-bold text-slate-700 dark:text-slate-200 lg:hidden cursor-pointer">
        <span class="inline-flex items-center gap-2">
          <i class="fa-solid fa-bars-staggered text-fuchsia-600 dark:text-fuchsia-400" aria-hidden="true"></i>
          <span>Danh mục hướng dẫn</span>
        </span>
        <i
          class="fa-solid fa-chevron-down text-[11px] text-slate-400 transition-transform"
          [class.rotate-180]="mobileOpen()"
          aria-hidden="true"></i>
      </button>

      <nav
        class="rounded-2xl border border-[var(--soft-ui-border)] bg-[var(--soft-ui-panel)] p-3 space-y-3"
        [class.hidden]="!mobileOpen()"
        [class.lg:block]="true">
        <a
          routerLink="/help"
          (click)="mobileOpen.set(false)"
          class="flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-bold transition-colors"
          [class.bg-fuchsia-50]="!activeCategorySlug() && !activeArticleSlug()"
          [class.text-fuchsia-700]="!activeCategorySlug() && !activeArticleSlug()"
          [class.dark:bg-fuchsia-950/40]="!activeCategorySlug() && !activeArticleSlug()"
          [class.dark:text-fuchsia-300]="!activeCategorySlug() && !activeArticleSlug()"
          [class.text-slate-600]="activeCategorySlug() || activeArticleSlug()"
          [class.dark:text-slate-300]="activeCategorySlug() || activeArticleSlug()"
          [class.hover:bg-[var(--soft-ui-panel-subtle)]]="activeCategorySlug() || activeArticleSlug()">
          <i class="fa-solid fa-house text-[11px]" aria-hidden="true"></i>
          <span>Trang chủ hướng dẫn</span>
        </a>

        @for (category of help.visibleCategories(); track category.id) {
          <div class="space-y-1">
            <a
              [routerLink]="['/help/danh-muc', category.slug]"
              (click)="mobileOpen.set(false)"
              class="flex items-center justify-between gap-2 rounded-xl px-3 py-1.5 text-[11px] font-extrabold uppercase tracking-wider transition-colors"
              [class.text-fuchsia-600]="activeCategorySlug() === category.slug"
              [class.dark:text-fuchsia-400]="activeCategorySlug() === category.slug"
              [class.text-slate-400]="activeCategorySlug() !== category.slug"
              [class.dark:text-slate-500]="activeCategorySlug() !== category.slug"
              [class.hover:text-slate-700]="activeCategorySlug() !== category.slug"
              [class.dark:hover:text-slate-200]="activeCategorySlug() !== category.slug">
              <span class="truncate">{{ category.title }}</span>
              <span class="shrink-0 text-[10px] font-semibold opacity-75">
                {{ help.getArticlesByCategory(category.id).length }}
              </span>
            </a>

            <div class="space-y-0.5 pl-1">
              @for (article of help.getArticlesByCategory(category.id); track article.id) {
                <a
                  [routerLink]="['/help/bai-viet', article.slug]"
                  (click)="mobileOpen.set(false)"
                  class="block rounded-xl px-3 py-1.5 text-xs transition-colors"
                  [class.bg-fuchsia-50]="activeArticleSlug() === article.slug"
                  [class.font-bold]="activeArticleSlug() === article.slug"
                  [class.text-fuchsia-700]="activeArticleSlug() === article.slug"
                  [class.dark:bg-fuchsia-950/40]="activeArticleSlug() === article.slug"
                  [class.dark:text-fuchsia-300]="activeArticleSlug() === article.slug"
                  [class.text-slate-600]="activeArticleSlug() !== article.slug"
                  [class.dark:text-slate-300]="activeArticleSlug() !== article.slug"
                  [class.hover:bg-[var(--soft-ui-panel-subtle)]]="activeArticleSlug() !== article.slug">
                  {{ article.title }}
                </a>
              }
            </div>
          </div>
        }
      </nav>
    </aside>
  `,
})
export class HelpSidebarComponent {
  readonly help = inject(HelpService);
  activeCategorySlug = input<string | null>(null);
  activeArticleSlug = input<string | null>(null);

  readonly mobileOpen = signal(false);
}
