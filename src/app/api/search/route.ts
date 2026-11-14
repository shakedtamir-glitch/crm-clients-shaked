import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

function dedupeById<T extends { id: string }>(rows: T[], limit: number): T[] {
  const seen = new Set<string>();
  const result: T[] = [];
  for (const row of rows) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    result.push(row);
    if (result.length >= limit) break;
  }
  return result;
}

export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams.get("q")?.trim() ?? "";
  if (query.length < 2) {
    return NextResponse.json({ clients: [], leads: [] });
  }

  const supabase = await createClient();
  const like = `%${query}%`;

  // One .ilike() query per field instead of a single .or() filter string —
  // the query is raw user input, and PostgREST's .or() syntax treats "," and
  // "()" as filter delimiters, so a search like "Smith, John" would break
  // the filter and silently return empty results instead of an error.
  const [clientsByName, clientsByEmail, clientsByInstagram, leadsByName, leadsByEmail, leadsByInstagram] =
    await Promise.all([
      supabase.from("clients").select("id, full_name, email, status").ilike("full_name", like).limit(5),
      supabase.from("clients").select("id, full_name, email, status").ilike("email", like).limit(5),
      supabase.from("clients").select("id, full_name, email, status").ilike("instagram", like).limit(5),
      supabase.from("leads").select("id, full_name, email, stage").ilike("full_name", like).limit(5),
      supabase.from("leads").select("id, full_name, email, stage").ilike("email", like).limit(5),
      supabase.from("leads").select("id, full_name, email, stage").ilike("instagram", like).limit(5),
    ]);

  const clients = dedupeById(
    [...(clientsByName.data ?? []), ...(clientsByEmail.data ?? []), ...(clientsByInstagram.data ?? [])],
    5
  );
  const leads = dedupeById(
    [...(leadsByName.data ?? []), ...(leadsByEmail.data ?? []), ...(leadsByInstagram.data ?? [])],
    5
  );

  return NextResponse.json({ clients, leads });
}
