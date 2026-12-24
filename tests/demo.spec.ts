import { expect, test, type Page } from '@playwright/test';

/** Deploys a private world from the page and waits for it to be readable. */
async function createSandbox(page: Page, clock: '1 minute' | '3 minutes') {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  await page.goto('/');
  await page.getByLabel('How long should an unconfirmed recall last?').selectOption({
    label: `${clock} (demo clock)`,
  });
  await page.getByRole('button', { name: 'Create my sandbox' }).click();
  await expect(page.getByTestId('vaultTagged')).toBeVisible({ timeout: 180_000 });
  await expect(page.getByText('Short demo clock.')).toBeVisible();
  return problems;
}

function vault(page: Page, name: 'vaultBroken' | 'vaultFixed' | 'vaultTagged') {
  const card = page.getByTestId(name);
  return {
    verdict: card.getByTestId('verdict'),
    saved: card.getByTestId('saved'),
    outcome: card.getByRole('status'),
    deposit: () => card.getByRole('button', { name: 'Deposit 10 XLM' }).click(),
    steal: () => card.getByRole('button', { name: 'Try to steal it' }).click(),
    moveTag: (to: 'v1' | 'v2') => card.getByRole('button', { name: `Move tag to ${to}` }).click(),
  };
}

test('one recall stops the app on chain, and only for those who listen', async ({ page }) => {
  const problems = await createSandbox(page, '3 minutes');
  const v1 = vault(page, 'vaultBroken');
  const v2 = vault(page, 'vaultFixed');
  const tagged = vault(page, 'vaultTagged');
  const notice = page.getByTestId('notice-v1 code');

  await test.step('before: the deposit works, and the bug is real', async () => {
    await expect(v1.verdict).toHaveText('SAFE');
    await v1.deposit();
    await expect(v1.outcome).toContainText('Deposited 10 XLM');
    await expect(v1.saved).toHaveText('10 XLM');
    await v1.steal();
    await expect(v1.outcome).toContainText('The bug is real');
    await expect(v1.saved).toHaveText('0 XLM');
  });

  await test.step('one reporter files', async () => {
    await page.getByRole('button', { name: 'File recall (locks 100 XLM)' }).click();
    await expect(notice.getByTestId('state')).toContainText('UNCONFIRMED');
    await expect(notice.getByTestId('bond')).toHaveText('Bond of 100 XLM is locked.');
    await expect(v1.verdict).toHaveText('RECALLED');
    await expect(tagged.verdict).toHaveText('RECALLED');
    await expect(v2.verdict).toHaveText('SAFE');
  });

  await test.step('the next deposit is refused on chain; the fixed vault still works', async () => {
    await v1.deposit();
    await expect(v1.outcome).toContainText('Refused on chain');
    // The refusal carries its transaction: an explorer link, or the bare id on a private network.
    await expect(
      v1.outcome.locator(
        process.env.VITE_NETWORK === 'local' ? 'code[title]' : 'a[href*="/testnet/tx/"]',
      ),
    ).toBeAttached();
    await expect(v1.saved).toHaveText('0 XLM');
    await v2.deposit();
    await expect(v2.outcome).toContainText('Deposited 10 XLM');
    await v2.steal();
    await expect(v2.outcome).toContainText('The stranger is stopped');
    await expect(v2.saved).toHaveText('10 XLM');
  });

  await test.step('a second reporter confirms and the bond goes back', async () => {
    await page.getByRole('radio', { name: 'Ben' }).click();
    await page.getByRole('button', { name: 'Confirm as Ben' }).click();
    await expect(notice.getByTestId('state')).toHaveText('CONFIRMED');
    await expect(notice.getByTestId('bond')).toHaveText('Bond returned to Ana.');
  });

  await test.step('the recall follows the code behind a shared tag', async () => {
    await tagged.deposit();
    await expect(tagged.outcome).toContainText('Refused on chain');
    await tagged.moveTag('v2');
    await expect(tagged.verdict).toHaveText('SAFE');
    await tagged.deposit();
    await expect(tagged.outcome).toContainText('Deposited 10 XLM');
  });

  await test.step('each app chooses whom it listens to', async () => {
    const listening = page.getByRole('group', { name: 'This app listens to' });
    await listening.getByLabel('Ana').click();
    await expect(listening.getByLabel('Ana')).not.toBeChecked();
    await expect(v1.verdict).toHaveText('RECALLED'); // Ben signed it too
    await listening.getByLabel('Ben').click();
    await expect(v1.verdict).toHaveText('SAFE');
    await v1.deposit();
    await expect(v1.outcome).toContainText('Deposited 10 XLM');
  });

  await test.step('the sandbox survives a reload', async () => {
    await page.reload();
    await expect(notice.getByTestId('state')).toHaveText('CONFIRMED');
  });
  expect(problems).toEqual([]);
});

test('an unconfirmed recall lapses and costs the reporter the bond', async ({ page }) => {
  const problems = await createSandbox(page, '1 minute');
  const v1 = vault(page, 'vaultBroken');
  const notice = page.getByTestId('notice-v1 code');

  await page.getByRole('button', { name: 'File recall (locks 100 XLM)' }).click();
  await expect(v1.verdict).toHaveText('RECALLED');

  await expect(notice.getByTestId('state')).toHaveText('LAPSED', { timeout: 120_000 });
  await expect(notice.getByTestId('bond')).toContainText('Ana lost the 100 XLM bond');
  await expect(v1.verdict).toHaveText('SAFE');
  await expect(page.getByRole('button', { name: /Confirm as/ })).toHaveCount(0);
  await v1.deposit();
  await expect(v1.outcome).toContainText('Deposited 10 XLM');
  expect(problems).toEqual([]);
});

test('anyone can ask a list about a contract without keys', async ({ page }) => {
  await page.goto('/#developers');
  const answer = page.getByTestId('answer');
  await page.getByRole('button', { name: 'Check', exact: true }).click();
  await expect(answer).toContainText('RECALLED');
  await expect(answer).toContainText('withdraw does not require the owner to sign');

  await page.getByLabel('Reporters you listen to').fill('');
  await page.getByRole('button', { name: 'Check', exact: true }).click();
  await expect(answer).toContainText('SAFE');

  await page.getByLabel('Contract you are about to use').fill('not a contract');
  await page.getByRole('button', { name: 'Check', exact: true }).click();
  await expect(page.getByText('contract ids: 56 characters')).toBeVisible();
});

test('the recorded run links every transaction to the explorer', async ({ page }) => {
  test.skip(process.env.VITE_NETWORK === 'local', 'the recording is of testnet');
  await page.goto('/');
  await page.getByRole('link', { name: 'Recorded run' }).click();
  const links = page.locator('a[href*="stellar.expert/explorer/testnet/tx/"]');
  await expect.poll(() => links.count()).toBeGreaterThanOrEqual(10);
  await expect(page.getByRole('cell', { name: 'Refused' }).first()).toBeVisible();
});
