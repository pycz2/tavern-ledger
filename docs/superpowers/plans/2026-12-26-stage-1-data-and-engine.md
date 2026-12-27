# Этап 1: данные и расчёт. План работ

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Получить проверенные данные по всем версиям игры и расчёт, который из командной строки отвечает, сколько паков нужно для любой цели.

**Architecture:** Библиотека на Rust моделирует открытие паков и ничего не знает про названия наборов и даты: ей передают список карт, паков и правил. Данные лежат в JSON-файлах, их собирают скрипты на TypeScript. Общий модуль на TypeScript превращает настройки пользователя в запрос к библиотеке, на втором этапе его использует сайт.

**Tech Stack:** Rust (stable, цель `wasm32-unknown-unknown`), serde, wasm-bindgen, wasm-pack, Node 24, TypeScript, `node:test`.

**Spec:** [docs/superpowers/specs/2026-12-26-tavern-ledger-design.md](../specs/2026-12-26-tavern-ledger-design.md)

## Global Constraints

- Rust запускать с папкой `bin` стабильной версии первой в PATH: `PATH="$(dirname "$(rustup which rustc --toolchain stable)"):$PATH" cargo ...`. Команда `rustup run stable cargo` здесь берёт `rustc` из Homebrew, и сборка в WebAssembly с ним не работает.
- Node 24 выполняет `.ts` напрямую. Сборщика и сторонних пакетов для скриптов на этом этапе нет, кроме `typescript` для проверки типов.
- Одинаковый запрос и одинаковое начальное число дают одинаковый ответ в обычной сборке и в WebAssembly.
- Копий в цели: 2 на обычную, редкую и эпическую карту, 1 на легендарную.
- Создание карты: 40, 100, 400, 1600 пыли, золотой: 400, 800, 1600, 3200. Распыление обычной: 5, 20, 100, 400, золотой: 50, 100, 400, 1600.
- Каждая запись в `data/` с вероятностью, ценой или датой имеет поле `source` (адрес страницы) и `estimate` (true или false).
- Неизвестная цена записывается как `null`, ноль вместо неё ставить нельзя.
- Скачанные файлы лежат в `.cache/`, эта папка не попадает в git. К одному сайту не больше 4 запросов одновременно, в запросах нет личных данных.
- Работа идёт в ветке `stage-1-engine`.

## Review Focus

1. В цели есть карты, которые нельзя получить: например, карты из Зала славы при выключенной пыли. Ожидается ошибка с числом недоступных копий, а расчёт не зависает (задача 5).
2. Коллекция уже покрывает цель. Ожидается 0 паков и нулевая цена (задача 5).
3. Очень маленькая цель: 1% от трёх копий. Ожидается, что нужна хотя бы одна копия (задача 5).
4. В коллекции есть карты, которых на выбранную дату не было, или неизвестные номера. Ожидается, что они пропущены, а их число видно в ответе (задача 10).
5. Фильтры не выбрали ни одной карты: рыцарь смерти в версии 2014 года. Ожидается ошибка `empty-goal`, а не «нужно 0 паков» (задача 10).

## Структура файлов

| Путь | За что отвечает |
|---|---|
| `crates/engine/src/rng.rs` | генератор случайных чисел |
| `crates/engine/src/pity.rs` | кривая гарантии |
| `crates/engine/src/types.rs` | запрос, ответ, ошибки |
| `crates/engine/src/collection.rs` | копии карт, лишние копии, пыль |
| `crates/engine/src/opening.rs` | открытие обычного, золотого и именного пака |
| `crates/engine/src/catchup.rs` | открытие Catch-Up |
| `crates/engine/src/sim.rs` | выбор следующего пака, остановка, серия попыток |
| `crates/engine/src/cost.rs` | самая дешёвая комбинация комплектов |
| `crates/engine-wasm/src/lib.rs` | обёртка для WebAssembly |
| `tools/data/*.ts` | загрузка и проверка данных |
| `tools/calc.ts` | расчёт из командной строки |
| `src/model/*.ts` | типы данных, сборка запроса, сводка результата |
| `data/*.json` | версии, карты, наборы, паки, правила, цены |

### Task 1: Основа проекта и кривая гарантии

**Files:**
- Create: `Cargo.toml`, `crates/engine/Cargo.toml`, `crates/engine/src/{lib,rng,pity}.rs`, `package.json`, `tsconfig.json`, `.gitignore`

