declare const brand: unique symbol;

/** 同じ表現の値を、型で区別する（ID の取り違えと、確かめていない値の混入を防ぐ）。 */
export type Brand<T, Name extends string> = T & { readonly [brand]: Name };
