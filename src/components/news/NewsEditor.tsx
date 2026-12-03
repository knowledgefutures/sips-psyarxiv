/**
 * The news post editor: formatted text on screen, Markdown underneath. TipTap with the
 * extensions in shared/news-markdown.ts, so what an admin can make is exactly what the stored
 * Markdown can say. `onChange` gets the Markdown after every edit.
 */
import { Placeholder } from '@tiptap/extensions'
import { Markdown } from '@tiptap/markdown'
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react'
import {
  Bold,
  Heading2,
  Heading3,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Quote,
  Redo2,
  Strikethrough,
  Table2,
  Undo2,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'

import { newsExtensions } from '~/shared/news-markdown'

function ToolButton({
  icon: Icon,
  label,
  active,
  disabled,
  onClick,
}: {
  icon: LucideIcon
  label: string
  active?: boolean
  disabled?: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      className={`icon-btn ${active ? 'bg-brand-100 text-brand-800' : ''}`}
      aria-label={label}
      title={label}
      aria-pressed={active === undefined ? undefined : active}
      disabled={disabled}
      // Keep the selection in the editor.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      <Icon className="h-4 w-4" aria-hidden="true" />
    </button>
  )
}

const Divider = () => <span className="bg-line mx-1 h-5 w-px" aria-hidden="true" />

/** A row of fields under the toolbar, for a link's address or an image's description. */
function FieldRow({ children }: { children: ReactNode }) {
  return (
    <div className="border-line bg-paper flex flex-wrap items-end gap-2 border-b px-3 py-2">
      {children}
    </div>
  )
}

function LinkField({ editor, onDone }: { editor: Editor; onDone: () => void }) {
  const id = useId()
  const [href, setHref] = useState<string>(editor.getAttributes('link')['href'] ?? '')
  const apply = () => {
    const url = href.trim()
    const chain = editor.chain().focus().extendMarkRange('link')
    if (!url) chain.unsetLink().run()
    else chain.setLink({ href: /^(https?:|mailto:|\/)/i.test(url) ? url : `https://${url}` }).run()
    onDone()
  }
  return (
    <FieldRow>
      <div className="min-w-64 flex-1">
        <label className="label" htmlFor={id}>
          Link address
        </label>
        <input
          id={id}
          className="input"
          autoFocus
          value={href}
          placeholder="https://"
          onChange={(e) => setHref(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              apply()
            }
            if (e.key === 'Escape') onDone()
          }}
        />
      </div>
      <button type="button" className="btn btn-primary btn-sm" onClick={apply}>
        Apply
      </button>
      {editor.isActive('link') ? (
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => {
            editor.chain().focus().extendMarkRange('link').unsetLink().run()
            onDone()
          }}
        >
          Remove link
        </button>
      ) : null}
      <button type="button" className="btn btn-ghost btn-sm" onClick={onDone}>
        Cancel
      </button>
    </FieldRow>
  )
}

/** The selected image's description, which screen readers read in its place. */
function ImageAlt({ editor, alt }: { editor: Editor; alt: string }) {
  const id = useId()
  return (
    <FieldRow>
      <div className="min-w-64 flex-1">
        <label className="label" htmlFor={id}>
          Image description (alt text)
        </label>
        <input
          id={id}
          className="input"
          value={alt}
          placeholder="What the image shows, for readers who can't see it"
          onChange={(e) => editor.commands.updateAttributes('image', { alt: e.target.value })}
        />
      </div>
    </FieldRow>
  )
}

