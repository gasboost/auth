// Keep the inferred result type, while excluding thenables and TypeScript's
// permissive assignment of value-returning functions to void callbacks.
export type SynchronousResult<T> = T &
  (
    | string
    | number
    | bigint
    | boolean
    | symbol
    | null
    | undefined
    | (object & { readonly then?: never })
  );
