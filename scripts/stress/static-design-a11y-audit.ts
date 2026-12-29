import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  MIGRATION_0020_SQL,
  ODIN_APP_ROUTE_OPERATIONS,
  ODIN_ROUTE_REDIRECT_ALIASES,
} from '@/lib/odin/app-operations-registry';

export interface AuditSuiteResult {
  suite: string;
  passed: number;
  failed: number;
  metrics: Record<string, string | number>;
  bugsFound: string[];
}

interface ParsedImport {
  specifier: string;
  line: number;
  isTypeOnly: boolean;
  isDynamic: boolean;
}

const SOURCE_EXTENSIONS = new Set<string>(['.ts', '.tsx', '.css']);
const CODE_EXTENSIONS = new Set<string>(['.ts', '.tsx']);

const HEAVY_LAZY_MODULES: ReadonlyArray<string> = [
  'ForgeProductionWorkbench',
  'EyeOfOdinDrawer',
  'OdinDialectInspectorModal',
  'ShotTakeBinDrawer',
  'ByokProviderVaultModal',
  'ComfyBridgeModal',
  'KeyframeCanvasModal',
  'FinishingTimelineRoom',
  'CraftProofManager',
];

const REQUIRED_DIALOG_FILES: ReadonlyArray<{ name: string; relPath: string }> = [
  {
    name: 'ComfyBridgeModal',
    relPath: 'src/components/studio/forge/comfy/ComfyBridgeModal.tsx',
  },
  {
    name: 'KeyframeCanvasModal',
    relPath: 'src/components/studio/forge/finishing/KeyframeCanvasModal.tsx',
  },
  {
    name: 'EyeOfOdinDrawer',
    relPath: 'src/components/studio/forge/odin/EyeOfOdinDrawer.tsx',
  },
  {
    name: 'OdinDialectInspectorModal',
    relPath: 'src/components/studio/forge/odin/OdinDialectInspectorModal.tsx',
  },
  {
    name: 'ShotTakeBinDrawer',
    relPath: 'src/components/studio/forge/bridge/ShotTakeBinDrawer.tsx',
  },
  {
    name: 'ByokProviderVaultModal',
    relPath: 'src/components/maker/ByokProviderVaultModal.tsx',
  },
  {
    name: 'AnimaticPreviewModal',
    relPath: 'src/components/studio/forge/AnimaticPreviewModal.tsx',
  },
  {
    name: 'MakerSettingsDrawer',
    relPath: 'src/components/maker/MakerSettingsDrawer.tsx',
  },
  {
    name: 'HeadlessBadgeModal',
    relPath: 'src/components/showbible/HeadlessBadgeModal.tsx',
  },
];

const FORBIDDEN_CLIENT_IMPORTS: ReadonlyArray<string> = [
  'supabase/admin',
  'auth/admin-guard',
  'forge/ownership',
  'forge/byok-crypto',
];

const FORBIDDEN_CLIENT_ENVS: ReadonlyArray<string> = [
  'process.env.ADMIN_EMAILS',
  'process.env.SUPABASE_SERVICE_ROLE_KEY',
];

const LEGACY_HEX_CODES: ReadonlyArray<string> = [
  '#090A0F',
  '#12151E',
  '#161B26',
  '#1E2433',
  '#F59E0B',
];

function toPosixRel(repoRoot: string, absPath: string): string {
  return path.relative(repoRoot, absPath).split(path.sep).join('/');
}

function walkFiles(dirAbs: string, extensions: Set<string>): string[] {
  if (!fs.existsSync(dirAbs)) {
    return [];
  }
  const collected: string[] = [];
  const entries = fs.readdirSync(dirAbs, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dirAbs, entry.name);
    if (entry.isDirectory()) {
      collected.push(...walkFiles(fullPath, extensions));
    } else if (entry.isFile() && extensions.has(path.extname(entry.name))) {
      collected.push(fullPath);
    }
  }
  collected.sort();
  return collected;
}

function getLineNumber(text: string, index: number): number {
  let line = 1;
  const limit = Math.min(index, text.length);
  for (let i = 0; i < limit; i += 1) {
    if (text.charCodeAt(i) === 10) {
      line += 1;
    }
  }
  return line;
}

/**
 * Removes // and block comments while preserving exact line numbers and string literals.
 * Single- and double-quoted scanning resets at end-of-line so JSX apostrophes (e.g. "Don't")
 * never swallow subsequent source lines.
 */
function stripCommentsPreserveLines(source: string, isCss: boolean): string {
  const withoutBlocks = source.replace(/\/\*[\s\S]*?\*\//g, (match) =>
    match.replace(/[^\n]/g, ' ')
  );
  if (isCss) {
    return withoutBlocks;
  }

  const lines = withoutBlocks.split('\n');
  const cleanedLines = lines.map((line) => {
    let quote: '"' | "'" | '`' | null = null;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      const next = line[i + 1];
      if (quote) {
        if (ch === '\\') {
          i += 1;
          continue;
        }
        if (ch === quote) {
          quote = null;
        }
        continue;
      }
      if (ch === '"' || ch === '`') {
        quote = ch;
        continue;
      }
      if (ch === "'") {
        const prev = i > 0 ? line[i - 1] : '';
        const looksLikeApostrophe = /[A-Za-z0-9]/.test(prev) && /[A-Za-z]/.test(next ?? '');
        if (!looksLikeApostrophe) {
          quote = ch;
        }
        continue;
      }
      if (ch === '/' && next === '/') {
        const prev = i > 0 ? line[i - 1] : '';
        if (prev === ':') {
          continue;
        }
        return line.slice(0, i) + ' '.repeat(line.length - i);
      }
    }
    return line;
  });

  return cleanedLines.join('\n');
}

/**
 * Blanks string literal contents on each line (after stripping comments) while keeping line numbers intact,
 * suitable for scanning TypeScript type keywords (`: any`, `as any`, `<any>`) and identifier tokens (`localStorage`).
 */
