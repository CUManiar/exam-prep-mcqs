import { getAuthHeaders } from "./supabase";

export interface UploadedSubmissionFile {
  url: string;
  fileName: string;
}

/**
 * Uploads a subjective answer booklet (PDF or page image) up to 15 MB.
 * Tries a direct Supabase Storage signed upload URL first (bypassing serverless
 * 4.5 MB body limits) and falls back cleanly to POST /api/upload-submission.
 */
export async function uploadSubmissionFile(
  file: File,
  signal?: AbortSignal,
): Promise<UploadedSubmissionFile> {
  const authHeaders = await getAuthHeaders();

  // 1. Attempt direct-to-storage signed upload URL (handles files > 4.5 MB on Vercel)
  try {
    const params = new URLSearchParams({
      fileName: file.name || "answer_booklet.pdf",
      contentType: file.type || "application/pdf",
      fileSize: String(file.size || 0),
    });
    const signRes = await fetch(`/api/upload-submission?${params.toString()}`, {
      method: "GET",
      headers: authHeaders,
      signal,
    });
    const signData = await signRes.json().catch(() => null);
    if (
      signRes.ok &&
      signData?.directUpload &&
      signData?.signedUrl &&
      signData?.publicUrl
    ) {
      const putRes = await fetch(signData.signedUrl, {
        method: "PUT",
        headers: {
          "Content-Type": file.type || "application/pdf",
          "x-upsert": "true",
        },
        body: file,
        signal,
      });
      if (putRes.ok) {
        return {
          url: signData.publicUrl,
          fileName: file.name || "answer_booklet.pdf",
        };
      }
    }
  } catch (err: any) {
    if (err?.name === "AbortError") throw err;
    // Fall through to multipart POST fallback
  }

  // 2. Fallback to standard server upload (works locally & for files <= 4.5 MB)
  const fd = new FormData();
  fd.append("file", file);
  const upRes = await fetch("/api/upload-submission", {
    method: "POST",
    headers: authHeaders,
    body: fd,
    signal,
  });
  const upData = await upRes.json().catch(() => null);
  if (!upRes.ok || !upData?.ok || !upData?.url) {
    if (upRes.status === 413) {
      throw new Error(
        upData?.error ||
          `${file.name} exceeds server upload size limit. Sign in for direct cloud upload or compress below 4 MB.`,
      );
    }
    throw new Error(
      upData?.error || `Failed to upload ${file.name} (HTTP ${upRes.status}).`,
    );
  }

  return {
    url: upData.url as string,
    fileName: (upData.fileName as string) || file.name,
  };
}

/**
 * Uploads one PDF or multiple page images and returns primary URL + full page list.
 */
export async function uploadSubmissionFiles(
  files: File[],
  signal?: AbortSignal,
): Promise<{ primaryUrl?: string; pageUrls: string[] }> {
  if (files.length === 0) return { pageUrls: [] };
  const uploaded = await Promise.all(
    files.map((file) => uploadSubmissionFile(file, signal)),
  );
  const pageUrls = uploaded.map((u) => u.url);
  return {
    primaryUrl: pageUrls[0],
    pageUrls,
  };
}
