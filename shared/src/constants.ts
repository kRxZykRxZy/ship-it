/** Shared constants: file allowlist, dependency allowlist, guards. */

/** Paths the model may write to in a generated project (relative to repo root). */
export const ALLOWED_APP_PATHS = [
  'src',
  'public',
  'index.html',
  'supabase/migrations',
] as const;

export interface AllowedPath {
  /** Prefix match when segment is a directory; exact match when a file. */
  prefix: string;
  isDirectory: boolean;
}

/** Derived allowlist as prefix matchers. */
export const ALLOWED_APP_PATHS_MATCHERS: AllowedPath[] = [
  { prefix: 'src/', isDirectory: true },
  { prefix: 'public/', isDirectory: true },
  { prefix: 'index.html', isDirectory: false },
  { prefix: 'supabase/migrations/', isDirectory: true },
];

/** Never allow the model to touch files that run near deploy credentials. */
export const FORBIDDEN_APP_PATHS = [
  '.github',
  'netlify.toml',
  'vercel.json',
  'render.yaml',
  'wrangler.toml',
  'wrangler.json',
  'vite.config.ts',
  'vite.config.js',
  'package.json',
  'package-lock.json',
] as const;

/** Decide whether a relative repo path may be written by the model. */
export function isAllowedAppPath(relPath: string): boolean {
  const normalized = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (FORBIDDEN_APP_PATHS.some((p) => p === normalized || normalized.startsWith(p + '/'))) {
    return false;
  }
  return ALLOWED_APP_PATHS_MATCHERS.some((m) =>
    m.isDirectory
      ? normalized === m.prefix.slice(0, -1) || normalized.startsWith(m.prefix)
      : normalized === m.prefix,
  );
}

/**
 * Dependency allowlist: packages the model may add to a generated app,
 * with pinned (exact) versions. Free for commercial use.
 */
export const DEPENDENCY_ALLOWLIST: Record<string, string> = {
  '@supabase/supabase-js': '2.44.4',
  '@supabase/ssr': '0.5.1',
  react: '18.3.1',
  'react-dom': '18.3.1',
  'react-router-dom': '6.26.2',
  zod: '3.23.8',
  clsx: '2.1.1',
  nanoid: '5.0.7',
  'date-fns': '3.6.0',
};

/** Packages preinstalled in generated apps (not added via the allowlist UI alone). */
export const TEMPLATE_DEPENDENCIES: Record<string, string> = {
  tailwindcss: '3.4.10',
  postcss: '8.4.41',
  autoprefixer: '10.4.20',
  '@vitejs/plugin-react': '4.3.1',
  vite: '5.4.2',
  typescript: '5.5.4',
};

export function allowedDependencyVersion(pkg: string): string | null {
  return DEPENDENCY_ALLOWLIST[pkg] ?? null;
}

/** How many times a failed build can be sent back to the model for a fix. */
export const MAX_RETRY_SEND_TO_MODEL = 3;