export function NewsEditor({
  initial,
  onChange,
  uploadImage,
  labelledBy,
}: {
  /** Markdown. Read once, when the editor starts. */
  initial: string
  onChange: (markdown: string) => void
  /** Stores an image and answers its URL. */
  uploadImage: (file: File) => Promise<string>
  /** The id of the visible label for the text area. */
  labelledBy: string
}) {
  const onChangeRef = useRef(onChange)
  useEffect(() => {
    onChangeRef.current = onChange
  })
  const fileInput = useRef<HTMLInputElement>(null)
  const [linking, setLinking] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)

  const editor = useEditor({
    extensions: [
      ...newsExtensions(),
      Markdown,
      Placeholder.configure({ placeholder: 'Write the post here.' }),
    ],
    content: initial,
    contentType: 'markdown',
    editorProps: {
      attributes: {
        class: 'prose-body news-editor-text',
        'aria-labelledby': labelledBy,
        'aria-multiline': 'true',
        role: 'textbox',
      },
    },
    onUpdate: ({ editor }) => onChangeRef.current(editor.getMarkdown()),
  })

  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      strike: e.isActive('strike'),
      h2: e.isActive('heading', { level: 2 }),
      h3: e.isActive('heading', { level: 3 }),
      bullet: e.isActive('bulletList'),
      ordered: e.isActive('orderedList'),
      quote: e.isActive('blockquote'),
      link: e.isActive('link'),
      table: e.isActive('table'),
      image: e.isActive('image') ? String(e.getAttributes('image')['alt'] ?? '') : null,
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
    }),
  })

  async function addImage(file: File) {
    setUploading(true)
    setUploadError(null)
    try {
      const src = await uploadImage(file)
      editor.chain().focus().setImage({ src, alt: '' }).run()
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'The image could not be uploaded.')
    } finally {
      setUploading(false)
    }
  }

  const chain = () => editor.chain().focus()

  return (
    <div className="news-editor border-line bg-surface overflow-clip rounded-md border">
      <div
        role="toolbar"
        aria-label="Formatting"
        className="border-line bg-paper sticky top-0 z-10 flex flex-wrap items-center gap-0.5 border-b px-2 py-1.5"
      >
        <ToolButton
          icon={Bold}
          label="Bold"
          active={state.bold}
          onClick={() => chain().toggleBold().run()}
        />
        <ToolButton
          icon={Italic}
          label="Italic"
          active={state.italic}
          onClick={() => chain().toggleItalic().run()}
        />
        <ToolButton
          icon={Strikethrough}
          label="Strikethrough"
          active={state.strike}
          onClick={() => chain().toggleStrike().run()}
        />
        <ToolButton
          icon={Link2}
          label="Link"
          active={state.link}
          onClick={() => setLinking((v) => !v)}
        />
        <Divider />
        <ToolButton
          icon={Heading2}
          label="Heading"
          active={state.h2}
          onClick={() => chain().toggleHeading({ level: 2 }).run()}
        />
        <ToolButton
          icon={Heading3}
          label="Subheading"
          active={state.h3}
          onClick={() => chain().toggleHeading({ level: 3 }).run()}
        />
        <ToolButton
          icon={List}
          label="Bulleted list"
          active={state.bullet}
          onClick={() => chain().toggleBulletList().run()}
        />
        <ToolButton
          icon={ListOrdered}
          label="Numbered list"
          active={state.ordered}
          onClick={() => chain().toggleOrderedList().run()}
        />
        <ToolButton
          icon={Quote}
          label="Quote"
          active={state.quote}
          onClick={() => chain().toggleBlockquote().run()}
        />
        <Divider />
        <ToolButton
          icon={ImagePlus}
          label={uploading ? 'Uploading image…' : 'Image'}
          disabled={uploading}
          onClick={() => fileInput.current?.click()}
        />
        <ToolButton
          icon={Table2}
          label="Table"
          active={state.table}
          onClick={() => chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
        />
        <ToolButton
          icon={Minus}
          label="Divider line"
          onClick={() => chain().setHorizontalRule().run()}
        />
        <Divider />
        <ToolButton
          icon={Undo2}
          label="Undo"
          disabled={!state.canUndo}
          onClick={() => chain().undo().run()}
        />
        <ToolButton
          icon={Redo2}
          label="Redo"
          disabled={!state.canRedo}
          onClick={() => chain().redo().run()}
        />
        <input
          ref={fileInput}
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void addImage(file)
          }}
        />
      </div>

      {linking ? <LinkField editor={editor} onDone={() => setLinking(false)} /> : null}
      {state.image != null ? <ImageAlt editor={editor} alt={state.image} /> : null}
      {state.table ? (
        <FieldRow>
          <span className="text-muted mr-1 self-center text-xs">Table</span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => chain().addRowAfter().run()}
          >
            Add row
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => chain().addColumnAfter().run()}
          >
            Add column
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => chain().deleteRow().run()}
          >
            Delete row
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => chain().deleteColumn().run()}
          >
            Delete column
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => chain().deleteTable().run()}
          >
            Delete table
          </button>
        </FieldRow>
      ) : null}
      {uploadError ? (
        <p role="alert" className="text-accent-700 border-line border-b px-3 py-2 text-sm">
          {uploadError}
        </p>
      ) : null}

      <EditorContent editor={editor} />
    </div>
  )
}
