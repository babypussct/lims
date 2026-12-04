import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';

export interface SectionSwitcherItem {
  id: string;
  label: string;
  icon?: string;
  badge?: string | number | null;
  description?: string;
  disabled?: boolean;
}

let nextSwitcherId = 0;

/**
 * Accessible mobile dropdown switcher for multi-section views with long
 * business labels where horizontal tab scrolling obscures section names.
 */
@Component({
  selector: 'app-section-switcher',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="relative w-full">
      @if (label()) {
        <div class="mb-1 flex items-center justify-between gap-2 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          <span>{{ label() }}</span>
          @if (showCounter() && items().length > 0 && activeIndex() >= 0) {
            <span class="font-mono text-[10px] text-slate-400 dark:text-slate-500">
              {{ activeIndex() + 1 }} / {{ items().length }}
            </span>
          }
        </div>
      }

      <button
        #triggerBtn
        type="button"
        (click)="toggleOpen()"
        (keydown.arrowdown)="openFromKeyboard($event)"
        (keydown.arrowup)="openFromKeyboard($event)"
        [attr.aria-expanded]="isOpen()"
        aria-haspopup="listbox"
        [attr.aria-controls]="listboxId"
        [attr.aria-label]="(ariaLabel() || label() || 'Chọn mục hiển thị') + ': ' + (activeItem()?.label || placeholder())"
        class="flex min-h-[44px] w-full items-center justify-between gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-left text-sm font-bold text-slate-800 shadow-sm transition hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
      >
        @let current = activeItem();
        <span class="flex min-w-0 flex-1 items-center gap-2.5">
          @if (current && current.icon) {
            <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-300">
              <i class="fa-solid text-xs" [class]="current.icon" aria-hidden="true"></i>
            </span>
          }
          <span class="min-w-0 flex-1 leading-snug text-slate-800 dark:text-slate-100">
            {{ current ? current.label : placeholder() }}
          </span>
        </span>

        <span class="flex shrink-0 items-center gap-2">
          @if (current && current.badge !== undefined && current.badge !== null && current.badge !== '') {
            <span class="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-black text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
              {{ current.badge }}
            </span>
          }
          <i
            class="fa-solid fa-chevron-down text-xs text-slate-400 transition-transform duration-150 dark:text-slate-500"
            [class.rotate-180]="isOpen()"
            aria-hidden="true"
          ></i>
        </span>
      </button>

      @if (isOpen()) {
        <div
          #listbox
          [id]="listboxId"
          role="listbox"
          tabindex="-1"
          (keydown)="onListboxKeydown($event)"
          [attr.aria-label]="ariaLabel() || label() || 'Danh sách mục'"
          class="absolute left-0 right-0 top-full z-30 mt-1.5 max-h-[60vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-700 dark:bg-slate-900"
        >
          @for (item of items(); track item.id) {
            <button
              type="button"
              role="option"
              tabindex="-1"
              [attr.aria-selected]="item.id === activeId()"
              [disabled]="!!item.disabled"
              (click)="selectItem(item)"
              class="flex min-h-[44px] w-full items-center justify-between gap-2.5 rounded-xl px-3 py-2.5 text-left transition focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-indigo-500 disabled:cursor-not-allowed disabled:opacity-45"
              [class]="item.id === activeId()
                ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300'
                : 'text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800/80'"
            >
              <span class="flex min-w-0 flex-1 items-start gap-2.5">
                @if (item.icon) {
                  <i
                    class="fa-solid mt-0.5 w-4 shrink-0 text-center text-xs"
                    [class]="item.icon + (item.id === activeId() ? ' text-indigo-600 dark:text-indigo-300' : ' text-slate-400 dark:text-slate-500')"
                    aria-hidden="true"
                  ></i>
                }
                <span class="min-w-0 flex-1">
                  <span class="block text-sm font-bold leading-snug">{{ item.label }}</span>
                  @if (item.description) {
                    <span class="mt-0.5 block text-[11px] font-medium leading-snug text-slate-500 dark:text-slate-400">
                      {{ item.description }}
                    </span>
                  }
                </span>
              </span>

              <span class="flex shrink-0 items-center gap-2">
                @if (item.badge !== undefined && item.badge !== null && item.badge !== '') {
                  <span class="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-black text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    {{ item.badge }}
                  </span>
                }
                @if (item.id === activeId()) {
                  <i class="fa-solid fa-check text-xs text-indigo-600 dark:text-indigo-300" aria-hidden="true"></i>
                }
              </span>
            </button>
          }
        </div>
      }
    </div>
  `,
})
export class AppSectionSwitcherComponent {
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly injector = inject(Injector);
  private readonly triggerBtn = viewChild<ElementRef<HTMLButtonElement>>('triggerBtn');
  private readonly listbox = viewChild<ElementRef<HTMLElement>>('listbox');

  readonly items = input<readonly SectionSwitcherItem[]>([]);
  readonly activeId = input<string>('');
  readonly label = input<string>('');
  readonly ariaLabel = input<string>('');
  readonly placeholder = input<string>('Chọn mục');
  readonly showCounter = input<boolean>(true);

  readonly selectionChange = output<string>();

  readonly isOpen = signal(false);
  readonly listboxId = `app-section-switcher-${++nextSwitcherId}`;

  readonly activeIndex = computed(() =>
    this.items().findIndex((item) => item.id === this.activeId()),
  );

  readonly activeItem = computed(() => {
    const idx = this.activeIndex();
    return idx >= 0 ? this.items()[idx] : null;
  });

  toggleOpen(): void {
    if (this.isOpen()) {
      this.close(true);
    } else {
      this.open();
    }
  }

  openFromKeyboard(event: Event): void {
    event.preventDefault();
    if (!this.isOpen()) this.open();
  }

  private open(): void {
    this.isOpen.set(true);
    afterNextRender(() => {
      if (!this.isOpen()) return;
      const options = this.enabledOptions();
      const selected = options.find(option => option.getAttribute('aria-selected') === 'true');
      (selected ?? options[0] ?? this.listbox()?.nativeElement)?.focus();
    }, { injector: this.injector });
  }

  private enabledOptions(): HTMLButtonElement[] {
    return Array.from(this.listbox()?.nativeElement.querySelectorAll<HTMLButtonElement>(
      '[role="option"]:not(:disabled)',
    ) ?? []);
  }

  onListboxKeydown(event: KeyboardEvent): void {
    const options = this.enabledOptions();
    const index = options.findIndex(option => option === event.target);
    let next: number;
    switch (event.key) {
      case 'ArrowDown': next = Math.min(index + 1, options.length - 1); break;
      case 'ArrowUp': next = index < 0 ? options.length - 1 : Math.max(index - 1, 0); break;
      case 'Home': next = 0; break;
      case 'End': next = options.length - 1; break;
      default: return;
    }
    event.preventDefault();
    options[next]?.focus();
  }

  close(restoreFocus = false): void {
    if (!this.isOpen()) return;
    this.isOpen.set(false);
    if (restoreFocus) {
      this.triggerBtn()?.nativeElement.focus({ preventScroll: true });
    }
  }

  selectItem(item: SectionSwitcherItem): void {
    if (item.disabled) return;
    this.close(true);
    if (item.id !== this.activeId()) {
      this.selectionChange.emit(item.id);
    }
  }

  @HostListener('focusout', ['$event'])
  onFocusOut(event: FocusEvent): void {
    if (event.relatedTarget && !this.host.nativeElement.contains(event.relatedTarget as Node)) {
      this.close();
    }
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    if (!this.isOpen()) return;
    const target = event.target as Node | null;
    if (target && !this.host.nativeElement.contains(target)) {
      this.isOpen.set(false);
    }
  }

  @HostListener('keydown.escape', ['$event'])
  onEscape(event: Event): void {
    if (!this.isOpen()) return;
    event.stopPropagation();
    this.close(true);
  }
}