**Interfaces:**
- Produces: `Rng::new(seed: u64) -> Rng`, `Rng::unit(&mut self) -> f64` (от 0 включительно до 1), `Rng::below(&mut self, n: u32) -> u32`. Алгоритм xoshiro256++, начальное состояние через splitmix64.
- Produces: `PityCurve::fit(average: f64, max_gap: u32) -> Result<PityCurve, String>`, `PityCurve::chance(&self, n: u32) -> f64`, где `n` - номер попытки после последней удачи, от 1. `PityCurve::average(&self) -> f64`.

- [ ] **Step 1: Создать ветку `stage-1-engine`, рабочее пространство Cargo и `package.json`** (`"type": "module"`, команды `test`, `check`, `build:wasm`, `data`). В `.gitignore`: `target/`, `node_modules/`, `.cache/`, `crates/engine-wasm/pkg/`.

- [ ] **Step 2: Написать тесты в `pity.rs`**

```rust
#[test]
fn matches_official_averages() {
    for (avg, max) in [(0.05, 40), (0.21, 10), (0.006, 361), (0.014, 142), (0.071, 29),
                       (0.081, 25), (0.151, 14), (0.012309, 163), (0.0448, 45)] {
        let c = PityCurve::fit(avg, max).unwrap();
        assert!((c.average() - avg).abs() < 1e-9);
        assert_eq!(c.chance(max), 1.0);
        assert!((1..max).all(|n| c.chance(n) <= c.chance(n + 1)));
    }
}
#[test]
fn legendary_parameter_is_known() {
    assert!((PityCurve::fit(0.05, 40).unwrap().chance(1) - 0.0269).abs() < 1e-4);
}
#[test]
fn rejects_average_that_the_limit_makes_impossible() {
    assert!(PityCurve::fit(0.001, 10).is_err());
}
```

- [ ] **Step 3: Запустить `rustup run stable cargo test -p engine`.** Ожидается ошибка сборки: `PityCurve` не найден.

- [ ] **Step 4: Реализовать `rng.rs` и `pity.rs`.** Формула: `h(n) = a + (1 - a) / (M + 1 - n)`. Среднее - это `1 / Σ S(n)`, где `S(n)` - вероятность, что до попытки `n` удачи не было. Параметр `a` искать делением пополам на отрезке от 0 до 1. Если при `a = 0` среднее уже больше заданного, вернуть ошибку.

- [ ] **Step 5: Запустить тесты.** Ожидается PASS.

- [ ] **Step 6: Commit** `feat: add workspace and pity curve`

### Task 2: Типы, копии карт и пыль

**Files:**
- Create: `crates/engine/src/types.rs`, `crates/engine/src/collection.rs`

**Interfaces:**
- Produces (`types.rs`, всё с `Serialize, Deserialize`, имена полей в camelCase):

```rust
pub enum Rarity { Common, Rare, Epic, Legendary }      // max_copies(): 2, 2, 2, 1
pub enum Quality { Normal, Golden, Signature }
pub enum Protection { None, Legendary, All }
pub enum DustMode { Off, Extras, ExtrasAndPremium, OutsideGoal }
pub struct Card { pub rarity: Rarity, pub in_goal: bool, pub craftable: bool, pub has_signature: bool,
                  pub owned: [u8; 3], pub locked: u8 }  // locked: копии, которые нельзя распылить
pub struct Rules { pub protection: Protection, pub playset_cap_in_pack: bool, pub reroll: bool,
                   pub golden_upgrade: bool, pub signature_dust: bool }
pub struct Goal { pub quality: Quality, pub percent: u8 } // Normal означает «копия любого качества»
```

- Produces (`collection.rs`): `Collection::new(cards: &[Card], rules: &Rules, goal: &Goal, mode: DustMode, starting_dust: u64)`, `add(&mut self, card: u32, quality: Quality, rng: &mut Rng, pool: &[u32])`, `dust(&self) -> u64`, `collected(&self, card: u32) -> u8` (все когда-либо полученные копии, распылённые тоже), `owned(&self, card: u32, q: Quality) -> u8`, `missing_copies(&self) -> u32` (сколько копий не хватает до цели, с учётом процента), `craft_cost(&self) -> Option<u64>` (цена недостающих копий, самые дешёвые первыми, `None`, если создать нельзя), `is_done(&self) -> bool`.

- [ ] **Step 1: Написать тесты в `collection.rs`** с такими случаями:

