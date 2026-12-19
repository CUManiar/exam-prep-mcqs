import { NextRequest, NextResponse } from "next/server";
import { uploadFile } from "@/lib/cloudStorage";
import {
  checkRateLimit,
  getAuthenticatedUser,
  rateLimitResponse,
  validateUploadFile,
} from "@/lib/apiSecurity";

const ALLOWED_EXTENSIONS = [".pdf", ".jpg", ".jpeg", ".png", ".webp"];
const ALLOWED_MIME_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
];
const MAX_SUBMISSION_BYTES = 15 * 1024 * 1024;

/**
 * Issue a signed upload URL for direct browser-to-Supabase Storage uploads so
 * handwritten booklets up to 15 MB bypass serverless request body limits.
 */
export async function GET(req: NextRequest) {
  try {
    const user = await getAuthenticatedUser(req);
    const urlEnv = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!user?.id || !urlEnv || !serviceRoleKey) {
      return NextResponse.json({ ok: true, directUpload: false });
    }

    const { searchParams } = new URL(req.url);
    const rawName = searchParams.get("fileName") || "answer_booklet.pdf";
    const contentType = searchParams.get("contentType") || "application/pdf";
    const fileSize = Number(searchParams.get("fileSize") || 0);

    if (fileSize > MAX_SUBMISSION_BYTES) {
      return NextResponse.json(
        { ok: false, error: "Submission file must be 15 MB or smaller." },
        { status: 413 },
      );
    }

    const lower = rawName.toLowerCase();
    const hasAllowedExt = ALLOWED_EXTENSIONS.some((ext) => lower.endsWith(ext));
    if (
      !hasAllowedExt &&
      !ALLOWED_MIME_TYPES.includes(contentType.toLowerCase())
    ) {
      return NextResponse.json(
        {
          ok: false,
          error: "Unsupported file format. Upload PDF or JPG/PNG/WebP images.",
        },
        { status: 400 },
      );
    }

    const { createClient } = await import("@supabase/supabase-js");
    const supabase = createClient(urlEnv, serviceRoleKey);
    const cleanName = lower.replace(/[^a-z0-9_.]/g, "_");
    const storagePath = `submissions/${user.id}/sub_${Date.now()}_${cleanName}`;

    let { data, error } = await supabase.storage
      .from("papers")
      .createSignedUploadUrl(storagePath);

    if (error && /bucket.*not\s*found/i.test(error.message || "")) {
      await supabase.storage
        .createBucket("papers", { public: true })
        .catch(() => {});
      const retry = await supabase.storage
        .from("papers")
        .createSignedUploadUrl(storagePath);
      data = retry.data;
      error = retry.error;
    }

    if (error || !data?.signedUrl) {
      return NextResponse.json({ ok: true, directUpload: false });
    }

    const { data: pub } = supabase.storage
      .from("papers")
      .getPublicUrl(storagePath);

    return NextResponse.json({
      ok: true,
      directUpload: true,
      signedUrl: data.signedUrl,
      token: data.token,
      path: data.path,
      publicUrl: pub.publicUrl,
    });
  } catch {
    return NextResponse.json({ ok: true, directUpload: false });
  }
}

export async function POST(req: NextRequest) {
  try {
    const rateLimit = checkRateLimit(req, "submission-upload", 10, 10 * 60_000);
    if (!rateLimit.allowed) {
      return rateLimitResponse(rateLimit.retryAfterSeconds);
    }

    const user = await getAuthenticatedUser(req);
    const formData = await req.formData();
    const file = formData.get("file") as File | null;

    if (!file || file.size === 0) {
      return NextResponse.json(
        { ok: false, error: "No file provided" },
        { status: 400 },
      );
    }

    const validationError = validateUploadFile(file, {
      label: "Submission file",
      maxBytes: MAX_SUBMISSION_BYTES,
      extensions: ALLOWED_EXTENSIONS,
      mimeTypes: ALLOWED_MIME_TYPES,
    });
    if (validationError) {
      return NextResponse.json(
        { ok: false, error: validationError },
        { status: 413 },
      );
    }

    const originalName = file.name || "answer_scan.pdf";
    const cleanName = originalName.toLowerCase().replace(/[^a-z0-9_.]/g, "_");
    const timestamp = Date.now();
    const prefix = user?.id ? `submissions/${user.id}/` : "";
    const fileName = `${prefix}sub_${timestamp}_${cleanName}`;

    const buffer = Buffer.from(await file.arrayBuffer());
    const contentType =
      file.type ||
      (fileName.endsWith(".pdf") ? "application/pdf" : "image/jpeg");
    const url = await uploadFile(fileName, buffer, contentType);

    return NextResponse.json({
      ok: true,
      url,
      fileName: originalName,
      fileSize: file.size,
    });
  } catch (err: any) {
    console.error("Error uploading submission copy:", err);
    return NextResponse.json(
      { ok: false, error: err.message || "Upload failed" },
      { status: 500 },
    );
  }
}
