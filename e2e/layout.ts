// What can be wrong with the place of the texts. These functions run in the page.

/**
 * The page is ruled, and the lines must run under the letters and never through them. Gives the texts that stand
 * wrong, with the distance from the baseline down to the next line. A text with its own ground covers the lines.
 */
export function textsOffTheLines() {
  const line = parseFloat(getComputedStyle(document.documentElement).fontSize) * 1.75;
  const isBare = (element: Element) => {
    const { backgroundColor, backgroundImage } = getComputedStyle(element);
    return backgroundColor === 'rgba(0, 0, 0, 0)' && backgroundImage === 'none';
  };
  const wrong: string[] = [];
  for (const sheet of document.querySelectorAll('.page')) {
    const ruled = sheet.querySelector('.page-ruled')!;
    const top = ruled.getBoundingClientRect().top;
    const texts = document.createTreeWalker(ruled, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
      const text = texts.currentNode as Text;
      const parent = text.parentElement!;
      if (!text.data.trim() || !parent.checkVisibility() || parent.closest('.visually-hidden, option')) continue;
      let ground: Element = parent;
      while (ground !== ruled && isBare(ground)) ground = ground.parentElement!;
      if (ground !== ruled) continue;
      // An empty box stands on the baseline. It needs a common parent with the text, or a flex box parts them.
      const holder = document.createElement('span');
      const mark = document.createElement('span');
      mark.style.display = 'inline-block';
      text.replaceWith(holder);
      holder.append(mark, text);
      const baseline = mark.getBoundingClientRect().bottom - top;
      holder.replaceWith(text);
      texts.currentNode = text;
      const space = (((line * 0.8 - baseline) % line) + line) % line;
      if (space < 0.5 || space > line / 4) wrong.push(`${text.data.trim().slice(0, 40)}: ${space.toFixed(1)}`);
    }
  }
  return wrong;
}

/**
 * The things that stand out of the window or do not fit into their own box, and the width of the page if it is wider
 * than the window. Some parts scroll on purpose, and what only a screen reader finds is one pixel wide.
 */
export function cutTexts(): string[] {
  const elements = [...document.querySelectorAll<HTMLElement>('body *')].filter((element) =>
    element.checkVisibility() && element.offsetWidth > 1 && !element.closest('.rail, .table-scroll table, .pack, svg, .visually-hidden, .cover, option'));
  const isCut = (element: HTMLElement) => {
    const { left, right } = element.getBoundingClientRect();
    if (right > innerWidth + 1 || left < -1) return true;
    if (element.matches('.numbers-bar a') && element.scrollHeight > element.clientHeight + 1) return true;
    // A box of a block that is narrower than its words. For an inline one there is no such width.
    return element.matches('h1, h2, h3, h4, p, li, label, summary, th, td, button, .timeline-choice, .side, .section-head, .numbers-bar a')
      && element.scrollWidth > element.clientWidth + 1 && !element.querySelector('.table-scroll, .copy-words');
  };
  const cut = elements.filter(isCut).map((element) => `${element.className || element.tagName}: ${element.textContent!.slice(0, 60)}`);
  const { scrollWidth } = document.documentElement;
  return scrollWidth > innerWidth ? [`the page is ${scrollWidth} wide`, ...cut] : cut;
}