| Тест | Начало | Действие | Ожидание |
|---|---|---|---|
| `extra_common_gives_dust` | 2 обычные, `Extras` | добавить обычную | пыль 5, копий 2 |
| `extras_keep_the_golden_copy` | 2 обычные, `Extras` | добавить золотую | пыль 5, копии: 1 обычная и 1 золотая |
| `premium_mode_dusts_needed_golden` | 0 копий легендарной, `ExtrasAndPremium` | добавить золотую | пыль 1600, копий 0, `collected` 1 |
| `outside_goal_is_dusted` | карта вне цели, `OutsideGoal` | добавить редкую | пыль 20 |
| `off_never_gives_dust` | 2 обычные, `Off` | добавить обычную | пыль 0 |
| `signature_dust_follows_rules` | 1 легендарная, `ExtrasAndPremium` | добавить именную | 1600 при `signature_dust`, иначе именная остаётся, а лишняя обычная даёт 400 |
| `locked_copy_counts_but_stays` | `locked: 1`, легендарная | добавить обычную, `Extras` | пыль 400, цель выполнена |
| `golden_upgrade_costs_the_difference` | 1 обычная легендарная, цель золотая | `craft_cost` | 1600 с `golden_upgrade`, 3200 без него |
| `reroll_replaces_lower_copy` | 2 обычные, `reroll` | добавить золотую | пыль 0, одна обычная копия перешла в другую карту из `pool` |
| `cheapest_cards_are_crafted_first` | нет 2 обычных и 1 легендарной, 50% от 3 копий | `craft_cost` | 80 |

- [ ] **Step 2: Запустить тесты.** Ожидается ошибка сборки.

- [ ] **Step 3: Реализовать `types.rs` и `collection.rs`.** Нужное число копий: `ceil(total * percent / 100)`, но не меньше 1. Недостающие копии хранить счётчиками по цене, чтобы `is_done` работал за постоянное время.

- [ ] **Step 4: Запустить тесты.** Ожидается PASS.

- [ ] **Step 5: Commit** `feat: add card ownership and dust rules`

### Task 3: Обычные, золотые и именные паки

**Files:**
- Create: `crates/engine/src/opening.rs`

**Interfaces:**
- Consumes: `PityCurve`, `Rng`, `Collection`.
- Produces (типы в `types.rs`):

```rust
pub struct Drop { pub rarity: Rarity, pub quality: Quality, pub average: f64, pub max_gap: u32,
                  pub first_within: Option<u32> }
pub struct FixedPack { pub cards: Vec<u32>, pub drops: Vec<Drop>, pub filler: Quality, pub rare_share: f64 }
```

- Produces: `Opener::new(pack: &FixedPack, cards: &[Card], opened_before: u32) -> Result<Opener, EngineError>`, `Opener::open(&mut self, c: &mut Collection, rules: &Rules, rng: &mut Rng) -> [(u32, Quality); 5]`.

Порядок внутри пака:
1. Для каждой строки `drops` проверить кривую. Строки идут от самой ценной к самой простой. Если мест уже нет, счётчик строки не сбрасывается.
2. Если нет ни одной карты редкой или лучше, добавить одну редкую качества `filler`.
3. Остальные места: редкая с вероятностью `rare_share`, иначе обычная.
4. Выбрать конкретные карты. `first_within` задаёт предел для первой удачи, если `opened_before` равен 0.

- [ ] **Step 1: Написать тесты.** Для частот открывать 400 000 паков с фиксированным начальным числом.

| Тест | Ожидание |
|---|---|
| `normal_pack_matches_official_rates` | частоты строк обычного пака из описания, отклонение не больше 3% от значения (для 0,6% не больше 8%), обычных карт за пак 3,5 ± 0,02 при `rare_share = 0.0986` |
| `golden_pack_matches_official_rates` | 5,0%, 5,0%, 21,0%, золотых обычных 3,7 ± 0,02 при `rare_share = 0.0697`, обычного качества нет |
| `signature_pack_matches_official_rate` | именная легендарная 15,1% ± 3% от значения |
| `gap_never_exceeds_limit` | самый длинный промежуток: легендарная не больше 40, эпическая не больше 10 |
| `first_legendary_within_ten` | в 20 000 новых серий первая легендарная не позже 10-го пака |
| `every_pack_has_rare_or_better` | верно для каждого пака |
| `no_protection_allows_early_duplicates` | `Protection::None`: повтор легендарной встречается до сбора всех |
| `legendary_protection` | `Protection::Legendary`: все легендарные собраны раньше первого повтора, у эпических повторы бывают |
| `full_protection_counts_dusted_cards` | `Protection::All`: распылённая карта не выпадает, пока не собраны остальные той же редкости |
| `after_full_set_quality_is_completed` | все обычные собраны: золотая обычная выбирается среди карт без золотой копии |
| `playset_cap` | с `playset_cap_in_pack` в паке нет трёх одинаковых карт |
| `all_signatures_owned_gives_golden` | если именные собраны, вместо именной выпадает золотая легендарная |

