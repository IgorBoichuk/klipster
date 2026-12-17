# Lite store

Інтернет-магазин з адмінкою на Next.js і MySQL: каталог, замовлення, Нова Пошта й Укрпошта, оплата, імпорт і експорт товарів.

**Установка на хостинг або комп'ютер:** [docs/readme.txt](docs/readme.txt).

## Розробка

```bash
npm install
npm run dev          # http://localhost:3000; без налаштувань відкриється майстер установки /install
```

Доступ до бази: майстер установки (`storage/config.json`) або змінні в `.env` (`DATABASE_URL`, `DB_PREFIX`, `DB_APP_PREFIX`). Приклад — [docs/env.example](docs/env.example).

## Збірка для розгортання

```bash
npm run package      # release/lite-store-<версія>.zip
```

Архів містить готовий сервер (Next.js standalone) з драйверами бази для Windows і Linux. На хостингу не потрібні `npm install` і збірка.

## Структура

- `src/app` — сторінки сайту й адмінки, `src/app/install` — майстер установки
- `pages/api` — API (`pages/api/admin` — адмінка, `pages/api/install.ts` — установка)
- `src/server` — робота з базою; назви таблиць з приставкою — `src/server/tables.ts`, конфігурація — `src/server/config.ts`
- `src/server/install` — структура таблиць нової бази й початкові дані
- `scripts/package.mjs` — збірка архіву для розгортання
