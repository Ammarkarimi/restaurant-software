import { writeFile, mkdir, readFile } from "fs/promises";
import path from "path";
import { randomUUID } from "crypto";
import { put, head } from "@vercel/blob";

export type StoredFile = {
  fileName: string;
  filePath: string;
  mimeType: string;
};

type StorageDriver = "local" | "blob";

function getStorageDriver(): StorageDriver {
  const configured = process.env.STORAGE_DRIVER?.toLowerCase();
  if (configured === "local" || configured === "blob") {
    return configured;
  }
  return process.env.BLOB_READ_WRITE_TOKEN ? "blob" : "local";
}

function getLocalUploadDir(): string {
  return path.join(process.cwd(), process.env.UPLOAD_DIR || "./uploads");
}

function buildRelativePath(subfolder: string, uniqueName: string): string {
  return path.join(subfolder, uniqueName).replace(/\\/g, "/");
}

export async function storeFile(
  file: File,
  subfolder: string
): Promise<StoredFile> {
  const ext = path.extname(file.name) || "";
  const uniqueName = `${randomUUID()}${ext}`;
  const relativePath = buildRelativePath(subfolder, uniqueName);
  const buffer = Buffer.from(await file.arrayBuffer());

  if (getStorageDriver() === "blob") {
    const blob = await put(relativePath, buffer, {
      access: "public",
      contentType: file.type || undefined,
      addRandomSuffix: false,
    });

    return {
      fileName: file.name,
      filePath: blob.pathname,
      mimeType: file.type || "application/octet-stream",
    };
  }

  const uploadPath = path.join(getLocalUploadDir(), subfolder);
  await mkdir(uploadPath, { recursive: true });
  await writeFile(path.join(uploadPath, uniqueName), buffer);

  return {
    fileName: file.name,
    filePath: relativePath,
    mimeType: file.type || "application/octet-stream",
  };
}

export async function readStoredFile(
  filePath: string
): Promise<{ buffer: Buffer; contentType: string }> {
  const sanitized = filePath.replace(/\.\./g, "").replace(/\\/g, "/");

  if (getStorageDriver() === "blob") {
    const blobMeta = await head(sanitized);
    const response = await fetch(blobMeta.url);
    if (!response.ok) {
      throw new Error("File not found");
    }
    const arrayBuffer = await response.arrayBuffer();
    return {
      buffer: Buffer.from(arrayBuffer),
      contentType: blobMeta.contentType || "application/octet-stream",
    };
  }

  const fullPath = path.join(getLocalUploadDir(), sanitized);
  const buffer = await readFile(fullPath);
  const ext = path.extname(sanitized).toLowerCase();
  const mimeTypes: Record<string, string> = {
    ".pdf": "application/pdf",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
  };

  return {
    buffer,
    contentType: mimeTypes[ext] || "application/octet-stream",
  };
}

export async function deleteStoredFile(filePath: string): Promise<void> {
  const sanitized = filePath.replace(/\.\./g, "").replace(/\\/g, "/");

  if (getStorageDriver() === "blob") {
    const { del } = await import("@vercel/blob");
    await del(sanitized);
    return;
  }

  const { unlink } = await import("fs/promises");
  await unlink(path.join(getLocalUploadDir(), sanitized));
}

export function getUploadDir(): string {
  return getLocalUploadDir();
}

/**
 * A large file to download once (a data backup): put in blob storage under a random name, and its
 * address returned. Null when files are kept locally (send it straight back instead). Removed by the
 * daily job after a day.
 */
export async function storeTemporaryDownload(name: string, data: Uint8Array): Promise<string | null> {
  if (getStorageDriver() !== "blob") return null;
  const blob = await put(`backups/${randomUUID()}/${name}`, Buffer.from(data), { access: "public", contentType: "application/zip", addRandomSuffix: true });
  return blob.downloadUrl ?? blob.url;
}

/** Removes temporary downloads older than a day. */
export async function clearOldDownloads(): Promise<number> {
  if (getStorageDriver() !== "blob") return 0;
  const { list, del } = await import("@vercel/blob");
  const old = (await list({ prefix: "backups/", limit: 1000 })).blobs.filter((b) => Date.now() - new Date(b.uploadedAt).getTime() > 24 * 3600_000);
  if (old.length) await del(old.map((b) => b.url));
  return old.length;
}