- [ ] **Step 2: Запустить тесты.** Ожидается ошибка сборки.
- [ ] **Step 3: Реализовать `opening.rs`.** Для выбора за постоянное время держать по каждой редкости список подходящих карт и удалять из него перестановкой с последним элементом.
- [ ] **Step 4: Запустить `rustup run stable cargo test -p engine --release`.** Ожидается PASS, все тесты вместе не дольше 30 секунд.
- [ ] **Step 5: Commit** `feat: open normal, golden and signature packs`

### Task 4: Паки Catch-Up

**Files:**
- Create: `crates/engine/src/catchup.rs`

**Interfaces:**
- Produces: `pub struct CatchUpPack { pub slots: Vec<Vec<u32>>, pub drops: Vec<Drop>, pub cap: f64, pub base: f64, pub slope: f64 }` в `types.rs`. У `drops` здесь счёт идёт в картах, а не в паках.
- Produces: `slot_size(owned_share: f64, p: &CatchUpPack) -> f64`, `CatchUpOpener::open(&mut self, c: &mut Collection, rules: &Rules, rng: &mut Rng) -> Vec<(u32, Quality)>`.

Размер места: `cap`, если собрано не больше 25%, 1, если не меньше 75%, иначе `base - slope * share`. Дробная часть - вероятность ещё одной карты. Доля считается по `collected`.

| Наборов | cap | base | slope |
|---|---|---|---|
| 3 | 17 | 25 | 32 |
| 4 | 12.5 | 18.25 | 23 |
| 5 | 10 | 14.5 | 18 |

- [ ] **Step 1: Написать тесты.** `slot_size_examples`: при доле 0,55 получается 7,4, 5,6 и 4,6 для 3, 4 и 5 наборов. `total_is_5_to_50`: пустая коллекция с 3 наборами даёт ровно 50 карт (51 минус одна), полная даёт ровно 5 (добавка идёт в случайные разные места). `only_normal_cards`. `rates_match`: легендарная 1,2309% и эпическая 4,48% на карту, отклонение не больше 3% от значения на 2 000 000 карт. `first_legendary_within_50_cards`. `at_least_fifth_is_rare`: в каждом паке не меньше 20% карт редкие или лучше, с округлением вверх.
- [ ] **Step 2: Запустить тесты.** Ожидается ошибка сборки.
- [ ] **Step 3: Реализовать `catchup.rs`.** Выбор карты с защитой вынести из `opening.rs` в общую функцию `pick_card`.
- [ ] **Step 4: Запустить тесты.** Ожидается PASS.
- [ ] **Step 5: Commit** `feat: open catch-up packs`

### Task 5: Серия попыток

**Files:**
- Create: `crates/engine/src/sim.rs`

**Interfaces:**
- Produces:

```rust
pub enum PackContent { Fixed(FixedPack), CatchUp(CatchUpPack) }
pub struct PackKind { pub content: PackContent, pub gift: u32, pub for_sale: bool, pub opened_before: u32 }
    // gift - сколько паков уже есть, они открываются первыми, for_sale - можно ли паки покупать
pub struct Request { pub cards: Vec<Card>, pub packs: Vec<PackKind>, pub rules: Rules, pub goal: Goal,
                     pub dust: DustMode, pub starting_dust: u64, pub prices: Vec<PriceList> }
pub struct Batch { pub packs: Vec<u32>, pub by_kind: Vec<u64>, pub costs: Vec<Vec<Option<u64>>> }
    // packs: купленные паки в каждой попытке, by_kind: сумма по попыткам, costs[валюта][попытка]
pub enum EngineError { InvalidRequest(String), Unreachable { missing_copies: u32 } }
pub fn run(req: &Request, trials: u32, seed: u64) -> Result<Batch, EngineError>;
```

- `PriceList` определяет задача 6. До неё это пустая структура, а `costs` пуст.

Ценность пака: сумма по картам пака. Новая копия для цели стоит столько же, сколько её создание, лишняя копия стоит своей пыли в текущем режиме. При `DustMode::Off` новая копия для цели стоит 1, остальные 0. Покупается пак с наибольшей ценностью, при равенстве - с меньшим номером.

