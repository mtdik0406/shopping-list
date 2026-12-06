/** 購読した値の変化を受け取る。error の後は値が届かない。 */
export interface Observer<T> {
  next(value: T): void;
  error(error: unknown): void;
}

export type Unsubscribe = () => void;
