# REST API для системы управления рестораном

Курсовая работа по ПМ4 «Разработка браузерных приложений», тема № 10.

API хранит блюда, категории и столики. Гость смотрит доступное меню. Пользователь оформляет заказ на столик и просматривает свои заказы. Администратор редактирует меню, видит все заказы и меняет их статусы.

## Запуск

### Windows, одной командой

Распакуй проект и запусти `Start-Restaurant.cmd` двойным щелчком из папки `restaurant-api`. Нужен Node.js 24 x64. Для первой установки пакетов и загрузки движка Prisma нужен интернет.

Скрипт запускает локальный PostgreSQL на порту `54328`, создаёт базу, применяет миграции и добавляет начальные данные. Затем он проверяет `GET /api/categories` на `http://127.0.0.1:3000` и открывает ответ в браузере. Консоль показывает путь к локальному файлу с `ADMIN_EMAIL` и `ADMIN_PASSWORD`. База и настройки хранятся в `%LOCALAPPDATA%\RestaurantApi`. Если путь проекта содержит кириллицу, скрипт копирует исполняемые файлы PostgreSQL в локальную папку без кириллицы, чтобы база могла использовать UTF-8. Чтобы завершить работу, нажми `Ctrl+C` в окне запуска.

Чтобы выполнить также тесты, из папки проекта запусти `./Start-Restaurant.cmd --verify`. Тесты используют отдельную базу. После проверки маршрута в этом режиме сервер завершает работу.

### Ручная настройка PostgreSQL

