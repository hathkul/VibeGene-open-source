import appPackage from '../../package.json'

/** Keep About, What's New, and diagnostics aligned with the built app version. */
export const APP_VERSION = appPackage.version
export const WHATS_NEW_VERSION = APP_VERSION

const STORAGE_KEY = 'vibegene:lastSeenWhatsNewVersion'

export type WhatsNewSection = {
  title: string
  body: string
}

export const WHATS_NEW_SECTIONS: WhatsNewSection[] = [
  {
    title: 'Faster, redesigned circular maps',
    body: 'The old, inefficient circular map router has been replaced with a much faster one that produces cleaner, more readable plasmid maps, especially when many labels are present.',
  },
  {
    title: 'Improved sequence display',
    body: 'Feature labels and primers are arranged more clearly, with fixes to feature highlighting in aligned sequences.',
  },
  {
    title: 'More consistent PCR and cloning previews',
    body: 'PCR products, cloning workflows, and simulated gels now use your selected primer hybridization settings, so they better match the primer binding sites shown in the sequence view.',
  },
]

export function shouldShowWhatsNew(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== WHATS_NEW_VERSION
  } catch {
    return true
  }
}

export function dismissWhatsNew(): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, WHATS_NEW_VERSION)
  } catch {
    /* ignore quota / private mode */
  }
}
