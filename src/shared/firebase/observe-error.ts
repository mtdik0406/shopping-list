import type { FirestoreError } from "firebase/firestore";
import type { ObserveError } from "@/shared/utils/observer";

export function toObserveError(error: FirestoreError): ObserveError {
  return error.code === "permission-denied"
    ? { code: "permission-denied" }
    : { code: "other", cause: error };
}
