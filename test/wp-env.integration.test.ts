// Exercises real wp-env setup and both database snapshots on an owned disposable site, without agents.
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm, access } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { run } from '../src/process.ts';
import { startRunOn } from '../src/hooks/run-on-site.ts';
import { createWpEnvSite } from '../src/sites/wp-env.ts';

test('wp-env preserves configured plugins and restores the complete database', {
  skip: process.env.WP_ABILITY_EVALS_DOCKER !== '1', timeout: 900_000,
}, async (t) => {
  const projectDir = await mkdtemp(join(tmpdir(), 'site-notes-'));
  const listener = createServer();
  await new Promise<void>(resolve => listener.listen(0, '127.0.0.1', resolve));
  const port = (listener.address() as { port: number }).port;
  await new Promise<void>(resolve => listener.close(() => resolve()));
  await mkdir(join(projectDir, 'site-notes'));
  await mkdir(join(projectDir, 'site-setup'));
  await mkdir(join(projectDir, 'related-notes'));
  await writeFile(join(projectDir, 'site-setup/site-setup.php'), `<?php
/* Plugin Name: Site Setup */
register_activation_hook(__FILE__, function () { echo 'Site setup completed.'; });
`);
  await writeFile(join(projectDir, 'related-notes/related-notes.php'), `<?php
/* Plugin Name: Related Notes */
register_activation_hook(__FILE__, function () { if (!apply_filters('site_notes_available', false)) WP_CLI::error('Site Notes must initialize first'); });
`);
  await mkdir(join(projectDir, 'dormant'));
  await writeFile(join(projectDir, 'site-notes/site-notes.php'), `<?php
/* Plugin Name: Site Notes */
register_activation_hook(__FILE__, function () { update_option('site_notes_activations', 1 + (int) get_option('site_notes_activations', 0)); echo 'Site notes completed.'; });
add_action('init', function () { add_filter('site_notes_available', '__return_true'); });
`);
  await writeFile(join(projectDir, 'dormant/dormant.php'), '<?php /* Plugin Name: Dormant */');
  const context = { name: 'local', projectDir, workDir: join(projectDir, 'site'), entityTypes: [], file: {
    kind: 'wp-env', packs: [], wpEnv: {
      core: 'WordPress/WordPress#7.1.4', phpVersion: '8.3', port, testsEnvironment: false,
      plugins: ['https://downloads.wordpress.org/plugin/mcp-adapter.0.7.2.zip', './site-setup', './site-notes', './related-notes', resolve('wp-plugins/abilities-as-tools')],
      mappings: { 'wp-content/plugins/dormant': './dormant' },
      lifecycleScripts: { afterReset: 'echo completed >> after-reset.log; echo Site setup script completed' },
    },
  } };
  const site = createWpEnvSite(context);
  t.after(async () => { await site.remove(); await rm(projectDir, { recursive: true, force: true }); });
  let server = await site.start();
  await t.test('configured helpers load; unrelated installed plugins stay inactive', async () => {
    const result = JSON.parse(await site.wp(['eval', `echo wp_json_encode(array(
      'notes' => apply_filters('site_notes_available', false),
      'activations' => get_option('site_notes_activations'),
      'tools' => function_exists('abilities_as_tools_server_config'),
      'dormant' => is_plugin_active('dormant/dormant.php')
    ));`]));
    assert.deepEqual(result, { notes: true, activations: '1', tools: true, dormant: false });
  });
  await startRunOn(site, { beforeRun: [async () => {
    await site.wp(['eval', `global $wpdb; $wpdb->query('CREATE TABLE site_records (id INT PRIMARY KEY, label VARCHAR(50))'); $wpdb->query("INSERT INTO site_records VALUES (1, 'saved')"); update_option('saved_state', 'marked'); update_option('saved_post', wp_insert_post(array('post_title' => 'Summer sale', 'post_status' => 'draft')));`]);
    await site.wp(['db', 'query', "CREATE PROCEDURE saved_label() SELECT 'saved'; CREATE FUNCTION saved_value() RETURNS INT DETERMINISTIC RETURN 7; CREATE EVENT saved_event ON SCHEDULE EVERY 1 DAY DISABLE DO SELECT 1;"]);
  }] }, { startedAt: new Date().toISOString(), site: 'local', agents: [], trialsPerScenario: 1 });
  for (let cycle = 1; cycle <= 2; cycle++) {
    await site.wp(['eval', `global $wpdb; $wpdb->query("UPDATE site_records SET label = 'changed'"); $wpdb->query('CREATE TABLE later_records (id INT PRIMARY KEY)'); $wpdb->query('CREATE VIEW later_view AS SELECT id FROM later_records'); update_option('saved_state', 'changed'); wp_update_post(array('ID' => get_option('saved_post'), 'post_title' => 'Changed'));`]);
    await site.wp(['db', 'query', 'CREATE PROCEDURE later_label() SELECT 2; CREATE EVENT later_event ON SCHEDULE EVERY 1 DAY DISABLE DO SELECT 2;']);
    await site.reset();
    await t.test(`reset ${cycle} removes later tables/views and restores saved rows`, async () => {
      const result = JSON.parse(await site.wp(['eval', `global $wpdb; echo wp_json_encode(array('tables' => $wpdb->get_col("SHOW TABLES LIKE 'later_%'"), 'label' => $wpdb->get_var('SELECT label FROM site_records'), 'state' => get_option('saved_state'), 'post' => get_post(get_option('saved_post'))->post_title));`]));
      assert.deepEqual(result, { tables: [], label: 'saved', state: 'marked', post: 'Summer sale' });
    });
    await t.test(`reset ${cycle} preserves saved routines/events and removes later ones`, async () => {
      assert.equal(await site.wp(['db', 'query', "SELECT COUNT(*) FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA = DATABASE() AND ROUTINE_NAME IN ('saved_label', 'saved_value');", '--skip-column-names']), '2');
      assert.equal(await site.wp(['db', 'query', 'SELECT saved_value(); CALL saved_label();', '--skip-column-names']), '7\nsaved');
      assert.equal(await site.wp(['db', 'query', "SELECT STATUS, EVENT_DEFINITION FROM information_schema.EVENTS WHERE EVENT_SCHEMA = DATABASE() AND EVENT_NAME = 'saved_event';", '--skip-column-names']), 'DISABLED\tSELECT 1');
      assert.equal(await site.wp(['db', 'query', "SELECT COUNT(*) FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA = DATABASE() AND ROUTINE_NAME = 'later_label'; SELECT COUNT(*) FROM information_schema.EVENTS WHERE EVENT_SCHEMA = DATABASE() AND EVENT_NAME = 'later_event';", '--skip-column-names']), '0\n0');
    });
    await checkMcp();
    // Leave the next cycle independent when proving the pre-fix failure.
    await site.wp(['db', 'query', 'DROP VIEW IF EXISTS later_view; DROP TABLE IF EXISTS later_records; DROP PROCEDURE IF EXISTS later_label; DROP EVENT IF EXISTS later_event;']);
  }
  await site.start();
  await t.test('a subsequent start removes tables created by before-run hooks', async () => {
    assert.equal(await site.wp(['db', 'query', "SHOW TABLES LIKE 'site_records';", '--skip-column-names']), '');
    assert.equal(await site.wp(['db', 'query', "SELECT COUNT(*) FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA = DATABASE(); SELECT COUNT(*) FROM information_schema.EVENTS WHERE EVENT_SCHEMA = DATABASE();", '--skip-column-names']), '0\n0');
    assert.equal(await site.wp(['eval', "echo apply_filters('site_notes_available', false) ? 'ready' : 'missing';"]), 'ready');
  });
  async function checkMcp() {
    const headers: Record<string, string> = { ...server.headers, 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
    const request = (method: string, id: number, params: object) => fetch(server.url, { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id, method, params }), signal: AbortSignal.timeout(30_000) });
    const response = await request('initialize', 1, { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'site-notes', version: '1' } });
    assert.equal(response.status, 200, 'the saved MCP sign-in must still work');
    await response.text();
    headers['Mcp-Session-Id'] = response.headers.get('mcp-session-id')!;
    const listed = await request('tools/list', 2, {});
    const reply = await listed.json() as { result: { tools: { name: string }[] } };
    assert.ok(reply.result.tools.some(tool => tool.name === 'core-get-site-info'));
  }
  await checkMcp();
  assert.equal((await readFile(join(context.workDir, 'after-reset.log'), 'utf8')).trim(), 'completed');
  await t.test('both a site and another process reserve their port', async () => {
    const collision = createWpEnvSite({ ...context, name: 'collision', workDir: join(projectDir, 'collision') });
    await assert.rejects(collision.start(), /is in use by the WordPress site/);
    const held = createServer();
    await new Promise<void>(resolve => held.listen(0, '127.0.0.1', resolve));
    try {
      const heldPort = (held.address() as { port: number }).port;
      const other = createWpEnvSite({ ...context, name: 'held', workDir: join(projectDir, 'held'), file: { ...context.file, wpEnv: { ...context.file.wpEnv, port: heldPort } } });
      await assert.rejects(other.start(), /another program/);
    } finally { await new Promise<void>(resolve => held.close(() => resolve())); }
  });
  await t.test('a stopped WordPress container restarts with the saved sign-in', async () => {
    const { project } = JSON.parse(await readFile(join(context.workDir, 'wp-env-project.json'), 'utf8')) as { project: string };
    const container = await run('docker', ['ps', '--filter', `label=com.docker.compose.project=${project}`, '--filter', 'label=com.docker.compose.service=wordpress', '--format', '{{.Names}}']);
    assert.ok(container && !container.includes('\n'));
    await run('docker', ['stop', container]);
    await site.start();
    await checkMcp();
  });
  await t.test('an older prepared site is rebuilt through setup', async () => {
    const saved = join(context.workDir, 'mcp-server.json');
    const metadata = JSON.parse(await readFile(saved, 'utf8')) as Record<string, unknown>;
    metadata.setupVersion = 1;
    await writeFile(saved, JSON.stringify(metadata));
    server = await site.start();
    await checkMcp();
    assert.equal(await site.wp(['eval', "echo function_exists('abilities_as_tools_server_config') ? 'ready' : 'missing';"]), 'ready');
    assert.equal((JSON.parse(await readFile(saved, 'utf8')) as { setupVersion: number }).setupVersion, 2);
  });
  await t.test('a required plugin that cannot activate prevents saving a clean state', async () => {
    const blocked = join(projectDir, 'blocked');
    await mkdir(blocked);
    await writeFile(join(blocked, 'blocked.php'), `<?php
/* Plugin Name: Site Status */
register_activation_hook(__FILE__, function () { if (file_exists(__DIR__ . '/stop')) WP_CLI::error('Site Status cannot activate'); });
`);
    const quotedMarker = "'" + join(blocked, 'stop').replaceAll("'", "'\\''") + "'";
    const failing = createWpEnvSite({ ...context, file: { ...context.file, wpEnv: {
      ...context.file.wpEnv, plugins: [...context.file.wpEnv.plugins, './blocked'],
      lifecycleScripts: { afterStart: `touch ${quotedMarker}` },
    } } });
    await assert.rejects(failing.start(), /Site Status cannot activate/);
    await assert.rejects(access(join(context.workDir, 'snapshot.sql')));
    // The known warning must not hide a plugin that remains inactive.
    await rm(join(blocked, 'stop'));
    await writeFile(join(blocked, 'blocked.php'), `<?php
/* Plugin Name: Site Status */
register_activation_hook(__FILE__, function () {
  if (file_exists(__DIR__ . '/stop')) {
    WP_CLI::warning('Failed to activate plugin. The plugin generated unexpected output.');
    WP_CLI::error('Site Status cannot activate');
  }
});
`);
    await assert.rejects(failing.start(), /plugin is-active blocked/);
    await assert.rejects(access(join(context.workDir, 'snapshot.sql')));
  });
  await t.test('afterReset failures stop setup before a clean state is saved', async () => {
    const failing = createWpEnvSite({ ...context, file: { ...context.file, wpEnv: {
      ...context.file.wpEnv, lifecycleScripts: { afterReset: 'exit 17' },
    } } });
    await assert.rejects(failing.start(), /afterReset.*exit code 17/);
    await assert.rejects(access(join(context.workDir, 'snapshot.sql')));
  });

});
