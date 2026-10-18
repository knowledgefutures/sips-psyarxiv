/**
 * Home. Arranged per layout look (src/components/public/HomeLooks.tsx): the style tool's
 * looks change the whole page, not just its colours.
 */
import { HOMES } from '~/components/public/HomeLooks'
import { useLook } from '~/lib/look'

export default function Home() {
  const look = useLook()
  const Page = HOMES[look]
  return <Page />
}
