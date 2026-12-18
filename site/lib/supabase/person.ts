// The person's name and photo from their account: Google and GitHub put them in user_metadata (full_name or name,
// avatar_url or picture); an email sign-up has neither, and the email stands for the name.
export function nameAndPhoto(meta: Record<string, unknown>, email: string | null): { name: string; avatar: string | null } {
  const str = (k: string) => (typeof meta[k] === "string" && (meta[k] as string).trim()) || "";
  const name = str("full_name") || str("name") || str("user_name") || email || "You";
  const photo = str("avatar_url") || str("picture");
  return { name, avatar: /^https:\/\//.test(photo) ? photo : null };
}
