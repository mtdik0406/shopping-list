import { describe, expect, it, vi } from "vitest";
import { stapleId, storeId } from "../domain/ids";
import type { GroupId } from "@/features/groups/domain/group-id";
import {
  addStaple,
  deleteStaple,
  editStaple,
  registerItemAsStaple,
} from "@/features/staples/application/save-staple";
import type {
  StapleEntry,
  StapleRepository,
} from "@/features/staples/application/staple-repository";
import type { UsualQuantity } from "@/features/staples/domain/usual-quantity";
import type { ProductName } from "@/shared/domain/product-name";
import { err, ok } from "@/shared/utils/result";

const groupId = "g1" as GroupId;
const staples: StapleEntry[] = [
  {
    id: stapleId("st1"),
    storeId: storeId("super"),
    name: "牛乳" as ProductName,
    usualQty: 2 as UsualQuantity,
  },
];

function repository() {
  return {
    observeByStore: vi.fn(() => () => undefined),
    observeAll: vi.fn(() => () => undefined),
    create: vi.fn<StapleRepository["create"]>(() =>
      Promise.resolve(ok(stapleId("new"))),
    ),
    update: vi.fn<StapleRepository["update"]>(() =>
      Promise.resolve(ok(stapleId("moved"))),
    ),
    delete: vi.fn<StapleRepository["delete"]>(() =>
      Promise.resolve(ok(undefined)),
    ),
  } satisfies StapleRepository;
}

describe("定番の登録・編集・削除（FR-013・014）", () => {
  it("前後の空白を除いた名前で作る", async () => {
    const repo = repository();
    expect(
      await addStaple(repo, groupId, staples, {
        storeId: storeId("super"),
        name: " 卵　",
        usualQty: 6,
      }),
    ).toEqual(ok("new"));
    expect(repo.create).toHaveBeenCalledWith("g1", {
      storeId: "super",
      name: "卵",
      usualQty: 6,
    });
  });

  it("表示中の定番と重複すれば、書かずに拒否する", async () => {
    const repo = repository();
    expect(
      await addStaple(repo, groupId, staples, {
        storeId: storeId("super"),
        name: "牛乳 ",
        usualQty: 1,
      }),
    ).toEqual(err({ code: "staple-duplicate", name: "牛乳" }));
    expect(
      await editStaple(repo, groupId, staples, stapleId("other"), {
        storeId: storeId("super"),
        name: "牛乳",
        usualQty: 1,
      }),
    ).toEqual(err({ code: "staple-duplicate", name: "牛乳" }));
    expect(repo.create).not.toHaveBeenCalled();
    expect(repo.update).not.toHaveBeenCalled();
  });

  it("購入先・名前・いつもの数量を変え、変更後の ID を返す", async () => {
    const repo = repository();
    expect(
      await editStaple(repo, groupId, staples, stapleId("st1"), {
        storeId: storeId("drug"),
        name: "牛乳",
        usualQty: 3,
      }),
    ).toEqual(ok("moved"));
    expect(repo.update).toHaveBeenCalledWith("g1", "st1", {
      storeId: "drug",
      name: "牛乳",
      usualQty: 3,
    });
  });

  it("Repository の拒否をそのまま返す", async () => {
    const repo = repository();
    repo.create.mockResolvedValue(
      err({ code: "staple-duplicate", name: "ﾐﾙｸ" as ProductName }),
    );
    expect(
      await addStaple(repo, groupId, [], {
        storeId: storeId("super"),
        name: "ミルク",
        usualQty: 1,
      }),
    ).toEqual(err({ code: "staple-duplicate", name: "ﾐﾙｸ" }));
  });

  it("削除は Repository に任せる", async () => {
    const repo = repository();
    expect(await deleteStaple(repo, groupId, stapleId("st1"))).toEqual(
      ok(undefined),
    );
    expect(repo.delete).toHaveBeenCalledWith("g1", "st1");
  });
});

describe("リストの商品からの定番登録（FR-036）", () => {
  it("渡された購入先に、いつもの数量1で登録する", async () => {
    const repo = repository();
    expect(
      await registerItemAsStaple(
        repo,
        groupId,
        staples,
        storeId("super"),
        "卵",
      ),
    ).toEqual(ok("new"));
    expect(repo.create).toHaveBeenCalledWith("g1", {
      storeId: "super",
      name: "卵",
      usualQty: 1,
    });
  });

  it("同じ購入先に正規化後に同じ名前の定番があれば、書かずに拒否する", async () => {
    const repo = repository();
    expect(
      await registerItemAsStaple(
        repo,
        groupId,
        staples,
        storeId("super"),
        "牛乳",
      ),
    ).toEqual(err({ code: "staple-duplicate", name: "牛乳" }));
    expect(repo.create).not.toHaveBeenCalled();
  });
});