Нужны [Node.js 24 с npm](https://nodejs.org/en/download) и запущенный PostgreSQL. Если PostgreSQL ещё не установлен, установщик для Windows есть на [сайте PostgreSQL](https://www.postgresql.org/download/windows/). Команды ниже выполняются в PowerShell из папки с проектом.

1. Подключись к PostgreSQL как администратор БД, например через `psql -U postgres`, и создай отдельную роль приложения и базу. В команде `\password` введи собственный пароль.

   ```sql
   CREATE ROLE restaurant LOGIN;
   \password restaurant
   CREATE DATABASE restaurant_api OWNER restaurant;
   ```

2. Скопируй файл настроек и сгенерируй случайный секрет JWT.

   ```powershell
   Copy-Item .env.example .env
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```

3. В `.env` укажи пароль PostgreSQL в `DATABASE_URL`, вставь вывод команды в `JWT_SECRET` и задай собственный `ADMIN_PASSWORD` от 8 символов. Если в пароле PostgreSQL есть специальные символы URL, введи их в закодированном виде. `ADMIN_EMAIL` можно оставить `admin@example.test`. При повторном запуске заполнения базы пароль существующего администратора сохраняется.
4. Установи пакеты, сгенерируй Prisma Client, примени миграцию и заполни базу категориями, столиками и тестовой учётной записью администратора.

   ```powershell
   npm ci
   npm run db:validate
   npm run db:generate
   npm run db:migrate
   npm run db:seed
   npm start
   ```

5. Проверь подключение. Сервер по умолчанию слушает только локальный адрес `127.0.0.1:3000`.

   ```powershell
   Invoke-RestMethod http://127.0.0.1:3000/api/categories
   ```

В новой базе каталог блюд пуст. Первое блюдо добавляется через `POST /api/dishes` с токеном администратора. ID категории бери из `GET /api/categories`.

## Структура проекта

| Путь | Что находится внутри |
|---|---|
| `src/routes` | URL, методы и подключение проверок |
| `src/controllers` | Чтение данных запроса, вызовы сервисов и HTTP-ответы |
| `src/services` | Операции с меню и заказами, учётные записи, хеширование и расчёт суммы |
| `src/middleware` | Проверка JWT и роли, валидация, преобразование ошибок |
| `src/config` | Настройки сервера и подключение Prisma к PostgreSQL |
| `src/http` | Схемы входных данных и класс ошибки API |
| `prisma` | Модель базы, SQL-миграция и заполнение тестовыми данными |
| `test` | Проверки логики, HTTP-обработчиков и отдельный сценарий с PostgreSQL |

Запрос проходит через маршрут, проверки, контроллер и сервис. Сервис обращается к PostgreSQL через Prisma Client. Например, меню выбирается через `include: { category: true }`, а заказ содержит связанный столик, позиции и названия блюд.

## ER-диаграмма

![ER-диаграмма базы данных ресторана](docs/er-diagram.png)

`PK` обозначает первичный ключ, `FK` — внешний, `UK` — уникальное поле. Пара `orderId` и `dishId` в `OrderItem` тоже уникальна. Цена хранится как `DECIMAL(10,2)`. В позиции заказа сохраняется цена на момент оформления. Удаление блюда, которое входит в заказ, блокирует внешний ключ.

## Маршруты

Базовый адрес — `http://127.0.0.1:3000`. Заголовки `Content-Type: application/json` и `Authorization: Bearer <accessToken>` указываются в столбце «Заголовки». Прочерк означает, что специальный заголовок или параметр не требуется. В таблице перечислены параметры пути. Документированные маршруты обходятся без параметров строки запроса.

| Метод и путь | Назначение | Доступ | Параметры | Заголовки | Успех | Типичные ошибки |
|---|---|---|---|---|---:|---|
| `POST /api/auth/register` | Создать аккаунт | Все | — | Content-Type | 201 | 400, 409, 415 |
| `POST /api/auth/login` | Проверить пароль и выдать JWT | Все | — | Content-Type | 200 | 400, 401, 415 |
| `GET /api/categories` | Список категорий | Все | — | — | 200 | 500 |
| `GET /api/dishes` | Список блюд с категориями | Все | — | Authorization для скрытых блюд | 200 | 401, 500 |
| `GET /api/dishes/:id` | Одно блюдо с категорией | Все | `id` | Authorization для скрытого блюда | 200 | 400, 401, 404 |
| `POST /api/dishes` | Добавить блюдо | Администратор | — | Content-Type, Authorization | 201 | 400, 401, 403, 404, 415 |
| `PATCH /api/dishes/:id` | Изменить указанные поля | Администратор | `id` | Content-Type, Authorization | 200 | 400, 401, 403, 404, 415 |
| `DELETE /api/dishes/:id` | Удалить блюдо | Администратор | `id` | Authorization | 200 | 400, 401, 403, 404, 409 |
| `GET /api/tables` | Список столиков | Пользователь, администратор | — | Authorization | 200 | 401, 500 |
| `POST /api/orders` | Оформить заказ | Пользователь, администратор | — | Content-Type, Authorization | 201 | 400, 401, 404, 409, 415 |
| `GET /api/orders` | Список заказов | Пользователь — свои, администратор — все | — | Authorization | 200 | 401, 500 |
| `GET /api/orders/:id` | Заказ с позициями и столиком | Владелец или администратор | `id` | Authorization | 200 | 400, 401, 404 |
| `PATCH /api/orders/:id/status` | Изменить статус заказа | Администратор | `id` | Content-Type, Authorization | 200 | 400, 401, 403, 404, 409, 415 |

Код `401` на открытых маршрутах меню возможен, если клиент передал недействительный токен. Ошибка `500` может возникнуть у любой операции при внутреннем сбое. Запрос с телом больше 100 КБ получает `413`.

### Регистрация и вход

`POST /api/auth/register`. Запрос и ответ `201`.

```json
{"name":"Роман","email":"roman@example.test","password":"demo-password-2026"}
```

```json
{"user":{"id":2,"name":"Роман","email":"roman@example.test","role":"user"}}
```

Email уникален. Поле `role` при регистрации не принимается. Пароль хранится как хеш scrypt со случайной солью.

`POST /api/auth/login`. Запрос и ответ `200`.

```json
{"email":"roman@example.test","password":"demo-password-2026"}
```

```json
{"user":{"id":2,"name":"Роман","email":"roman@example.test","role":"user"},"accessToken":"<JWT>","tokenType":"Bearer","expiresIn":3600}
```

JWT действует один час. Скопируй `accessToken` из ответа и передай его как `Authorization: Bearer <accessToken>`. Для операций администратора войди отдельно с `ADMIN_EMAIL` и `ADMIN_PASSWORD`.

### Категории и столики

`GET /api/categories`. Тело запроса отсутствует. Ответ `200`.

```json
[{"id":1,"name":"Горячие блюда"}]
```

`GET /api/tables`. Тело запроса отсутствует. Ответ `200`.

```json
[{"id":1,"number":1,"seats":2}]
```

### Блюда

Цена передаётся строкой с двумя знаками после точки. `isAvailable` при создании необязательное поле, по умолчанию `true`. Скрытые блюда видны администратору.

`GET /api/dishes`. Тело запроса отсутствует. Ответ `200`.

```json
[{"id":1,"categoryId":1,"name":"Паста","description":"Паста с томатным соусом","price":"2400.00","isAvailable":true,"category":{"id":1,"name":"Горячие блюда"}}]
```

`GET /api/dishes/1`. Тело запроса отсутствует. Ответ `200`.

```json
{"id":1,"categoryId":1,"name":"Паста","description":"Паста с томатным соусом","price":"2400.00","isAvailable":true,"category":{"id":1,"name":"Горячие блюда"}}
```

`POST /api/dishes`. Запрос и ответ `201`.

```json
{"categoryId":1,"name":"Паста","description":"Паста с томатным соусом","price":"2400.00"}
```

```json
{"id":1,"categoryId":1,"name":"Паста","description":"Паста с томатным соусом","price":"2400.00","isAvailable":true,"category":{"id":1,"name":"Горячие блюда"}}
```

`PATCH /api/dishes/1`. Запрос и ответ `200`.

```json
{"price":"2600.00"}
```

```json
{"id":1,"categoryId":1,"name":"Паста","description":"Паста с томатным соусом","price":"2600.00","isAvailable":true,"category":{"id":1,"name":"Горячие блюда"}}
```

`DELETE /api/dishes/1`. Тело запроса отсутствует. Ответ `200`, если блюдо ещё не использовано в заказе.

```json
{"id":1,"deleted":true}
```

При удалении блюда из заказа API возвращает `409 RELATED_RECORDS`. Для PostgreSQL 18 обработчик также сопоставляет SQLSTATE `23001` с этим конфликтом. Связанное с заказом блюдо можно скрыть через `PATCH` с телом `{"isAvailable":false}`.

### Заказы

Столик выбирается по `id` из `GET /api/tables`. Запрос на создание принимает от 1 до 100 уникальных позиций. Количество в каждой позиции целое и положительное. Сервер берёт владельца из подтверждённого JWT и сам рассчитывает сумму.

`POST /api/orders`. Запрос и ответ `201`.

```json
{"tableId":1,"items":[{"dishId":1,"quantity":2}]}
```

```json
{
  "id":1,"userId":2,"tableId":1,"status":"NEW","createdAt":"2026-11-24T15:00:00.000Z",
  "table":{"id":1,"number":1,"seats":2},
  "items":[{"id":1,"orderId":1,"dishId":1,"quantity":2,"unitPrice":"2400.00","dish":{"name":"Паста"}}],
  "total":"4800.00"
}
```

`GET /api/orders`. Тело запроса отсутствует. Ответ `200`.

```json
[
  {
    "id":1,"userId":2,"tableId":1,"status":"NEW","createdAt":"2026-11-24T15:00:00.000Z",
    "table":{"id":1,"number":1,"seats":2},
    "items":[{"id":1,"orderId":1,"dishId":1,"quantity":2,"unitPrice":"2400.00","dish":{"name":"Паста"}}],
    "total":"4800.00"
  }
]
```

`GET /api/orders/1`. Тело запроса отсутствует. Ответ `200`.

```json
{
  "id":1,"userId":2,"tableId":1,"status":"NEW","createdAt":"2026-11-24T15:00:00.000Z",
  "table":{"id":1,"number":1,"seats":2},
  "items":[{"id":1,"orderId":1,"dishId":1,"quantity":2,"unitPrice":"2400.00","dish":{"name":"Паста"}}],
  "total":"4800.00"
}
```

`PATCH /api/orders/1/status`. Запрос и ответ `200`.

```json
{"status":"PREPARING"}
```

```json
{
  "id":1,"userId":2,"tableId":1,"status":"PREPARING","createdAt":"2026-11-24T15:00:00.000Z",
  "table":{"id":1,"number":1,"seats":2},
  "items":[{"id":1,"orderId":1,"dishId":1,"quantity":2,"unitPrice":"2400.00","dish":{"name":"Паста"}}],
  "total":"4800.00"
}
```

Основная последовательность — `NEW → PREPARING → COMPLETED`. Администратор также может отменить заказ в `NEW` или `PREPARING`. Запрещённый переход возвращает `409`. Обычный пользователь, который запрашивает заказ другого пользователя, получает `404`.

### Ответы с ошибками

При ошибке ответ содержит объект `error` с кодом и сообщением. У ошибок валидации есть список полей `details`.

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Проверь поля запроса.",
    "details": [{"field":"items.0.quantity","message":"Too small: expected number to be >=1"}]
  }
}
```

## Проверка

Запусти `npm test`, чтобы проверить хеширование, расчёт суммы, переходы между статусами, JWT, права доступа и валидацию запросов. Для этих тестов база не нужна.

Интеграционный сценарий выполняется с PostgreSQL. Создай отдельную тестовую базу, укажи её строку подключения в `TEST_DATABASE_URL`, примени к ней миграцию и запусти `npm run test:api`.

```powershell
$env:TEST_DATABASE_URL = 'postgresql://restaurant:local_password@127.0.0.1:5432/restaurant_api_test?schema=public'
$appDatabaseUrl = $env:DATABASE_URL
$env:DATABASE_URL = $env:TEST_DATABASE_URL
npm run db:migrate
$env:DATABASE_URL = $appDatabaseUrl
npm run test:api
```

Для ручной демонстрации сначала отправь запрос создания блюда без JWT, затем с JWT обычного пользователя. Получишь `401` и `403`. С токеном администратора создай тестовое блюдо, получи список и карточку, измени цену и удали его. Создай другое блюдо и оформи заказ от имени пользователя. Покажи столик, позиции, сумму, изменение статуса администратором и `409` при удалении блюда из заказа.

## Репозиторий

Для сдачи в репозиторий входят исходники, миграции, тесты, README и `.env.example`. Файл `package-lock.json` входит в проект и фиксирует версии зависимостей. Настройки с паролями, секрет JWT, `node_modules` и сгенерированный Prisma Client исключены через `.gitignore`.

## Документация технологий

- [Node.js](https://nodejs.org/docs/latest-v24.x/api/)
- [Обработка ошибок Express](https://expressjs.com/en/guide/error-handling.html)
- [Генерация Prisma Client](https://www.prisma.io/docs/orm/v7/prisma-schema/overview/generators)
- [Prisma и PostgreSQL](https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/postgresql)
- [Ограничения PostgreSQL](https://www.postgresql.org/docs/current/ddl-constraints.html)
- [JWT, RFC 7519](https://www.rfc-editor.org/rfc/rfc7519)
