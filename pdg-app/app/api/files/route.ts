import { NextRequest, NextResponse } from "next/server";
import { createReadStream, existsSync, statSync } from "fs";
import { resolve, extname, basename } from "path";
import { Readable } from "stream";

const ALLOWED_ROOTS = [
  resolve(process.cwd(), "output"),
  resolve(process.cwd(), "../product-demo-generator/output"),
  resolve(process.cwd(), "../product-demo-generator/uploads"),
];

const MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".json": "application/json",
};

export async function GET(req: NextRequest) {
  const filePath = new URL(req.url).searchParams.get("path");
  if (!filePath) {
    return NextResponse.json({ error: "path required" }, { status: 400 });
  }

  const abs = resolve(filePath);
  const allowed = ALLOWED_ROOTS.some((root) => abs === root || abs.startsWith(root + "/"));
  if (!allowed || !existsSync(abs)) {
    return NextResponse.json({ error: "invalid or non-existent path" }, { status: 403 });
  }

  const info = statSync(abs);
  if (!info.isFile()) {
    return NextResponse.json({ error: "not a file" }, { status: 400 });
  }

  const ext = extname(abs).toLowerCase();
  const stream = Readable.toWeb(createReadStream(abs)) as ReadableStream;

  return new Response(stream, {
    headers: {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Content-Length": String(info.size),
      "Content-Disposition": `inline; filename="${basename(abs)}"`,
    },
  });
}
