import { MarkdownPage } from '~/components/public/MarkdownPage'
import source from '~/content/terms.md?raw'

export default function Terms() {
  return <MarkdownPage source={source} />
}
