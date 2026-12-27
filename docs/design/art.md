# Картинки сайта

Стойку, пак, рубашку карты и печать нарисовал Codex своим инструментом для картинок 27 декабря 2026 года. Персонажей, логотипов и рамок карт из игры на них нет.

Оригиналы в полном размере лежат в папке [originals](originals). Для сайта они уменьшены и лежат в `src/assets`.

| Картинка | Оригинал | На сайте | Где видна |
|---|---|---|---|
| `counter-day` | 1536 × 1024 | 1536 и 900 пикселей в ширину | стойка днём |
| `counter-night` | 1536 × 1024 | 1536 и 900 | стойка вечером |
| `pack` | 1024 × 1536 | 480 | угол правой страницы |
| `card-back` | 1060 × 1484 | 320 | карты при открытии пака |
| `seal` | 1254 × 1254 | 160 | рядом с названием |

Телефон загружает стойку шириной 900 пикселей, и всегда только для одной темы. Бумага, грифельная доска, линовка и сгиб нарисованы в CSS, значки в `src/app/ui/Icon.tsx`, значок вкладки в `public/favicon.svg`.

## Как уменьшить заново

```sh
cwebp -m 6 -q 72 docs/design/originals/counter-day.webp -o src/assets/counter-day.webp
cwebp -m 6 -q 72 -resize 900 0 docs/design/originals/counter-day.webp -o src/assets/counter-day-900.webp
cwebp -m 6 -q 80 -alpha_q 90 -resize 480 0 docs/design/originals/pack.webp -o src/assets/pack.webp
cwebp -m 6 -q 80 -alpha_q 90 -resize 320 0 docs/design/originals/card-back.webp -o src/assets/card-back.webp
cwebp -m 6 -q 84 -alpha_q 90 -resize 160 0 docs/design/originals/seal.webp -o src/assets/seal.webp
```

Вечерняя стойка делается так же, как дневная.

## Запросы

Стойка:

```text
Use the built-in image_gen tool (imagegen skill). Make two images and save the final PNG files into the current folder with exactly these names. Do nothing else.

1. counter-day.png - landscape, about 2400x1600 or the largest landscape size you can. Use: background of a web page, text panels will cover the middle. Subject: the top of a very old oak tavern counter, seen straight from above, wide hand-hewn planks running left to right, worn smooth, a few ring marks from mugs, tiny brass nail heads near some plank ends. Light: late-morning sun from a leaded window at the upper left, soft diamond pane shadows only in the upper left corner. Palette: honey oak, pale straw, muted olive shadows. Style: finely painted realistic illustration, calm, low contrast, no strong detail in the middle. Avoid: any objects on the counter, text, letters, logos, people, borders, vignettes in pure black.

2. counter-night.png - edit of the first image: exactly the same counter, planks and marks in the same places, now late in the evening. The window light is gone. Warm candle glow comes from outside the frame at the upper right, the rest falls into deep walnut brown and green-black shadow. Low contrast in the middle, dark enough for light text panels beside it. Avoid: visible candles, objects, text, pure black.

At the end list the file names and pixel sizes.
```

Пак, рубашка и печать:

```text
Use the built-in image_gen tool (imagegen skill). Make three images with a genuinely transparent background and save the final PNG files into the current folder with exactly these names. Do nothing else. All three share one style: finely painted realistic illustration of handmade tavern objects, waxed bottle-green linen, aged brass, deep red sealing wax, soft light from the upper left, no cast shadow outside the object.

1. pack.png - portrait. A sealed packet of playing cards seen straight from the front, perfectly upright and symmetrical, filling the frame with a small margin. It is wrapped in waxed bottle-green linen paper, with a crimped brass-foil strip across the full width at the top (about one eighth of the height) and a thinner one at the bottom. In the middle a round embossed brass medallion with a foaming tankard. Fine brass filigree in the corners. Original design. Avoid: text, letters, numbers, logos, characters, swirls that look like an existing card game.

2. card-back.png - portrait, ratio 5:7, straight from the front, rounded corners. The back of a playing card: bottle-green ground with a fine engraved lattice like ledger ruling, a narrow aged-brass frame, in the middle a small brass tankard inside a laurel ring. Symmetrical if turned upside down is not needed. Avoid: text, letters, numbers, logos, spirals.

3. seal.png - square. A round seal of deep red sealing wax with an irregular edge, pressed with a simple foaming tankard. Must be readable at 32 pixels: few details, strong relief. Avoid: text, letters, ribbons.

At the end list the file names, pixel sizes and whether the alpha channel is there.
```
