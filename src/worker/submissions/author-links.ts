/**
 * Which account each author entry is tied to when the Authors step saves the list, and the
 * address it carries.
 *
 * An entry tied to an account keeps it when the list sends it back with the account it had, and
 * its address is the account's, which KF verified. Changing the address on the submitter's own
 * entry used to drop the link, and with it their ORCID iD (iDs come only from linked accounts);
 * to list another address, they change the account's. Otherwise an entry is tied by address: the
 * saver's own, or one an earlier entry with that address was tied to. An account is on one entry
 * at most, and the entries that kept theirs come first.
 *
 * Reading the list back, a co-author's account address is not shown (`shownEmail`), so an entry
 * is saved without it and takes it from here again.
 */
export function authorLinks(
  sent: { email?: string | null | undefined; userId?: string | null | undefined }[],
  previous: { email: string | null; userId: string | null }[],
  saver: { id: string; email: string },
  accountEmails: Map<string, string>,
): { userId: string | null; email: string | null }[] {
  const linkedBefore = new Set(previous.map((p) => p.userId).filter((u): u is string => !!u))
  const taken = new Set<string>()
  const kept = sent.map((a) => {
    const u = a.userId && linkedBefore.has(a.userId) && !taken.has(a.userId) ? a.userId : null
    if (u) taken.add(u)
    return u
  })
  const own = saver.email.toLowerCase()
  return sent.map((a, i) => {
    const typed = a.email ? a.email.trim().toLowerCase() : null
    const keep = kept[i]
    if (keep) return { userId: keep, email: accountEmails.get(keep) ?? typed }
    const byEmail =
      typed === own
        ? saver.id
        : ((typed && previous.find((p) => p.email === typed && p.userId)?.userId) ?? null)
    if (byEmail && !taken.has(byEmail)) {
      taken.add(byEmail)
      return { userId: byEmail, email: typed }
    }
    return { userId: null, email: typed }
  })
}

/** An entry's address as `readerId` sees it: an account's own is for that person only. */
export function shownEmail(
  a: { email: string | null; userId: string | null },
  readerId: string,
): { email: string | null; emailOnFile?: boolean } {
  if (!a.userId || a.userId === readerId) return { email: a.email }
  return { email: null, emailOnFile: !!a.email?.trim() }
}
