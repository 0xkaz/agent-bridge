import { test, expect } from '@playwright/test';

test('invalid invitation token shows an error', async ({ page }) => {
  await page.goto('/#/invitations/invtok_does_not_exist');

  await expect(page.getByText('Invitation not found or expired')).toBeVisible();
});

test('public invitation API returns 404 for an unknown token', async ({ request }) => {
  const res = await request.get('/api/invitations/invtok_does_not_exist');

  expect(res.status()).toBe(404);
  const body = await res.json();
  expect(body).toHaveProperty('error');
});
