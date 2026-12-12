/**
 * Parallax asset persistence — lazy-imports db so it doesn't crash
 * when DATABASE_URL is absent (Supabase-only or no-storage mode).
 */
import {
  DEFAULT_PARALLAX_ASSETS,
  type ParallaxAsset,
  type ParallaxAssetInput,
  isUuid,
  normalizeParallaxAsset,
  sortParallaxAssets,
} from "@/lib/parallax";
import { getDriver, supabaseConfig } from "./storage";

/* ───────── lazy Postgres access (same pattern as storage.ts) ───────── */

let pgReady: Promise<void> | null = null;

async function pg() {
  const [{ db }, schema, orm] = await Promise.all([
    import("@/db"),
    import("@/db/schema"),
    import("drizzle-orm"),
  ]);

  if (!pgReady) {
    pgReady = (async () => {
      await db.execute(orm.sql`CREATE EXTENSION IF NOT EXISTS pgcrypto`);
      await db.execute(orm.sql`
        CREATE TABLE IF NOT EXISTS parallax_assets (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          section_key text NOT NULL CHECK (section_key IN ('hero', 'couple', 'event', 'gallery', 'footer')),
          asset_name text NOT NULL,
          image_url text NOT NULL,
          pos_x numeric NOT NULL DEFAULT 50,
          pos_y numeric NOT NULL DEFAULT 50,
          scale numeric NOT NULL DEFAULT 1.0,
          rotate numeric NOT NULL DEFAULT 0,
          z_index integer NOT NULL DEFAULT 10,
          parallax_speed numeric NOT NULL DEFAULT 0.2,
          ambient_float boolean NOT NULL DEFAULT true,
          is_visible boolean NOT NULL DEFAULT true
        )
      `);
    })().catch((e) => {
      pgReady = null;
      throw e;
    });
  }

  await pgReady;
  return { db, ...schema, ...orm };
}

/* ───────── helpers ───────── */

function toRecord(asset: ParallaxAsset) {
  return {
    id: isUuid(asset.id) ? asset.id : undefined,
    sectionKey: asset.sectionKey,
    assetName: asset.assetName,
    imageUrl: asset.imageUrl,
    posX: asset.posX,
    posY: asset.posY,
    scale: asset.scale,
    rotate: asset.rotate,
    zIndex: asset.zIndex,
    parallaxSpeed: asset.parallaxSpeed,
    ambientFloat: asset.ambientFloat,
    isVisible: asset.isVisible,
  };
}

function fromSupabaseRow(row: Record<string, unknown>): ParallaxAsset {
  return normalizeParallaxAsset({
    id: String(row.id ?? ""),
    sectionKey: String(row.section_key ?? "hero") as ParallaxAsset["sectionKey"],
    assetName: String(row.asset_name ?? "Layer baru"),
    imageUrl: String(row.image_url ?? ""),
    posX: Number(row.pos_x ?? 50),
    posY: Number(row.pos_y ?? 50),
    scale: Number(row.scale ?? 1),
    rotate: Number(row.rotate ?? 0),
    zIndex: Number(row.z_index ?? 10),
    parallaxSpeed: Number(row.parallax_speed ?? 0.2),
    ambientFloat: Boolean(row.ambient_float ?? true),
    isVisible: Boolean(row.is_visible ?? true),
  });
}

/* ───────── Supabase REST ───────── */

function writeHeaders(write = false) {
  const sb = supabaseConfig();
  const token = write ? sb.serviceKey || sb.key : sb.key;
  return {
    apikey: token,
    authorization: `Bearer ${token}`,
    "content-type": "application/json",
    prefer: "return=representation",
  };
}

async function readSupabase(): Promise<ParallaxAsset[]> {
  const sb = supabaseConfig();
  if (!sb.ok) return [];
  const url = `${sb.url}/rest/v1/parallax_assets?select=*&order=section_key.asc,z_index.asc,asset_name.asc`;
  const res = await fetch(url, { cache: "no-store", headers: writeHeaders(false) });
  if (!res.ok) throw new Error(`Supabase ${res.status}: gagal membaca layout parallax.`);
  const rows = (await res.json()) as Record<string, unknown>[];
  return sortParallaxAssets(rows.map(fromSupabaseRow));
}

