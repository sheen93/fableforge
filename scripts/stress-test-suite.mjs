import { readFileSync, existsSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const ts = require('typescript');

const REPO_ROOT = process.cwd();
const SRC_ROOT = path.join(REPO_ROOT, 'src');

const ALL_TABLES_0001_0008 = [
  'creators',
  'creator_claim_tokens',
  'series',
  'episodes',
  'show_bibles',
  'workflow_packs',
  'affiliate_clicks',
  'viewer_saved_stacks',
  'user_library_items',
  'watch_progress',
  'series_ratings',
  'maker_toolkit_items',
  'canon_bounties',
  'canon_bounty_submissions',
  'forge_world_assets',
  'forge_episode_plans',
  'forge_shot_cards',
  'forge_shot_takes',
  'forge_odin_directives',
  'maker_provider_connections',
  'episode_xray_cues',
  'maker_comfy_workflows',
  'forge_finishing_profiles',
  'series_craft_comparisons',
];

const CREATOR_0003_COLUMNS = [
  'profile_class',
  'maker_level',
  'maker_badge_active',
  'maker_criteria_exempt',
  'studio_bridge_eligible',
  'curator_notes',
  'last_maker_activity_at',
];

const moduleCache = new Map();

function resolveLocalModule(specifier, fromFile) {
  let candidateBase = null;
  if (specifier.startsWith('@/')) {
    candidateBase = path.join(SRC_ROOT, specifier.slice(2));
  } else if (specifier.startsWith('./') || specifier.startsWith('../')) {
    candidateBase = path.resolve(path.dirname(fromFile), specifier);
  } else {
    return null;
  }

  const candidates = [
    candidateBase,
    `${candidateBase}.ts`,
    `${candidateBase}.tsx`,
    `${candidateBase}.js`,
    `${candidateBase}.mjs`,
    path.join(candidateBase, 'index.ts'),
    path.join(candidateBase, 'index.tsx'),
    path.join(candidateBase, 'index.js'),
  ];

  for (const cand of candidates) {
    if (existsSync(cand) && statSync(cand).isFile()) {
      return cand;
    }
  }
  return null;
}

function loadTsModule(absPath) {
  const normalized = path.resolve(absPath);
  if (moduleCache.has(normalized)) {
    return moduleCache.get(normalized).exports;
  }

  const ext = path.extname(normalized);
  if (ext === '.json') {
    const parsed = JSON.parse(readFileSync(normalized, 'utf8'));
    moduleCache.set(normalized, { exports: parsed });
    return parsed;
  }

  const source = readFileSync(normalized, 'utf8');
  const transpiled = ts.transpileModule(source, {
    fileName: normalized,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
      allowSyntheticDefaultImports: true,
      jsx: ts.JsxEmit.ReactJSX,
      resolveJsonModule: true,
    },
  });

  const mod = { exports: {} };
  moduleCache.set(normalized, mod);

  const customRequire = (specifier) => {
    const localResolved = resolveLocalModule(specifier, normalized);
    if (localResolved) {
      return loadTsModule(localResolved);
    }
    return require(specifier);
  };

  const wrapper = `(function (exports, require, module, __filename, __dirname) {\n${transpiled.outputText}\n});`;
  const compiled = vm.runInThisContext(wrapper, { filename: normalized });
  compiled(mod.exports, customRequire, mod, normalized, path.dirname(normalized));
  return mod.exports;
}

function parseEnvLocal() {
  const envPath = path.join(REPO_ROOT, '.env.local');
  if (!existsSync(envPath)) return {};
  const out = {};
  const lines = readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

async function postgrestRequest({ baseUrl, serviceKey, pathAndQuery, method = 'GET', body, prefer }) {
  const headers = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    Accept: 'application/json',
  };
  if (prefer) {
    headers.Prefer = prefer;
  }
  const init = { method, headers };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  return fetch(`${baseUrl.replace(/\/+$/, '')}/rest/v1/${pathAndQuery}`, init);
}

