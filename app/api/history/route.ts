import { NextResponse } from "next/server";
import { connectDatabase } from "@/lib/database/connection";
import { getResponsivenessHistory } from "@/lib/cache/history";
import { parseRepositoryInput } from "@/lib/validation/repository";
import { SearchHistoryModel } from "@/models";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const repositoryInput = new URL(request.url).searchParams.get("repo");
  if (repositoryInput !== null) {
    try {
      const repository = parseRepositoryInput(repositoryInput);
      return NextResponse.json(await getResponsivenessHistory(repository));
    } catch {
      return NextResponse.json({ error: "Use a public repository in owner/name format." }, { status: 400 });
    }
  }
  if (!process.env.MONGODB_URI) return NextResponse.json({ items: [], persistent: false });
  try {
    await connectDatabase();
    const rows = await SearchHistoryModel.find().sort({ searchedAt: -1 }).limit(10).lean();
    return NextResponse.json({ items: rows.map((row) => row.repository), persistent: true });
  } catch {
    return NextResponse.json({ error: "Search history is temporarily unavailable." }, { status: 503 });
  }
}
