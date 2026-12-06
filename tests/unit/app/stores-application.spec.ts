import { describe, expect, it, vi } from "vitest";
import { storeId } from "../domain/ids";
import type { GroupId } from "@/features/groups/domain/group-id";
import { deleteStore } from "@/features/stores/application/delete-store";
import { addStore, editStore } from "@/features/stores/application/save-store";
import type { StoreRepository } from "@/features/stores/application/store-repository";
import {
  isReferencingListStatus,
  isStoreInUse,
  type StoreName,
  type StoreOption,
} from "@/features/stores/domain/store";
import { err, ok } from "@/shared/utils/result";

const groupId = "g1" as GroupId;
const stores: StoreOption[] = [
  { id: storeId("s1"), name: "スーパー" as StoreName, iconKey: "cart" },
];

function repository() {
  return {
    observeAll: vi.fn(() => () => undefined),
    observeReferencedIds: vi.fn(() => () => undefined),
    create: vi.fn<StoreRepository["create"]>(() =>
      Promise.resolve(ok(storeId("s2"))),
    ),
    update: vi.fn<StoreRepository["update"]>(() =>
      Promise.resolve(ok(undefined)),
    ),
    delete: vi.fn<StoreRepository["delete"]>(() =>
      Promise.resolve(ok(undefined)),
    ),
  } satisfies StoreRepository;
}

describe("購入先の追加・名称変更（FR-011）", () => {
  it("前後の空白を除いた名前で作る", async () => {
    const repo = repository();
    const result = await addStore(repo, groupId, stores, {
      name: " ホームセンター　",
      iconKey: null,
    });
    expect(result).toEqual(ok("s2"));
    expect(repo.create).toHaveBeenCalledWith("g1", {
      name: "ホームセンター",
      iconKey: null,
    });
  });

  it("表示中の購入先と重複すれば、書かずに拒否する", async () => {
    const repo = repository();
    expect(
      await addStore(repo, groupId, stores, {
        name: " スーパー",
        iconKey: null,
      }),
    ).toEqual(err({ code: "store-duplicate" }));
    expect(repo.create).not.toHaveBeenCalled();
  });

  it("同時の追加で Repository が重複を返せば、そのまま返す", async () => {
    const repo = repository();
    repo.create.mockResolvedValueOnce(err({ code: "store-duplicate" }));
    expect(
      await addStore(repo, groupId, stores, {
        name: "コンビニ",
        iconKey: null,
      }),
    ).toEqual(err({ code: "store-duplicate" }));
  });

  it("空の名前は書かずに拒否する", async () => {
    const repo = repository();
    expect(
      await addStore(repo, groupId, stores, { name: "​", iconKey: null }),
    ).toEqual(err({ code: "name-empty" }));
    expect(repo.create).not.toHaveBeenCalled();
  });

  it("自分の名前とは重複とみなさず、アイコンだけを変えられる", async () => {
    const repo = repository();
    expect(
      await editStore(repo, groupId, stores, storeId("s1"), {
        name: "スーパー ",
        iconKey: "fish",
      }),
    ).toEqual(ok(undefined));
    expect(repo.update).toHaveBeenCalledWith("g1", "s1", {
      name: "スーパー",
      iconKey: "fish",
    });
  });

  it("ほかの購入先の名前には変えられない", async () => {
    const repo = repository();
    expect(
      await editStore(repo, groupId, stores, storeId("s2"), {
        name: "スーパー",
        iconKey: null,
      }),
    ).toEqual(err({ code: "store-duplicate" }));
    expect(repo.update).not.toHaveBeenCalled();
  });
});

describe("購入先の削除（FR-012）", () => {
  it("使用中かは削除するときの Repository の結果で決める", async () => {
    const repo = repository();
    repo.delete.mockResolvedValueOnce(err({ code: "store-in-use" }));
    expect(await deleteStore(repo, groupId, storeId("s1"))).toEqual(
      err({ code: "store-in-use" }),
    );
    expect(repo.delete).toHaveBeenCalledWith("g1", "s1");
  });

  it("参照として数えるのは利用中・終了済みのリストで、削除中のリストは数えない", () => {
    expect(isReferencingListStatus("active")).toBe(true);
    expect(isReferencingListStatus("closed")).toBe(true);
    expect(isReferencingListStatus("deleting")).toBe(false);
  });

  it("リストか定番が参照していれば使用中と表示する", () => {
    const referenced = new Set([storeId("s1")]);
    expect(isStoreInUse(storeId("s1"), referenced)).toBe(true);
    expect(isStoreInUse(storeId("s2"), referenced)).toBe(false);
  });
});
