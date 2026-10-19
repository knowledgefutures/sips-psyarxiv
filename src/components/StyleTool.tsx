/**
 * The style tool: a popover from the header, for admins, that tunes the design tokens live
 * across the whole site. Choices persist in this browser (localStorage) so they follow you
 * from page to page; "Copy" hands the changed values over to be baked into global.css.
 * Looks at the top apply a whole preset at once; the controls below then tweak it.
 * See src/lib/tokens.ts.
 */
import { Check, ClipboardCopy, ClipboardPaste, Paintbrush, RotateCcw, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'

import {
  applyTokens,
  contrast,
  exportTokens,
  importTokens,
  loadFonts,
  loadTokens,
  matchingPreset,
  PRESETS,
  resolveColor,
  saveTokens,
  TOKEN_GROUPS,
  TOKENS,
  tokenValue,
  type Preset,
  type Token,
  type TokenValues,
} from '~/lib/tokens'

const PRESET_KEY = 'psyarxiv:tokens-preset'

function loadStartedFrom(): string | null {
  try {
    return localStorage.getItem(PRESET_KEY)
  } catch {
    return null
  }
}

function saveStartedFrom(id: string | null) {
  try {
    if (id) localStorage.setItem(PRESET_KEY, id)
    else localStorage.removeItem(PRESET_KEY)
  } catch {
    // The look still applies; only the "started from" note is lost.
  }
}

/** A preset's display font, for its "Aa" sample. */
function displayFont(p: Preset): string {
  return String(tokenValue(p.values, 'display-font'))
}

function PresetCard({
  preset,
  selected,
  basedOn,
  onPick,
}: {
  preset: Preset
  selected: boolean
  basedOn: boolean
  onPick: () => void
}) {
  const v = (k: string) => String(tokenValue(preset.values, k))
  const radius = Number(tokenValue(preset.values, '--radius-unit'))
  return (
    <button
      type="button"
      onClick={onPick}
      onMouseEnter={() => loadFonts([displayFont(preset), v('body-font')])}
      onFocus={() => loadFonts([displayFont(preset), v('body-font')])}
      aria-pressed={selected}
      className={`flex flex-col gap-1.5 rounded-lg border p-2 text-left transition ${
        selected ? 'border-ink ring-ink ring-1' : 'border-line hover:border-ink/40'
      }`}
      style={{ background: v('--paper') }}
    >
      <div className="flex items-center gap-2">
        <span
          aria-hidden="true"
          className="text-xl leading-none"
          style={{ fontFamily: `'${displayFont(preset)}', serif`, color: v('--ink') }}
        >
          Aa
        </span>
        <span className="ml-auto flex gap-1" aria-hidden="true">
          {['--brand', '--accent', '--surface'].map((k) => (
            <span
              key={k}
              className="h-3.5 w-3.5 border border-black/10"
              style={{ background: v(k), borderRadius: `${Math.min(radius * 16, 7)}px` }}
            />
          ))}
        </span>
      </div>
      <div className="text-[12px] font-semibold" style={{ color: v('--ink') }}>
        {preset.name}
        {basedOn && !selected ? (
          <span className="ml-1 font-normal" style={{ color: v('--muted') }}>
            · adjusted
          </span>
        ) : null}
      </div>
      <div className="text-[10.5px] leading-snug" style={{ color: v('--muted') }}>
        {preset.feel}
      </div>
    </button>
  )
}

const PAIRS: { label: string; fg: string; bg: string; min: number }[] = [
  { label: 'Text on page', fg: 'var(--ink)', bg: 'var(--paper)', min: 4.5 },
  { label: 'Muted text on page', fg: 'var(--muted)', bg: 'var(--paper)', min: 4.5 },
  { label: 'Secondary text on cards', fg: 'var(--ink-soft)', bg: 'var(--surface)', min: 4.5 },
  { label: 'Button text on brand', fg: '#ffffff', bg: 'var(--brand)', min: 4.5 },
  { label: 'Links on cards', fg: 'var(--brand)', bg: 'var(--surface)', min: 4.5 },
  { label: 'Header text', fg: 'var(--header-fg)', bg: 'var(--header-bg)', min: 4.5 },
  { label: 'Accent button text', fg: '#ffffff', bg: 'var(--accent)', min: 4.5 },
]

function ContrastPanel({ values }: { values: TokenValues }) {
  const [ratios, setRatios] = useState<(number | null)[]>([])
  useEffect(() => {
    // After the inline style lands, so the browser resolves the new values.
    const id = requestAnimationFrame(() =>
      setRatios(PAIRS.map((p) => contrast(resolveColor(p.fg), resolveColor(p.bg)))),
    )
    return () => cancelAnimationFrame(id)
  }, [values])
  return (
    <div className="space-y-1">
      <div className="text-muted text-xs font-semibold tracking-wide uppercase">
        Contrast (WCAG AA)
      </div>
      {PAIRS.map((p, i) => {
        const r = ratios[i]
        const ok = r != null && r >= p.min
        return (
          <div key={p.label} className="flex items-center justify-between text-xs">
            <span className="text-ink-soft">{p.label}</span>
            <span className={ok ? 'font-medium text-emerald-700' : 'text-accent-700 font-semibold'}>
              {r == null ? '–' : `${r.toFixed(1)}:1`} {ok ? '✓' : '✗'}
            </span>
          </div>
        )
      })}
    </div>
  )
}

function Control({
  token,
  value,
  onChange,
}: {
  token: Token
  value: string | number
  onChange: (v: string | number) => void
}) {
  const changed = value !== token.default
  const id = `tok-${token.key}`
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-ink text-xs font-medium">
          {token.label}
          {changed ? <span className="text-accent-600 ml-1">•</span> : null}
        </label>
        {token.kind === 'range' ? (
          <span className="text-muted font-mono text-[11px]">
            {value}
            {token.unit}
          </span>
        ) : null}
      </div>
      {token.kind === 'color' ? (
        <div className="flex items-center gap-2">
          <input
            id={id}
            type="color"
            value={String(value)}
            onChange={(e) => onChange(e.target.value)}
            className="border-line h-7 w-10 cursor-pointer rounded border bg-transparent"
          />
          <input
            aria-label={`${token.label} hex`}
            value={String(value)}
            onChange={(e) => /^#[0-9a-f]{6}$/i.test(e.target.value) && onChange(e.target.value)}
            className="border-line bg-surface w-24 rounded border px-2 py-1 font-mono text-xs"
          />
        </div>
      ) : token.kind === 'range' ? (
        <input
          id={id}
          type="range"
          min={token.min}
          max={token.max}
          step={token.step}
          value={Number(value)}
          onChange={(e) => onChange(Number(e.target.value))}
          className="w-full accent-[var(--brand)]"
        />
      ) : (
        <select
          id={id}
          value={String(value)}
          onChange={(e) => onChange(e.target.value)}
          onFocus={() => loadFonts(token.options.flatMap((o) => (o.font ? [o.font] : [])))}
          className="border-line bg-surface w-full rounded border px-2 py-1 text-sm"
        >
          {token.options.map((o) => (
            <option
              key={o.value}
              value={o.value}
              style={o.font ? { fontFamily: o.font } : undefined}
            >
              {o.label}
            </option>
          ))}
        </select>
      )}
      {token.hint ? (
        <p className="text-muted mt-0.5 text-[11px] leading-snug">{token.hint}</p>
      ) : null}
    </div>
  )
}

export function StyleTool() {
  const [open, setOpen] = useState(false)
  // A `?look=` preview link starts the tool on that look, and nothing is saved until the
  // admin changes something — opening a link must not overwrite their own settings.
  const previewId = new URLSearchParams(window.location.search).get('look')
  const preview = previewId ? PRESETS.find((p) => p.id === previewId) : undefined
  const [values, setValues] = useState<TokenValues>(() =>
    preview ? { ...preview.values } : loadTokens(),
  )
  const untouched = useRef(!!preview)
  const [startedFrom, setStartedFrom] = useState<string | null>(() => loadStartedFrom())
  const [copied, setCopied] = useState(false)
  const [importing, setImporting] = useState(false)
  const [importText, setImportText] = useState('')
  const panel = useRef<HTMLDivElement>(null)

  useEffect(() => {
    applyTokens(values)
    if (untouched.current) untouched.current = false
    else saveTokens(values)
  }, [values])

  useEffect(() => saveStartedFrom(startedFrom), [startedFrom])

  const selectedPreset = matchingPreset(values)

  const pickPreset = (p: Preset) => {
    setValues({ ...p.values })
    setStartedFrom(p.id === 'classic' ? null : p.id)
  }

  useEffect(() => {
    if (!open) return
    // The look cards preview their own fonts.
    loadFonts(PRESETS.flatMap((p) => [displayFont(p), String(tokenValue(p.values, 'body-font'))]))
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  const changedCount = useMemo(
    () => TOKENS.filter((t) => values[t.key] !== undefined && values[t.key] !== t.default).length,
    [values],
  )

  const set = (key: string, v: string | number) => setValues((prev) => ({ ...prev, [key]: v }))

  const copy = async () => {
    await navigator.clipboard.writeText(exportTokens(values, startedFrom))
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label="Style tool"
        title="Style tool (admins)"
        className="relative rounded-md p-2 opacity-80 hover:bg-white/10 hover:opacity-100"
      >
        <Paintbrush className="h-4 w-4" />
        {changedCount ? (
          <span className="bg-accent-500 absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-semibold text-white">
            {changedCount}
          </span>
        ) : null}
      </button>
      {open ? (
        <div
          ref={panel}
          role="dialog"
          aria-label="Style tool"
          className="border-line bg-surface text-ink fixed top-14 right-3 z-50 flex max-h-[calc(100vh-4.5rem)] w-[22rem] max-w-[calc(100vw-1.5rem)] flex-col overflow-hidden rounded-xl border shadow-2xl"
          style={{ fontFamily: 'Inter, system-ui, sans-serif', fontSize: 14, lineHeight: 1.4 }}
        >
          <div className="border-line flex items-center justify-between border-b px-4 py-2.5">
            <div>
              <div className="text-sm font-semibold">Style tool</div>
              <div className="text-muted text-[11px]">
                Applies across the site; saved in this browser only.
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close style tool"
              className="text-muted hover:bg-brand-50 hover:text-ink rounded p-1"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 space-y-5 overflow-y-auto px-4 py-3">
            <section className="space-y-2" aria-label="Looks">
              <div className="flex items-baseline justify-between">
                <div className="text-muted text-xs font-semibold tracking-wide uppercase">
                  Looks
                </div>
                <div className="text-muted text-[11px]">Pick one, then adjust below</div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {PRESETS.map((p) => (
                  <PresetCard
                    key={p.id}
                    preset={p}
                    selected={selectedPreset?.id === p.id}
                    basedOn={(startedFrom ?? 'classic') === p.id}
                    onPick={() => pickPreset(p)}
                  />
                ))}
              </div>
            </section>
            {TOKEN_GROUPS.map((g) => (
              <section key={g} className="space-y-3">
                <div className="text-muted text-xs font-semibold tracking-wide uppercase">{g}</div>
                {TOKENS.filter((t) => t.group === g).map((t) => (
                  <Control
                    key={t.key}
                    token={t}
                    value={values[t.key] ?? t.default}
                    onChange={(v) => set(t.key, v)}
                  />
                ))}
              </section>
            ))}
            <ContrastPanel values={values} />
            {importing ? (
              <div className="space-y-2">
                <textarea
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  placeholder="Paste values copied from this tool"
                  rows={4}
                  className="border-line bg-surface w-full rounded border p-2 font-mono text-xs"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => {
                      const v = importTokens(importText)
                      if (v) {
                        setValues(v)
                        setImporting(false)
                        setImportText('')
                      }
                    }}
                  >
                    Apply
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setImporting(false)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : null}
          </div>

          <div className="border-line bg-paper flex items-center gap-2 border-t px-4 py-2.5">
            <button
              type="button"
              onClick={copy}
              className="bg-ink inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium text-white hover:opacity-90"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5" />
              ) : (
                <ClipboardCopy className="h-3.5 w-3.5" />
              )}
              {copied
                ? 'Copied'
                : `Copy${changedCount ? ` ${changedCount} change${changedCount === 1 ? '' : 's'}` : ''}`}
            </button>
            <button
              type="button"
              onClick={() => setImporting((i) => !i)}
              className="border-line hover:bg-brand-50 inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium"
            >
              <ClipboardPaste className="h-3.5 w-3.5" /> Paste
            </button>
            <button
              type="button"
              onClick={() => {
                setValues({})
                setStartedFrom(null)
              }}
              disabled={!changedCount}
              className="text-muted hover:text-ink ml-auto inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs disabled:opacity-40"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Reset
            </button>
          </div>
        </div>
      ) : null}
    </>
  )
}
