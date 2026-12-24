// A generation distinguishes a write during a read, even within the same session.
export class CatalogueScope {
  private current = '';
  private generation = 0;

  constructor(private readonly identity: () => string, private readonly clear: () => void) {}

  invalidate(): void {
    this.generation++;
    this.clear();
  }

  begin(): number {
    const next = this.identity();
    if (this.current !== next) {
      this.invalidate();
      this.current = next;
    }
    return this.generation;
  }

  verify(generation: number): void {
    if (generation !== this.generation || this.current !== this.identity()) {
      throw new Error('CATALOGUE_CHANGED');
    }
  }
}
