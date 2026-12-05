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

const client = new Client({
  connectionString: rawConnectionString.split("?")[0],
  ssl: { rejectUnauthorized: false },
});

async function runBackfill() {
  await client.connect();
  console.log("Connected to Supabase PostgreSQL database.");

  const { rows: profiles } = await client.query(
    `SELECT id, custom_syllabus, vocab_cards, mains_sessions FROM public.profiles`,
  );

  let syllabusCount = 0;
  let vocabCount = 0;
  let mainsSessCount = 0;
  let mainsAttCount = 0;

  for (const p of profiles) {
    const userId = p.id;

    // 1. Backfill syllabus_topics
    const syllabus = Array.isArray(p.custom_syllabus) ? p.custom_syllabus : [];
    for (let idx = 0; idx < syllabus.length; idx++) {
      const item = syllabus[idx];
      if (!item || !item.id || !item.title) continue;
      await client.query(
        `INSERT INTO public.syllabus_topics
           (user_id, id, parent_id, title, due_date, completed, sort_order, topic_key, depth, kind)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT (user_id, id) DO UPDATE SET
           parent_id = EXCLUDED.parent_id,
           title = EXCLUDED.title,
           due_date = EXCLUDED.due_date,
           completed = EXCLUDED.completed,
           sort_order = EXCLUDED.sort_order,
           topic_key = EXCLUDED.topic_key,
           depth = EXCLUDED.depth,
           kind = EXCLUDED.kind`,
        [
          userId,
          String(item.id),
          item.parentId ? String(item.parentId) : null,
          String(item.title),
          item.dueDate ? String(item.dueDate) : null,
          Boolean(item.completed),
          typeof item.order === "number" ? item.order : idx,
          item.topicKey ? String(item.topicKey) : null,
          typeof item.depth === "number" ? item.depth : 0,
          item.kind ? String(item.kind) : null,
        ],
      );
      syllabusCount++;
    }

    // 2. Backfill vocab_cards
    const vocabs = Array.isArray(p.vocab_cards) ? p.vocab_cards : [];
    for (const v of vocabs) {
      if (!v || !v.id || !v.word) continue;
      await client.query(
        `INSERT INTO public.vocab_cards
           (user_id, id, word, mastered, date_added, payload)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (user_id, id) DO UPDATE SET
           word = EXCLUDED.word,
           mastered = EXCLUDED.mastered,
           date_added = EXCLUDED.date_added,
           payload = EXCLUDED.payload`,
        [
          userId,
          String(v.id),
          String(v.word),
          Boolean(v.mastered),
          v.dateAdded ? String(v.dateAdded) : null,
          JSON.stringify(v),
        ],
      );
      vocabCount++;
    }

    // 3. Backfill mains_sessions + mains_attempts
    const sessions = Array.isArray(p.mains_sessions) ? p.mains_sessions : [];
    for (const s of sessions) {
      if (!s || !s.id) continue;
      await client.query(
        `INSERT INTO public.mains_sessions
           (user_id, id, paper_type, optional_subject, title, question, max_marks, is_custom_title, payload, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, COALESCE($10::timestamptz, NOW()))
         ON CONFLICT (id) DO UPDATE SET
           paper_type = EXCLUDED.paper_type,
           optional_subject = EXCLUDED.optional_subject,
           title = EXCLUDED.title,
           question = EXCLUDED.question,
           max_marks = EXCLUDED.max_marks,
           payload = EXCLUDED.payload`,
        [
          userId,
          String(s.id),
          String(s.paperType || "GS-2"),
          s.optionalSubject ? String(s.optionalSubject) : null,
          String(s.title || "Untitled Mains Session"),
          s.question ? String(s.question) : null,
          typeof s.maxMarks === "number" ? s.maxMarks : null,
          Boolean(s.isCustomTitle),
          JSON.stringify(s),
          s.updatedAt || null,
        ],
      );
      mainsSessCount++;

      const atts = Array.isArray(s.attempts) ? s.attempts : [];
      for (let aIdx = 0; aIdx < atts.length; aIdx++) {
        const a = atts[aIdx];
        if (!a || !a.id) continue;
        await client.query(
          `INSERT INTO public.mains_attempts
             (user_id, id, session_id, attempt_number, student_answer, evaluation, submitted_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7::timestamptz)
           ON CONFLICT (user_id, id) DO UPDATE SET
             student_answer = EXCLUDED.student_answer,
             evaluation = EXCLUDED.evaluation`,
          [
            userId,
            String(a.id),
            String(s.id),
            typeof a.attemptNumber === "number" ? a.attemptNumber : aIdx + 1,
            a.studentAnswer ? String(a.studentAnswer) : null,
            a.evaluation ? JSON.stringify(a.evaluation) : null,
            a.submittedAt || null,
          ],
        );
        mainsAttCount++;
      }
    }
  }

  console.log("Backfill complete:", {
    profilesScanned: profiles.length,
    syllabusTopics: syllabusCount,
    vocabCards: vocabCount,
    mainsSessions: mainsSessCount,
    mainsAttempts: mainsAttCount,
  });
  await client.end();
}

runBackfill().catch((err) => {
  console.error("Backfill failed:", err);
  process.exit(1);
});
