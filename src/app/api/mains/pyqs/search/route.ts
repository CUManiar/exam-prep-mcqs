import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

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

const STOP_WORDS = new Set([
  "and",
  "the",
  "for",
  "with",
  "from",
  "into",
  "that",
  "this",
  "their",
  "about",
  "india",
  "indian",
  "paper",
  "mains",
  "prelims",
  "general",
  "studies",
]);

export async function GET(req: NextRequest) {
  try {
    const supabase = getServerSupabase();
    if (!supabase) {
      return NextResponse.json(
        { ok: false, error: "Supabase is not configured." },
        { status: 500 },
      );
    }

    const { searchParams } = new URL(req.url);
    const rawQuery = (searchParams.get("q") || "").trim();
    const limit = Math.max(
      1,
      Math.min(50, Number(searchParams.get("limit") || 25)),
    );

    if (!rawQuery) {
      return NextResponse.json({ ok: true, questions: [] });
    }

    const tokens = rawQuery
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !STOP_WORDS.has(w))
      .slice(0, 4);

    const searchTerms = tokens.length > 0 ? tokens : [rawQuery];
    const orFilters = searchTerms
      .flatMap((term) => [
        `question_text.ilike.%${term}%`,
        `syllabus_topic.ilike.%${term}%`,
        `sub_topic.ilike.%${term}%`,
      ])
      .join(",");

    const { data, error } = await supabase
      .from("mains_pyqs")
      .select(
        "id, paper_code, optional_subject, year, marks, word_limit, syllabus_topic, sub_topic, question_text",
      )
      .or(orFilters)
      .order("year", { ascending: false, nullsFirst: false })
      .limit(limit * 2);

    if (error) {
      return NextResponse.json(
        { ok: false, error: error.message },
        { status: 500 },
      );
    }

    // Score by how many search terms match
    const scored = (data || []).map((row) => {
      const hay =
        `${row.question_text} ${row.syllabus_topic} ${row.sub_topic || ""}`.toLowerCase();
      let hits = 0;
      for (const term of searchTerms) {
        if (hay.includes(term)) hits += 1;
      }
      return { row, hits };
    });

    scored.sort(
      (a, b) => b.hits - a.hits || (b.row.year || 0) - (a.row.year || 0),
    );

    return NextResponse.json({
      ok: true,
      questions: scored.slice(0, limit).map(({ row }) => ({
        id: row.id,
        paperCode: row.paper_code,
        optionalSubject: row.optional_subject,
        year: row.year,
        marks: row.marks ?? 10,
        wordLimit:
          row.word_limit ?? (row.marks === 15 || row.marks === 20 ? 250 : 150),
        syllabusTopic: row.syllabus_topic,
        subTopic: row.sub_topic,
        questionText: row.question_text,
      })),
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Failed searching PYQs",
      },
      { status: 500 },
    );
  }
}
