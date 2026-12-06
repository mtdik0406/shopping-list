import type {
  AuthGateway,
  UserRegistry,
} from "@/features/auth/application/auth-gateway";
import { firebaseAuthGateway } from "@/features/auth/infrastructure/firebase-auth-gateway";
import { firestoreUserRegistry } from "@/features/auth/infrastructure/firestore-user-registry";
import type { GroupRepository } from "@/features/groups/application/group-repository";
import { firestoreGroupRepository } from "@/features/groups/infrastructure/firestore-group-repository";
import type { ListRepository } from "@/features/shopping-lists/application/list-repository";
import { firestoreListRepository } from "@/features/shopping-lists/infrastructure/firestore-list-repository";
import type { StoreCatalog } from "@/features/stores/application/store-catalog";
import { firestoreStoreCatalog } from "@/features/stores/infrastructure/firestore-store-catalog";
import { firebaseServices } from "@/shared/firebase";

export interface Services {
  readonly auth: AuthGateway;
  readonly users: UserRegistry;
  readonly groups: GroupRepository;
  readonly listRepository: ListRepository;
  readonly storeCatalog: StoreCatalog;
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
      listRepository: firestoreListRepository(db),
      storeCatalog: firestoreStoreCatalog(db),
    };
  }
  return services;
}