function blankSingleLineStrings(codeNoComments: string): string {
  const lines = codeNoComments.split('\n');
  return lines
    .map((line) => {
      let out = '';
      let quote: '"' | "'" | '`' | null = null;
      for (let i = 0; i < line.length; i += 1) {
        const ch = line[i];
        const next = line[i + 1] ?? '';
        if (quote) {
          if (ch === '\\') {
            out += '  ';
            i += 1;
            continue;
          }
          if (ch === quote) {
            out += ch;
            quote = null;
            continue;
          }
          out += ' ';
          continue;
        }
        if (ch === '"' || ch === '`') {
          quote = ch;
          out += ch;
          continue;
        }
        if (ch === "'") {
          const prev = i > 0 ? line[i - 1] : '';
          const looksLikeApostrophe = /[A-Za-z0-9]/.test(prev) && /[A-Za-z]/.test(next);
          if (!looksLikeApostrophe) {
            quote = ch;
          }
          out += ch;
          continue;
        }
        out += ch;
      }
      return out;
    })
    .join('\n');
}

function isUseClientModule(codeNoComments: string): boolean {
  const trimmed = codeNoComments.trimStart();
  return (
    trimmed.startsWith("'use client'") || trimmed.startsWith('"use client"')
  );
}

function parseModuleImports(codeNoComments: string): ParsedImport[] {
  const imports: ParsedImport[] = [];

  const staticImportRe =
    /\bimport\s+(type\s+)?[\s\S]*?\bfrom\s+['"]([^'"]+)['"]/g;
  let match = staticImportRe.exec(codeNoComments);
  while (match !== null) {
    imports.push({
      specifier: match[2],
      line: getLineNumber(codeNoComments, match.index),
      isTypeOnly: Boolean(match[1]),
      isDynamic: false,
    });
    match = staticImportRe.exec(codeNoComments);
  }

  const sideEffectImportRe = /^\s*import\s+['"]([^'"]+)['"]/gm;
  match = sideEffectImportRe.exec(codeNoComments);
  while (match !== null) {
    imports.push({
      specifier: match[1],
      line: getLineNumber(codeNoComments, match.index),
      isTypeOnly: false,
      isDynamic: false,
    });
    match = sideEffectImportRe.exec(codeNoComments);
  }

  const exportFromRe =
    /\bexport\s+(type\s+)?(?:\*|\{[^}]*\})\s+from\s+['"]([^'"]+)['"]/g;
  match = exportFromRe.exec(codeNoComments);
  while (match !== null) {
    imports.push({
      specifier: match[2],
      line: getLineNumber(codeNoComments, match.index),
      isTypeOnly: Boolean(match[1]),
      isDynamic: false,
    });
    match = exportFromRe.exec(codeNoComments);
  }

  const dynamicImportRe = /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  match = dynamicImportRe.exec(codeNoComments);
  while (match !== null) {
    imports.push({
      specifier: match[1],
      line: getLineNumber(codeNoComments, match.index),
      isTypeOnly: false,
      isDynamic: true,
    });
    match = dynamicImportRe.exec(codeNoComments);
  }

  return imports;
}

function getBasenameWithoutExt(specifier: string): string {
  const parts = specifier.split('/');
  const last = parts[parts.length - 1] ?? '';
  return last.replace(/\.(ts|tsx|js|jsx|mjs|cjs)$/, '');
}

function countPatternMatches(text: string, re: RegExp): number {
  const flags = re.flags.includes('g') ? re.flags : `${re.flags}g`;
  const cloned = new RegExp(re.source, flags);
  let count = 0;
  let match = cloned.exec(text);
  while (match !== null) {
    count += 1;
    if (match[0].length === 0) {
      cloned.lastIndex += 1;
    }
    match = cloned.exec(text);
  }
  return count;
}

function findMatchingLines(
  source: string,
  re: RegExp,
  excludePredicate?: (lineText: string, lineNumber: number) => boolean
): Array<{ line: number; text: string }> {
  const results: Array<{ line: number; text: string }> = [];
  const lines = source.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const lineText = lines[i];
    const lineNumber = i + 1;
    re.lastIndex = 0;
    if (re.test(lineText)) {
      if (excludePredicate && excludePredicate(lineText, lineNumber)) {
        continue;
      }
      results.push({ line: lineNumber, text: lineText.trim() });
    }
  }
  return results;
}

function extractClassStringsFromTsx(codeNoComments: string): Array<{
  line: number;
  classValue: string;
}> {
  const results: Array<{ line: number; classValue: string }> = [];

  const staticClassRe = /\bclassName\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match = staticClassRe.exec(codeNoComments);
  while (match !== null) {
    results.push({
      line: getLineNumber(codeNoComments, match.index),
      classValue: match[1] ?? match[2] ?? '',
    });
    match = staticClassRe.exec(codeNoComments);
  }

  const templateClassRe = /\bclassName\s*=\s*\{\s*`([\s\S]*?)`\s*\}/g;
  match = templateClassRe.exec(codeNoComments);
  while (match !== null) {
    const rawTemplate = match[1] ?? '';
    const staticSegments = rawTemplate.replace(/\$\{[^}]*\}/g, ' ');
    results.push({
      line: getLineNumber(codeNoComments, match.index),
      classValue: staticSegments,
    });
    match = templateClassRe.exec(codeNoComments);
  }

  return results;
}

function hasBareGridWithoutMobileCols(classValue: string): boolean {
  const tokens = classValue.split(/\s+/).filter((t) => t.length > 0);
  const hasBareGrid = tokens.includes('grid');
  if (!hasBareGrid) {
    return false;
  }
  const hasMobileSafeCol = tokens.some(
    (t) =>
      t === 'grid-cols-1' ||
      t === 'grid-cols-2' ||
      t === 'grid-cols-3' ||
      t === 'grid-cols-4' ||
      t === 'inline-grid'
  );
  return !hasMobileSafeCol;
}

