import { LegalPage } from '~/components/public/LegalPage'
import source from '~/content/policies.md?raw'

export default function Policies() {
  return <LegalPage source={source} contents="sections" />
}
