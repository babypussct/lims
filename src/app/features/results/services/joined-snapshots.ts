export type Listen<T> = (next: (value: T | null) => void, fail: (error: Error) => void) => () => void;

/**
 * Joins the two documents of one batch. One commit updates both, but their
 * listeners fire one after the other, so a pair is handed over only after both
 * have been delivered. If either half fails, both stop: a half that is no longer
 * updated must not be shown next to a newer one.
 */
export function joinSnapshots<A, B>(
  first: Listen<A>, second: Listen<B>,
  onPair: (a: A | null, b: B | null) => void,
  onError: (error: Error) => void,
): () => void {
  let a: { value: A | null } | undefined;
  let b: { value: B | null } | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let closed = false;
  const stops: Array<() => void> = [];
  const close = () => {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    stops.forEach(stop => stop());
  };
  const deliver = () => {
    if (closed || !a || !b || timer !== undefined) return;
    timer = setTimeout(() => {
      timer = undefined;
      if (!closed) onPair(a!.value, b!.value);
    }, 0);
  };
  const fail = (error: Error) => {
    if (closed) return;
    close();
    onError(error);
  };
  stops.push(first(value => { a = { value }; deliver(); }, fail));
  stops.push(second(value => { b = { value }; deliver(); }, fail));
  if (closed) stops.forEach(stop => stop());
  return close;
}
