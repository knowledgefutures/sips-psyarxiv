import { LegalPage } from '~/components/public/LegalPage'
import source from '~/content/terms.md?raw'

export default function Terms() {
  return <LegalPage source={source} />
}
