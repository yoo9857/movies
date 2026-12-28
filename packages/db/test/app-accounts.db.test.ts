import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createScratchDb, dropScratchDb } from "./helpers/scratch-db";

/** What an account in the app rests on: sessions, reports and blocks. */
const SUFFIX = "app_accounts";
let db: Client;

const refused = (sql: string, values: unknown[], code: string) => expect(db.query(sql, values as never[])).rejects.toMatchObject({ code });
const member = (id: string) =>
  db.query(`INSERT INTO "User" ("id","email","username","passwordHash","updatedAt") VALUES ($1,$2,$3,'x',CURRENT_TIMESTAMP)`, [id, `${id}@example.com`, id]);
const session = `INSERT INTO "AppSession" ("id","userId","tokenHash","expiresAt") VALUES ($1,$2,$3,now() + interval '1 day')`;
const report = `INSERT INTO "ContentReport" ("id","reporterId","targetType","targetId","excerpt","reason","resolvedAt","removed") VALUES ($1,$2,'REVIEW','r1','x','SPAM',$3,$4)`;
const block = `INSERT INTO "UserBlock" ("blockerId","blockedId") VALUES ($1,$2)`;

beforeAll(async () => {
  db = await createScratchDb(SUFFIX);
  await Promise.all(["ann", "bob", "cat"].map(member));
});
afterAll(async () => {
  await dropScratchDb(db, SUFFIX);
});

describe("accounts in the app", () => {
  it("refuses a token stored as it is", async () => {
    await refused(session, ["s0", "ann", `cpx_${"a".repeat(43)}`], "23514");
    await db.query(session, ["s1", "ann", "a".repeat(64)]);
    await refused(session, ["s2", "bob", "a".repeat(64)], "23505");
  });
  it("keeps one open report per person and thing, and any number from visitors", async () => {
    await db.query(report, ["c1", "ann", null, null]);
    await refused(report, ["c2", "ann", null, null], "23505");
    await db.query(report, ["c3", null, null, null]);
    await db.query(report, ["c4", null, null, null]);
  });
  it("settles a report with a decision or not at all", async () => {
    await refused(report, ["c5", "bob", new Date(), null], "23514");
    await refused(report, ["c6", "bob", null, true], "23514");
  });
  it("lets nobody block themselves", async () => {
    await refused(block, ["ann", "ann"], "23514");
    await db.query(block, ["ann", "bob"]);
  });
  it("deletes a member's sessions and blocks with them, and keeps the report without a name", async () => {
    await db.query(block, ["cat", "ann"]);
    await db.query(`DELETE FROM "User" WHERE "id" = 'ann'`);
    const count = async (sql: string) => (await db.query(sql)).rowCount;
    expect(await count(`SELECT 1 FROM "AppSession"`)).toBe(0);
    expect(await count(`SELECT 1 FROM "UserBlock"`)).toBe(0);
    expect((await db.query(`SELECT "reporterId" FROM "ContentReport" WHERE "id" = 'c1'`)).rows).toEqual([{ reporterId: null }]);
  });
});
