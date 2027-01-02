import type { RawData } from "@orama/orama";
import { load, save } from "@orama/orama";
import type { MyOramaDB } from "@/features/search/model/schema";
import { createMyDb } from "@/features/search/model/schema";

const KV_KEY = "search:index:v4";
const KV_META_KEY = "search:index:meta:v4";

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

async function compressRaw(raw: RawData): Promise<Uint8Array> {
  const body = new Response(textEncoder.encode(JSON.stringify(raw))).body!;
  return new Uint8Array(
    await new Response(
      body.pipeThrough(new CompressionStream("gzip")),
    ).arrayBuffer(),
  );
}

async function decompressToRaw(buffer: ArrayBuffer): Promise<RawData> {
  const body = new Response(buffer).body!;
  const bytes = await new Response(
    body.pipeThrough(new DecompressionStream("gzip")),
  ).arrayBuffer();
  return JSON.parse(textDecoder.decode(bytes)) as RawData;
}

let cachedDb: MyOramaDB | null = null;
let cachedVersion: string | null = null;
let inflight: Promise<MyOramaDB> | null = null;

async function loadFromKv(env: Env): Promise<MyOramaDB | null> {
  const buf = await env.KV.get(KV_KEY, "arrayBuffer");
  if (!buf) return null;

  const raw = await decompressToRaw(buf);
  const db = await createMyDb();
  await load(db, raw);
  return db;
}

export async function getOramaDb(
  env: Env,
  mode: "read" | "write" = "read",
): Promise<MyOramaDB> {
  const meta = await getOramaMeta(env);
  if (!meta) {
    if (mode === "write") return createMyDb();
    throw new Error("SEARCH_INDEX_NOT_READY");
  }
  const latestVersion = meta.version;

  if (cachedDb && cachedVersion === latestVersion) return cachedDb;
  if (inflight) return inflight;

  inflight = (async () => {
    const fromKv = await loadFromKv(env);
    if (fromKv) return fromKv;
    throw new Error("SEARCH_INDEX_NOT_READY");
  })().finally(() => {
    inflight = null;
  });

  cachedDb = await inflight;
  cachedVersion = latestVersion;
  return cachedDb;
}

export async function persistOramaDb(env: Env, db: MyOramaDB) {
  const version = await writeSearchIndex(db, (key, value) =>
    env.KV.put(key, value),
  );
  setOramaDb(db, version);
  return version;
}

export async function writeSearchIndex(
  db: MyOramaDB,
  put: (key: string, value: string | Uint8Array) => Promise<void>,
) {
  const raw = save(db);
  const compressed = await compressRaw(raw);
  await put(KV_KEY, compressed);

  const newVersion = Date.now().toString();

  const meta = {
    version: newVersion,
    updatedAt: new Date().toISOString(),
    sizeInBytes: compressed.byteLength,
  };
  await put(KV_META_KEY, JSON.stringify(meta));
  return newVersion;
}

export async function getOramaMeta(
  env: Env,
): Promise<{ version: string } | null> {
  return await env.KV.get(KV_META_KEY, "json");
}

export function setOramaDb(db: MyOramaDB, version: string) {
  cachedDb = db;
  cachedVersion = version;
}
