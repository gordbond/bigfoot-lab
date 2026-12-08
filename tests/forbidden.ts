// Shared wording lint: Bigfoot is never confirmed or debunked.
const FORBIDDEN: RegExp[] = [
  /confirm/i,
  /proof/i,
  /fake/i,
  /hoax/i,
  /debunk/i,
  /100\s*%/,
  /(^|[^0-9])0\s*%/,
];

export function findForbidden(text: string): string[] {
  return FORBIDDEN.filter((pattern) => pattern.test(text)).map((pattern) => pattern.source);
}
