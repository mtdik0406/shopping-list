/** permission-denied は、所属がなくなったなど、読む権限がないこと。 */
export type ObserveError =
  | { readonly code: "permission-denied" }
  | { readonly code: "other"; readonly cause: unknown };

/** 購読した値の変化を受け取る。error の後は値が届かない。 */
export interface Observer<T> {
  next(value: T): void;
  error(error: ObserveError): void;
}

export type Unsubscribe = () => void;
