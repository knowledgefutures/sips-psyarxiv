import { LegalPage } from '~/components/public/LegalPage'
import source from '~/content/privacy.md?raw'

export default function Privacy() {
  return <LegalPage source={source} />
}
