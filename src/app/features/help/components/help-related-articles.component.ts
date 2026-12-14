import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import type { HelpArticleMeta } from '../models/help-article.model';

@Component({
  selector: 'app-help-related-articles',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, RouterLink],
  template: `
    @if (articles().length > 0) {
      <section aria-label="Bài viết liên quan" class="mt-8 border-t border-[var(--soft-ui-border)] pt-6">
        <h2 class="mb-3 text-sm font-extrabold text-slate-800 dark:text-slate-100">
          Bài viết liên quan
        </h2>
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          @for (item of articles(); track item.id) {
            <a
              [routerLink]="['/help/bai-viet', item.slug]"
              class="group flex items-start justify-between gap-3 rounded-2xl border border-[var(--soft-ui-border)] bg-[var(--soft-ui-panel-subtle)] p-3.5 hover:border-fuchsia-300 dark:hover:border-fuchsia-700 hover:bg-white dark:hover:bg-slate-800/80 transition-all">
              <div class="min-w-0">
                <div class="text-xs sm:text-[13px] font-bold text-slate-800 dark:text-slate-100 group-hover:text-fuchsia-600 dark:group-hover:text-fuchsia-400 transition-colors">
                  {{ item.title }}
                </div>
                <p class="mt-1 line-clamp-2 text-[11px] text-slate-500 dark:text-slate-400">
                  {{ item.summary }}
                </p>
              </div>
              <i class="fa-solid fa-chevron-right mt-1 shrink-0 text-[10px] text-slate-400 group-hover:text-fuchsia-500 transition-colors" aria-hidden="true"></i>
            </a>
          }
        </div>
      </section>
    }
  `,
})
export class HelpRelatedArticlesComponent {
  articles = input.required<readonly HelpArticleMeta[]>();
}
