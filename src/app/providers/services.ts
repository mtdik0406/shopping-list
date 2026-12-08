import type {
  AuthGateway,
  UserRegistry,
} from "@/features/auth/application/auth-gateway";
import { firebaseAuthGateway } from "@/features/auth/infrastructure/firebase-auth-gateway";
import { firestoreUserRegistry } from "@/features/auth/infrastructure/firestore-user-registry";
import type { GroupRepository } from "@/features/groups/application/group-repository";
import type { DeviceCache } from "@/features/groups/application/membership";
import type { MemberDirectory } from "@/features/groups/application/member-directory";
import { firestoreDeviceCache } from "@/features/groups/infrastructure/firestore-device-cache";
import { firestoreGroupRepository } from "@/features/groups/infrastructure/firestore-group-repository";
import { firestoreMemberDirectory } from "@/features/groups/infrastructure/firestore-member-directory";
import type { InvitationRepository } from "@/features/invitations/application/invitation-repository";
import { firestoreInvitationRepository } from "@/features/invitations/infrastructure/firestore-invitation-repository";
import type { ShoppingListRepository } from "@/features/shopping-lists/application/shopping-list-repository";
import type {
  DeviceRecords,
  Launches,
} from "@/features/shopping-lists/application/sync-records";
import { browserLaunches } from "@/features/shopping-lists/infrastructure/browser-launches";
import { firestoreShoppingListRepository } from "@/features/shopping-lists/infrastructure/firestore-shopping-list-repository";
import { localDeviceRecords } from "@/features/shopping-lists/infrastructure/local-device-records";
import type { StapleRepository } from "@/features/staples/application/staple-repository";
import { firestoreStapleRepository } from "@/features/staples/infrastructure/firestore-staple-repository";
import type { StoreRepository } from "@/features/stores/application/store-repository";
import { firestoreStoreRepository } from "@/features/stores/infrastructure/firestore-store-repository";
import { firebaseServices } from "@/shared/firebase";

export interface Services {
  readonly auth: AuthGateway;
  readonly users: UserRegistry;
  readonly groups: GroupRepository;
  readonly members: MemberDirectory;
  readonly lists: ShoppingListRepository;
  readonly stores: StoreRepository;
  readonly invitations: InvitationRepository;
  readonly staples: StapleRepository;
  readonly device: DeviceRecords;
  readonly launches: Launches;
  readonly cache: DeviceCache;
}

let services: Services | undefined;

/** application に渡す Repository を組み立てる。application は infrastructure を直接参照しない（ADR 0020）。 */
export function appServices(): Services {
  if (!services) {
    const { auth, db } = firebaseServices();
    services = {
      auth: firebaseAuthGateway(auth, db),
      users: firestoreUserRegistry(db),
      groups: firestoreGroupRepository(db),
      members: firestoreMemberDirectory(db),
      lists: firestoreShoppingListRepository(db),
      stores: firestoreStoreRepository(db),
      invitations: firestoreInvitationRepository(db),
      staples: firestoreStapleRepository(db),
      device: localDeviceRecords(),
      launches: browserLaunches(),
      cache: firestoreDeviceCache(db),
    };
  }
  return services;
}
