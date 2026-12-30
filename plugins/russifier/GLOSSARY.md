# Глоссарий русификатора bb

Last Updated: 2026-12-30 (Fork, Diff, Merge, Rebase, Pull request, PR, Git remote и worktree — по-английски; словарь bb 0.52.1, лента агента, Warm worktrees — по-английски; effort — «Усилие размышлений», описания уровней по-русски, названия Low … Ultra — по-английски; 2026-12-17: слова «чат» нет: Side chat, chat pane, conversation — тоже «тред»; Approve for me — «Автоподтверждение»; 2026-12-16: тред вместо чата, «Усилие», режимы доступа по-русски, «чекаут»; 2026-11-22: + «Не переводим»: названия веток git, меню «/» и «@», сообщения в очереди; «Checkout» → «Другая ветка»; объём токенов — «1 млн», «350 тыс.»; 2026-10-21: раздел «Не переводим»: effort, режимы провайдера, продукты и команды — по-английски)

Единая терминология для словарей в `dict/`. Утверждена Вадимом 2026-10-13 и 2026-10-14, раздел «Не переводим» — 2026-10-21. Одна английская строка — один русский вариант во всём интерфейсе. Поменять термин — сначала здесь, потом во всех словарях (`npm run check` подскажет, где старый вариант).

## Для кого и как

- **Читатель — селлер маркетплейсов без технического бэкграунда.** Простые слова вместо жаргона, если смысл не теряется.
- **Кнопки и пункты меню — инфинитивом:** «Открыть», «Сохранить», «Выбрать папку».
- **Подсказки, ошибки, описания — на «вы»:** «Выберите папку», «Проверьте адрес и попробуйте ещё раз». Без «Пожалуйста».
- **Регистр — как в оригинале по смыслу:** с заглавной только первое слово («Новый тред», не «Новый Тред»).
- **Длина.** Подпись на кнопке или вкладке — не длиннее английской больше чем в 1,4 раза. Если не влезает, сокращайте по смыслу.
- **Типографика:** кавычки «ёлочки», буква «ё», тире «—» с пробелами. Концевые «…», «:», «?» и «!» сохраняются, как в оригинале.

## Не переводим

Правило (Вадим, 2026-10-21: «то, что логично не переводить, пусть на английском останется… Но особенно effort»):
слово остаётся английским, если так его видят в документации, в интерфейсе провайдера и в командах.
В словаре такая строка — пустое значение `""`: движок оставляет её как есть и не переводит по кускам.
Внутри русской фразы термин пишется по-английски: «режим Fast».

- **Названия уровней усилия** (с 0.5.1). None, Low, Medium, High, Extra High, Max, Ultra, Ultracode, Persistent — в меню модели и на кнопке модели.
  Само слово effort — «Усилие размышлений», описания уровней и подсказки — по-русски. Low, Medium и High — ещё и приоритеты
  задач, там они русские («Высокий»), поэтому названия уровней узнаются по месту ([`lib/effort.ts`](lib/effort.ts)).
- **Устоявшиеся термины и названия функций** (с 0.6.0): Warm worktrees,
  bb harness, bb connect, TestFlight, Tailscale, HTTPS, notebook, issue. Название остаётся, пояснение к нему — по-русски:
  «Warm worktrees — это worktree наготове».
- **Термины Git** (с 0.8.0): Fork, Diff,
  Merge, Squash merge, Rebase, Merge base, Auto-merge, Pull request, PR, Git remote, Worktree. Отдельная подпись остаётся
  английской целиком, внутри русской фразы термин строчными, мужского рода и не склоняется: «Показать diff», «Идёт merge
  pull request». Где bb пишет PR, остаётся PR; где Pull request — Pull request. Changes — по-прежнему «Изменения».
- **Скорость провайдера:** Fast, Ultrafast и «Fast mode». Режимы доступа с 2026-12-16 переводятся (раздел «Термины»,
  строка Permission); значения CLI `bb … --permission-mode full|accept-edits|auto` остаются как есть.
- **Продукты, модели и тарифы:** bb, BB, Claude, Claude Code, Codex, Pi, Opus, Sonnet, Haiku, Fable,
  GPT, ChatGPT, Qwen, DeepSeek, GLM, Kimi, LM Studio; тарифы Pro, Max, Plus, Team, Enterprise.
- **Сервисы и протоколы:** GitHub, GitLab, Git, npm, MCP, ACP, CLI, SDK, API, URL, SHA, PR, macOS,
  Windows, Linux, WSL, iPhone, Android, Telegram, VS Code, Cursor, Markdown, Mermaid, JSON, CSV, PDF,
  HTML, SVG, getbb.app, skills.sh.
