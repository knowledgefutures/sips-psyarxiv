import { MarkdownPage } from '~/components/public/MarkdownPage'
import source from '~/content/policies.md?raw'

export default function Policies() {
  return <MarkdownPage source={source} eyebrow="About" contents="sections" />
}
