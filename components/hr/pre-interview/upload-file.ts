/** Phone photos are several MB; shrink images before sending them. Anything else goes as it is. */
async function shrink(file: File): Promise<File> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 1_000_000) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.85));
    return blob ? new File([blob], file.name.replace(/\.\w+$/, ".jpg"), { type: "image/jpeg" }) : file;
  } catch {
    return file;
  }
}

export async function postFile<T>(url: string, data: FormData): Promise<({ ok: true; file: T }) | { ok: false; error: string }> {
  const file = data.get("file");
  if (file instanceof File) {
    const small = await shrink(file);
    if (small.size > 4 * 1024 * 1024) return { ok: false, error: "File exceeds 4 MB. Share larger files as a link." };
    data.set("file", small);
  }
  try {
    const res = await fetch(url, { method: "POST", body: data });
    return await res.json();
  } catch {
    return { ok: false, error: "Upload failed. Check your connection and try again." };
  }
}
