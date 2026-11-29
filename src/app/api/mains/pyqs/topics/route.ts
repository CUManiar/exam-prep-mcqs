import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import {
  getSyllabusTopicsForPaper,
  MainsPyqPaperCode,
} from "@/lib/mainsSyllabus";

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
    const paperType = (searchParams.get("paperType") ||
      "GS-2") as MainsPyqPaperCode;
    const optionalSubject =
      searchParams.get("optionalSubject") ||
      (paperType === "Optional" ? "Sociology" : "");

    let query = supabase
      .from("mains_pyqs")
      .select("syllabus_topic")
      .eq("paper_code", paperType);

    if (paperType === "Optional" && optionalSubject) {
      query = query.eq("optional_subject", optionalSubject);
    }

    const { data, error } = await query;
    if (error) {
      return NextResponse.json(
        { ok: false, error: error.message },
        { status: 500 },
      );
    }

    const countByTopic = new Map<string, number>();
    for (const row of data || []) {
      const t = row.syllabus_topic || "General";
      countByTopic.set(t, (countByTopic.get(t) || 0) + 1);
    }

    const syllabusTopics = getSyllabusTopicsForPaper(paperType).map((t) => ({
      id: t.id,
      label: t.label,
      count: countByTopic.get(t.label) || 0,
    }));

    return NextResponse.json({
      ok: true,
      paperType,
      optionalSubject: paperType === "Optional" ? optionalSubject : null,
      totalCount: (data || []).length,
      topics: syllabusTopics,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Failed to load topics",
      },
      { status: 500 },
    );
  }
}