- **Команды и код:** команды `bb …`, `claude`, `codex`, `pi`, слэш-команды (`/compact`), пути, имена
  файлов (`SKILL.md`, `.env`), флаги (`--json`), переменные (`GH_TOKEN`), названия тем оформления
  (Dracula, Monokai) и языков программирования.
- **Клавиши:** ⌘, ⇧, ⌥, ⌃, Enter, Esc, Tab, Control — как на клавиатуре. Подсказки в скобках вроде «(Enter)» или «(⌘ K)» сохраняются.
- **Названия веток git** (Вадим, 2026-11-22): `main`, `local`, `test`, `preview` — как в git, а не «основная область» или «локально».
  Защищённые зоны в [`lib/protect.ts`](lib/protect.ts): чип ветки под полем ввода треда, значение после «Current:» / «Checkout:» /
  «Branch from:» в выборе ветки и worktree, строки списка веток. Подписи вокруг («Текущая:», «Основная ветка») переводятся.
  Имя ветки внутри шаблона («Пустая ветка: main») движок и так не трогает.
  С bb 0.50.1 ещё: действие «Current: local» в списке веток, заголовок группы окружения в боковой панели (имя
  окружения, иначе ветка, иначе папка) и строки «Branch» / «Checkout» / «Merge base» плагина Git.
- **Что вы и агенты назвали сами** (2026-11-22): имена скиллов и команд с их описаниями, файлы, треды и плагины в меню
  «/» и «@» поля ввода (`docs` — скилл, а не «документы»), текст сообщения в очереди. Заголовки групп меню переводятся.

Остаются русскими: тред и дочерний тред (Вадим, 2026-12-16; до этого — «чат»; с 2026-12-17 «тредом» называются и окна, и боковой тред), скилл,
режим планирования, коммит, ветка, чекаут (2026-12-16; было «основная копия»). «Checkout» в выборе ветки — действие
«Другая ветка», «Checkout:» перед её именем — «Переключиться на:» (2026-11-22). Вернуть английское — пустая
строка в словаре и строка здесь.

## Плейсхолдеры и числа

- **Объём токенов** — «1 млн», «350 тыс.», «1,2 млн», а не «1 мин». bb пишет миллионы строчной m (`1m`), как минуты,
  поэтому одиночное `1m` считается токенами, только когда рядом слово tokens (окно «Context window»: «210 тыс. / 1 млн токенов»);
  в списке тредов `5m` по-прежнему «5 мин». Целая строка «1M tokens» → «1 млн токенов».
- **`{0}`, `{1}`…** — подстановки (имя, число, путь). Сохраняются все; порядок в русской фразе можно менять.
- **Число со словом** — через ICU-plural на этом плейсхолдере, `#` — само число:
  `{0, plural, one {# файл} few {# файла} many {# файлов} other {# файла}}`.
- **Английский хвост множественного числа** — плейсхолдер, который ставит только «s» (`command{1}`, `file{0}s`), — в русском не нужен. Вместо него ставьте plural на число.
- **Фраза, которую bb собирает из кусков** (строка начинается со строчной буквы или обрывается на пробеле): переводите кусок так, чтобы он читался в той же склейке. Не получается — оставьте пустую строку.

## Когда оставлять пустую строку `""`

Пустое значение безопасно: подпись просто останется английской. Оставляйте `""`, если строка:
- служебная, видна только разработчику: проверки форматов, внутренние ошибки, описания API;
- это код, идентификатор, имя иконки, название языка или темы;
- её смысл без контекста непонятен, и перевод может исказить.

## Термины

