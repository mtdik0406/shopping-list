import type {
  AuthGateway,
  UserRegistry,
} from "@/features/auth/application/auth-gateway";
import { firebaseAuthGateway } from "@/features/auth/infrastructure/firebase-auth-gateway";
import { firestoreUserRegistry } from "@/features/auth/infrastructure/firestore-user-registry";
import type { GroupRepository } from "@/features/groups/application/group-repository";
import { firestoreGroupRepository } from "@/features/groups/infrastructure/firestore-group-repository";
import { firebaseServices } from "@/shared/firebase";

export interface Services {
  readonly auth: AuthGateway;
  readonly users: UserRegistry;
  readonly groups: GroupRepository;
}

let services: Services | undefined;

/** application に渡す Repository を組み立てる。application は infrastructure を直接参照しない（ADR 0020）。 */
export function appServices(): Services {
  if (!services) {
    const { auth, db } = firebaseServices();
    services = {
      auth: firebaseAuthGateway(auth),
      users: firestoreUserRegistry(db),
      groups: firestoreGroupRepository(db),
    };
  }
  return services;
}
