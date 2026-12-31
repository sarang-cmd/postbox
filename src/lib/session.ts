import { auth } from "@/auth";
import { getDb } from "@/lib/db";
import { getUser, type UserRow } from "@/lib/postbox";

// Reads the signed-in user fresh from the database. Returns null when signed out or unavailable.
export async function currentUser(): Promise<UserRow | null> {
  const session = await auth().catch(() => null);
  const uid = (session?.user as { id?: string } | undefined)?.id;
  if (!uid) return null;
  try {
    const db = await getDb();
    return await getUser(db, uid);
  } catch {
    return null;
  }
}
