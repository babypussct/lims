import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import type { HelpContentBlock } from '../models/help-content-block.model';

@Component({
  selector: 'app-help-article-content',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule],
  template: `
    <div class="space-y-4 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
      @for (block of blocks(); track $index; let blockIdx = $index) {
        @switch (block.type) {
          @case ('paragraph') {
            <p class="leading-relaxed">{{ block.text }}</p>
          }

          @case ('heading') {
            @if ((block.level ?? 2) === 2) {
              <h2 [id]="block.id" class="scroll-mt-24 pt-2 text-base sm:text-lg font-extrabold tracking-tight text-slate-800 dark:text-slate-100">
                {{ block.text }}
              </h2>
            } @else {
              <h3 [id]="block.id" class="scroll-mt-24 pt-1 text-sm sm:text-base font-bold text-slate-800 dark:text-slate-100">
                {{ block.text }}
              </h3>
            }
          }

          @case ('steps') {
            <div class="space-y-2.5">
              @if (block.title) {
                <div class="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {{ block.title }}
                </div>
              }
              <ol class="space-y-2.5">
                @for (step of block.items; track $index; let stepIdx = $index) {
                  <li class="flex items-start gap-3 rounded-xl border border-[var(--soft-ui-border)] bg-[var(--soft-ui-panel-subtle)] px-3.5 py-3">
                    <span class="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-gradient-soft text-[11px] font-extrabold text-white shadow-soft-sm">
                      {{ stepIdx + 1 }}
                    </span>
                    <span class="flex-1 text-slate-700 dark:text-slate-200">{{ step }}</span>
                  </li>
                }
              </ol>
            </div>
          }

          @case ('list') {
            <div class="space-y-2">
              @if (block.title) {
                <div class="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {{ block.title }}
                </div>
              }
              <ul class="list-disc pl-5 space-y-1.5 marker:text-fuchsia-500">
                @for (item of block.items; track $index) {
                  <li class="text-slate-700 dark:text-slate-200">{{ item }}</li>
                }
              </ul>
            </div>
          }

          @case ('note') {
            <div class="flex items-start gap-3 rounded-2xl border border-sky-200/80 dark:border-sky-800/60 bg-sky-50/70 dark:bg-sky-950/30 p-4 text-xs sm:text-[13px] text-sky-950 dark:text-sky-100">
              <i class="fa-solid fa-circle-info mt-0.5 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden="true"></i>
              <div class="space-y-1">
                @if (block.title) {
                  <div class="font-bold">{{ block.title }}</div>
                }
                <p class="leading-relaxed opacity-90">{{ block.text }}</p>
              </div>
            </div>
          }

          @case ('warning') {
            <div class="flex items-start gap-3 rounded-2xl border border-amber-200/80 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/30 p-4 text-xs sm:text-[13px] text-amber-950 dark:text-amber-100">
              <i class="fa-solid fa-triangle-exclamation mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true"></i>
              <div class="space-y-1">
                @if (block.title) {
                  <div class="font-bold">{{ block.title }}</div>
                }
                <p class="leading-relaxed opacity-90">{{ block.text }}</p>
              </div>
            </div>
          }

          @case ('tip') {
            <div class="flex items-start gap-3 rounded-2xl border border-emerald-200/80 dark:border-emerald-800/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 text-xs sm:text-[13px] text-emerald-950 dark:text-emerald-100">
              <i class="fa-solid fa-lightbulb mt-0.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true"></i>
              <div class="space-y-1">
                @if (block.title) {
                  <div class="font-bold">{{ block.title }}</div>
                }
                <p class="leading-relaxed opacity-90">{{ block.text }}</p>
              </div>
            </div>
          }

          @case ('table') {
            <div class="overflow-x-auto rounded-2xl border border-[var(--soft-ui-border)]">
              <table class="w-full border-collapse text-left text-xs sm:text-[13px]">
                <thead class="bg-[var(--soft-ui-panel-subtle)] text-slate-700 dark:text-slate-200">
                  <tr>
                    @for (header of block.headers; track $index) {
                      <th class="border-b border-[var(--soft-ui-border)] px-3.5 py-2.5 font-bold">{{ header }}</th>
                    }
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-100 dark:divide-slate-800">
                  @for (row of block.rows; track $index) {
                    <tr class="bg-white/80 dark:bg-slate-900/40">
                      @for (cell of row; track $index; let cellIdx = $index) {
                        <td class="px-3.5 py-2.5 align-top" [class.font-semibold]="cellIdx === 0" [class.text-slate-800]="cellIdx === 0" [class.dark:text-slate-100]="cellIdx === 0">
                          {{ cell }}
                        </td>
                      }
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }

          @case ('faq') {
            <div class="space-y-2.5">
              @for (item of block.items; track $index; let faqIdx = $index) {
                <div class="overflow-hidden rounded-2xl border border-[var(--soft-ui-border)] bg-[var(--soft-ui-panel-subtle)]">
                  <button
                    type="button"
                    (click)="toggleFaq(blockIdx + '-' + faqIdx)"
                    [attr.aria-expanded]="isFaqOpen(blockIdx + '-' + faqIdx)"
                    class="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100/70 dark:hover:bg-slate-800/60 transition-colors cursor-pointer">
                    <span>{{ item.question }}</span>
                    <i
                      class="fa-solid fa-chevron-down shrink-0 text-[11px] text-slate-400 transition-transform duration-200"
                      [class.rotate-180]="isFaqOpen(blockIdx + '-' + faqIdx)"
                      aria-hidden="true"></i>
                  </button>
                  @if (isFaqOpen(blockIdx + '-' + faqIdx)) {
                    <div class="border-t border-[var(--soft-ui-border)] bg-white/80 dark:bg-slate-900/50 px-4 py-3 text-xs sm:text-[13px] leading-relaxed text-slate-600 dark:text-slate-300">
                      {{ item.answer }}
                    </div>
                  }
                </div>
              }
            </div>
          }

          @case ('action') {
            <button
              type="button"
              (click)="actionClicked.emit(block.route)"
              class="w-full flex items-center justify-between gap-3 rounded-2xl border border-fuchsia-200/80 dark:border-fuchsia-800/50 bg-fuchsia-50/50 dark:bg-fuchsia-950/25 px-4 py-3 text-left hover:bg-fuchsia-50 dark:hover:bg-fuchsia-950/40 transition-colors cursor-pointer">
              <span class="flex items-center gap-3 min-w-0">
                <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-soft text-white shadow-soft-sm">
                  <i class="fa-solid {{ block.icon || 'fa-arrow-up-right-from-square' }} text-xs" aria-hidden="true"></i>
                </span>
                <span class="min-w-0">
                  <span class="block text-xs sm:text-sm font-bold text-fuchsia-800 dark:text-fuchsia-200">{{ block.label }}</span>
                  @if (block.description) {
                    <span class="block text-[11px] text-slate-500 dark:text-slate-400 break-words">{{ block.description }}</span>
                  }
                </span>
              </span>
              <i class="fa-solid fa-arrow-right text-xs text-fuchsia-600 dark:text-fuchsia-400 shrink-0" aria-hidden="true"></i>
            </button>
          }

          @case ('image') {
            <figure class="overflow-hidden rounded-2xl border border-[var(--soft-ui-border)] bg-[var(--soft-ui-panel-subtle)]">
              <img [src]="block.src" [alt]="block.alt" class="w-full h-auto block" loading="lazy" />
              @if (block.caption) {
                <figcaption class="px-3.5 py-2 text-[11px] text-slate-500 dark:text-slate-400">
                  {{ block.caption }}
                </figcaption>
              }
            </figure>
          }
        }
      }
    </div>
  `,
})
export class HelpArticleContentComponent {
  blocks = input.required<readonly HelpContentBlock[]>();
  actionClicked = output<string>();

  private readonly openFaqKeys = signal<ReadonlySet<string>>(new Set(['0-0']));

  isFaqOpen(key: string): boolean {
    return this.openFaqKeys().has(key);
  }

  toggleFaq(key: string): void {
    const next = new Set(this.openFaqKeys());
    if (next.has(key)) {
      next.delete(key);
    } else {
      next.add(key);
    }
    this.openFaqKeys.set(next);
  }
}
