import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Uploads files to Supabase Storage and returns public URLs.
 * Each file is stored at: `<baseId>_<timestamp>_<random>.<ext>`
 * Throws if any upload fails.
 */
export async function uploadImages(
  supabase: SupabaseClient,
  files: File[],
  bucket: string,
  baseId: string,
): Promise<string[]> {
  if (files.length === 0) return [];

  const results = await Promise.all(
    files.map(async (file) => {
      const ext = file.name.split(".").pop() ?? "jpg";
      const path = `${baseId}_${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`;
      const { data, error } = await supabase.storage.from(bucket).upload(path, file, { upsert: false });
      if (error || !data) return null;
      return supabase.storage.from(bucket).getPublicUrl(data.path).data.publicUrl;
    }),
  );

  const failed = results.filter((r) => r === null);
  if (failed.length) {
    throw new Error(`Error al subir ${failed.length} imagen(es).`);
  }

  return results as string[];
}
