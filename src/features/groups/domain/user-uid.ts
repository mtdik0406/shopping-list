import type { Brand } from "@/shared/utils/brand";

/** 利用者の UID。メンバーではない利用者（招待された人や以前のメンバー）も指す。 */
export type UserUid = Brand<string, "UserUid">;
