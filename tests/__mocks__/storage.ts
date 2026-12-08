import { vi } from "vitest";

export function createStorageMock() {
  const bucketMock = {
    upload: vi.fn().mockResolvedValue({ data: { path: "mock/path" }, error: null }),
    getPublicUrl: vi.fn().mockReturnValue({ data: { publicUrl: "https://mock.supabase.co/storage/v1/object/public/mock/path" } }),
    remove: vi.fn().mockResolvedValue({ data: [], error: null }),
    list: vi.fn().mockResolvedValue({ data: [], error: null }),
    download: vi.fn().mockResolvedValue({ data: new Blob(), error: null }),
    move: vi.fn().mockResolvedValue({ data: {}, error: null }),
    copy: vi.fn().mockResolvedValue({ data: { path: "mock/path" }, error: null }),
  };

  return {
    from: vi.fn().mockReturnValue(bucketMock),
    getBucket: vi.fn().mockResolvedValue({ data: null, error: null }),
    listBuckets: vi.fn().mockResolvedValue({ data: [], error: null }),
    createBucket: vi.fn().mockResolvedValue({ data: null, error: null }),
    deleteBucket: vi.fn().mockResolvedValue({ data: null, error: null }),
    emptyBucket: vi.fn().mockResolvedValue({ data: null, error: null }),
  };
}
