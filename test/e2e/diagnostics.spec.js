// Settings page: Debug logging tick box and Copy diagnostics.
const { test, expect, storage, setModules, waitForStorage } = require('./fixtures');

test.describe('diagnostics', () => {
  test('Debug logging is a tick box that is saved', async ({ context, sw, extensionId }) => {
    const p = await context.newPage();
    await p.goto(`chrome-extension://${extensionId}/options.html`);
    const box = p.getByLabel('Debug logging');
    await expect(box).not.toBeChecked();
    await box.check();
    await waitForStorage(sw, (all) => all.debugLogging === true);
    await p.reload();
    await expect(p.getByLabel('Debug logging')).toBeChecked();
    await p.getByLabel('Debug logging').uncheck();
    await waitForStorage(sw, (all) => all.debugLogging === false);
  });

  test('Copy diagnostics shows the versions, modules, permissions and the errors, and nothing private', async ({ context, sw, extensionId }) => {
    await setModules(sw, { paste: true, capsule: true });
    // A failure whose text carries an address with a path and a query: the list must keep the site only.
    await sw.evaluate(() => {
      self.PageNotesLog.logger('e2e').error('could not read https://private.example/inbox/secret-thread?token=abc', new Error('failed on https://private.example/inbox/secret-thread?token=abc'));
    });
    await waitForStorage(sw, (all) => (all['diag:errors'] || []).length >= 1);
    const p = await context.newPage();
    await p.goto(`chrome-extension://${extensionId}/options.html`);
    await p.getByRole('button', { name: 'Copy diagnostics' }).click();
    const out = p.getByLabel('Diagnostics');
    await expect(out).toBeVisible();
    const text = await out.inputValue();
    const d = JSON.parse(text);
    expect(d.extension).toBe(require('../../manifest.json').version);
    expect(d.chrome).toMatch(/^\d+\./);
    expect(d.modulesOn.sort()).toEqual(['capsule', 'paste']);
    expect(d.permissions.permissions).toContain('storage');
    expect(d.errors.length).toBeGreaterThanOrEqual(1);
    const mine = d.errors.find((e) => e.ctx === 'e2e');
    expect(mine).toMatchObject({ level: 'error', v: d.extension });
    expect(mine.msg).toBe('could not read https://private.example');
    expect(mine.err).toBe('Error: failed on https://private.example');
    expect(text).not.toMatch(/secret-thread|token=abc/);
  });

  test('Delete all notes also clears the error list', async ({ context, sw, extensionId }) => {
    await sw.evaluate(() => { self.PageNotesLog.logger('e2e').warn('something odd'); });
    await waitForStorage(sw, (all) => (all['diag:errors'] || []).length >= 1);
    const p = await context.newPage();
    p.on('dialog', (d) => d.accept());
    await p.goto(`chrome-extension://${extensionId}/options.html`);
    await p.getByRole('button', { name: 'Delete all notes' }).click();
    await waitForStorage(sw, (all) => !('diag:errors' in all));
    expect(await storage(sw, 'diag:')).toEqual({});
  });
});