function extractOpeningTagByRole(
  codeNoComments: string,
  roleValue: string
): Array<{ line: number; tagText: string }> {
  const matches: Array<{ line: number; tagText: string }> = [];
  const roleRe = new RegExp(`role=["']${roleValue}["']`, 'g');
  let match = roleRe.exec(codeNoComments);
  while (match !== null) {
    const idx = match.index;
    const startIdx = codeNoComments.lastIndexOf('<', idx);
    let endIdx = -1;
    let braceDepth = 0;
    let quote: '"' | "'" | null = null;
    for (let i = idx; i < codeNoComments.length; i += 1) {
      const ch = codeNoComments[i];
      if (quote) {
        if (ch === quote && codeNoComments[i - 1] !== '\\') {
          quote = null;
        }
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        continue;
      }
      if (ch === '{') {
        braceDepth += 1;
      } else if (ch === '}') {
        braceDepth = Math.max(0, braceDepth - 1);
      } else if (ch === '>' && braceDepth === 0) {
        endIdx = i + 1;
        break;
      }
    }
    if (startIdx !== -1 && endIdx !== -1) {
      matches.push({
        line: getLineNumber(codeNoComments, idx),
        tagText: codeNoComments.slice(startIdx, endIdx),
      });
    }
    match = roleRe.exec(codeNoComments);
  }
  return matches;
}

