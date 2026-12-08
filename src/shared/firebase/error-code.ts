/** Firebase の失敗の code。code を持たない失敗は undefined。 */
export function errorCodeOf(error: unknown): unknown {
  return typeof error === "object" && error !== null && "code" in error
    ? error.code
    : undefined;
}

export function isPermissionDenied(error: unknown): boolean {
  return errorCodeOf(error) === "permission-denied";
}
