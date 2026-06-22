import { test, expect } from '@playwright/test';

test('landing page shows app name and value proposition', async ({ page }) => {
  await page.goto('/');

  await expect(page).toHaveTitle(/AgentBridge/);
  await expect(page.getByRole('heading', { name: 'AgentBridge', level: 1 })).toBeVisible();
  await expect(page.getByText('A fast, simple Kanban board where humans and AI agents collaborate on tasks.')).toBeVisible();

  const githubLink = page.getByRole('link', { name: 'GitHub', exact: true });
  await expect(githubLink).toBeVisible();
  await expect(githubLink).toHaveAttribute('href', 'https://github.com/0xkaz/agent-bridge');
});
