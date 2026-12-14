import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { CommonModule } from '@angular/common';
import type { HelpContentBlock, HelpHeadingBlock } from '../models/help-content-block.model';

@Component({
  selector: 'app-help-table-of-contents',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule],
  template: `
    @if (headings().length > 1) {
      <aside aria-label="Mục lục bài viết" class="sticky top-6 rounded-2xl border border-[var(--soft-ui-border)] bg-[var(--soft-ui-panel)] p-4">
        <div class="mb-2.5 text-[11px] font-extrabold uppercase tracking-wider text-slate-400 dark:text-slate-500">
          Trong bài viết này
        </div>
        <nav class="space-y-1">
          @for (heading of headings(); track heading.id) {
            <button
              type="button"
              (click)="scrollTo(heading.id)"
              class="block w-full rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-[var(--soft-ui-panel-subtle)] hover:text-fuchsia-600 dark:hover:text-fuchsia-400 transition-colors cursor-pointer"
              [class.pl-5]="heading.level === 3">
              {{ heading.text }}
            </button>
          }
        </nav>
      </aside>
    }
  `,
})
export class HelpTableOfContentsComponent {
  blocks = input.required<readonly HelpContentBlock[]>();

  readonly headings = computed(() =>
    this.blocks().filter((block): block is HelpHeadingBlock => block.type === 'heading'),
  );

  scrollTo(id: string): void {
    const target = document.getElementById(id);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }
}
