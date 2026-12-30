import type { SpecFormFile } from "../spec-form";

export async function uploadSelfFile(data: FormData): Promise<{ ok: true; file: SpecFormFile } | { ok: false; error: string }> {
  try {
    const res = await fetch("/hr/self-actions/upload", { method: "POST", body: data });
    if (res.status === 413) return { ok: false, error: "That file is too large for the server. Use a smaller scan." };
    return await res.json();
  } catch {
    return { ok: false, error: "Upload failed. Check your connection and try again." };
  }
}
