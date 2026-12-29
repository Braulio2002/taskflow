import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { expect } from './test.ts';

/** WCAG 2.2 AA, hasta donde una herramienta puede comprobarlo. */
export async function expectAccessible(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .analyze();
  expect(violations.map(({ id, nodes }) => [id, nodes.map(({ html }) => html)])).toEqual([]);
}

/** Cuánto se sale por los lados lo que un elemento tiene dentro, contando también las letras. */
export const spillOf = async (locator: Locator): Promise<number> =>
  locator.evaluate((element) => {
    const { left, right } = element.getBoundingClientRect();
    const content = document.createRange();
    content.selectNodeContents(element);
    const boxes = Array.from(content.getClientRects());
    return Math.ceil(Math.max(0, ...boxes.flatMap((box) => [left - box.left, box.right - right])));
  });

/** Cuánto se sale el contenido por los lados, también dentro de la ventana y de lo que lo recorta o lo desplaza. */
export const overflowOf = async (page: Page): Promise<number> =>
  page.evaluate(() => {
    const holders = [...document.querySelectorAll('*')].filter(
      (element) => element.matches('.window') || ['auto', 'clip'].includes(getComputedStyle(element).overflowX),
    );
    return Math.max(
      document.documentElement.scrollWidth - window.innerWidth,
      ...holders.map(({ scrollWidth, clientWidth }) => scrollWidth - clientWidth),
    );
  });
