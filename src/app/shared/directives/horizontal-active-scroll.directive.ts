import {
  AfterViewInit,
  DestroyRef,
  Directive,
  ElementRef,
  effect,
  inject,
  input,
} from '@angular/core';
import {
  calculateCenteredScrollLeft,
  computeHorizontalScrollEdges,
} from '../utils/horizontal-scroll.utils';

/**
 * Keeps the active tab/chip visible inside a horizontal scroll strip and
 * reflects scroll overflow edges via `data-scroll-start` / `data-scroll-end`.
 */
@Directive({
  selector: '[appHorizontalActiveScroll]',
  standalone: true,
})
export class HorizontalActiveScrollDirective implements AfterViewInit {
  private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
  private readonly destroyRef = inject(DestroyRef);

  readonly activeKey = input<unknown>(null, { alias: 'appHorizontalActiveScroll' });
  readonly activeSelector = input<string>(
    '[aria-pressed="true"], [aria-selected="true"], [aria-current="page"], [data-active="true"]',
  );

  private viewReady = false;
  private rafId: number | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private mutationObserver: MutationObserver | null = null;
  private activeItems = new Set<HTMLElement>();
  private clickedItem: HTMLElement | null = null;
  private wasVisible = false;
  private observedChildren = new Set<Element>();

  constructor() {
    effect(() => {
      // Track activeKey changes so active selection centers automatically.
      this.activeKey();
      if (this.viewReady) {
        this.scheduleSync(true);
      }
    });

    this.destroyRef.onDestroy(() => {
      if (this.rafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
      this.resizeObserver?.disconnect();
      this.resizeObserver = null;
      this.mutationObserver?.disconnect();
      this.mutationObserver = null;
    });
  }

  ngAfterViewInit(): void {
    this.viewReady = true;
    const container = this.host.nativeElement;

    const onScroll = () => this.updateScrollEdges();
    container.addEventListener('scroll', onScroll, { passive: true });
    const onClick = (event: MouseEvent) => {
      const item = (event.target as Element | null)?.closest<HTMLElement>(
        '[aria-pressed], [aria-selected], [aria-current], [data-active], a',
      );
      if (!item || !container.contains(item)) return;
      this.clickedItem = item;
      this.scheduleSync(true);
    };
    container.addEventListener('click', onClick, true);
    this.destroyRef.onDestroy(() => {
      container.removeEventListener('scroll', onScroll);
      container.removeEventListener('click', onClick, true);
    });

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        this.updateScrollEdges();
        if (!this.wasVisible && container.clientWidth > 0) this.scheduleSync(false);
        if (container.clientWidth === 0) this.wasVisible = false;
      });
      this.resizeObserver.observe(container);
      this.observeChildren();
    }
    if (typeof MutationObserver !== 'undefined') {
      this.mutationObserver = new MutationObserver(records => {
        if (records.some(record => record.type === 'childList')) this.observeChildren();
        this.updateScrollEdges();
        this.scheduleSync(true);
      });
      this.mutationObserver.observe(container, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['aria-pressed', 'aria-selected', 'aria-current', 'data-active'],
      });
    }

    this.scheduleSync(false);
  }

  private observeChildren(): void {
    const observer = this.resizeObserver;
    if (!observer) return;
    const children = new Set(Array.from(this.host.nativeElement.children));
    for (const child of this.observedChildren) {
      if (!children.has(child)) observer.unobserve(child);
    }
    for (const child of children) {
      if (!this.observedChildren.has(child)) observer.observe(child);
    }
    this.observedChildren = children;
  }

  private scheduleSync(smooth: boolean): void {
    if (typeof requestAnimationFrame !== 'function') {
      this.syncActiveItem(smooth);
      return;
    }
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    this.rafId = requestAnimationFrame(() => {
      this.rafId = null;
      this.syncActiveItem(smooth);
    });
  }

  private syncActiveItem(smooth: boolean): void {
    const container = this.host.nativeElement;
    this.updateScrollEdges();

    const containerRect = container.getBoundingClientRect();
    if (containerRect.width <= 0) return;
    const activeItems = Array.from(container.querySelectorAll<HTMLElement>(this.activeSelector()));
    const newlyActive = activeItems.filter(item => !this.activeItems.has(item));
    const clicked = this.clickedItem;
    const activeItem = clicked && container.contains(clicked)
      ? clicked
      : newlyActive[newlyActive.length - 1] ?? (!this.wasVisible ? activeItems[0] : undefined);
    this.clickedItem = null;
    this.activeItems = new Set(activeItems);
    this.wasVisible = true;
    if (!activeItem) return;

    const activeRect = activeItem.getBoundingClientRect();
    if (activeRect.width <= 0) return;

    const targetLeft = calculateCenteredScrollLeft({
      scrollLeft: container.scrollLeft,
      scrollWidth: container.scrollWidth,
      containerLeft: containerRect.left,
      containerWidth: containerRect.width,
      itemLeft: activeRect.left,
      itemWidth: activeRect.width,
    });

    if (Math.abs(targetLeft - container.scrollLeft) > 1) {
      const reducedMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      container.scrollTo({
        left: targetLeft,
        behavior: smooth && !reducedMotion ? 'smooth' : 'auto',
      });
    }
  }

  private updateScrollEdges(): void {
    const container = this.host.nativeElement;
    const edges = computeHorizontalScrollEdges(
      container.scrollLeft,
      container.clientWidth,
      container.scrollWidth,
    );
    container.dataset['scrollStart'] = edges.canScrollStart ? 'true' : 'false';
    container.dataset['scrollEnd'] = edges.canScrollEnd ? 'true' : 'false';
  }
}
