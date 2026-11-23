/**
 * Whether a page is drawn inside the staff area's frame (StaffShell). `Page` reads it: there the
 * column beside the sidebar already sets the width, so the page fills it from the left instead
 * of centring itself on the site's content width.
 */
import { createContext, useContext } from 'react'

export const StaffAreaContext = createContext(false)

export const useInStaffArea = () => useContext(StaffAreaContext)
