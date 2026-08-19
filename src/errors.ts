/** Returns a useful message for an arbitrary thrown value. */
export function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

/** Returns the first error code found on an error in the cause chain. */
export function getErrorCode(error: unknown): string | undefined {
  let current: unknown = error;
  const seen = new Set<unknown>();

  while (current !== undefined && current !== null && !seen.has(current)) {
    seen.add(current);
    if (typeof current === 'object' && 'code' in current) {
      const code = (current as { code?: unknown }).code;
      if (typeof code === 'string') return code;
    }
    current =
      typeof current === 'object' && current !== null && 'cause' in current
        ? (current as { cause?: unknown }).cause
        : undefined;
  }

  return undefined;
}

/**
 * Formats an error message and its cause chain. Stacks are included only
 * when requested, so callers can use the same formatter for user output and
 * debug logs.
 */
export function formatError(error: unknown, includeStack = false): string {
  const messages: string[] = [];
  const stacks: string[] = [];
  let current: unknown = error;
  const seen = new Set<unknown>();

  while (current !== undefined && current !== null && !seen.has(current)) {
    seen.add(current);
    messages.push(getErrorMessage(current));
    if (includeStack && current instanceof Error && current.stack) stacks.push(current.stack);
    current =
      typeof current === 'object' && current !== null && 'cause' in current
        ? (current as { cause?: unknown }).cause
        : undefined;
  }

  const message = messages.join(' (caused by: ');
  const chain = messages.length > 1 ? `${message}${')'.repeat(messages.length - 1)}` : message;
  return includeStack && stacks.length > 0 ? `${chain}\n${stacks.join('\n')}` : chain;
}
