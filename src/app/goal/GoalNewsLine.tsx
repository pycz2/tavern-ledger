import { sentences, t } from '../../i18n/index.ts';
import { News } from '../collection/NewsLine.tsx';
import { type GoalNews, goalNews, takeBackGoal } from '../state/goal.ts';

export function GoalNewsLine() {
  const { news, before } = goalNews.value ?? {};
  return <News text={news ? textOf(news) : null} onTakeBack={before ? takeBackGoal : undefined} />;
}

function textOf(what: GoalNews): string {
  const { news: texts } = t.value.goalCards;
  switch (what.kind) {
    case 'all': case 'none': return texts[what.kind](what.cards);
    case 'deck': return sentences(
      texts.deck(what.cards),
      ...(what.free > 0 ? [texts.free(what.free)] : []),
      ...(what.others > 0 ? [texts.others(what.others)] : []),
    );
    case 'not-deck': return texts.notDeck;
    case 'undone': return texts.undone;
  }
}
