import { expect, type Page } from '@playwright/test';

let characters = 0;

/** Logs in through the fake provider and creates a character, as a new person would. */
export async function enterAsNewcomer(page: Page, address: string, name?: string): Promise<string> {
  const chosen = name ?? `Visitante ${++characters}`;
  await page.goto(address);
  await page.getByRole('link', { name: 'Entrar com GitHub' }).click();
  await page.getByLabel('Nome do seu personagem').fill(chosen);
  await page.getByRole('button', { name: 'Criar personagem' }).click();
  await expect(page.getByText('Conectado', { exact: true })).toBeVisible({ timeout: 30_000 });
  return chosen;
}
