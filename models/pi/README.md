# Шаблоны Pi и подключение моделей в bb

Last Updated: 2026-12-16

## Вход по аккаунту

В Settings → Providers проверьте Claude Code (`claude-code`), Codex (`codex`), Kimi Code (`acp-kimi-code`) или Google Antigravity (`acp-antigravity`). Войдите в нужный аккаунт. Проверьте `bb provider list` и `bb provider models ID`. Модели и квоты определяет ваш доступ. Для этого пути Pi устанавливать не требуется. Kimi через API тарифицируется отдельно от Kimi Code.

## По API через Pi

Нужен работающий Pi. Выберите сервисы по отдельности. У NeuralDeep и Cloud.ru ниже реферальные ссылки Вадима. У Яндекса и MWS ссылки обычные.

| Сервис | Что подготовить | Модели |
|---|---|---|
| [NeuralDeep](https://hub.neuraldeep.ru/login?ref=8BFR2XQ) | Свой ключ для `neuraldeep`, отдельный ключ для `neuraldeep-free` при наличии Free | Qwen 4, DeepSeek V4.1 Flash и V4 Pro, GLM-5.4 и 5.3 Flash, Kimi K3.1 Pro, Qwen3.7 Flash. На Free отдельно Qwen3.6 без рассуждения |
| [Яндекс Cloud](https://yandex.cloud/ru/services/ai-studio) | API-ключ и ID каталога | DeepSeek V4.1 Flash, Qwen3.6 и [Алиса](https://aistudio.yandex.ru/ru/docs/ai-studio/concepts/generation/models) с лимитом 65 536 токенов на 16.12.2026 |
| [MWS GPT](https://mws.ru/services/mws-gpt/) | Ключ сервисного аккаунта с ролью gpt.inferencer, имя проекта, имена развёртываний со статусом Active | GLM-5.3, Kimi K2.6 или обе |
| [Cloud.ru](https://cloud.ru/partners/referral/form?referralCode=761019344822) | Key Secret для Foundation Models, сервисный аккаунт уровня проекта | DeepSeek V4 Pro, V4.1 Flash-1017 и OCR-2, GLM-5.3, Flash, FlashX и Kimi K3 |

В [каталоге NeuralDeep](https://neuraldeep.ru/llms-full.txt) используется `deepseek-v4.1-flash`. Номер сборки в ID не добавляйте. Доступ к модели, изображениям и инструментам зависит от ключа и тарифа. OCR-2 предназначена для сканов.

1. В профиле Pi откройте локально `auth.json`. Обычно это папка `~/.pi/agent` или `%USERPROFILE%\.pi\agent`. Если задана переменная `PI_CODING_AGENT_DIR`, используйте её. Добавьте только нужные записи по образцу [auth.example.json](auth.example.json). Впишите свои ключи в локальном редакторе. Не присылайте их в чат, не указывайте в командах. На macOS и Linux ограничьте доступ к файлу через `chmod 600`.
2. В корне распакованного комплекта выполните нужные команды. Замените примеры имён на свои. Для MWS оставьте только параметры активных развёртываний. Для Free выполните отдельную команду при наличии ключа.

```sh
node models/pi/connect.mjs neuraldeep
node models/pi/connect.mjs neuraldeep-free
node models/pi/connect.mjs yandex --folder YOUR_FOLDER_ID
node models/pi/connect.mjs mws --project YOUR_MWS_PROJECT --glm YOUR_MWS_GLM --kimi YOUR_MWS_KIMI
node models/pi/connect.mjs cloudru
```

3. [Скрипт](connect.mjs) работает без сети. Локально проверяет наличие ключа, не проверяет его действительность. Добавляет недостающие записи из [models.json](models.json) по ID, сохраняет настройки существующих моделей и резервную копию изменяемого файла. При отличающемся адресе или протоколе предложит сверить настройки. Если у вас другой тип авторизации, перенесите выбранные блоки вручную.
4. Обновите каталог и проверьте `bb provider models pi`. Если у вас ограничен список `enabledModels`, включите нужные позиции в **Управление LLM-моделями → Настроить Pi**. Скрипт не меняет этот список. Для отката замените изменённый файл резервной копией. На новом профиле удалите только добавленные блоки.

## Локально

Включите LM Studio на 127.0.0.1 с портом 1234 или oMLX на Mac с портом 8000. Сверьте имена в локальном каталоге сервера и [шаблоне](models.json). Если сервер защищён, настройте локальную авторизацию. Значения `lm-studio` и `omlx` в примерах подходят только серверу без проверки ключа. Запустите `node models/pi/connect.mjs lmstudio` или `node models/pi/connect.mjs omlx`. Модели не скачиваются автоматически.

## Инструменты

К API добавляются [Управление LLM-моделями](../../plugins/pi-models/README.md), [Сторож лимитов](../../plugins/limit-guard/README.md) и проверка встроенного **Расхода провайдеров** (`bb--provider-usage`). В Settings → Installed plugins → Provider usage видны доступные квоты. Отсутствие данных не означает нулевой расход. В рамках этих четырёх подключений недельные бюджеты Сторожа работают с Яндексом и Cloud.ru при заданных ценах. Шаблон содержит ориентиры из профиля на 16.12 для Cloud.ru и NeuralDeep в российских рублях за миллион токенов. Сверьте свой тариф. У Яндекса и MWS цены не заполнены.

Появление в меню, ответ на короткий запрос и поддержка инструментов — три разные проверки. Пробные облачные запросы могут тарифицироваться. Для выбора модели используйте меню треда bb.
