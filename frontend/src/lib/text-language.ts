/** Language of a text of the analyst, so that the browser cuts its words correctly. */
export function languageOf(text: string): "es" | "en" {
  return /[áéíóúñ¿¡]|\b(el|la|los|las|una|porque|falló|para|del)\b/i.test(text) ? "es" : "en";
}