- [ ] **Step 1: Написать тесты.** В `exact_*` брать пак без строк `drops`, где все карты обычные (правило «редкая или лучше» отключается, если в паке нет редких карт).

| Тест | Ожидание |
|---|---|
| `exact_full_protection` | 49 обычных карт, цель 98 копий, `Protection::All`, пыль выключена: ровно 20 паков в каждой попытке |
| `exact_coupon_collector` | 10 обычных карт с `locked: 1` (каждой не хватает одной копии), `Protection::None`, `rare_share` 0: среднее совпадает с `Σ_{k≥0} P(после k паков собрано не всё)` по формуле включений и исключений, отклонение не больше 1% на 100 000 попыток |
| `same_seed_same_result` | два запуска дают равные `Batch` |
| `dust_never_makes_it_longer` | среднее с `Extras` не больше среднего с `Off` |
| `harder_goal_needs_more` | средние для 50, 90 и 100 процентов не убывают |
| `greedy_beats_round_robin` | на трёх наборах разного размера среднее не больше, чем при открытии наборов по кругу |
| `gifts_open_first_and_are_not_counted` | 10 подаренных паков есть в `by_kind`, но не в `packs` |
| `unreachable_goal_is_an_error` | карта цели вне паков, `Off`: `Unreachable { missing_copies: 2 }`; с `Extras` и `craftable: true` расчёт проходит |
| `signature_goal_ignores_dust` | именная карта вне паков: `Unreachable` в любом режиме |
| `goal_already_met` | `packs` равен 0 во всех попытках |
| `one_percent_of_three_copies_needs_one` | нужна 1 копия |
| `rejects_bad_requests` | `percent` 0 и 101, пустая цель, номер карты вне списка, `trials` 0: `InvalidRequest` |

- [ ] **Step 2: Запустить тесты.** Ожидается ошибка сборки.
- [ ] **Step 3: Реализовать `sim.rs`.** Достижимость проверить один раз до попыток. Для попытки `i` начальное число: `splitmix64(seed + i)`. Ценность пересчитывать только для паков, у которых есть общие карты с открытым.
- [ ] **Step 4: Запустить тесты.** Ожидается PASS.
- [ ] **Step 5: Commit** `feat: simulate collecting a goal`

### Task 6: Цена

**Files:**
- Create: `crates/engine/src/cost.rs`
- Modify: `crates/engine/src/sim.rs`, `crates/engine/src/types.rs`

**Interfaces:**
- Produces: `pub struct Bundle { pub packs: u32, pub price: u64 }` (цена в сотых долях валюты, для золота и рун в целых единицах), `pub struct PriceList { pub bundles: Vec<Option<Vec<Bundle>>> }` (по одному элементу на каждый `PackKind`), `cost_table(max: u32, bundles: &[Bundle]) -> Vec<u64>`, где элемент `n` - наименьшая цена за `n` или больше паков.
- `Batch.costs[валюта][попытка]` - сумма по видам купленных паков. `None`, если открывался пак без цены.

- [ ] **Step 1: Написать тесты.** Комплекты в долларах: 2 за 299, 7 за 999, 15 за 1999, 40 за 4999, 60 за 6999. `cheapest`: 0 паков стоит 0, 1 пак 299, 7 паков 999, 60 паков 6999, 59 паков 6999 (лишний пак дешевле, чем точное число). `matches_brute_force`: для всех `n` от 0 до 130 совпадает с перебором. `bundles_do_not_mix_sets`: 1 пак одного набора и 1 другого стоят 598. `missing_price_is_none`. `gold`: 123 пака по 100 стоят 12300.
- [ ] **Step 2: Запустить тесты.** Ожидается FAIL.
- [ ] **Step 3: Реализовать `cost.rs` и заполнить `Batch.costs`.** Таблица растёт удвоением, когда в попытке открыто больше паков, чем в ней есть.
- [ ] **Step 4: Запустить тесты.** Ожидается PASS.
- [ ] **Step 5: Commit** `feat: price packs with the cheapest bundles`

### Task 7: Сборка в WebAssembly

**Files:**
- Create: `crates/engine-wasm/Cargo.toml`, `crates/engine-wasm/src/lib.rs`, `crates/engine/tests/golden.rs`, `tests/fixtures/request-small.json`, `tests/fixtures/batch-small.json`, `tests/wasm.test.ts`

