import { MarkdownPage } from '~/components/public/MarkdownPage'
import source from '~/content/faq.md?raw'

export default function Faq() {
  return <MarkdownPage source={source} eyebrow="About" contents="questions" />
}
