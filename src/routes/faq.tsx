import { LegalPage } from '~/components/public/LegalPage'
import source from '~/content/faq.md?raw'

export default function Faq() {
  return <LegalPage source={source} contents="questions" />
}