| English | Русский | Примеры |
|---|---|---|
| Thread(s) | тред(ы) | New thread → Новый тред; Thread actions → Действия с тредом; No threads → Тредов нет |
| Child thread | дочерний тред | Child threads → Дочерние треды; child (метка) → дочерний |
| Parent thread | родительский тред | Assign parent thread → Назначить родительский тред |
| Root threads | основные треды | All threads / Root threads / Child threads → Все / Основные / Дочерние треды |
| Project | проект | Add project → Добавить проект |
| Environment | окружение | New thread in this environment → Новый тред в этом окружении |
| Project checkout, checkout (сущ.) | чекаут (проекта) | Project checkout → Чекаут проекта; Checkouts → Чекауты проекта; Unknown checkout → Неизвестный чекаут. В пояснениях — «папка проекта (чекаут)». Мужской род: «должен быть хотя бы один чекаут» |
| checkout (глагол git) | переключиться | Checkout an existing branch → Переключиться на существующую ветку |
| Worktree | worktree (Вадим, 2026-12-30; до этого — «отдельная копия») | Мужской род, не склоняется: New worktree → Новый worktree; Existing worktree → Готовый worktree. В длинных пояснениях — «worktree — отдельная папка проекта со своей веткой» |
| Workspace | рабочая папка | Open Workspace → Открыть рабочую папку; Personal workspace → Личная рабочая папка |
| Machine, Host, Computer | компьютер | Add a machine → Добавить компьютер; Host offline → Компьютер не в сети |
| Server | сервер | the bb server → сервер bb |
| Plugin | плагин | Installed plugins → Установленные плагины |
| Marketplace (плагинов) | каталог плагинов | Plugin marketplaces → Каталоги плагинов. Не «маркетплейс»: для селлера это WB и Ozon |
| Skill | скилл | Skills → Скиллы; New bb skill → Новый скилл bb |
| Provider | провайдер | Agents & Providers → Агенты и провайдеры |
| Agent | агент | Background agent → Фоновый агент |
| Model | модель | Select a model. → Выберите модель. |
| Reasoning, effort | усилие размышлений; названия уровней не переводим | Reasoning → Усилие размышлений; Cycle reasoning effort forward → Следующий уровень усилия размышлений; Provider, model and reasoning → Провайдер, модель и усилие размышлений; High reasoning effort → Высокое усилие размышлений |
| Turn | ответ (агента) | Stop turn → Остановить ответ; Collapse finished turns → Свернуть завершённые ответы |
| Run (сущ.) | запуск | Stop run → Остановить запуск; No runs yet → Запусков пока нет |
| Message | сообщение | Send message → Отправить сообщение |
| Follow-up | следующее сообщение | Ask a follow-up → Напишите следующее сообщение |
| Queue, queued | очередь, в очереди | Queued messages → Сообщения в очереди; Queue follow-up (Enter) → В очередь (Enter) |
| Steer | дополнить (текущий ответ) | Steer current run (Enter) → Дополнить текущий ответ (Enter); Steer when ready → Дополнить, когда можно |
| Prompt | промпт | Saved prompt → Сохранённый промпт |
| Composer, prompt box | поле ввода | Focus composer → Перейти в поле ввода |
| Draft | черновик | |
| Task(s) | задача(и) | Tasks → Задачи |
| Automation | автоматизация | Scheduled → По расписанию |
| Session | сессия | Allow for session → Разрешить на эту сессию |
| Context window | контекстное окно | |
| Plan, plan mode | план, режим планирования | Exit plan mode → Выйти из режима планирования |
| Goal | цель | |
| Mention | упоминание | @ to mention files → @ — упомянуть файлы |
| Attachment, attach | вложение, прикрепить | Attach files → Прикрепить файлы |
| Usage, limits | расход, лимиты | Provider usage → Расход провайдеров; Usage limits → Лимиты |
| Fork | fork | Fork into new thread → Fork в новый тред; Forked from → Fork треда |
| Handoff | передать в новый тред | Handoff to new thread → Передать в новый тред |
| Chat pane | окно треда | Close focused chat pane → Закрыть активное окно треда |
| Side chat | боковой тред | Start side chat → Начать боковой тред |
| Chat, conversation | тред | Слова «чат» в интерфейсе нет (Вадим, 2026-12-17): Add to chat → Добавить в тред; Swap chats → Поменять треды местами; Edit with chat → Изменить в треде |
| Workflow | сценарий | Workflows → Сценарии |
| Account | аккаунт | Sign in → Войти; Sign out → Выйти |
| Remote access | удалённый доступ | |
| Route (к серверу) | способ подключения | Add a route → Добавить способ подключения |
| Pairing code | код привязки | |
| Require sign-in | требовать вход, обязательный вход | |
| Standby (плагин) | в запасе | |
| Thread outline | оглавление треда | |
| Background script | фоновый скрипт | |
| Лента агента | сейчас — глагол, готово — итог | Reading file → Читает файл; Read file → Файл прочитан |
| Secrets | секреты | Environment variables → Переменные окружения |
| Memory | память | |
| Voice input | голосовой ввод | Microphone → Микрофон |
| Notifications | уведомления | |
| Sidebar | боковая панель | Toggle sidebar → Показать или скрыть боковую панель |
| Panel, right panel | панель, правая панель | New panel tab → Новая вкладка панели |
| Pane | окно (треда) | Close pane → Закрыть окно; Maximize pane → Развернуть окно |
| Split | разделение экрана | Split (глагол) → Разделить |
| Tab | вкладка | Close other tabs → Закрыть другие вкладки |
| Window | окно (приложения) | |
| Home | Главная | |
| Page | страница | |
| Command palette, quick palette | поиск команд | Open quick palette → Открыть поиск команд |
| Preview | просмотр | Built-in preview → Встроенный просмотр |
| File opener | чем открывать | Default opener for .{0} files → Чем открывать файлы .{0} |
| Terminal | терминал | |
| Browser | браузер | |
| Settings, preferences | настройки | |
| Keyboard shortcut | горячие клавиши, сочетание клавиш | Default shortcut → Сочетание по умолчанию |
| Menu, actions | меню, действия | Thread actions → Действия с тредом |
| File, folder, directory, path | файл, папка, папка, путь | Copy file path → Копировать путь к файлу |
| Diff | diff | Show diff panel → Показать панель diff |
| Changes | изменения | Uncommitted changes → Изменения без коммита |
| Commit | коммит; сделать коммит | Commit changes → Сделать коммит; Committed → Коммит сделан |
| Branch | ветка | New branch → Новая ветка |
| Merge, rebase | merge, rebase | Ready to merge → Готово к merge; Merging pull request → Идёт merge pull request |
| Pull request, PR | как в оригинале | Open PRs → Открытые PR; No pull request found → Pull request не найден |
| Repository | репозиторий | |
| Git remote | git remote | No git remote → Нет git remote |
| Source | источник | Plugin source → Источник плагина |
| Review | проверка | PR review → Проверка PR; Plan review → Проверка плана |
| Discard changes, revert, restore | отменить изменения, откатить, восстановить | |
| Archive, unarchive | В архив, Вернуть из архива | Archived threads → Архивные треды; Thread archived → Тред в архиве; Failed to archive thread → Не удалось убрать тред в архив |
| Pin, unpin | закрепить, открепить | Pinned → Закреплённые |
| Unread, mark as read | непрочитанные, отметить прочитанным | |
| Running, working | работает | Thread working → Тред работает |
| Waiting | ждёт | Waiting for approval → Ждёт подтверждения |
| Done, idle | готово, ждёт | |
| Failed, error | ошибка | Failed to X / Couldn't X / Could not X → Не удалось X |
| Loading | загрузка | Loading threads… → Загрузка тредов… |
| Unavailable, offline, online | недоступно, не в сети, в сети | |
| Stop, interrupt | остановить, прервать | |
| Approval, approve | подтверждение, подтвердить | Approve plan → Подтвердить план; Approve for me → Автоподтверждение (режим доступа) |
| Permission | доступ | Permission mode → Режим доступа; Full Access (Full) → Полный доступ (Полный); Accept Edits (Edits) → Правки без подтверждения (Правки); Approve for me (Auto) → Автоподтверждение (Авто), 2026-12-17; Plan Mode (Plan) → Режим планирования (План) — с 2026-12-16; Permission denied → Доступ запрещён; Permission granted → Доступ выдан; Do you want to grant this permission? → Дать доступ? |

