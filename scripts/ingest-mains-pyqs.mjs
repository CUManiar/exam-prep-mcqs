import { Client } from "pg";
import fs from "fs";
import path from "path";

function loadEnvLocal() {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, "utf8");
  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
}

loadEnvLocal();

const rawConnectionString =
  process.env.POSTGRES_URL_NON_POOLING ||
  process.env.POSTGRES_PRISMA_URL ||
  process.env.POSTGRES_URL;

if (!rawConnectionString) {
  console.error("No Postgres connection string found in .env.local");
  process.exit(1);
}

// Parse syllabus topics from src/lib/mainsSyllabus.ts via simple regex/eval-free JSON or duplicate map
// Actually we can import via tsx or keep the keyword map in sync; let's load mainsSyllabus.ts keywords cleanly.
const syllabusSrc = fs.readFileSync(
  path.resolve(process.cwd(), "src/lib/mainsSyllabus.ts"),
  "utf8",
);

// Extract MAINS_SYLLABUS_TOPICS object from TS file safely
const startMarker = "MAINS_SYLLABUS_TOPICS";
const eqPos = syllabusSrc.indexOf("=", syllabusSrc.indexOf(startMarker));
const endPos = syllabusSrc.indexOf(";\n\nexport function", eqPos);
const objLiteral = syllabusSrc.slice(eqPos + 1, endPos).trim();
const MAINS_SYLLABUS_TOPICS = new Function(`return (${objLiteral});`)();

function mapToSyllabusTopic(paperCode, rawParts) {
  const topics = MAINS_SYLLABUS_TOPICS[paperCode];
  if (!topics || topics.length === 0) return "General";

  const haystack = [
    rawParts.subject_area || "",
    rawParts.sub_topic || "",
    rawParts.optional_paper || "",
    rawParts.question_text || "",
  ]
    .join(" ")
    .toLowerCase();

  const subHaystack = [
    rawParts.subject_area || "",
    rawParts.sub_topic || "",
  ]
    .join(" ")
    .toLowerCase();

  const paperPrefix =
    rawParts.optional_paper === "Paper I"
      ? "Paper I:"
      : rawParts.optional_paper === "Paper II"
        ? "Paper II:"
        : null;

  let bestTopic = topics[0];
  let bestScore = -1;

  for (const topic of topics) {
    if (paperPrefix && !topic.label.startsWith(paperPrefix)) continue;
    let score = 0;
    for (const kw of topic.keywords) {
      if (haystack.includes(kw)) {
        score += subHaystack.includes(kw) ? 3 : 1;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestTopic = topic;
    }
  }
  return bestTopic.label;
}

function tokenize(text) {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 2),
  );
}

function jaccard(a, b) {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const w of a) if (b.has(w)) inter++;
  return inter / (a.size + b.size - inter);
}

async function main() {
  const inputPath = process.argv[2] || "/tmp/extracted_mains_pyqs.json";
  const rawItems = JSON.parse(fs.readFileSync(inputPath, "utf8"));
  console.log(`Loaded ${rawItems.length} items from ${inputPath}`);

  // Second-pass fuzzy deduplication within same (paper_code, optional_subject, year)
  const buckets = new Map();
  const deduped = [];

  for (const item of rawItems) {
    const bucketKey = `${item.paper_code}|${item.optional_subject || ""}|${item.year || ""}`;
    if (!buckets.has(bucketKey)) buckets.set(bucketKey, []);
    const bucket = buckets.get(bucketKey);
    const tokens = tokenize(item.question_text);

    let matched = null;
    for (const existing of bucket) {
      if (jaccard(tokens, existing._tokens) >= 0.85) {
        matched = existing;
        break;
      }
    }

    if (matched) {
      for (const ref of item.source_refs || []) {
        if (!matched.source_refs.includes(ref)) matched.source_refs.push(ref);
      }
      if (!matched.marks && item.marks) {
        matched.marks = item.marks;
        matched.word_limit = item.word_limit;
      }
      if (!matched.sub_topic && item.sub_topic) {
        matched.sub_topic = item.sub_topic;
      }
    } else {
      const entry = {
        ...item,
        _tokens: tokens,
        syllabus_topic: mapToSyllabusTopic(item.paper_code, item),
      };
      bucket.push(entry);
      deduped.push(entry);
    }
  }

  console.log(`After fuzzy deduplication: ${deduped.length} unique PYQs.`);

  const connectionString = rawConnectionString.split("?")[0];
  const client = new Client({
    connectionString,
    ssl: { rejectUnauthorized: false },
  });
  await client.connect();

  // Clear old rows if re-seeding cleanly? Better: truncate or upsert. Since this is full seed, let's upsert in batches of 100.
  let upserted = 0;
  const batchSize = 100;
  for (let i = 0; i < deduped.length; i += batchSize) {
    const batch = deduped.slice(i, i + batchSize);
    const values = [];
    const placeholders = [];
    let paramIdx = 1;

    for (const q of batch) {
      placeholders.push(
        `($${paramIdx++}, $${paramIdx++}, $${paramIdx++}, $${paramIdx++}, $${paramIdx++}, $${paramIdx++}, $${paramIdx++}, $${paramIdx++}, $${paramIdx++}, $${paramIdx++}, $${paramIdx++}, $${paramIdx++}, $${paramIdx++})`,
      );
      values.push(
        q.id,
        q.paper_code,
        q.optional_subject || null,
        q.optional_paper || null,
        q.year || null,
        q.marks || null,
        q.word_limit || null,
        q.subject_area || null,
        q.syllabus_topic,
        q.sub_topic || null,
        q.question_text,
        q.normalized_hash,
        JSON.stringify(q.source_refs || []),
      );
    }

    const sql = `
      INSERT INTO public.mains_pyqs (
        id, paper_code, optional_subject, optional_paper, year, marks, word_limit,
        subject_area, syllabus_topic, sub_topic, question_text, normalized_hash, source_refs
      ) VALUES ${placeholders.join(", ")}
      ON CONFLICT (normalized_hash) DO UPDATE SET
        marks = COALESCE(EXCLUDED.marks, public.mains_pyqs.marks),
        word_limit = COALESCE(EXCLUDED.word_limit, public.mains_pyqs.word_limit),
        syllabus_topic = EXCLUDED.syllabus_topic,
        sub_topic = COALESCE(EXCLUDED.sub_topic, public.mains_pyqs.sub_topic),
        source_refs = EXCLUDED.source_refs
    `;
    await client.query(sql, values);
    upserted += batch.length;
  }

  const countRes = await client.query(
    `SELECT paper_code, optional_subject, COUNT(*)::int AS cnt FROM public.mains_pyqs GROUP BY paper_code, optional_subject ORDER BY paper_code`,
  );
  console.log(`Upserted ${upserted} rows. DB breakdown:`, countRes.rows);
  await client.end();
}

main().catch((err) => {
  console.error("Ingestion failed:", err);
  process.exit(1);
});
