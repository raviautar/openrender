// The person's name and photo from their account: Google and GitHub put them in user_metadata (full_name or name,
// avatar_url or picture); an email sign-up has neither, and the email's name part (before the @) stands for it, so a
// comment shows a short name and doesn't hand the whole address to everyone who can read it.
export function nameAndPhoto(meta: Record<string, unknown>, email: string | null): { name: string; avatar: string | null } {
  const str = (k: string) => (typeof meta[k] === "string" && (meta[k] as string).trim()) || "";
  const name = str("full_name") || str("name") || str("user_name") || email?.split("@")[0] || "You";
  const photo = str("avatar_url") || str("picture");
  return { name, avatar: /^https:\/\//.test(photo) ? photo : null };
}