async function runSupabaseHealthSuite(env, withLiveCascade) {
  const baseUrl = env.NEXT_PUBLIC_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const anonKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';

  const bugsFound = [];
  const metrics = {};
  let passed = 0;
  let failed = 0;

  if (!baseUrl || !serviceKey) {
    return {
      suite: 'live-supabase-0001-0008',
      passed: 0,
      failed: 0,
      metrics: { skipped: 'missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY' },
      bugsFound: [],
    };
  }

  let tablesOk = 0;
  const tableCounts = {};
  for (const table of ALL_TABLES_0001_0008) {
    try {
      const res = await postgrestRequest({
        baseUrl,
        serviceKey,
        pathAndQuery: `${table}?select=*&limit=1`,
        prefer: 'count=exact',
      });
      if (res.status === 200 || res.status === 206) {
        tablesOk += 1;
        passed += 1;
        const range = res.headers.get('content-range') || '';
        const match = /\/(\d+|\*)$/.exec(range);
        tableCounts[table] = match ? match[1] : '?';
      } else {
        failed += 1;
        bugsFound.push(`[DB-TABLE] Table '${table}' returned HTTP ${res.status}`);
      }
    } catch (err) {
      failed += 1;
      bugsFound.push(
        `[DB-TABLE] Table '${table}' fetch error: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }
  metrics.tablesOk = `${tablesOk}/${ALL_TABLES_0001_0008.length}`;
  metrics.seriesRows = tableCounts.series ?? '?';
  metrics.episodesRows = tableCounts.episodes ?? '?';
  metrics.canonBountiesRows = tableCounts.canon_bounties ?? '?';

  // Verify 0003 columns on creators
  try {
    const colRes = await postgrestRequest({
      baseUrl,
      serviceKey,
      pathAndQuery: `creators?select=id,${CREATOR_0003_COLUMNS.join(',')}&limit=1`,
    });
    if (colRes.status === 200 || colRes.status === 206) {
      passed += 1;
      metrics.creator0003Columns = 'OK';
    } else {
      failed += 1;
      const errText = (await colRes.text()).slice(0, 200);
      bugsFound.push(`[DB-0003] creators 0003 column probe returned HTTP ${colRes.status}: ${errText}`);
    }
  } catch (err) {
    failed += 1;
    bugsFound.push(
      `[DB-0003] creators column probe failed: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  // Honest anon-key RLS diagnostic (note: local .env.local anon key may be stale/invalid)
  if (anonKey) {
    try {
      const anonRes = await fetch(`${baseUrl.replace(/\/+$/, '')}/rest/v1/creators?select=id&limit=1`, {
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${anonKey}`,
        },
      });
      if (anonRes.status === 200 || anonRes.status === 206) {
        const writeCheck = await fetch(`${baseUrl.replace(/\/+$/, '')}/rest/v1/forge_world_assets`, {
          method: 'POST',
          headers: {
            apikey: anonKey,
            Authorization: `Bearer ${anonKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({}),
        });
        if (writeCheck.status === 401 || writeCheck.status === 403) {
          passed += 1;
          metrics.localAnonRlsWriteBlock = `BLOCKED (${writeCheck.status})`;
        } else {
          failed += 1;
          bugsFound.push(`[DB-RLS] Anon POST to forge_world_assets returned unexpected HTTP ${writeCheck.status}`);
        }
      } else {
        metrics.localAnonKeyStatus = `INVALID/STALE (${anonRes.status} — skipped local RLS write probe; Vercel env uses prod key)`;
      }
    } catch (err) {
      metrics.localAnonKeyStatus = `ERR (${err instanceof Error ? err.message : String(err)})`;
    }
  }

  if (withLiveCascade) {
    const stamp = `${Date.now().toString(36)}_${Math.floor(Math.random() * 1000).toString(36)}`;
    const handle = `zz_stress_${stamp}`.slice(0, 32);
    const seriesSlug = `zz-stress-ephemeral-${stamp}`.replace(/_/g, '-');

    let creatorId = null;
    let seriesId = null;
    let episodePlanId = null;
    let shotCardId = null;
    let takeId = null;
    let xrayId = null;
    let finishingId = null;
    let craftId = null;

    const assertInsert = async (label, table, payload) => {
      const res = await postgrestRequest({
        baseUrl,
        serviceKey,
        pathAndQuery: table,
        method: 'POST',
        body: payload,
        prefer: 'return=representation',
      });
      if (!res.ok) {
        const txt = (await res.text()).slice(0, 260);
        throw new Error(`Wave 4 insert into ${label} failed (${res.status}): ${txt}`);
      }
      const rows = await res.json();
      if (!Array.isArray(rows) || !rows[0]?.id) {
        throw new Error(`Wave 4 insert into ${label} returned no row id`);
      }
      return rows[0];
    };

    try {
      const creator = await assertInsert('creators', 'creators', {
        auth_user_id: null,
        handle,
        display_name: 'Stress Ephemeral Maker',
        is_claimed: false,
      });
      creatorId = creator.id;

      const series = await assertInsert('series', 'series', {
        creator_id: creatorId,
        slug: seriesSlug,
        title: 'ZZ Stress Ephemeral Series',
        logline: 'Temporary cascade verification record removed in finally block.',
        format_type: 'serialized',
        genre_tags: ['sci-fi'],
        primary_aspect_ratio: '16:9',
        is_published: false,
      });
      seriesId = series.id;

      const epPlan = await assertInsert('forge_episode_plans', 'forge_episode_plans', {
        series_id: seriesId,
        season_number: 1,
        episode_number: 1,
        title: 'Stress Ephemeral Pilot',
        status: 'concept',
        target_duration_seconds: 120,
        target_aspect_ratio: '16:9',
      });
      episodePlanId = epPlan.id;

      const shotCard = await assertInsert('forge_shot_cards', 'forge_shot_cards', {
        episode_plan_id: episodePlanId,
        series_id: seriesId,
        shot_number: 1,
        scene_slugline: 'INT. TEST STAGE - NIGHT',
        duration_seconds: 5.0,
        visual_prompt: 'Minimal cascade verification frame.',
      });
      shotCardId = shotCard.id;

      const take = await assertInsert('forge_shot_takes', 'forge_shot_takes', {
        shot_card_id: shotCardId,
        series_id: seriesId,
        episode_plan_id: episodePlanId,
        take_number: 1,
        platform_slug: 'kling',
        execution_mode: 'launchpad',
        status: 'awaiting_external',
      });
      takeId = take.id;

      const xray = await assertInsert('episode_xray_cues', 'episode_xray_cues', {
        series_id: seriesId,
        episode_number: 1,
        shot_number: 1,
        start_seconds: 0,
        end_seconds: 5,
        scene_slugline: 'INT. TEST STAGE - NIGHT',
      });
      xrayId = xray.id;

      const finishing = await assertInsert('forge_finishing_profiles', 'forge_finishing_profiles', {
        series_id: seriesId,
        episode_plan_id: episodePlanId,
        fps: 24,
        look_preset_slug: 'kodak_2383_print',
      });
      finishingId = finishing.id;

      const craft = await assertInsert('series_craft_comparisons', 'series_craft_comparisons', {
        series_id: seriesId,
        episode_number: 1,
        shot_number: 1,
        title: 'Stress Craft Check',
        raw_gen_image_url: 'https://example.com/raw.png',
        crafted_final_image_url: 'https://example.com/crafted.png',
        human_delta_note: 'Ephemeral cascade test.',
        manual_minutes_logged: 15,
      });
      craftId = craft.id;

      passed += 1;
      metrics.cascadeChainInserted = '8/8';
    } catch (err) {
      failed += 1;
      bugsFound.push(`[DB-CASCADE] ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      if (creatorId) {
        const delRes = await postgrestRequest({
          baseUrl,
          serviceKey,
          pathAndQuery: `creators?id=eq.${encodeURIComponent(creatorId)}`,
          method: 'DELETE',
        });
        if (!delRes.ok) {
          failed += 1;
          bugsFound.push(`[DB-CASCADE] Root creator DELETE failed with HTTP ${delRes.status}`);
        } else {
          const verifySpecs = [
            ['creators', creatorId],
            ['series', seriesId],
            ['forge_episode_plans', episodePlanId],
            ['forge_shot_cards', shotCardId],
            ['forge_shot_takes', takeId],
            ['episode_xray_cues', xrayId],
            ['forge_finishing_profiles', finishingId],
            ['series_craft_comparisons', craftId],
          ];
          let leftovers = 0;
          for (const [table, rowId] of verifySpecs) {
            if (!rowId) continue;
            const checkRes = await postgrestRequest({
              baseUrl,
              serviceKey,
              pathAndQuery: `${table}?select=id&id=eq.${encodeURIComponent(rowId)}`,
            });
            const rows = checkRes.ok ? await checkRes.json() : [];
            if (Array.isArray(rows) && rows.length > 0) {
              leftovers += rows.length;
              bugsFound.push(`[DB-CASCADE] Leftover row in ${table} after creator DELETE: ${rowId}`);
              // Safety cleanup
              await postgrestRequest({
                baseUrl,
                serviceKey,
                pathAndQuery: `${table}?id=eq.${encodeURIComponent(rowId)}`,
                method: 'DELETE',
              });
            }
          }
          metrics.cascadeLeftoverRows = leftovers;
          if (leftovers === 0) {
            passed += 1;
          } else {
            failed += 1;
          }
        }
      }
    }
  }

  return {
    suite: 'live-supabase-0001-0008',
    passed,
    failed,
    metrics,
    bugsFound,
  };
}

function printSuiteResult(result) {
  const status = result.failed === 0 ? 'PASS' : 'FAIL';
  console.log(`\n=== [${status}] ${result.suite} (passed=${result.passed}, failed=${result.failed}) ===`);
  for (const [k, v] of Object.entries(result.metrics || {})) {
    console.log(`  - ${k}: ${v}`);
  }
  if (result.bugsFound && result.bugsFound.length > 0) {
    console.log(`  Findings (${result.bugsFound.length}):`);
    for (const bug of result.bugsFound) {
      console.log(`    * ${bug}`);
    }
  }
}

async function main() {
  const withLiveCascade = process.argv.includes('--with-live-cascade');
  const env = parseEnvLocal();

  const results = [];

  const engineMod = loadTsModule(path.join(REPO_ROOT, 'scripts/stress/engine-fuzz.ts'));
  results.push(await engineMod.runEngineFuzzSuite());

  const secMod = loadTsModule(path.join(REPO_ROOT, 'scripts/stress/security-idor-ssrf.ts'));
  results.push(await secMod.runSecurityIdorSsrfSuite());

  const staticMod = loadTsModule(path.join(REPO_ROOT, 'scripts/stress/static-design-a11y-audit.ts'));
  results.push(await staticMod.runStaticDesignA11ySuite());

  results.push(await runSupabaseHealthSuite(env, withLiveCascade));

  let totalPassed = 0;
  let totalFailed = 0;
  for (const r of results) {
    printSuiteResult(r);
    totalPassed += r.passed;
    totalFailed += r.failed;
  }

  console.log(`\nSUMMARY: passed=${totalPassed}, failed=${totalFailed}, suites=${results.length}`);
  if (totalFailed > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('Stress suite crashed:', err);
  process.exit(1);
});
