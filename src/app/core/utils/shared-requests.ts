interface SharedRequest {
  promise: Promise<unknown>;
  controller: AbortController;
  waiting: number;
}

function abortReason(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException('Đã hủy yêu cầu.', 'AbortError');
}

/**
 * Lets concurrent callers of the same resource share one network request.
 * Only in-flight work is shared: nothing is kept after it settles, so the next
 * open is authorised again. One caller leaving does not cancel the others; the
 * request is aborted when nobody is waiting for it.
 */
export class SharedRequests {
  private readonly active = new Map<string, SharedRequest>();

  run<T>(key: string, signal: AbortSignal | undefined, start: (signal: AbortSignal) => Promise<T>): Promise<T> {
    if (signal?.aborted) return Promise.reject(abortReason(signal));
    let entry = this.active.get(key);
    if (!entry) {
      const controller = new AbortController();
      const created: SharedRequest = { controller, waiting: 0, promise: start(controller.signal) };
      const release = () => { if (this.active.get(key) === created) this.active.delete(key); };
      created.promise.then(release, release);
      this.active.set(key, created);
      entry = created;
    }
    const shared = entry;
    shared.waiting++;
    return new Promise<T>((resolve, reject) => {
      let open = true;
      const leave = () => {
        if (!open) return false;
        open = false;
        shared.waiting--;
        signal?.removeEventListener('abort', onAbort);
        return true;
      };
      const onAbort = () => {
        if (!leave()) return;
        if (shared.waiting === 0) {
          if (this.active.get(key) === shared) this.active.delete(key);
          shared.controller.abort();
        }
        reject(abortReason(signal!));
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      shared.promise.then(
        value => { if (leave()) resolve(value as T); },
        error => { if (leave()) reject(error); },
      );
    });
  }

  /** Later callers start a new request; current callers keep the one they joined. */
  forget(key?: string): void {
    if (key === undefined) this.active.clear();
    else this.active.delete(key);
  }
}
