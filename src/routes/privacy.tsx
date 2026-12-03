import { MarkdownPage } from '~/components/public/MarkdownPage'
import source from '~/content/privacy.md?raw'

export default function Privacy() {
  return <MarkdownPage source={source} />
}
