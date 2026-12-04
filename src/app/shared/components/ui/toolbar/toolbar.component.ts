import { Component, input } from '@angular/core';

@Component({
  selector: 'app-toolbar',
  standalone: true,
  host: {
    class: 'soft-ui-toolbar-host block',
  },
  template: `
    <div
      class="soft-ui-toolbar mx-0 mb-3 sm:mb-4 bg-white px-3 py-2.5 dark:bg-slate-900 sm:px-5 sm:py-3"
      [class.sticky]="sticky() && stickyMode() === 'all'"
      [class.top-0]="sticky() && stickyMode() === 'all'"
      [class.z-20]="sticky() && stickyMode() === 'all'"
      [class.md:sticky]="sticky() && stickyMode() === 'desktop'"
      [class.md:top-0]="sticky() && stickyMode() === 'desktop'"
      [class.md:z-20]="sticky() && stickyMode() === 'desktop'"
    >
      <div class="flex flex-col gap-3 lg:flex-row lg:items-center">
        <div class="min-w-0 flex-1">
          <ng-content select="[toolbarSearch]" />
        </div>
        <div class="flex min-w-0 flex-wrap items-center gap-2">
          <ng-content select="[toolbarFilters]" />
        </div>
        <div class="flex flex-wrap items-center gap-2 lg:ml-auto lg:justify-end">
          <ng-content select="[toolbarActions]" />
        </div>
      </div>
    </div>
  `,
})
export class AppToolbarComponent {
  sticky = input(false);
  stickyMode = input<'all' | 'desktop'>('all');
}
