import { Injectable, signal } from '@angular/core';

/**
 * Lightweight root state controller for the contextual Help drawer.
 * Intentionally imports zero help articles or repositories so that
 * injecting it into AppComponent and AppHeader adds negligible initial bundle weight.
 */
@Injectable({ providedIn: 'root' })
export class HelpContextService {
  readonly isOpen = signal(false);
  readonly requestedArticleSlug = signal<string | null>(null);

  open(articleSlug?: string): void {
    this.requestedArticleSlug.set(articleSlug ?? null);
    this.isOpen.set(true);
  }

  close(): void {
    this.isOpen.set(false);
    this.requestedArticleSlug.set(null);
  }

  toggle(): void {
    if (this.isOpen()) {
      this.close();
    } else {
      this.open();
    }
  }
}
