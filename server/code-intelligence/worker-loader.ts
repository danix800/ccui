/**
 * Custom ESM loader hook for worker threads.
 * Resolves @server/, @shared/, @root/, @/ path aliases defined in tsconfig.json.
 */
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const projectRoot = path.resolve(fileURLToPath(import.meta.url), '../../..');

const aliases: Record<string, string> = {
  '@server/': path.join(projectRoot, 'server/'),
  '@shared/': path.join(projectRoot, 'shared/'),
  '@root/': path.join(projectRoot, '/'),
  '@/': path.join(projectRoot, 'src/'),
};

export function resolve(
  specifier: string,
  context: { parentURL?: string; conditions: string[] },
  nextResolve: (specifier: string, context: unknown) => Promise<{ url: string }>
): Promise<{ url: string; shortCircuit?: boolean }> {
  for (const [alias, target] of Object.entries(aliases)) {
    if (specifier.startsWith(alias)) {
      const resolved = specifier.replace(alias, target);
      // Try with .ts extension if no extension present
      const ext = path.extname(resolved);
      if (!ext) {
        const tsPath = resolved + '.ts';
        return Promise.resolve({
          url: pathToFileURL(tsPath).href,
          shortCircuit: true,
        });
      }
      return Promise.resolve({
        url: pathToFileURL(resolved).href,
        shortCircuit: true,
      });
    }
  }

  // Handle relative .ts imports that tsx might miss in worker context
  if (specifier.startsWith('./') || specifier.startsWith('../')) {
    const ext = path.extname(specifier);
    if (!ext && context.parentURL) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL));
      const tsPath = path.resolve(parentDir, specifier + '.ts');
      return Promise.resolve({
        url: pathToFileURL(tsPath).href,
        shortCircuit: true,
      });
    }
  }

  return nextResolve(specifier, context);
}
