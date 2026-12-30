import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";

// Supabase が用意している部分だけを最小限まねて、実際の SQL を PostgreSQL（PGlite）で動かす
const SUPABASE = `
  create role anon; create role authenticated;
  create schema auth; create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
  grant usage on schema auth, public to anon, authenticated;
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable as
    $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  grant usage on schema storage to anon, authenticated;
  grant all on storage.objects to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant execute on functions to anon, authenticated;
`;
const SQL = readFileSync(new URL("../supabase/migrations/0001_phase1.sql", import.meta.url), "utf8");
const [A, B, VIEWER, OUTSIDER] = [1, 2, 3, 4].map((n) => `00000000-0000-4000-8000-00000000000${n}`) as [string, string, string, string];

let db: PGlite;
let homeA: string;
let homeB: string;
let placeB: string;

/** そのユーザーとして SQL を1つ実行する。null は未ログイン */
const as = <T = Record<string, unknown>>(user: string | null, sql: string, params: unknown[] = []) =>
  db.transaction(async (tx) => {
    await tx.query("select set_config('request.uid', $1, true)", [user ?? ""]);
    await tx.exec(`set local role ${user ? "authenticated" : "anon"}`);
    return tx.query<T>(sql, params);
  });
const addPlace = async (user: string, home: string, name: string, parent: string | null = null) =>
  (await as<{ id: string }>(user, "insert into places (household_id, name, parent_id) values ($1, $2, $3) returning id", [home, name, parent]))
    .rows[0]!.id;
const ensure = async (user: string) => (await as<{ id: string }>(user, "select ensure_household() as id")).rows[0]!.id;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SUPABASE);
  await db.exec(SQL);
  await db.exec(SQL); // 2回実行しても壊れない
  for (const u of [A, B, VIEWER, OUTSIDER]) await db.query("insert into auth.users values ($1)", [u]);
  homeA = await ensure(A);
  homeB = await ensure(B);
  await db.query("insert into household_members (household_id, user_id, role) values ($1, $2, 'viewer')", [homeA, VIEWER]);
  await addPlace(A, homeA, "Aのリビング");
  placeB = await addPlace(B, homeB, "Bのリビング");
  await as(B, "insert into items (household_id, name) values ($1, 'Bの物')", [homeB]);
  const id = "00000000-0000-4000-8000-0000000000aa";
  await as(
    B,
    "insert into photos (household_id, id, path, thumb_path, bytes) values ($1::uuid, $2::uuid, $1 || '/' || $2 || '/full', $1 || '/' || $2 || '/thumb', 10)",
    [homeB, id],
  );
  await as(B, "insert into storage.objects (bucket_id, name) values ('ouchi-photos', $1)", [`${homeB}/${id}/full`]);
}, 60_000);

const TABLES = ["households", "household_members", "places", "items", "photos"];

describe("別の世帯", () => {
  it("世帯はログインした人ごとに1つだけ作られる", async () => {
    expect(await ensure(A)).toBe(homeA);
    expect(homeA).not.toBe(homeB);
  });
  it.each(TABLES)("%s を読めない", async (t) => {
    const key = t === "households" ? "id" : "household_id";
    expect((await as(A, `select * from ${t} where ${key} = $1`, [homeB])).rows).toEqual([]);
    expect((await as(B, `select * from ${t} where ${key} = $1`, [homeB])).rows.length).toBeGreaterThan(0);
  });
  it.each(["places", "items", "photos"])("%s を変えることも消すこともできない", async (t) => {
    expect((await as(A, `update ${t} set deleted_at = now() where household_id = $1`, [homeB])).affectedRows).toBe(0);
    expect((await as(A, `delete from ${t} where household_id = $1`, [homeB])).affectedRows).toBe(0);
  });
  it("書き込めず、自分の物を移すこともできない", async () => {
    await expect(addPlace(A, homeB, "侵入")).rejects.toThrow(/row-level security/);
    await expect(as(A, "update places set household_id = $1 where household_id = $2", [homeB, homeA])).rejects.toThrow(/row-level security/);
  });
  it("自分の物を、別の世帯の場所にひも付けられない", async () => {
    await expect(as(A, "insert into items (household_id, place_id) values ($1, $2)", [homeA, placeB])).rejects.toThrow(/foreign key/);
    await expect(addPlace(A, homeA, "x", placeB)).rejects.toThrow(/foreign key/);
  });
  it("写真のファイルを読む・置く・消すことができない", async () => {
    expect((await as(A, "select * from storage.objects")).rows).toEqual([]);
    expect((await as(A, "delete from storage.objects")).affectedRows).toBe(0);
    const put = "insert into storage.objects (bucket_id, name) values ('ouchi-photos', $1)";
    await expect(as(A, put, [`${homeB}/x/full`])).rejects.toThrow(/row-level security/);
    await expect(as(A, put, ["full"])).rejects.toThrow(/row-level security/);
  });
});

describe("権限", () => {
  it("閲覧専用の人は、見られるが変えられない", async () => {
    expect((await as(VIEWER, "select * from places")).rows).toHaveLength(1);
    await expect(addPlace(VIEWER, homeA, "x")).rejects.toThrow(/row-level security/);
    expect((await as(VIEWER, "update places set name = 'x'")).affectedRows).toBe(0);
    expect((await as(VIEWER, "update households set name = 'x'")).affectedRows).toBe(0);
    expect((await as(VIEWER, "delete from places")).affectedRows).toBe(0);
  });
  it("自分の権限を上げたり、ほかの世帯に加わったりできない", async () => {
    await expect(as(VIEWER, "update household_members set role = 'admin'")).rejects.toThrow(/permission denied/);
    await expect(as(OUTSIDER, "insert into household_members values ($1, $2, 'admin')", [homeA, OUTSIDER])).rejects.toThrow(/permission denied/);
  });
  it.each(TABLES)("ログインしていない人は %s に触れない", async (t) => {
    await expect(as(null, `select * from ${t}`)).rejects.toThrow(/permission denied/);
  });
  it("ログインしていない人は世帯を作れず、写真も見えない", async () => {
    await expect(as(null, "select ensure_household()")).rejects.toThrow(/permission denied/);
    expect((await as(null, "select * from storage.objects")).rows).toEqual([]);
  });
});

describe("データの決まり", () => {
  it("場所を、その中にある場所へ移せない", async () => {
    const room = await addPlace(A, homeA, "部屋");
    const shelf = await addPlace(A, homeA, "棚", room);
    const box = await addPlace(A, homeA, "箱", shelf);
    for (const to of [room, shelf, box])
      await expect(as(A, "update places set parent_id = $1 where id = $2", [to, room])).rejects.toThrow("その中にある場所へは移動できません");
    await as(A, "update places set parent_id = $1 where id = $2", [room, box]);
  });
  it("写真が残っている持ち物は完全に消せず、保存先の偽装もできない", async () => {
    const item = (await as<{ id: string }>(A, "insert into items (household_id) values ($1) returning id", [homeA])).rows[0]!.id;
    const add = (path: string) =>
      as(
        A,
        "insert into photos (household_id, id, item_id, path, thumb_path, bytes) values ($1::uuid, $2::uuid, $2::uuid, $3, $1 || '/' || $2 || '/thumb', 1)",
        [homeA, item, path],
      );
    await expect(add(`${homeB}/${item}/full`)).rejects.toThrow(/check constraint/);
    await add(`${homeA}/${item}/full`);
    await expect(as(A, "delete from items where id = $1", [item])).rejects.toThrow(/foreign key/);
  });
});
