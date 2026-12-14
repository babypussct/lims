import { Component, computed, input, output } from '@angular/core';
import { ModalA11yDirective } from '../../../directives/modal-a11y.directive';

export type AppModalSize = 'sm' | 'md' | 'lg' | 'xl' | '2xl';
export type AppModalPlacement = 'center' | 'drawer';

let nextModalShellId = 0;

@Component({
  selector: 'app-modal-shell',
  standalone: true,
  imports: [ModalA11yDirective],
  template: `
    <div
      class="fixed inset-0 z-layer-modal flex overflow-y-auto overscroll-contain bg-slate-900/35 backdrop-blur-sm"
      [class]="backdropClasses()"
      (click)="onBackdropClick($event)"
    >
      <section
        appModalA11y
        [modalLabelledBy]="titleId"
        [modalDescribedBy]="description() ? descriptionId : undefined"
        (modalEscape)="requestClose()"
        [class]="panelClasses()"
      >
        <header
          class="flex shrink-0 border-b border-slate-100 dark:border-slate-800"
          [class]="variant() === 'viewer' ? 'flex flex-wrap shrink-0 items-center gap-x-3 gap-y-2 border-b border-slate-100 px-3 py-2 dark:border-slate-800' : 'flex shrink-0 items-start gap-3 border-b border-slate-100 px-4 py-3 sm:gap-4 sm:px-6 sm:py-4 dark:border-slate-800'"
        >
          <div class="min-w-0 flex-1">
            <h2 [id]="titleId" class="font-bold tracking-tight text-gray-700 dark:text-slate-100"
              [class.text-base]="variant() === 'default'" [class.sm:text-lg]="variant() === 'default'"
              [class.text-sm]="variant() === 'viewer'"
              [class.truncate]="variant() === 'viewer'" [attr.title]="variant() === 'viewer' ? title() : null">
              {{ title() }}
            </h2>
            @if (description()) {
              <p [id]="descriptionId" class="mt-1 text-slate-500 dark:text-slate-400"
                [class.text-xs]="true" [class.sm:text-sm]="variant() === 'default'"
                [class.truncate]="variant() === 'viewer'" [attr.title]="variant() === 'viewer' ? description() : null">
                {{ description() }}
              </p>
            }
            <ng-content select="[modalHeader]" />
          </div>
          <ng-content select="[modalHeaderActions]" />
          <button
            type="button"
            class="flex h-11 w-11 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-xl text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            aria-label="Đóng"
            [disabled]="closeDisabled()"
            (click)="requestClose()"
          >
            <i class="fa-solid fa-xmark" aria-hidden="true"></i>
          </button>
        </header>

        <div class="min-h-0 flex-1"
          [class]="variant() === 'viewer' ? 'flex min-h-0 flex-1 flex-col overflow-hidden p-2' : 'min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3 sm:px-6 sm:py-5'">
          <ng-content select="[modalBody]" />
        </div>

        @if (showFooter()) {
          <footer class="flex shrink-0 flex-wrap items-center justify-end gap-2 sm:gap-3 border-t border-slate-100 bg-gray-50/70 px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] sm:px-6 sm:py-4 dark:border-slate-800 dark:bg-slate-950/40">
            <ng-content select="[modalFooter]" />
          </footer>
        }
      </section>
    </div>
  `,
  styles: `
    @keyframes ui-modal-enter {
      from {
        opacity: 0;
        transform: translateY(8px) scale(0.985);
      }
      to {
        opacity: 1;
        transform: translateY(0) scale(1);
      }
    }

    @keyframes ui-drawer-enter {
      from {
        opacity: 0;
        transform: translateX(18px);
      }
      to {
        opacity: 1;
        transform: translateX(0);
      }
    }

    .ui-modal-enter {
      animation: ui-modal-enter 160ms cubic-bezier(0.22, 1, 0.36, 1) both;
    }

    .ui-drawer-enter {
      animation: ui-drawer-enter 180ms cubic-bezier(0.22, 1, 0.36, 1) both;
    }

    @media (prefers-reduced-motion: reduce) {
      .ui-modal-enter,
      .ui-drawer-enter {
        animation: none;
      }
    }
  `,
})
export class AppModalShellComponent {
  title = input('Hộp thoại');
  description = input('');
  size = input<AppModalSize>('md');
  placement = input<AppModalPlacement>('center');
  variant = input<'default' | 'viewer'>('default');
  showFooter = input(true);
  closeOnBackdrop = input(true);
  closeDisabled = input(false);
  closed = output<void>();

  readonly titleId = `app-modal-shell-title-${++nextModalShellId}`;
  readonly descriptionId = `${this.titleId}-description`;

  protected readonly backdropClasses = computed(() =>
    this.placement() === 'drawer'
      ? 'justify-end p-0'
      : 'justify-center p-2 sm:p-4',
  );

  protected readonly panelClasses = computed(() => {
    if (this.placement() === 'drawer') {
      const drawerWidth: Record<AppModalSize, string> = {
        sm: 'sm:max-w-[380px]',
        md: 'sm:max-w-[440px]',
        lg: 'sm:max-w-[560px]',
        xl: 'sm:max-w-[680px]',
        '2xl': 'sm:max-w-[820px]',
      };
      return `ui-drawer-enter flex h-[100dvh] max-h-[100dvh] w-full flex-col overflow-hidden rounded-none sm:rounded-l-2xl border-l border-white/70 bg-white text-slate-700 shadow-soft-xl dark:border-slate-700/70 dark:bg-slate-900 dark:text-slate-100 ${drawerWidth[this.size()]}`;
    }

    const sizeClasses: Record<AppModalSize, string> = {
      sm: 'max-w-md',
      md: 'max-w-2xl',
      lg: 'max-w-4xl',
      xl: 'max-w-6xl',
      '2xl': 'max-w-[96rem]',
    };
    const heightClass = this.variant() === 'viewer' ? 'h-[calc(100dvh-1rem)] sm:h-[calc(100dvh-2rem)]' : '';
    return `ui-modal-enter my-auto flex max-h-[calc(100dvh-1rem)] sm:max-h-[calc(100dvh-2rem)] w-full flex-col overflow-hidden rounded-2xl border border-white/70 bg-white text-slate-700 shadow-soft-xl dark:border-slate-700/70 dark:bg-slate-900 dark:text-slate-100 ${sizeClasses[this.size()]} ${heightClass}`;
  });

  protected onBackdropClick(event: MouseEvent): void {
    if (this.closeOnBackdrop() && event.target === event.currentTarget) {
      this.requestClose();
    }
  }

  protected requestClose(): void {
    if (!this.closeDisabled()) {
      this.closed.emit();
    }
  }
}
