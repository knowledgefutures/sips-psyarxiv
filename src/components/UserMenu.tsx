/**
 * The account control, as on KF's other sites: an avatar circle — KF's profile picture, else
 * initials — that opens a small menu with who you are, where you can go, and sign out.
 * Adapted from vanderbilt/ameriquests.
 */
import { ChevronDown } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'

import { forgetContext, useAppContext } from '~/lib/context'
import { ROLE_LABELS } from '~/shared/roles'

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  const letters =
    parts.length > 1 ? parts[0]![0]! + parts[parts.length - 1]![0]! : (parts[0] ?? '?').slice(0, 2)
  return letters.toUpperCase()
}

export function Avatar({
  name,
  image,
  size = 32,
}: {
  name: string
  image: string | null
  size?: number
}) {
  const [broken, setBroken] = useState(false)
  if (image && !broken) {
    return (
      <img
        src={image}
        alt=""
        width={size}
        height={size}
        onError={() => setBroken(true)}
        className="rounded-full object-cover"
        style={{ width: size, height: size }}
      />
    )
  }
  return (
    <span
      aria-hidden="true"
      className="border-line bg-brand-50 text-brand-700 inline-flex shrink-0 items-center justify-center rounded-full border font-semibold"
      style={{ width: size, height: size, fontSize: size * 0.38 }}
    >
      {initials(name)}
    </span>
  )
}

const item = 'block px-4 py-2 text-sm text-ink no-underline hover:bg-brand-50'

export function UserMenu() {
  const { data } = useAppContext()
  const root = useRef<HTMLDivElement>(null)
  const location = useLocation()
  // Open "at" a path, so navigating anywhere closes it without an effect.
  const [openAt, setOpenAt] = useState<string | null>(null)
  const open = openAt === location.pathname

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpenAt(null)
    }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [open])

  if (!data?.user) return null
  const { user, capabilities } = data

  return (
    <div
      ref={root}
      className="relative"
      onKeyDown={(e) => {
        if (e.key === 'Escape') setOpenAt(null)
      }}
    >
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Account menu for ${user.name}`}
        onClick={() => setOpenAt(open ? null : location.pathname)}
        className="flex cursor-pointer items-center gap-1 rounded-full p-0.5 opacity-90 hover:opacity-100"
      >
        <Avatar name={user.name} image={user.image} />
        <span className="hidden pl-1 text-sm font-medium sm:inline">My PsyArXiv</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      </button>

      {open && (
        <div
          role="menu"
          className="border-line bg-surface text-ink absolute top-full right-0 z-50 mt-2 w-64 overflow-hidden rounded-md border py-1 shadow-lg"
        >
          <div className="border-line flex items-center gap-3 border-b px-4 py-3">
            <Avatar name={user.name} image={user.image} size={36} />
            <div className="flex min-w-0 flex-col">
              <span className="truncate text-sm font-semibold">{user.name}</span>
              <span className="text-ink-soft truncate text-xs">{user.email}</span>
              <span className="text-muted text-xs">{ROLE_LABELS[user.role]}</span>
            </div>
          </div>
          <Link role="menuitem" to="/my" className={item}>
            My preprints
          </Link>
          <Link role="menuitem" to="/submit/new" className={item}>
            Submit a preprint
          </Link>
          <Link role="menuitem" to="/account" className={item}>
            Profile and ORCID
          </Link>
          {capabilities.isModerator && (
            <Link role="menuitem" to="/moderation" className={item}>
              Moderation queue
            </Link>
          )}
          {capabilities.isAdmin && (
            <Link role="menuitem" to="/admin" className={item}>
              Admin
            </Link>
          )}
          {(capabilities.isBetaTester || capabilities.isAdmin) && (
            <Link role="menuitem" to="/beta/updates" className={item}>
              Beta testing updates
            </Link>
          )}
          <div className="border-line my-1 border-t" />
          <a role="menuitem" href="/auth/logout" onClick={forgetContext} className={item}>
            Sign out
          </a>
        </div>
      )}
    </div>
  )
}
