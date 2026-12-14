/** Merge the optional class names supplied to the park UI components. */
export function cn(...values: (string | false | undefined | null)[]) {
  return values.filter(Boolean).join(" ");
}
