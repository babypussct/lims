import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HelpService } from '../services/help.service';
import type { HelpArticleMeta } from '../models/help-article.model';

let nextHelpSearchId = 0;

@Component({
  selector: 'app-help-search',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="relative w-full">
      <div class="relative flex items-center">
        <i
          class="fa-solid fa-magnifying-glass pointer-events-none absolute left-3.5 text-slate-400 dark:text-slate-500"
          [class.text-sm]="!compact()"
          [class.text-xs]="compact()"
          aria-hidden="true"></i>

        <input
          type="text"
          [ngModel]="query()"
          (ngModelChange)="onQueryChange($event)"
          (focus)="isFocused.set(true)"
          (blur)="onBlur()"
          (keydown)="onKeydown($event)"
          [placeholder]="placeholder()"
          [attr.aria-label]="placeholder()"
          role="combobox"
          [attr.aria-expanded]="showDropdown()"
          [attr.aria-controls]="listboxId"
          aria-autocomplete="list"
          class="w-full rounded-xl border border-[var(--soft-ui-border)] bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-none transition-all focus:border-fuchsia-400 dark:focus:border-fuchsia-500 focus:ring-4 focus:ring-fuchsia-500/10 shadow-soft-sm"
          [class.pl-10]="true"
          [class.pr-10]="true"
          [class.py-3]="!compact()"
          [class.text-sm]="!compact()"
          [class.py-2.5]="compact()"
          [class.text-xs]="compact()" />

        @if (query().trim().length > 0) {
          <button
            type="button"
            (mousedown)="$event.preventDefault()"
            (click)="clearQuery()"
            aria-label="Xóa từ khóa tìm kiếm"
            class="absolute right-2 flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 transition-colors cursor-pointer">
            <i class="fa-solid fa-xmark text-xs" aria-hidden="true"></i>
          </button>
        }
      </div>

      @if (showDropdown()) {
        <div
          [id]="listboxId"
          role="listbox"
          class="absolute left-0 right-0 top-full z-40 mt-2 max-h-80 overflow-y-auto overscroll-contain rounded-2xl border border-[var(--soft-ui-border)] bg-white dark:bg-slate-900 shadow-soft-xl p-1.5">
          @if (results().length === 0) {
            <div class="px-4 py-6 text-center">
              <i class="fa-solid fa-magnifying-glass text-xl text-slate-300 dark:text-slate-600 mb-2 block" aria-hidden="true"></i>
              <p class="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Không tìm thấy hướng dẫn phù hợp cho "{{ query().trim() }}"
              </p>
              <p class="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
                Thử từ khóa ngắn hơn như "đăng nhập", "mã QR", "cài ứng dụng" hoặc "nhập kết quả".
              </p>
            </div>
          } @else {
            @for (item of results(); track item.article.id; let i = $index) {
              <button
                type="button"
                role="option"
                [attr.aria-selected]="i === activeIndex()"
                (mousedown)="$event.preventDefault()"
                (click)="choose(item.article)"
                (mouseenter)="activeIndex.set(i)"
                class="w-full flex items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-colors cursor-pointer"
                [class.bg-fuchsia-50]="i === activeIndex()"
                [class.dark:bg-fuchsia-950/40]="i === activeIndex()"
                [class.hover:bg-slate-50]="i !== activeIndex()"
                [class.dark:hover:bg-slate-800/70]="i !== activeIndex()">
                <span class="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--soft-ui-panel-subtle)] text-fuchsia-600 dark:text-fuchsia-400">
                  <i class="fa-solid {{ item.article.icon || 'fa-book-open' }} text-[11px]" aria-hidden="true"></i>
                </span>
                <div class="min-w-0 flex-1">
                  <div class="flex items-center gap-2">
                    <span class="truncate text-xs sm:text-[13px] font-bold text-slate-800 dark:text-slate-100">
                      {{ item.article.title }}
                    </span>
                  </div>
                  <p class="mt-0.5 line-clamp-1 text-[11px] text-slate-500 dark:text-slate-400">
                    {{ item.article.summary }}
                  </p>
                </div>
              </button>
            }
          }
        </div>
      }
    </div>
  `,
})
export class HelpSearchComponent {
  private readonly help = inject(HelpService);
  readonly listboxId = `help-search-listbox-${++nextHelpSearchId}`;

  placeholder = input('Tìm kiếm hướng dẫn, chức năng hoặc câu hỏi…');
  compact = input(false);
  limit = input(8);

  articleSelected = output<HelpArticleMeta>();
  queryChanged = output<string>();

  readonly query = signal('');
  readonly isFocused = signal(false);
  readonly activeIndex = signal(0);

  readonly results = computed(() =>
    this.help.search(this.query(), this.limit()),
  );

  readonly showDropdown = computed(
    () => this.isFocused() && this.query().trim().length > 0,
  );

  onQueryChange(value: string): void {
    this.query.set(value);
    this.activeIndex.set(0);
    this.queryChanged.emit(value);
  }

  clearQuery(): void {
    this.query.set('');
    this.activeIndex.set(0);
    this.queryChanged.emit('');
  }

  onBlur(): void {
    setTimeout(() => this.isFocused.set(false), 120);
  }

  onKeydown(event: KeyboardEvent): void {
    const items = this.results();
    if (event.key === 'Escape') {
      this.isFocused.set(false);
      return;
    }
    if (!this.showDropdown() || items.length === 0) return;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      this.activeIndex.set((this.activeIndex() + 1) % items.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      this.activeIndex.set((this.activeIndex() - 1 + items.length) % items.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const target = items[this.activeIndex()] ?? items[0];
      if (target) this.choose(target.article);
    }
  }

  choose(article: HelpArticleMeta): void {
    this.isFocused.set(false);
    this.articleSelected.emit(article);
  }
}
