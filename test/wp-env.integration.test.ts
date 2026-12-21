// Exercises real wp-env setup and both database snapshots on an owned disposable site, without agents.
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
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
  await mkdir(join(projectDir, 'dormant'));
  await writeFile(join(projectDir, 'site-notes/site-notes.php'), `<?php
/* Plugin Name: Site Notes */
register_activation_hook(__FILE__, function () { update_option('site_notes_activations', 1 + (int) get_option('site_notes_activations', 0)); });
add_filter('site_notes_available', '__return_true');
`);
  await writeFile(join(projectDir, 'dormant/dormant.php'), '<?php /* Plugin Name: Dormant */');
  const site = createWpEnvSite({ name: 'local', projectDir, workDir: join(projectDir, 'site'), entityTypes: [], file: {
    kind: 'wp-env', packs: [], wpEnv: {
      core: 'WordPress/WordPress#7.1.4', phpVersion: '8.3', port, testsEnvironment: false,
      plugins: ['https://downloads.wordpress.org/plugin/mcp-adapter.0.7.2.zip', resolve('wp-plugins/abilities-as-tools'), './site-notes'],
      mappings: { 'wp-content/plugins/dormant': './dormant' },
    },
  } });
  t.after(async () => { await site.stop(); await site.remove(); await rm(projectDir, { recursive: true, force: true }); });
  const server = await site.start();
  await t.test('configured helpers load; unrelated installed plugins stay inactive', async () => {
    const result = JSON.parse(await site.wp(['eval', `echo wp_json_encode(array(
      'notes' => apply_filters('site_notes_available', false),
      'activations' => get_option('site_notes_activations'),
      'tools' => function_exists('abilities_as_tools_server_config'),
      'dormant' => is_plugin_active('dormant/dormant.php')
    ));`]));
    assert.deepEqual(result, { notes: true, activations: '1', tools: true, dormant: false });
  });
  await site.wp(['eval', `global $wpdb; $wpdb->query('CREATE TABLE site_records (id INT PRIMARY KEY, label VARCHAR(50))'); $wpdb->query("INSERT INTO site_records VALUES (1, 'saved')"); update_option('saved_state', 'marked');`]);
  await site.markStart();
  for (let cycle = 1; cycle <= 2; cycle++) {
    await site.wp(['eval', `global $wpdb; $wpdb->query("UPDATE site_records SET label = 'changed'"); $wpdb->query('CREATE TABLE later_records (id INT PRIMARY KEY)'); $wpdb->query('CREATE VIEW later_view AS SELECT id FROM later_records'); update_option('saved_state', 'changed');`]);
    await site.reset();
    await t.test(`reset ${cycle} removes later tables/views and restores saved rows`, async () => {
      const result = JSON.parse(await site.wp(['eval', `global $wpdb; echo wp_json_encode(array('tables' => $wpdb->get_col("SHOW TABLES LIKE 'later_%'"), 'label' => $wpdb->get_var('SELECT label FROM site_records'), 'state' => get_option('saved_state')));`]));
      assert.deepEqual(result, { tables: [], label: 'saved', state: 'marked' });
    });
    // Leave the next cycle independent when proving the pre-fix failure.
    await site.wp(['db', 'query', 'DROP VIEW IF EXISTS later_view; DROP TABLE IF EXISTS later_records;']);
  }
  await site.start();
  await t.test('a subsequent start removes tables created by before-run hooks', async () => {
    assert.equal(await site.wp(['db', 'query', "SHOW TABLES LIKE 'site_records';", '--skip-column-names']), '');
    assert.equal(await site.wp(['eval', "echo apply_filters('site_notes_available', false) ? 'ready' : 'missing';"]), 'ready');
  });
  const response = await fetch(server.url, { method: 'POST', headers: { ...server.headers, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'site-notes', version: '1' } } }) });
  assert.equal(response.status, 200, 'the saved MCP sign-in must still work');
  await response.text();
});
