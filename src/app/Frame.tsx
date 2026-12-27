// The whole page as a thing: the counter, the open ledger with its two pages, and one more sheet under it.

import type { ComponentChildren, TargetedFocusEvent } from 'preact';
import { useEffect, useRef } from 'preact/hooks';

import { t } from '../i18n/index.ts';
import { Footer } from './Footer.tsx';
import { Header } from './Header.tsx';
import { PackOpening } from './PackOpening.tsx';

/** A place without content is not shown. */
export function Frame({ timeline, goal, answer, details }: {
  /** Between the header and the ledger, on the counter itself, so it needs its own ground. */
  timeline?: ComponentChildren;
  /** The left page. */
  goal: ComponentChildren;
  /** The right page. */
  answer: ComponentChildren;
  /** The sheet under both pages. */
  details?: ComponentChildren;
}) {
  return (
    <>
      <Header />
      <main class="counter-top">
        {timeline}
        <div class="book">
          <div class="page page-goal">
            <div class="page-head"><h2>{t.value.goalTitle}</h2></div>
            <div class="page-ruled">{goal}</div>
          </div>
          <AnswerPage>{answer}</AnswerPage>
        </div>
        {details && <div class="page page-details"><div class="page-ruled">{details}</div></div>}
      </main>
      <Footer />
    </>
  );
}

function AnswerPage({ children }: { children: ComponentChildren }) {
  const page = useRef<HTMLDivElement>(null);
  // The styles need the height to keep a page in sight that is higher than the window.
  useEffect(() => {
    const element = page.current!;
    const observer = new ResizeObserver(() => {
      element.style.setProperty('--page-height', `${element.offsetHeight}px`);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={page} class="page page-answer" id="answer" tabIndex={-1} onFocusIn={scrollBack}>
      <div class="page-head">
        <h2>{t.value.answerTitle}</h2>
        <PackOpening />
      </div>
      <div class="page-ruled">{children}</div>
    </div>
  );
}

/**
 * The upper part of a high page is out of the window while the page stands still at its end. The browser cannot scroll
 * to it, because the page would stay where it is.
 */
function scrollBack({ target, currentTarget: page }: TargetedFocusEvent<HTMLDivElement>) {
  const topOf = (element: Element) => element.getBoundingClientRect().top;
  const element = target as Element;
  if (element === page || topOf(element) >= 0) return;
  const MARGIN = 16;
  scrollBy({ top: topOf(page.parentElement!) + topOf(element) - topOf(page) - MARGIN, behavior: 'instant' });
}