**Interfaces:**
- Produces: `run(request_json: string, trials: number, seed: bigint): string`. Ответ - JSON с `Batch` или `{ "error": { "kind": "invalid-request" | "unreachable", ... } }`. Исключений для этих двух случаев нет.
- Produces: `npm run build:wasm`, результат в `crates/engine-wasm/pkg/` (цель `web`).

- [ ] **Step 1: Установить `wasm-pack`:** `rustup run stable cargo install wasm-pack --locked`.
- [ ] **Step 2: Написать тесты.** `golden.rs` и `wasm.test.ts` запускают один и тот же `request-small.json` (два набора, 200 попыток, начальное число 42) и сравнивают ответ с `batch-small.json` побайтно. В `wasm.test.ts` ещё два случая: испорченный JSON даёт `invalid-request`, недостижимая цель даёт `unreachable` с числом копий.
- [ ] **Step 3: Запустить тесты.** Ожидается FAIL.
- [ ] **Step 4: Реализовать обёртку.** Файл `batch-small.json` создать обычной сборкой, затем проверить им WebAssembly.
- [ ] **Step 5: Запустить `npm run build:wasm && npm test`.** Ожидается PASS, размер `.wasm` не больше 300 КБ.
- [ ] **Step 6: Commit** `feat: build the engine for WebAssembly`

### Task 8: Версии и карты

**Files:**
- Create: `src/model/types.ts`, `tools/data/{fetch,timeline,cards,validate}.ts`, `data/timeline.json`, `data/sets.json`, `data/cards.json`, `tests/data-cards.test.ts`

**Interfaces:**
- Produces (`src/model/types.ts`):

```ts
export type Rarity = 'common' | 'rare' | 'epic' | 'legendary';
export type Reason = 'set' | 'mini-set' | 'rotation' | 'rules';
export interface Sourced { source: string; estimate: boolean }
export interface Version extends Sourced { id: string; date: string; build: number; patch: string; reasons: Reason[]; sets: string[] }
export interface SetInfo extends Sourced { id: string; kind: 'pack' | 'adventure' | 'free' | 'reward'; released: string; miniSetReleased: string | null; standardUntil: string | null }
export interface CardSpan { id: number; set: string; rarity: Rarity; classes: string[]; mini: boolean; from: number; to: number | null }
```

- `from` и `to` - номера версий в `timeline.json`, `to` включительно, `null` означает «до сих пор».
- Produces: `loadData(dir: string): Data`, `cardsAt(data: Data, version: number): CardSpan[]`.

`timeline.json` и `sets.json` заполняются вручную по вики. Для каждой версии `build` - последняя сборка с датой не позже даты версии, для которой есть данные. Карта видна с даты выхода её набора: в файлах сборок она часто появляется раньше. Признак мини-набора берётся из поля `isMiniSet` последней сборки по номеру карты. В `cards.json` не входят облики героев, карты с редкостью `FREE` и наборы `CORE`, `CORE_HIDDEN`, `VANILLA`.

- [ ] **Step 1: Написать тесты**

| Тест | Ожидание |
|---|---|
| `set_sizes` | в последней версии: GVG 40, 37, 26, 20 по редкостям, TITANS 69, 55, 28, 31 |
| `history` | на 8 декабря 2014 есть `EXPERT1`, `GVG`, `NAXX` и нет `BRM`. На 7 апреля 2017 в `HOF` 10 карт, их нет в `EXPERT1` |
| `mini_set_appears_later` | карты мини-набора «Fall of Ulduar» есть в версии его выхода и отсутствуют в версии выхода TITANS |
| `no_unexplained_changes` | каждое изменение состава наборов между соседними сборками объяснено строкой `timeline.json`, иначе тест печатает сборку и карты |
| `rule_dates_are_versions` | в списке есть 2017-08-10, 2020-03-26, 2022-12-06, 2023-03-14 |
| `every_entry_has_source` | поле `source` начинается с `https://` |

- [ ] **Step 2: Запустить `npm test`.** Ожидается FAIL.
- [ ] **Step 3: Написать загрузку и сборку данных, заполнить `timeline.json` и `sets.json`.** Команда: `npm run data`. Повторный запуск без сети берёт файлы из `.cache/` и не меняет результат.
- [ ] **Step 4: Запустить `npm run data && npm test`.** Ожидается PASS, `cards.json` после gzip не больше 300 КБ.
- [ ] **Step 5: Commit** `feat: add game versions and card history`

### Task 9: Правила, паки и цены

**Files:**
- Create: `data/rules.json`, `data/packs.json`, `data/signature.json`, `data/prices.json`, `tools/data/signature.ts`, `docs/data-sources.md`, `tests/data-packs.test.ts`
- Modify: `src/model/types.ts`, `tools/data/validate.ts`

