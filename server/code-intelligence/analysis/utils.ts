/** Check if a file path is a test file based on common naming conventions. */
export function isTestFile(filePath: string): boolean {
  return (
    /[._](?:test|spec)\.[jt]sx?$/.test(filePath) ||
    filePath.includes('__tests__/') ||
    filePath.includes('/test/')
  );
}
