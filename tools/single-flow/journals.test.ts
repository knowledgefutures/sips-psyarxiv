// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { candidates } from './journals'

describe('candidates', () => {
  it('tries the mechanical fixes of a stored journal DOI', () => {
    expect(candidates('10.1080/09658211.2021.1931695?scroll=top')).toContain(
      '10.1080/09658211.2021.1931695',
    )
    expect(candidates('10.1016/j.humov.2024.103256.')).toContain('10.1016/j.humov.2024.103256')
    expect(candidates('10.3389/fpsyg.2017.00456/full')).toContain('10.3389/fpsyg.2017.00456')
    expect(candidates('10.1037/prj0000505z')).toContain('10.1037/prj0000505')
    expect(candidates('10.1016/j.jadohealth.2023.02.040s1054139x23001507')).toContain(
      '10.1016/j.jadohealth.2023.02.040',
    )
    expect(candidates('10.31234/osf/io/v8q6m')).toContain('10.31234/osf.io/v8q6m')
    expect(candidates('10.1093/cercor/bhac234/6611912')).toContain('10.1093/cercor/bhac234')
    expect(candidates('10.17632/dztwpcmvny.2)')).toContain('10.17632/dztwpcmvny.2')
  })
})