async function replaceSupabase(input: ParallaxAsset[]): Promise<ParallaxAsset[]> {
  const sb = supabaseConfig();
  if (!sb.ok) return [];
  const base = `${sb.url}/rest/v1/parallax_assets`;
  const token = sb.serviceKey || sb.key;
  if (!token) throw new Error("Kredensial Supabase belum lengkap.");

  const wipe = await fetch(`${base}?id=not.is.null`, { method: "DELETE", headers: writeHeaders(true), cache: "no-store" });
  if (!wipe.ok) {
    const reason = await wipe.text().catch(() => "");
    throw new Error(`Supabase ${wipe.status}: gagal menghapus layout lama. ${reason || "Tambahkan service role key atau policy tulis."}`);
  }
  if (!input.length) return [];

  const payload = input.map((asset) => ({
    id: isUuid(asset.id) ? asset.id : crypto.randomUUID(),
    section_key: asset.sectionKey,
    asset_name: asset.assetName,
    image_url: asset.imageUrl,
    pos_x: asset.posX,
    pos_y: asset.posY,
    scale: asset.scale,
    rotate: asset.rotate,
    z_index: asset.zIndex,
    parallax_speed: asset.parallaxSpeed,
    ambient_float: asset.ambientFloat,
    is_visible: asset.isVisible,
  }));

  const write = await fetch(base, {
    method: "POST",
    headers: writeHeaders(true),
    body: JSON.stringify(payload),
    cache: "no-store",
  });
  if (!write.ok) {
    const reason = await write.text().catch(() => "");
    throw new Error(`Supabase ${write.status}: gagal menyimpan layout. ${reason || ""}`.trim());
  }
  const rows = (await write.json()) as Record<string, unknown>[];
  return sortParallaxAssets(rows.map(fromSupabaseRow));
}

/* ───────── public API ───────── */

function withDefaultAssets(assets: ParallaxAsset[]): ParallaxAsset[] {
  return sortParallaxAssets(assets.length ? assets : DEFAULT_PARALLAX_ASSETS);
}

export async function listParallaxAssets(): Promise<ParallaxAsset[]> {
  const driver = getDriver();
  if (driver === "supabase") {
    try {
      return withDefaultAssets(await readSupabase());
    } catch {
      return withDefaultAssets([]);
    }
  }
  if (driver !== "postgres") return withDefaultAssets([]);
  try {
    const { db, parallaxAssets, asc } = await pg();
    const rows = await db
      .select()
      .from(parallaxAssets)
      .orderBy(asc(parallaxAssets.sectionKey), asc(parallaxAssets.zIndex), asc(parallaxAssets.assetName));
    return withDefaultAssets(
      rows.map((row) =>
        normalizeParallaxAsset({
          ...row,
          sectionKey: row.sectionKey as ParallaxAsset["sectionKey"],
        }),
      ),
    );
  } catch {
    return withDefaultAssets([]);
  }
}

export async function saveParallaxAssets(input: ParallaxAssetInput[]): Promise<ParallaxAsset[]> {
  const cleaned = sortParallaxAssets(input.map(normalizeParallaxAsset).filter((asset) => asset.imageUrl.trim()));
  const driver = getDriver();

  if (driver === "supabase") return replaceSupabase(cleaned);
  if (driver !== "postgres") return cleaned.length ? cleaned : DEFAULT_PARALLAX_ASSETS;

  const { db, parallaxAssets } = await pg();
  return db.transaction(async (tx) => {
    await tx.delete(parallaxAssets);
    if (!cleaned.length) return [];
    const inserted = await tx.insert(parallaxAssets).values(cleaned.map(toRecord)).returning();
    return sortParallaxAssets(
      inserted.map((row) =>
        normalizeParallaxAsset({
          ...row,
          sectionKey: row.sectionKey as ParallaxAsset["sectionKey"],
        }),
      ),
    );
  });
}
