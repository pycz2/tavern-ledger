# Tavern Ledger

How many packs does it take to collect a set, a class or every card in Hearthstone? Tavern Ledger answers for 63 versions of the game, from March 2014 to today, by the rules and prices of that day and by those of today.

![The page: 342 packs then and 323 now for Knights of the Frozen Throne](public/preview.jpg)

**[Open the site](https://pycz2.github.io/tavern-ledger/)** · [По-русски](#по-русски)

- Choose sets, rarities, classes, golden or signature copies, and what share of them you want.
- Go down to single cards: add them, leave them out, or paste the code of a deck.
- Open any kind of pack: expansion, Standard, Wild, class, year, golden, signature, Catch-Up.
- Get the number of packs that is enough with the probability you choose, the price in gold, money and runestones, and a plan by set.
- Start from your own collection. Paste it from HSReplay, type how many copies you have of each set, or mark single cards.
- Get advice while you open packs. Record what was in a pack, and the site works out again which one to open next, with your dust settings, your own packs and the guaranteed legendary cards in mind.
- See how the answer came about: the odds and rules in use, one player pack by pack, and how 10,000 players become one number.
- Read the page in 19 languages. Those of the game have the official names of cards and sets.
- Every setting is in the link, so you can share a goal. Your collection is not in the link and stays in your browser.

There are no ads, no accounts and no tracking. Everything is calculated in your browser. Only the pictures of cards come from another site, [HearthstoneJSON](https://hearthstonejson.com), when you point at a name.

## How it works

The engine opens packs 10,000 times for each question. It knows the guaranteed cards, duplicate protection, dust, rerolls and mini-sets of each period. It is written in Rust and runs as WebAssembly in several Web Workers.

Blizzard published exact odds only in March 2023. Older odds come from counts that players made, and the site marks every such number as an estimate. [Sources and gaps](docs/data-sources.md) and [comparisons with other calculations](docs/checks/stage-1.md) are in Russian.

## Translations

To add a language, you write one file and one line. [How to do it](docs/translations.md) is in Russian.

## Run it yourself

You need Node 24, Rust through [rustup](https://rustup.rs) and wasm-pack 0.15.2 (`cargo install wasm-pack --version 0.15.2`).

```sh
npm install
npm run build:wasm
npm run dev
```

The same answers come from the command line:

```sh
node tools/calc.ts --version 2017-08-10 --sets ICECROWN
```

Or take the settings from a page of the site. The numbers are the same as on the page:

```sh
node tools/calc.ts --link 'https://pycz2.github.io/tavern-ledger/#v=2017-08-10&sets=ICECROWN'
```

With your collection, saved from the site or from HSReplay:

```sh
node tools/calc.ts --version 2017-08-10 --sets ICECROWN --collection collection.json
```

The program also says which pack to open next. `--cards` changes the goal card by card, here two copies of Wild Pyromancer:

```sh
node tools/calc.ts --sets none --cards 1014=2
```

| Command | What it does |
|---|---|
| `npm test` | checks of the data, the model and the engine |
| `npm run e2e` | checks of the built site in Chromium, after `npm run build` |
| `cargo test --release` | checks of the engine alone |
| `npm run data` | builds the card data again |

## По-русски

Сайт считает, сколько паков Hearthstone нужно открыть, чтобы собрать выбранные карты в любой из 63 версий игры, и сколько это стоит в золоте, деньгах и рунах. Есть два ответа: по правилам и ценам того дня и по нынешним. Можно начать со своей коллекции: вставить её с HSReplay, ввести по наборам или отметить по картам. Она остаётся в вашем браузере. Цель можно собрать по отдельным картам или вставить код колоды. Помощник подсказывает, какой пак открыть следующим, и пересчитывает совет после каждого записанного пака. Сайт показывает, как получился ответ, и говорит на 19 языках.

[Как всё задумано](docs/superpowers/specs/2026-12-26-tavern-ledger-design.md) · [Откуда данные](docs/data-sources.md) · [Проверка ответов](docs/checks/stage-1.md) · [Исходный запрос](docs/request.md)

## Legal

Tavern Ledger is an unofficial fan project. Blizzard Entertainment does not endorse it. Hearthstone is a trademark of Blizzard Entertainment, Inc., and the names of cards and sets belong to it.
