import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { MainsPyqPaperCode } from "@/lib/mainsSyllabus";

function getServerSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function shuffleInPlace<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export async function POST(req: NextRequest) {
  try {
    const supabase = getServerSupabase();
    if (!supabase) {
      return NextResponse.json(
        { ok: false, error: "Supabase is not configured." },
        { status: 500 },
      );
    }

    const body = await req.json();
    const paperType = (body.paperType || "GS-2") as MainsPyqPaperCode;
    const optionalSubject =
      paperType === "Optional" ? body.optionalSubject || "Sociology" : null;
    const topic =
      typeof body.topic === "string" &&
      body.topic.trim() !== "" &&
      body.topic !== "all"
        ? body.topic.trim()
        : null;
    const rawCount = Number(body.count ?? 3);
    const count = Math.max(1, Math.min(20, Math.floor(rawCount) || 1));

    let query = supabase
      .from("mains_pyqs")
      .select(
        "id, paper_code, optional_subject, optional_paper, year, marks, word_limit, subject_area, syllabus_topic, sub_topic, question_text",
      )
      .eq("paper_code", paperType);

    if (optionalSubject) {
      query = query.eq("optional_subject", optionalSubject);
    }
    if (topic) {
      query = query.eq("syllabus_topic", topic);
    }

    const { data, error } = await query;
    if (error) {
      return NextResponse.json(
        { ok: false, error: error.message },
        { status: 500 },
      );
    }

    const pool = [...(data || [])];
    shuffleInPlace(pool);
    const selected = pool.slice(0, count);

    return NextResponse.json({
      ok: true,
      paperType,
      optionalSubject,
      topic,
      requestedCount: count,
      totalAvailableInScope: pool.length,
      questions: selected.map((q, idx) => ({
        index: idx + 1,
        id: q.id,
        paperCode: q.paper_code,
        optionalSubject: q.optional_subject,
        optionalPaper: q.optional_paper,
        year: q.year,
        marks: q.marks ?? (paperType === "Optional" ? 15 : 10),
        wordLimit:
          q.word_limit ??
          (q.marks === 15 || q.marks === 20 ? 250 : 150),
        subjectArea: q.subject_area,
        syllabusTopic: q.syllabus_topic,
        subTopic: q.sub_topic,
        questionText: q.question_text,
      })),
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error ? err.message : "Failed to generate PYQ set",
      },
      { status: 500 },
    );
  }
}
