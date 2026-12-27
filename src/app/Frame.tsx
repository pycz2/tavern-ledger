// The whole page as a thing: the counter, the open ledger with its two pages, and one more sheet under it.

import type { ComponentChildren } from 'preact';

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
          <div class="page page-answer" id="answer" tabIndex={-1}>
            <div class="page-head">
              <h2>{t.value.answerTitle}</h2>
              <PackOpening />
            </div>
            <div class="page-ruled">{answer}</div>
          </div>
        </div>
        {details && <div class="page page-details"><div class="page-ruled">{details}</div></div>}
      </main>
      <Footer />
    </>
  );
}
