import { NextResponse } from "next/server";
import { connectDatabase } from "@/lib/database/connection";
import { SearchHistoryModel } from "@/models";

export const runtime = "nodejs";

export async function GET() {
  if (!process.env.MONGODB_URI) return NextResponse.json({ items: [], persistent: false });
  try {
    await connectDatabase();
    const rows = await SearchHistoryModel.find().sort({ searchedAt: -1 }).limit(10).lean();
    return NextResponse.json({ items: rows.map((row) => row.repository), persistent: true });
  } catch {
    return NextResponse.json({ error: "Search history is temporarily unavailable." }, { status: 503 });
  }
}