function findNextDynamicImports(
  codeNoComments: string
): Array<{ moduleName: string; specifier: string; line: number }> {
  const found: Array<{ moduleName: string; specifier: string; line: number }> = [];
  const dynamicCallRe = /\bdynamic\s*\(\s*\(\s*\)\s*=>\s*import\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  let match = dynamicCallRe.exec(codeNoComments);
  while (match !== null) {
    const specifier = match[1];
    found.push({
      moduleName: getBasenameWithoutExt(specifier),
      specifier,
      line: getLineNumber(codeNoComments, match.index),
    });
    match = dynamicCallRe.exec(codeNoComments);
  }
  return found;
}

export async function runStaticDesignA11ySuite(): Promise<AuditSuiteResult> {
  const repoRoot = process.cwd();
  const srcRoot = path.join(repoRoot, 'src');
  const allSrcFiles = walkFiles(srcRoot, SOURCE_EXTENSIONS);

  let passed = 0;
  let failed = 0;
  const bugsFound: string[] = [];
  const metrics: Record<string, string | number> = {
    sourceFilesScanned: allSrcFiles.length,
  };

  const pass = () => {
    passed += 1;
  };
  const fail = (message: string) => {
    failed += 1;
    bugsFound.push(message);
  };

  const rawCache = new Map<string, string>();
  const noCommentsCache = new Map<string, string>();
  const codeOnlyCache = new Map<string, string>();

  const readFileCached = (relPath: string): string => {
    const existing = rawCache.get(relPath);
    if (existing !== undefined) return existing;
    const absPath = path.join(repoRoot, relPath);
    const content = fs.readFileSync(absPath, 'utf8');
    rawCache.set(relPath, content);
    return content;
  };

  const getNoComments = (relPath: string): string => {
    const existing = noCommentsCache.get(relPath);
    if (existing !== undefined) return existing;
    const raw = readFileCached(relPath);
    const cleaned = stripCommentsPreserveLines(raw, relPath.endsWith('.css'));
    noCommentsCache.set(relPath, cleaned);
    return cleaned;
  };

  const getCodeOnly = (relPath: string): string => {
    const existing = codeOnlyCache.get(relPath);
    if (existing !== undefined) return existing;
    const noComments = getNoComments(relPath);
    const blanked = relPath.endsWith('.css')
      ? noComments
      : blankSingleLineStrings(noComments);
    codeOnlyCache.set(relPath, blanked);
    return blanked;
  };

  const relFiles = allSrcFiles.map((f) => toPosixRel(repoRoot, f));

  // ---------------------------------------------------------------------------
  // 1. Design System & TypeScript Invariant Scan across all src/**/*.{ts,tsx,css}
  // ---------------------------------------------------------------------------
  const monoHits: string[] = [];
  const legacyHexHits: string[] = [];
  const anyOrTsIgnoreHits: string[] = [];
  const emptyCatchHits: string[] = [];
  const clientBoundaryHits: string[] = [];
  const apiRouteBoundaryHits: string[] = [];
  const unrevokedObjectUrlFiles: string[] = [];

  const jetbrainsRe = /JetBrains[_ ]Mono/i;
  const fontMonoRe = /(^|[^-])\bfont-mono\b/;
  const fontFamilyMonoRe = /font(?:Family|-family)\s*[:=][^;\n]*monospace/i;
  const allowedGlobalsMonoLineRe =
    /^\s*--font-mono\s*:\s*var\(--font-plus-jakarta\)/;

  const legacyHexRegex = new RegExp(
    LEGACY_HEX_CODES.map((h) => h.replace('#', '#')).join('|'),
    'i'
  );

  const anyTypeRe = /:\s*any\b|\bas\s+any\b|<any>/;
  const tsDirectiveRe = /@ts-(?:ignore|expect-error)\b/;
  const emptyCatchRe = /\bcatch\s*(?:\([^)]*\))?\s*\{\s*\}/g;

  let clientComponentCount = 0;
  let apiRouteCount = 0;

  for (const relPath of relFiles) {
    const raw = readFileCached(relPath);
    const noComments = getNoComments(relPath);
    const codeOnly = getCodeOnly(relPath);
    const isCodeFile = CODE_EXTENSIONS.has(path.extname(relPath));

    // 1a. Monospace / JetBrains ban (allowing globals.css --font-mono alias only)
    const isAllowedGlobalsMono = (lineText: string): boolean =>
      relPath === 'src/app/globals.css' && allowedGlobalsMonoLineRe.test(lineText);

    for (const hit of findMatchingLines(noComments, jetbrainsRe)) {
      monoHits.push(`${relPath}:${hit.line} forbidden JetBrains Mono (${hit.text})`);
    }
    for (const hit of findMatchingLines(noComments, fontMonoRe, isAllowedGlobalsMono)) {
      monoHits.push(`${relPath}:${hit.line} forbidden font-mono (${hit.text})`);
    }
    for (const hit of findMatchingLines(noComments, fontFamilyMonoRe)) {
      monoHits.push(`${relPath}:${hit.line} forbidden monospace fontFamily (${hit.text})`);
    }

    // 1b. Legacy dark-mode / amber hex codes
    for (const hit of findMatchingLines(noComments, legacyHexRegex)) {
      legacyHexHits.push(`${relPath}:${hit.line} legacy hex (${hit.text})`);
    }

    if (!isCodeFile) {
      continue;
    }

    // 1c. TypeScript `any`, `@ts-ignore`, `@ts-expect-error`, empty `catch {}`
    for (const hit of findMatchingLines(codeOnly, anyTypeRe)) {
      anyOrTsIgnoreHits.push(`${relPath}:${hit.line} forbidden any type (${hit.text})`);
    }
    for (const hit of findMatchingLines(raw, tsDirectiveRe)) {
      anyOrTsIgnoreHits.push(`${relPath}:${hit.line} forbidden TS suppression (${hit.text})`);
    }

    emptyCatchRe.lastIndex = 0;
    let catchMatch = emptyCatchRe.exec(noComments);
    while (catchMatch !== null) {
      const lineNum = getLineNumber(noComments, catchMatch.index);
      emptyCatchHits.push(`${relPath}:${lineNum} empty catch block`);
      catchMatch = emptyCatchRe.exec(noComments);
    }

    // 1d. 'use client' server-only import & secret env guard
    if (isUseClientModule(noComments)) {
      clientComponentCount += 1;
      const imports = parseModuleImports(noComments);
      for (const imp of imports) {
        if (imp.isTypeOnly) continue;
        for (const forbidden of FORBIDDEN_CLIENT_IMPORTS) {
          if (imp.specifier.includes(forbidden)) {
            clientBoundaryHits.push(
              `${relPath}:${imp.line} 'use client' imports server-only module '${imp.specifier}'`
            );
          }
        }
      }
      for (const envToken of FORBIDDEN_CLIENT_ENVS) {
        const escaped = envToken.replace(/\./g, '\\.');
        const envRe = new RegExp(`\\b${escaped}\\b`);
        for (const hit of findMatchingLines(codeOnly, envRe)) {
          clientBoundaryHits.push(
            `${relPath}:${hit.line} 'use client' references '${envToken}'`
          );
        }
      }
    }

    // 1e. API route client-hook / unguarded localStorage guard
    if (relPath.startsWith('src/app/api/')) {
      apiRouteCount += 1;
      const imports = parseModuleImports(noComments);
      for (const imp of imports) {
        if (imp.specifier.includes('use-comfy-local-bridge')) {
          apiRouteBoundaryHits.push(
            `${relPath}:${imp.line} API route imports client hook '${imp.specifier}'`
          );
        }
      }
      const localStorageHits = findMatchingLines(codeOnly, /\blocalStorage\b/);
      if (localStorageHits.length > 0) {
        const hasWindowGuard = /typeof\s+window\s*!==\s*['"]undefined['"]/.test(
          noComments
        );
        if (!hasWindowGuard) {
          for (const hit of localStorageHits) {
            apiRouteBoundaryHits.push(
              `${relPath}:${hit.line} API route accesses localStorage without typeof window guard`
            );
          }
        }
      }
    }

    // Repo-wide URL.createObjectURL / revokeObjectURL pairing check
    const createObjCount = countPatternMatches(codeOnly, /\bURL\.createObjectURL\s*\(/);
    const revokeObjCount = countPatternMatches(codeOnly, /\bURL\.revokeObjectURL\s*\(/);
    if (createObjCount > 0 && revokeObjCount === 0) {
      unrevokedObjectUrlFiles.push(
        `${relPath} calls URL.createObjectURL (${createObjCount}x) without URL.revokeObjectURL`
      );
    }
  }

  metrics.clientComponentsScanned = clientComponentCount;
  metrics.apiRoutesScanned = apiRouteCount;
  metrics.monoViolations = monoHits.length;
  metrics.legacyHexViolations = legacyHexHits.length;
  metrics.anyOrTsSuppressionViolations = anyOrTsIgnoreHits.length;
  metrics.emptyCatchViolations = emptyCatchHits.length;
  metrics.clientBoundaryViolations = clientBoundaryHits.length;
  metrics.apiBoundaryViolations = apiRouteBoundaryHits.length;

  if (monoHits.length === 0) {
    pass();
  } else {
    for (const h of monoHits) fail(`[Design/Font] ${h}`);
  }

  if (legacyHexHits.length === 0) {
    pass();
  } else {
    for (const h of legacyHexHits) fail(`[Design/LegacyHex] ${h}`);
  }

  if (anyOrTsIgnoreHits.length === 0) {
    pass();
  } else {
    for (const h of anyOrTsIgnoreHits) fail(`[TypeScript] ${h}`);
  }

  if (emptyCatchHits.length === 0) {
    pass();
  } else {
    for (const h of emptyCatchHits) fail(`[ErrorHandling] ${h}`);
  }

  if (clientBoundaryHits.length === 0) {
    pass();
  } else {
    for (const h of clientBoundaryHits) fail(`[Security/ClientBoundary] ${h}`);
  }

  if (apiRouteBoundaryHits.length === 0) {
    pass();
  } else {
    for (const h of apiRouteBoundaryHits) fail(`[Security/ApiBoundary] ${h}`);
  }

  // ---------------------------------------------------------------------------
  // 2. Lazy-Loading Code-Split Verification (9 heavy modules)
  // ---------------------------------------------------------------------------
  const dynamicModulesFound = new Map<string, string[]>();
  const staticImportsOfHeavy: string[] = [];

  for (const relPath of relFiles) {
    if (!CODE_EXTENSIONS.has(path.extname(relPath))) continue;
    const noComments = getNoComments(relPath);
    const hasNextDynamic = parseModuleImports(noComments).some(
      (imp) => imp.specifier === 'next/dynamic'
    );

    if (hasNextDynamic) {
      const dynCalls = findNextDynamicImports(noComments);
      for (const call of dynCalls) {
        if (HEAVY_LAZY_MODULES.includes(call.moduleName)) {
          const existing = dynamicModulesFound.get(call.moduleName) ?? [];
          existing.push(`${relPath}:${call.line}`);
          dynamicModulesFound.set(call.moduleName, existing);
        }
      }
    }

    for (const imp of parseModuleImports(noComments)) {
      if (imp.isDynamic || imp.isTypeOnly) continue;
      const base = getBasenameWithoutExt(imp.specifier);
      if (HEAVY_LAZY_MODULES.includes(base)) {
        staticImportsOfHeavy.push(
          `${relPath}:${imp.line} eagerly imports heavy module '${base}' via '${imp.specifier}'`
        );
      }
    }
  }

  let lazyModulesVerified = 0;
  for (const moduleName of HEAVY_LAZY_MODULES) {
    const sites = dynamicModulesFound.get(moduleName) ?? [];
    if (sites.length > 0) {
      lazyModulesVerified += 1;
      pass();
    } else {
      fail(
        `[Bundle/LazyLoad] Heavy module '${moduleName}' is missing a next/dynamic lazy import`
      );
    }
  }

  if (staticImportsOfHeavy.length === 0) {
    pass();
  } else {
    for (const issue of staticImportsOfHeavy) {
      fail(`[Bundle/StaticImport] ${issue}`);
    }
  }

  metrics.lazyModulesVerified = `${lazyModulesVerified}/${HEAVY_LAZY_MODULES.length}`;
  metrics.eagerHeavyImports = staticImportsOfHeavy.length;

  // ---------------------------------------------------------------------------
  // 3. Browser Memory Cleanup Verification
  // ---------------------------------------------------------------------------
  let memoryChecksPassed = 0;

  // 3a. use-comfy-local-bridge.ts: WebSocket cleanup on unmount / close + openTimer leak check
  const comfyBridgeHookPath = 'src/lib/forge/use-comfy-local-bridge.ts';
  if (fs.existsSync(path.join(repoRoot, comfyBridgeHookPath))) {
    const hookCode = getNoComments(comfyBridgeHookPath);
    const hasCloseHelper = /const\s+closeActiveSocket\s*=/.test(hookCode);
    const nullsHandlers =
      hookCode.includes('socket.onopen = null') &&
      hookCode.includes('socket.onmessage = null') &&
      hookCode.includes('socket.onerror = null') &&
      hookCode.includes('socket.onclose = null');
    const callsSocketClose = /socket\.close\s*\(/.test(hookCode);
    const callsCloseInUnmountEffect =
      /useEffect\s*\([\s\S]*?return\s*\(\s*\)\s*=>\s*\{[\s\S]*?closeActiveSocket\s*\(\s*\)[\s\S]*?\}\s*;?\s*\}\s*,\s*\[closeActiveSocket\]\s*\)/.test(
        hookCode
      );

    if (hasCloseHelper && nullsHandlers && callsSocketClose && callsCloseInUnmountEffect) {
      memoryChecksPassed += 1;
      pass();
    } else {
      fail(
        `[Memory/WebSocket] ${comfyBridgeHookPath}: missing full WebSocket handler nulling / close() teardown on unmount`
      );
    }

    // Check openTimer handshake timeout cleanup on unmount / closeActiveSocket
    const openTimerLines = findMatchingLines(
      hookCode,
      /const\s+openTimer\s*=\s*setTimeout\s*\(/
    );
    if (openTimerLines.length > 0) {
      const openTimerLine = openTimerLines[0].line;
      const closeFnMatch = hookCode.match(
        /const\s+closeActiveSocket\s*=\s*useCallback\s*\([\s\S]*?\n\s*\}\s*,\s*\[\s*\]\s*\)/
      );
      const closeClearsOpenTimer = closeFnMatch
        ? /clearTimeout\s*\([^)]*openTimer/i.test(closeFnMatch[0])
        : false;
      if (closeClearsOpenTimer) {
        memoryChecksPassed += 1;
        pass();
      } else {
        fail(
          `[Memory/Timer] ${comfyBridgeHookPath}:${openTimerLine}: 'openTimer' (6000ms WS handshake setTimeout) is not cleared in closeActiveSocket()/unmount cleanup, retaining socket/patchedGraph closure for up to 6s if closed while CONNECTING`
        );
      }
    }
  } else {
    fail(`[Memory/Missing] ${comfyBridgeHookPath} not found`);
  }

  // 3b. FinishingTimelineRoom.tsx: AudioContext .close() on pause/unmount + URL.revokeObjectURL + copyTimerRef cleanup
  const finishingRoomPath =
    'src/components/studio/forge/finishing/FinishingTimelineRoom.tsx';
  if (fs.existsSync(path.join(repoRoot, finishingRoomPath))) {
    const code = getNoComments(finishingRoomPath);
    const hasCtxClose = /\.ctx\.close\s*\(/.test(code);
    const teardownInUnmount =
      /useEffect\s*\(\s*\(\s*\)\s*=>\s*\{\s*return\s*\(\s*\)\s*=>\s*\{[\s\S]*?teardownRoomToneAudio\s*\(\s*\)/.test(
        code
      );
    const teardownInPause =
      /if\s*\(\s*isPlaying\s*\)\s*\{[\s\S]*?teardownRoomToneAudio\s*\(\s*\)/.test(
        code
      );
    const teardownOnEnd =
      /setIsPlaying\s*\(\s*false\s*\)\s*;\s*teardownRoomToneAudio\s*\(\s*\)/.test(
        code
      );

    if (hasCtxClose && teardownInUnmount && teardownInPause && teardownOnEnd) {
      memoryChecksPassed += 1;
      pass();
    } else {
      fail(
        `[Memory/AudioContext] ${finishingRoomPath}: missing AudioContext .close() teardown (ctxClose=${String(hasCtxClose)}, unmount=${String(teardownInUnmount)}, pause=${String(teardownInPause)}, onEnd=${String(teardownOnEnd)})`
      );
    }

    const hasCreateUrl = /\bURL\.createObjectURL\s*\(/.test(code);
    const hasRevokeUrl = /\bURL\.revokeObjectURL\s*\(/.test(code);
    const clearsCopyTimer = /clearTimeout\s*\(\s*copyTimerRef\.current\s*\)/.test(
      code
    );
    if ((!hasCreateUrl || hasRevokeUrl) && clearsCopyTimer) {
      memoryChecksPassed += 1;
      pass();
    } else {
      fail(
        `[Memory/Finishing] ${finishingRoomPath}: missing revokeObjectURL (${String(hasRevokeUrl)}) or copyTimerRef clearTimeout (${String(clearsCopyTimer)})`
      );
    }
  } else {
    fail(`[Memory/Missing] ${finishingRoomPath} not found`);
  }

  // 3c. SequentialPlayer.tsx: timer & YouTube player & message listener cleanup
  const seqPlayerPath = 'src/components/player/SequentialPlayer.tsx';
  if (fs.existsSync(path.join(repoRoot, seqPlayerPath))) {
    const code = getNoComments(seqPlayerPath);
    const setTimeoutCount = countPatternMatches(code, /\bsetTimeout\s*\(/);
    const clearTimeoutCount = countPatternMatches(code, /\bclearTimeout\s*\(/);
    const setIntervalCount = countPatternMatches(code, /\bsetInterval\s*\(/);
    const clearIntervalCount = countPatternMatches(code, /\bclearInterval\s*\(/);
    const destroysYt = /ytPlayerRef\.current\?\.destroy\s*\(\s*\)/.test(code);
    const removesMsgListener = /removeEventListener\s*\(\s*['"]message['"]/.test(
      code
    );

    if (
      clearTimeoutCount >= setTimeoutCount &&
      clearIntervalCount >= setIntervalCount &&
      destroysYt &&
      removesMsgListener
    ) {
      memoryChecksPassed += 1;
      pass();
    } else {
      fail(
        `[Memory/SequentialPlayer] ${seqPlayerPath}: incomplete cleanup (timeout ${clearTimeoutCount}/${setTimeoutCount}, interval ${clearIntervalCount}/${setIntervalCount}, ytDestroy=${String(destroysYt)}, removeMsg=${String(removesMsgListener)})`
      );
    }
  } else {
    fail(`[Memory/Missing] ${seqPlayerPath} not found`);
  }

  // 3d. ShotTakeBinDrawer.tsx: setInterval cleanup
  const takeBinPath =
    'src/components/studio/forge/bridge/ShotTakeBinDrawer.tsx';
  if (fs.existsSync(path.join(repoRoot, takeBinPath))) {
    const code = getNoComments(takeBinPath);
    const setIntervalCount = countPatternMatches(code, /\bsetInterval\s*\(/);
    const clearIntervalCount = countPatternMatches(code, /\bclearInterval\s*\(/);
    const setTimeoutCount = countPatternMatches(code, /\bsetTimeout\s*\(/);
    const clearTimeoutCount = countPatternMatches(code, /\bclearTimeout\s*\(/);
    if (
      clearIntervalCount >= setIntervalCount &&
      clearTimeoutCount >= setTimeoutCount
    ) {
      memoryChecksPassed += 1;
      pass();
    } else {
      fail(
        `[Memory/ShotTakeBin] ${takeBinPath}: uncleaned timers (interval ${clearIntervalCount}/${setIntervalCount}, timeout ${clearTimeoutCount}/${setTimeoutCount})`
      );
    }
  } else {
    fail(`[Memory/Missing] ${takeBinPath} not found`);
  }

  // 3e. AnimaticPreviewModal.tsx: rAF & timer cleanup
  const animaticPath = 'src/components/studio/forge/AnimaticPreviewModal.tsx';
  if (fs.existsSync(path.join(repoRoot, animaticPath))) {
    const code = getNoComments(animaticPath);
    const setIntervalCount = countPatternMatches(code, /\bsetInterval\s*\(/);
    const clearIntervalCount = countPatternMatches(code, /\bclearInterval\s*\(/);
    const setTimeoutCount = countPatternMatches(code, /\bsetTimeout\s*\(/);
    const clearTimeoutCount = countPatternMatches(code, /\bclearTimeout\s*\(/);
    const rafCount = countPatternMatches(code, /\brequestAnimationFrame\s*\(/);
    const cancelRafCount = countPatternMatches(code, /\bcancelAnimationFrame\s*\(/);
    if (
      clearIntervalCount >= setIntervalCount &&
      clearTimeoutCount >= setTimeoutCount &&
      (rafCount === 0 || cancelRafCount >= 2)
    ) {
      memoryChecksPassed += 1;
      pass();
    } else {
      fail(
        `[Memory/Animatic] ${animaticPath}: incomplete timer/rAF cleanup (interval ${clearIntervalCount}/${setIntervalCount}, timeout ${clearTimeoutCount}/${setTimeoutCount}, rAF ${cancelRafCount}/${rafCount})`
      );
    }
  } else {
    fail(`[Memory/Missing] ${animaticPath} not found`);
  }

  // 3f. KeyframeCanvasModal.tsx: URL.revokeObjectURL + rAF + keydown listener cleanup
  const keyframePath =
    'src/components/studio/forge/finishing/KeyframeCanvasModal.tsx';
  if (fs.existsSync(path.join(repoRoot, keyframePath))) {
    const code = getNoComments(keyframePath);
    const hasCreateUrl = /\bURL\.createObjectURL\s*\(/.test(code);
    const hasRevokeUrl = /\bURL\.revokeObjectURL\s*\(/.test(code);
    const cancelsRaf = /\bcancelAnimationFrame\s*\(/.test(code);
    const removesKeydown = /removeEventListener\s*\(\s*['"]keydown['"]/.test(code);
    if ((!hasCreateUrl || hasRevokeUrl) && cancelsRaf && removesKeydown) {
      memoryChecksPassed += 1;
      pass();
    } else {
      fail(
        `[Memory/KeyframeCanvas] ${keyframePath}: incomplete cleanup (revokeUrl=${String(hasRevokeUrl)}, cancelsRaf=${String(cancelsRaf)}, removesKeydown=${String(removesKeydown)})`
      );
    }
  } else {
    fail(`[Memory/Missing] ${keyframePath} not found`);
  }

  // 3g. ComfyBridgeModal.tsx: uncleaned copied-state setTimeout check
  const comfyModalPath =
    'src/components/studio/forge/comfy/ComfyBridgeModal.tsx';
  if (fs.existsSync(path.join(repoRoot, comfyModalPath))) {
    const code = getNoComments(comfyModalPath);
    const timeoutLines = findMatchingLines(code, /\bsetTimeout\s*\(/);
    const clearTimeoutCount = countPatternMatches(code, /\bclearTimeout\s*\(/);
    if (timeoutLines.length > 0 && clearTimeoutCount === 0) {
      const lineList = timeoutLines.map((t) => t.line).join(', ');
      fail(
        `[Memory/Timer] ${comfyModalPath}:${lineList}: ${timeoutLines.length} setTimeout() feedback reset timers have no clearTimeout() cleanup on unmount`
      );
    } else {
      memoryChecksPassed += 1;
      pass();
    }
  }

  // 3h. Repo-wide unrevoked URL.createObjectURL check
  if (unrevokedObjectUrlFiles.length === 0) {
    memoryChecksPassed += 1;
    pass();
  } else {
    for (const issue of unrevokedObjectUrlFiles) {
      fail(`[Memory/ObjectURL] ${issue}`);
    }
  }

  metrics.memoryChecksPassed = memoryChecksPassed;
  metrics.unrevokedObjectUrlFiles = unrevokedObjectUrlFiles.length;

  // ---------------------------------------------------------------------------
  // 4. Accessibility & Mobile Zero-Overflow Audit
  // ---------------------------------------------------------------------------
  let dialogChecksPassed = 0;
  for (const dialog of REQUIRED_DIALOG_FILES) {
    const absPath = path.join(repoRoot, dialog.relPath);
    if (!fs.existsSync(absPath)) {
      fail(`[A11y/Dialog] Missing required dialog file ${dialog.relPath}`);
      continue;
    }
    const code = getNoComments(dialog.relPath);
    const hasRoleDialog = /\brole\s*=\s*["']dialog["']/.test(code);
    const hasEscapeCheck = /\.key\s*===\s*['"]Escape['"]/.test(code);
    const hasKeydownListener = /addEventListener\s*\(\s*['"]keydown['"]/.test(code);
    const removesKeydownListener = /removeEventListener\s*\(\s*['"]keydown['"]/.test(
      code
    );

    if (
      hasRoleDialog &&
      hasEscapeCheck &&
      hasKeydownListener &&
      removesKeydownListener
    ) {
      dialogChecksPassed += 1;
      pass();
    } else {
      fail(
        `[A11y/Dialog] ${dialog.relPath} (${dialog.name}) incomplete dialog accessibility (role="dialog"=${String(hasRoleDialog)}, Escape=${String(hasEscapeCheck)}, addListener=${String(hasKeydownListener)}, removeListener=${String(removesKeydownListener)})`
      );
    }
  }
  metrics.dialogsVerified = `${dialogChecksPassed}/${REQUIRED_DIALOG_FILES.length}`;

  // 4b. CraftComparisonSlider ARIA slider & keyboard arrow navigation
  const sliderPath = 'src/components/showbible/CraftComparisonSlider.tsx';
  if (fs.existsSync(path.join(repoRoot, sliderPath))) {
    const code = getNoComments(sliderPath);
    const hasRoleSlider = /\brole\s*=\s*["']slider["']/.test(code);
    const hasMin = /\baria-valuemin\b/.test(code);
    const hasMax = /\baria-valuemax\b/.test(code);
    const hasNow = /\baria-valuenow\b/.test(code);
    const hasArrowLeft = /['"]ArrowLeft['"]/.test(code);
    const hasArrowRight = /['"]ArrowRight['"]/.test(code);
    const hasOnKeyDown = /\bonKeyDown\s*=/.test(code);

    if (
      hasRoleSlider &&
      hasMin &&
      hasMax &&
      hasNow &&
      hasArrowLeft &&
      hasArrowRight &&
      hasOnKeyDown
    ) {
      pass();
    } else {
      fail(
        `[A11y/Slider] ${sliderPath}: missing slider ARIA or keyboard arrow navigation (role=${String(hasRoleSlider)}, min=${String(hasMin)}, max=${String(hasMax)}, now=${String(hasNow)}, ArrowLeft=${String(hasArrowLeft)}, ArrowRight=${String(hasArrowRight)}, onKeyDown=${String(hasOnKeyDown)})`
      );
    }
  } else {
    fail(`[A11y/Slider] Missing ${sliderPath}`);
  }

  // 4c. Audit all other role="slider" elements across src/ for element-level onKeyDown & ARIA bounds
  const otherSliderIssues: string[] = [];
  for (const relPath of relFiles) {
    if (!relPath.endsWith('.tsx')) continue;
    const code = getNoComments(relPath);
    const sliderTags = extractOpeningTagByRole(code, 'slider');
    for (const tag of sliderTags) {
      const missing: string[] = [];
      if (!/\baria-valuemin\b/.test(tag.tagText)) missing.push('aria-valuemin');
      if (!/\baria-valuemax\b/.test(tag.tagText)) missing.push('aria-valuemax');
      if (!/\baria-valuenow\b/.test(tag.tagText)) missing.push('aria-valuenow');
      if (!/\bonKeyDown\s*=/.test(tag.tagText)) missing.push('onKeyDown');
      if (missing.length > 0) {
        otherSliderIssues.push(
          `${relPath}:${tag.line} role="slider" element missing ${missing.join(', ')}`
        );
      }
    }
  }
  if (otherSliderIssues.length === 0) {
    pass();
  } else {
    for (const issue of otherSliderIssues) {
      fail(`[A11y/Slider] ${issue}`);
    }
  }

  // 4d. Mobile zero-overflow bare CSS `grid` scan in maker/ & finishing/
  const gridScanDirs = [
    path.join(srcRoot, 'components', 'maker'),
    path.join(srcRoot, 'components', 'studio', 'forge', 'finishing'),
  ];
  const bareGridHits: string[] = [];
  let gridFilesScanned = 0;

  for (const dirAbs of gridScanDirs) {
    const files = walkFiles(dirAbs, SOURCE_EXTENSIONS);
    for (const fileAbs of files) {
      gridFilesScanned += 1;
      const relPath = toPosixRel(repoRoot, fileAbs);
      const code = getNoComments(relPath);
      if (fileAbs.endsWith('.tsx')) {
        const classEntries = extractClassStringsFromTsx(code);
        for (const entry of classEntries) {
          if (hasBareGridWithoutMobileCols(entry.classValue)) {
            bareGridHits.push(
              `${relPath}:${entry.line} bare 'grid' lacking grid-cols-1/2/3/4/inline-grid (className="${entry.classValue.trim()}")`
            );
          }
        }
      } else if (fileAbs.endsWith('.css')) {
        const displayGridHits = findMatchingLines(code, /display\s*:\s*grid\b/i);
        for (const hit of displayGridHits) {
          bareGridHits.push(
            `${relPath}:${hit.line} CSS 'display: grid' requires manual mobile column review`
          );
        }
      }
    }
  }

  metrics.gridFilesScanned = gridFilesScanned;
  metrics.bareGridViolations = bareGridHits.length;

  if (bareGridHits.length === 0) {
    pass();
  } else {
    for (const hit of bareGridHits) {
      fail(`[Mobile/GridOverflow] ${hit}`);
    }
  }

  // ---------------------------------------------------------------------------
  // 5. Odin App Atlas Route Coverage Zero-Drift Check
  // ---------------------------------------------------------------------------
  const appRoot = path.join(srcRoot, 'app');
  const discoveredPageFiles = walkFiles(appRoot, CODE_EXTENSIONS).filter(
    (absPath) => path.basename(absPath) === 'page.tsx'
  );
  const discoveredRoutesSet = new Set<string>();
  let skippedDiagnosticPages = 0;

  for (const pageAbs of discoveredPageFiles) {
    const relFromApp = path.relative(appRoot, pageAbs).split(path.sep);
    const dirSegments = relFromApp.slice(0, -1);
    const isDiagnosticRoute = dirSegments.some((segment) => {
      const lower = segment.toLowerCase();
      return segment.startsWith('_') || lower.startsWith('%5f');
    });
    if (isDiagnosticRoute) {
      skippedDiagnosticPages += 1;
      continue;
    }
    const cleanSegments = dirSegments.filter(
      (segment) => !(segment.startsWith('(') && segment.endsWith(')'))
    );
    const routePattern =
      cleanSegments.length === 0 ? '/' : `/${cleanSegments.join('/')}`;
    discoveredRoutesSet.add(routePattern);
  }

  const discoveredRoutes = Array.from(discoveredRoutesSet).sort();
  let coveredRoutes = 0;
  const routeDriftHits: string[] = [];

  for (const routePattern of discoveredRoutes) {
    if (Object.prototype.hasOwnProperty.call(ODIN_APP_ROUTE_OPERATIONS, routePattern)) {
      const opDoc = ODIN_APP_ROUTE_OPERATIONS[routePattern];
      if (opDoc.mobileSteps.length > 0 && opDoc.desktopSteps.length > 0) {
        coveredRoutes += 1;
      } else {
        routeDriftHits.push(
          `${routePattern} is registered in ODIN_APP_ROUTE_OPERATIONS but is missing mobileSteps or desktopSteps`
        );
      }
      continue;
    }

    if (Object.prototype.hasOwnProperty.call(ODIN_ROUTE_REDIRECT_ALIASES, routePattern)) {
      const aliasTarget = ODIN_ROUTE_REDIRECT_ALIASES[routePattern];
      if (Object.prototype.hasOwnProperty.call(ODIN_APP_ROUTE_OPERATIONS, aliasTarget)) {
        coveredRoutes += 1;
      } else {
        routeDriftHits.push(
          `${routePattern} redirect alias target '${aliasTarget}' does not exist in ODIN_APP_ROUTE_OPERATIONS`
        );
      }
      continue;
    }

    routeDriftHits.push(
      `${routePattern} is missing from ODIN_APP_ROUTE_OPERATIONS and ODIN_ROUTE_REDIRECT_ALIASES`
    );
  }

  metrics.odinAppRoutesCovered = `${coveredRoutes}/${discoveredRoutes.length}`;
  metrics.odinDiagnosticPagesSkipped = skippedDiagnosticPages;

  if (routeDriftHits.length === 0) {
    pass();
  } else {
    for (const hit of routeDriftHits) {
      fail(`[OdinAtlas/RouteDrift] ${hit}`);
    }
  }

  // ---------------------------------------------------------------------------
  // 6. MIGRATION_0020_SQL Byte-Identity Check (disk SQL vs Curator Copy constant)
  // ---------------------------------------------------------------------------
  const migration0020RelPath =
    'supabase/migrations/0020_odin_global_kb_and_project_vaults.sql';
  const migration0020AbsPath = path.join(repoRoot, migration0020RelPath);

  if (!fs.existsSync(migration0020AbsPath)) {
    metrics.migration0020SqlByteIdentity = 'missing';
    fail(`[OdinAtlas/Migration0020Drift] Missing ${migration0020RelPath}`);
  } else {
    const diskSql = fs.readFileSync(migration0020AbsPath, 'utf8');
    const diskBytes = Buffer.byteLength(diskSql, 'utf8');
    const constBytes = Buffer.byteLength(MIGRATION_0020_SQL, 'utf8');
    metrics.migration0020SqlBytes = diskBytes;

    if (diskSql === MIGRATION_0020_SQL) {
      metrics.migration0020SqlByteIdentity = 'exact';
      pass();
    } else {
      metrics.migration0020SqlByteIdentity = 'drift';
      const diskLines = diskSql.split('\n');
      const constLines = MIGRATION_0020_SQL.split('\n');
      let firstDiffLine = 1;
      const maxLines = Math.max(diskLines.length, constLines.length);
      for (let i = 0; i < maxLines; i += 1) {
        if (diskLines[i] !== constLines[i]) {
          firstDiffLine = i + 1;
          break;
        }
      }
      fail(
        `[OdinAtlas/Migration0020Drift] ${migration0020RelPath} (${diskBytes}B) differs from MIGRATION_0020_SQL (${constBytes}B) starting at line ${firstDiffLine}`
      );
    }
  }

  return {
    suite: 'static-design-a11y-audit',
    passed,
    failed,
    metrics,
    bugsFound,
  };
}
