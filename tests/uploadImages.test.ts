import { describe, it, expect, vi, beforeEach } from "vitest";
import { createSupabaseMock } from "@/tests/__mocks__/supabase";
import { createStorageMock } from "@/tests/__mocks__/storage";
import { uploadImages } from "@/utils/uploadImages";

function makeFile(name: string): File {
  return new File(["data"], name, { type: "image/jpeg" });
}

describe("uploadImages", () => {
  it("returns empty array when no files passed", async () => {
    const supabase = createSupabaseMock();
    const result = await uploadImages(supabase, [], "order-images", "base123");
    expect(result).toEqual([]);
    expect(supabase.storage.from).not.toHaveBeenCalled();
  });

  it("returns public URLs for each uploaded file", async () => {
    const supabase = createSupabaseMock();
    const bucket = createStorageMock();
    (supabase.storage.from as ReturnType<typeof vi.fn>).mockReturnValue(bucket.from("order-images"));
    bucket.from("order-images").upload.mockResolvedValue({ data: { path: "uploaded/path.jpg" }, error: null });
    bucket.from("order-images").getPublicUrl.mockReturnValue({ data: { publicUrl: "https://mock.supabase.co/path.jpg" } });

    const files = [makeFile("a.jpg"), makeFile("b.jpg")];
    const result = await uploadImages(supabase, files, "order-images", "base123");

    expect(result).toHaveLength(2);
    result.forEach(url => expect(url).toBe("https://mock.supabase.co/path.jpg"));
  });

  it("throws when any upload fails", async () => {
    const supabase = createSupabaseMock();
    const bucket = createStorageMock();
    const bucketInstance = bucket.from("order-images");
    (supabase.storage.from as ReturnType<typeof vi.fn>).mockReturnValue(bucketInstance);
    bucketInstance.upload
      .mockResolvedValueOnce({ data: { path: "good.jpg" }, error: null })
      .mockResolvedValueOnce({ data: null, error: { message: "upload failed" } });

    const files = [makeFile("a.jpg"), makeFile("b.jpg")];
    await expect(uploadImages(supabase, files, "order-images", "base123")).rejects.toThrow("1 imagen");
  });

  it("generates paths containing baseId, timestamp, and random suffix", async () => {
    const supabase = createSupabaseMock();
    const bucket = createStorageMock();
    const bucketInstance = bucket.from("order-images");
    (supabase.storage.from as ReturnType<typeof vi.fn>).mockReturnValue(bucketInstance);
    bucketInstance.upload.mockResolvedValue({ data: { path: "some/path.jpg" }, error: null });
    bucketInstance.getPublicUrl.mockReturnValue({ data: { publicUrl: "https://mock.supabase.co/path.jpg" } });

    const capturedPaths: string[] = [];
    bucketInstance.upload.mockImplementation(async (path: string) => {
      capturedPaths.push(path);
      return { data: { path }, error: null };
    });

    await uploadImages(supabase, [makeFile("test.jpg")], "order-images", "mybase");

    expect(capturedPaths[0]).toMatch(/mybase/);
    expect(capturedPaths[0]).toMatch(/\d{10,}/);
    expect(capturedPaths[0]).toMatch(/[a-z0-9]{5,}/);
    expect(capturedPaths[0]).toMatch(/\.jpg$/);
  });

  it("with fully-mocked client, uploading 2 files returns 2 URLs", async () => {
    const supabase = createSupabaseMock();
    const bucket = createStorageMock();
    const bucketInstance = bucket.from("order-images");
    (supabase.storage.from as ReturnType<typeof vi.fn>).mockReturnValue(bucketInstance);
    bucketInstance.upload.mockResolvedValue({ data: { path: "some/path.jpg" }, error: null });
    bucketInstance.getPublicUrl.mockReturnValue({ data: { publicUrl: "https://mock.supabase.co/url" } });

    const files = [makeFile("x.jpg"), makeFile("y.jpg")];
    const urls = await uploadImages(supabase, files, "order-images", "id123");
    expect(urls).toHaveLength(2);
  });
});
