// Built lazily per locale. The short style gives 香港 / Hong Kong rather than
// the formal full name; a browser without Intl.DisplayNames gets the code back.
const cache = new Map<string, Intl.DisplayNames | null>()

/** The country's localized short name, or the code itself where unavailable. */
export function countryName(code: string, lang = "zh-CN"): string {
  let names = cache.get(lang)
  if (names === undefined) {
    try {
      names = new Intl.DisplayNames([lang], { type: "region", style: "short" })
    } catch {
      names = null
    }
    cache.set(lang, names)
  }
  try {
    return names?.of(code.toUpperCase()) ?? code
  } catch {
    return code
  }
}