## Частые действия

Open → Открыть · Close → Закрыть · Copy → Копировать · Copied → Скопировано · Search → Поиск · Find → Найти · Filter → Фильтр · Add → Добавить · New → Новый / Создать · Create → Создать · Delete → Удалить · Remove → Убрать · Clear → Очистить · Edit → Изменить · Rename → Переименовать · Send → Отправить · Retry → Повторить · Try again → Попробуйте ещё раз · Install → Установить · Uninstall → Удалить · Update → Обновить · Update available → Есть обновление · Restart, Reload (плагин, сервер) → Перезапустить · Refresh, Reload (страница, список) → Обновить · Enable / Disable → Включить / Выключить · Show / Hide → Показать / Скрыть · Collapse / Expand → Свернуть / Развернуть · Toggle X → Показать или скрыть X · Save → Сохранить · Cancel → Отмена · Done → Готово · Choose, Select → Выбрать · Move → Перенести · Import / Export → Импорт / Экспорт · Download → Скачать · Upload → Загрузить · Share → Поделиться · Expose a port → Открыть порт · Allow / Deny → Разрешить / Запретить · Continue → Продолжить · Back → Назад · Next → Далее · Learn more → Подробнее · Details → Подробности · More → Ещё · Just now → Только что · Yesterday → Вчера · {0}m ago → {0} мин назад · {0}h ago → {0} ч назад · {0}d ago → {0} дн. назад
