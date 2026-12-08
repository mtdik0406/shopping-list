import type { FirestoreError } from "firebase/firestore";
import type { ObserveError } from "@/shared/utils/observer";

export function toObserveError(error: FirestoreError): ObserveError {
  return error.code === "permission-denied"
    ? { code: "no-access" }
    : { code: "other", cause: error };
}
