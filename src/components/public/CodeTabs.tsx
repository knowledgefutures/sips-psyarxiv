/** Code samples in tabs (curl / Python / R), with a copy button. */
import { Check, Copy } from 'lucide-react'
import { useId, useState } from 'react'

export function CodeBlock({ code, label }: { code: string; label?: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="relative">
      <pre className="bg-brand-900 text-brand-50 my-0 overflow-x-auto rounded-lg p-4 pr-12 text-[13px] leading-relaxed">
        <code aria-label={label}>{code}</code>
      </pre>
      <button
        type="button"
        onClick={async () => {
          await navigator.clipboard.writeText(code)
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        }}
        aria-label="Copy code"
        className="text-brand-100 absolute top-2 right-2 rounded p-1.5 hover:bg-white/10 hover:text-white"
      >
        {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
      </button>
    </div>
  )
}

export function CodeTabs({ samples }: { samples: { label: string; code: string }[] }) {
  const [i, setI] = useState(0)
  const id = useId()
  return (
    <div className="my-4">
      <div role="tablist" aria-label="Language" className="mb-0 flex gap-1">
        {samples.map((s, n) => (
          <button
            key={s.label}
            id={`${id}-tab-${n}`}
            role="tab"
            type="button"
            aria-selected={i === n}
            aria-controls={`${id}-panel`}
            onClick={() => setI(n)}
            className={`rounded-t-md px-3 py-1.5 text-xs font-medium ${i === n ? 'bg-brand-900 text-white' : 'text-muted hover:text-ink'}`}
          >
            {s.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${i}`}>
        <CodeBlock code={samples[i]!.code} />
      </div>
    </div>
  )
}
