import { Client } from "pg";
import crypto from "crypto";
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

const client = new Client({
  connectionString: rawConnectionString.split("?")[0],
  ssl: { rejectUnauthorized: false },
});

const SUBJECT_PREFIXES = [
  "Indian Art and Culture",
  "Indian History",
  "Indian Society",
  "International Relations",
  "Science and Technology",
  "Science & Technology",
  "Disaster Management",
  "Internal Security",
  "Social Justice",
  "Ethics, Integrity and Aptitude",
  "Emotional Intelligence",
  "Probity in Governance",
  "Parliamentary Committees",
  "Parliament",
  "Judiciary",
  "Federalism",
  "Constitution",
  "History",
  "Geography",
  "Economics",
  "Economy",
  "Polity",
  "Governance",
  "Environment",
  "Security",
  "Ethics",
  "Agriculture",
  "India",
];

const STARTERS =
  "(?:What|Why|How|Discuss|Explain|Examine|Evaluate|Critically|Analyze|Analyse|Comment|Elaborate|Elucidate|Highlight|Bring out|Assess|Identify|Describe|Compare|Distinguish|Account for|Do you|Is |Are |Has |Have |Can |Will |Should |In |The |India|With |Despite|While |To what|Give |Trace |Enumerate |Illustrate |Clarify |Define |Differentiate |State |Suggest |You are|Suppose |Early |Krishnadeva |“|\")";

function cleanRow(row) {
  let q = (row.question_text || "").replace(/\s+/g, " ").trim();
  let marks = row.marks !== null ? Number(row.marks) : null;
  let wordLimit = row.word_limit !== null ? Number(row.word_limit) : null;

  // 1. Fix trailing " 12." from "12.5 Marks" split
  if (/\s12\.\s*$/.test(q)) {
    q = q.replace(/\s12\.\s*$/, "").trim();
    if (marks === 5 || marks === null) {
      marks = 12.5;
      wordLimit = 200;
    }
  }

  // 2. Fix "(Answer in 150/250 words) 10/15 <SubTheme>"
  const ansMatch = q.match(
    /\(\s*(?:Answer\s+in\s+)?(\d{3})\s*words?\s*\)(?:\s+(\d{1,2}(?:\.5)?))?(?:\s+[A-Z][A-Za-z0-9\s,&/\-]{2,60})?\s*$/i,
  );
  if (ansMatch) {
    const wl = parseInt(ansMatch[1], 10);
    const mk = ansMatch[2] ? parseFloat(ansMatch[2]) : null;
    if (wl) wordLimit = wl;
    if (mk) marks = mk;
    else if (wl === 250 && (!marks || marks === 10)) marks = 15;
    else if (wl === 150 && !marks) marks = 10;
    q = q.slice(0, ansMatch.index).trim();
  }

  // 2b. Strip inline "<marks> Marks" wrapped from table column
  const inlineMarks = q.match(/\s(\d{1,2}(?:\.5)?)\s*Marks?\b/i);
  if (inlineMarks) {
    const mk = parseFloat(inlineMarks[1]);
    if (!marks && (mk === 10 || mk === 12.5 || mk === 15 || mk === 20)) {
      marks = mk;
      wordLimit = mk === 15 || mk === 20 ? 250 : mk === 12.5 ? 200 : 150;
    }
    q = q.replace(/\s\d{1,2}(?:\.5)?\s*Marks?\b/gi, "").replace(/\s+/g, " ").trim();
  }

  // 3. Strip leading Subject + optional Sub-Topic prefix
  for (const subj of SUBJECT_PREFIXES) {
    // Case A: "<Subject> <Sub-Topic> <Starter...>"
    const reWithSub = new RegExp(
      `^${subj.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s+(?:[A-Za-z0-9,&/\\-\\s]{2,45}?\\s+)?(${STARTERS}.+)$`,
    );
    const m = q.match(reWithSub);
    if (m && m[1].length >= 25) {
      q = m[1].trim();
      break;
    }
  }

  // 4. Normalize hash
  const nk = q
    .toLowerCase()
    .replace(/\(\s*\d+\s*words?\s*,?\s*\d*\s*marks?\s*\)/g, "")
    .replace(/\(\s*\d+\s*marks?\s*\)/g, "")
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\s+/g, " ")
    .trim();

  const h = crypto
    .createHash("sha256")
    .update(`${row.paper_code}|${row.optional_subject || ""}|${nk}`)
    .digest("hex")
    .slice(0, 32);

  return { q, marks, wordLimit, hash: h };
}

async function main() {
  await client.connect();
  await client.query(
    `ALTER TABLE public.mains_pyqs ALTER COLUMN marks TYPE NUMERIC USING marks::numeric;`,
  );

  const res = await client.query(
    `SELECT id, paper_code, optional_subject, marks, word_limit, question_text, normalized_hash FROM public.mains_pyqs`,
  );

  let updatedCount = 0;
  let deletedDupes = 0;
  const seenHashes = new Map();

  for (const row of res.rows) {
    const cleaned = cleanRow(row);
    if (cleaned.q.length < 15) continue;

    // Check if another row already claimed this cleaned hash
    if (seenHashes.has(cleaned.hash) && seenHashes.get(cleaned.hash) !== row.id) {
      await client.query(`DELETE FROM public.mains_pyqs WHERE id = $1`, [row.id]);
      deletedDupes++;
      continue;
    }
    seenHashes.set(cleaned.hash, row.id);

    const changed =
      cleaned.q !== row.question_text ||
      cleaned.marks !== (row.marks !== null ? Number(row.marks) : null) ||
      cleaned.wordLimit !==
        (row.word_limit !== null ? Number(row.word_limit) : null) ||
      cleaned.hash !== row.normalized_hash;

    if (changed) {
      try {
        await client.query(
          `UPDATE public.mains_pyqs SET question_text = $1, marks = $2, word_limit = $3, normalized_hash = $4 WHERE id = $5`,
          [cleaned.q, cleaned.marks, cleaned.wordLimit, cleaned.hash, row.id],
        );
        updatedCount++;
      } catch (err) {
        if (err && err.code === "23505") {
          await client.query(`DELETE FROM public.mains_pyqs WHERE id = $1`, [
            row.id,
          ]);
          deletedDupes++;
        } else {
          throw err;
        }
      }
    }
  }

  const totalRes = await client.query(
    `SELECT paper_code, COUNT(*)::int AS cnt FROM public.mains_pyqs GROUP BY paper_code ORDER BY paper_code`,
  );
  console.log(
    `Cleaned ${updatedCount} rows, removed ${deletedDupes} post-clean duplicates. Current counts:`,
    totalRes.rows,
  );
  await client.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
