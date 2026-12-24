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

const MAX_CATALOGUE_ATTEMPTS = 3;

/**
 * Re-read when only the catalogue version moved during the read, for example
 * when the first system/metadata snapshot lands after a screen started loading.
 * A changed session still rejects, so a late response never crosses accounts.
 */
export async function readStableCatalogue<T>(session: () => string, read: () => Promise<T>): Promise<T> {
  const started = session();
  for (let attempt = 1; ; attempt++) {
    try {
      return await read();
    } catch (error) {
      const changed = error instanceof Error && error.message === 'CATALOGUE_CHANGED';
      if (!changed || session() !== started || attempt >= MAX_CATALOGUE_ATTEMPTS) throw error;
    }
  }
}
