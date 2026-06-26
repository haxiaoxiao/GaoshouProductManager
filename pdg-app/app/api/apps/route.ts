import { NextResponse } from "next/server";
import { exec } from "node:child_process";
import { promisify } from "node:util";

const execAsync = promisify(exec);

export async function GET() {
  try {
    // 列出 /Applications 和 /System/Applications 下的 .app
    const dirs = ["/Applications", "/System/Applications"];
    const apps: { name: string; path: string }[] = [];

    for (const dir of dirs) {
      try {
        const { stdout } = await execAsync(
          `ls -1d "${dir}"/*.app 2>/dev/null`
        );
        const lines = stdout.trim().split("\n").filter(Boolean);
        for (const line of lines) {
          const path = line.trim();
          const name = path.replace(/.*\//, "").replace(/\.app$/, "");
          // 去重
          if (!apps.find((a) => a.name === name)) {
            apps.push({ name, path });
          }
        }
      } catch {
        // 目录不存在或无权限，忽略
      }
    }

    // 按名称排序
    apps.sort((a, b) => a.name.localeCompare(b.name));
    return NextResponse.json({ apps });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message },
      { status: 500 }
    );
  }
}