**Interfaces:**
- Produces:

```ts
export interface RuleSet extends Sourced { from: string; rules: EngineRules; drops: Record<'normal' | 'golden' | 'golden-expansion' | 'signature' | 'catch-up', DropTable | null> }
export interface DropTable extends Sourced { drops: EngineDrop[]; rareShare: number }
export type PackType = 'expansion' | 'standard' | 'wild' | 'class' | 'year' | 'golden' | 'golden-standard' | 'golden-wild' | 'signature' | 'catch-up';
export interface Pack extends Sourced { id: string; type: PackType; drops: keyof RuleSet['drops']; sets: string[] | 'standard' | 'wild'; class: string | null; soldFrom: string | null; soldTo: string | null }
export interface Price extends Sourced { item: { packType: PackType } | { set: string; what: 'adventure' | 'mini-set' }; currency: string; from: string; to: string | null; bundles: { packs: number; price: number }[] | null }
```

- `EngineRules` и `EngineDrop` повторяют типы Rust `Rules` и `Drop`. `soldFrom: null` означает, что пак отдельно не продавали.
- Produces: `rulesAt(data, date): RuleSet`, `packsAt(data, date): Pack[]`, `priceAt(data, item, currency, date): Price | null`.

- [ ] **Step 1: Написать тесты.** `rules_by_date`: 1 января 2016 защиты нет, 1 января 2018 `legendary`, 1 января 2021 `all`, 1 января 2023 есть `reroll`. `official_numbers`: числа из таблицы описания с 14 марта 2023 помечены `estimate: false`. `drop_tables_are_valid`: `PityCurve::fit` принимает каждую строку (проверка через WebAssembly). `known_prices`: 1 пак за 100 золота, 60 паков за 6999 долларовых центов и 7000 рун, мини-набор за 2000 золота. `runestones_start`: до 2022-08-30 цены в рунах нет. `price_ranges_do_not_overlap`. `every_pack_type_present`: в файле есть все значения `PackType`. `signature_cards_exist`: каждый номер из `signature.json` есть в `cards.json`.
- [ ] **Step 2: Запустить тесты.** Ожидается FAIL.
- [ ] **Step 3: Заполнить правила.** До 14 марта 2023 вероятности брать из исследований на странице [Card pack statistics](https://hearthstone.wiki.gg/wiki/Card_pack_statistics), отдельно до и после The Grand Tournament и с Whispers of the Old Gods, где доля золотых обычных карт выросла. Эти строки помечать `estimate: true`. Пределы 40 и 10 паков использовать для всех дат.
- [ ] **Step 4: Заполнить паки, список именных карт и цены.** Для цен проверить официальные новости, новости outof.games и hearthstonetopdecks и сохранённые копии страниц магазина в web.archive.org. Чего не нашлось, записать как `bundles: null`. В `docs/data-sources.md` перечислить источники и все пробелы.
- [ ] **Step 5: Запустить `npm test`.** Ожидается PASS.
- [ ] **Step 6: Commit** `feat: add pack rules and price history`

### Task 10: Сборка запроса из настроек

**Files:**
- Create: `src/model/buildRequest.ts`, `src/model/summary.ts`, `tests/build-request.test.ts`, `tests/summary.test.ts`

**Interfaces:**
- Consumes: `Data`, `cardsAt`, `rulesAt`, `packsAt`, `priceAt`.
- Produces:

```ts
export interface Collection { cards: Record<number, [number, number, number, number]>; dust: number } // обычные, золотые, алмазные, именные
export interface Settings {
  version: string;
  goal: { sets: 'all' | 'standard' | string[]; rarities: Rarity[]; classes: 'all' | string[]; quality: 'any' | 'golden' | 'signature'; percent: number };
  mainPack: PackType; packClass: string | null; extraPacks: { id: string; count: number }[];
  dust: 'off' | 'extras' | 'extras-and-premium' | 'outside-goal';
  buyMiniSets: boolean; countCore: boolean; collection: Collection | null; currencies: string[];
}
export interface Built {
  request: EngineRequest; cardIds: number[]; packIds: string[];
  fixed: { set: string; what: 'adventure' | 'mini-set'; prices: Record<string, number | null> }[];
  estimates: string[]; skippedCards: number;
}
export type BuildError = { kind: 'empty-goal' | 'unknown-version' | 'pack-not-available' };
export function buildRequest(data: Data, s: Settings, when: 'then' | 'now'): Built | BuildError;
export function summarize(batches: Batch[], confidence: number): { packs: number; low: number; high: number; mean: number; histogram: { from: number; to: number; share: number }[] };
```

- `low` и `high` - 95-процентный интервал для квантиля по порядковым номерам `n*p ± 1,96 * sqrt(n*p*(1-p))`.

- [ ] **Step 1: Написать тесты**

| Тест | Ожидание |
|---|---|
| `goal_is_the_same_then_and_now` | списки карт цели для `then` и `now` совпадают |
| `now_uses_current_rules_and_packs` | для версии 2016 года `now` берёт защиту `all`, а в паке есть и карты, добавленные в набор позже, с `inGoal: false` |
| `class_filter` | маг без нейтральных: в цели только карты, у которых в `classes` есть `MAGE` |
| `adventure_is_fixed` | NAXX попадает в `fixed`, его карты уже собраны, в паках их нет |
| `mini_set_bought_only_while_sold` | при `buyMiniSets` мини-набор есть в `fixed` только в период продажи, иначе его карты остаются в паке дополнения |
| `core_switch` | `countCore` засчитывает копию как `locked`, иначе копия не учитывается |
| `diamond_copy_counts` | алмазная копия попадает в `locked` |
| `future_and_unknown_cards_are_skipped` | они есть в `skippedCards`, запрос собирается |
| `signature_goal` | в цели только карты из `signature.json` |
| `free_cards_are_not_in_goal` | карт из наборов вида `free` и `reward` нет ни в цели, ни в проценте |
| `first_legendary_bonus_is_used_up` | если в коллекции есть карты набора, `openedBefore` его пака равен 10, иначе 0 |
| `empty_goal` | рыцарь смерти на 2014 год даёт `empty-goal` |
| `missing_price_stays_missing` | цена `null` не превращается в 0 |
| `quantile_and_interval` | для чисел от 1 до 1000 и 0,9: 900, интервал от 881 до 919 |
| `summary_merges_batches` | сводка двух частей равна сводке целого |

- [ ] **Step 2: Запустить тесты.** Ожидается FAIL.
- [ ] **Step 3: Реализовать `buildRequest.ts` и `summary.ts`.**
- [ ] **Step 4: Запустить `npm test && npm run check`.** Ожидается PASS и ни одной ошибки типов.
- [ ] **Step 5: Commit** `feat: build engine requests from settings`

### Task 11: Расчёт из командной строки и итоговая проверка

**Files:**
- Create: `tools/calc.ts`, `tools/worker.ts`, `tests/scenarios.test.ts`, `docs/checks/stage-1.md`

**Interfaces:**
- Consumes: `buildRequest`, `summarize`, `run` из WebAssembly.
- Produces: `node tools/calc.ts --version 2017-08-10 --sets ICECROWN --percent 100 --dust extras --confidence 90 --trials 10000`. Печатает оба результата, цены, план по наборам и список оценок. Попытки делятся между потоками `worker_threads`.

- [ ] **Step 1: Написать тесты.** `dust_per_pack_2015`: средняя пыль пака TGT при распылении всего равна 98,25 ± 3% (исследование HearthSim, 15 109 паков). `protection_helps`: для полного набора со 100% и выключенной пылью средние убывают от правил 2016 года к 2018 и к 2021. `all_versions_run`: для каждой версии со всеми наборами и пылью `extras` 20 попыток проходят без ошибок. `all_pack_types_run`: то же для каждого `PackType` на дату, когда он есть.
- [ ] **Step 2: Запустить тесты.** Ожидается FAIL.
- [ ] **Step 3: Реализовать `calc.ts` и `worker.ts`.**
- [ ] **Step 4: Запустить `npm test`.** Ожидается PASS.
- [ ] **Step 5: Измерить скорость:** последняя версия, все наборы, 100%, `extras`. Требование: 1000 попыток в одном потоке WebAssembly не дольше 2,5 секунды. Если дольше, найти узкое место профилировщиком и ускорить.
- [ ] **Step 6: Записать в `docs/checks/stage-1.md`** ответы для пяти целей, время расчёта и пробелы в данных, чтобы владелец мог их просмотреть.
- [ ] **Step 7: Commit** `feat: add command line calculator and reference checks`

## Готово, когда

- проходят `rustup run stable cargo test --release`, `npm test` и `npm run check`;
- команда из задачи 11 отвечает для любой версии и любого типа паков;
- владелец посмотрел `docs/checks/stage-1.md` и `docs/data-sources.md`.
