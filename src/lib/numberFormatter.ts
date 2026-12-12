const formatters = new Map<string, Intl.NumberFormat>();
const maximumFormatters = 64;

/** Share the app's common locale and display options across rows and rerenders. */
export function numberFormatter(locale: string, options?: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = options === undefined ? locale : JSON.stringify([locale, options]);
  const cached = formatters.get(key);
  if (cached !== undefined) return cached;
  const formatter = new Intl.NumberFormat(locale, options);
  if (formatters.size >= maximumFormatters) formatters.delete(formatters.keys().next().value!);
  formatters.set(key, formatter);
  return formatter;
}
