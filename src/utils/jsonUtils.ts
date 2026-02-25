export type SafeJsonResult<T = unknown> =
  | { success: true; data: T }
  | { success: false; error: Error };

export function safeJsonParse<T = unknown>(text: string): SafeJsonResult<T> {
  try {
    return { success: true, data: JSON.parse(text) as T };
  } catch (error) {
    return { success: false, error: error as Error };
  }
}

export function parseJsonOrNull(text: string): unknown | null {
  const result = safeJsonParse(text);
  return result.success ? result.data : null;
}
