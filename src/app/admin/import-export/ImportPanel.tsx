"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { adminFetch, invalidateReference } from "@/shared/admin/api";
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Field,
  inputClass,
} from "@/shared/admin/ui";
import { ProfileBar } from "@/shared/admin/ProfileBar";
import { cn } from "@/config";
import type {
  ColumnMapping,
  ImportEntity,
  ImportJob,
  ImportOptions,
  ImportPreview,
  ImportProfile,
  ImportProfileSettings,
  SourceInfo,
  TargetOption,
} from "@/types/importExport";

const MATCH_KEYS: Record<
  ImportEntity,
  Array<{ value: string; label: string; needs: string[] }>
> = {
  products: [
    { value: "sku", label: "Артикул", needs: ["f:sku"] },
    { value: "id", label: "ID товару", needs: ["f:id"] },
    {
      value: "brandSku",
      label: "Бренд + артикул",
      needs: ["f:manufacturer", "f:sku"],
    },
    { value: "model", label: "Модель", needs: ["f:model"] },
  ],
  categories: [
    {
      value: "id",
      label: "ID категорії (зміна шляху перейменовує / переносить)",
      needs: ["f:id"],
    },
    { value: "path", label: "Шлях «Розділ > Категорія»", needs: ["f:path"] },
  ],
};

const DEFAULT_OPTIONS = (entity: ImportEntity): ImportOptions => ({
  matchBy: entity === "products" ? "sku" : "id",
  createNew: false,
  skipEmpty: true,
  createMissing: true,
});

const ENTITY_LABEL: Record<ImportEntity, string> = {
  products: "Товари",
  categories: "Категорії",
};

const formatSize = (bytes: number) =>
  bytes > 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} МБ`
    : `${Math.ceil(bytes / 1024)} КБ`;

export const Stat = ({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone?: "green" | "amber" | "red";
}) => (
  <div
    className={cn(
      "rounded-lg border px-3 py-2",
      tone === "green" && "border-green-200 bg-green-50",
      tone === "amber" && "border-amber-200 bg-amber-50",
      tone === "red" && "border-red-200 bg-red-50",
      !tone && "border-slate-200 bg-slate-50",
    )}
  >
    <div className="text-xs 3xl:text-base text-slate-500">{label}</div>
    <div className="text-lg 3xl:text-2xl font-semibold">
      {value.toLocaleString("uk-UA")}
    </div>
  </div>
);

const IssueList = ({
  issues,
  total,
}: {
  issues: Array<{ line: number; message: string }>;
  total: number;
}) =>
  issues.length ? (
    <details
      className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm 3xl:text-lg"
      open={issues.length <= 10}
    >
      <summary className="cursor-pointer font-medium text-red-800">
        Зауваження: {total}
      </summary>
      <ul className="mt-2 grid max-h-72 gap-1 overflow-y-auto">
        {issues.map((issue, index) => (
          <li key={index}>
            <span className="text-slate-500">
              {issue.line === 1 ? "Колонки" : `Рядок ${issue.line}`}:
            </span>{" "}
            {issue.message}
          </li>
        ))}
      </ul>
      {total > issues.length && (
        <p className="pt-2 text-slate-500">…і ще {total - issues.length}</p>
      )}
    </details>
  ) : null;

// ---------- співставлення ----------

interface MappingRow {
  name: string;
  samples: string[];
  filled: number | null; // null — колонки немає в поточному файлі (є лише в профілі)
}

const TargetSelect = ({
  column,
  value,
  targets,
  onChange,
}: {
  column: string;
  value: string;
  targets: TargetOption[];
  onChange: (value: string) => void;
}) => {
  const groups = useMemo(() => {
    const map = new Map<string, TargetOption[]>();
    for (const target of targets)
      map.set(target.group, [...(map.get(target.group) ?? []), target]);
    return [...map];
  }, [targets]);
  const newName = column
    .replace(/^.*\[(.+?)\]$/, "$1")
    .replace(/^.*\//, "")
    .replace(/^характеристика\s*:\s*/i, "")
    .trim()
    .slice(0, 64);
  const known =
    value === "" ||
    targets.some((target) => target.value === value) ||
    value.startsWith("n:");

  return (
    <select
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className={cn(inputClass, value ? "border-amber-400 bg-amber-50" : "")}
      aria-label={`Поле для колонки ${column}`}
    >
      <option value="">— не імпортувати —</option>
      {groups.map(([group, options]) => (
        <optgroup key={group} label={group}>
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </optgroup>
      ))}
      {targets.some((target) => target.group === "Характеристики") && (
        <optgroup label="Нова характеристика">
          <option value={`n:${newName}`}>+ Створити «{newName}»</option>
          {value.startsWith("n:") && value !== `n:${newName}` && (
            <option value={value}>+ Створити «{value.slice(2)}»</option>
          )}
        </optgroup>
      )}
      {!known && <option value={value}>Невідоме поле ({value})</option>}
    </select>
  );
};

// ---------- панель імпорту ----------

export const ImportPanel = () => {
  const [profiles, setProfiles] = useState<ImportProfile[]>([]);
  const [profileId, setProfileId] = useState(0);
  const [entity, setEntity] = useState<ImportEntity>("products");
  const [sourceType, setSourceType] = useState<"file" | "url">("file");
  const [url, setUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [source, setSource] = useState<SourceInfo | null>(null);
  const [xmlItemPath, setXmlItemPath] = useState<string | undefined>(undefined);
  const [targets, setTargets] = useState<TargetOption[]>([]);
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [options, setOptions] = useState<ImportOptions>(
    DEFAULT_OPTIONS("products"),
  );
  const [onlyMapped, setOnlyMapped] = useState(false);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [job, setJob] = useState<ImportJob | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const loadProfiles = useCallback(async () => {
    const list = await adminFetch<Array<ImportProfile | { kind: "export" }>>(
      "GET",
      "/ie-profiles",
    );
    setProfiles(
      list.filter(
        (profile): profile is ImportProfile => profile.kind === "import",
      ),
    );
  }, []);

  const loadJob = useCallback(async () => {
    const result = await adminFetch<{ job: ImportJob | null }>(
      "GET",
      "/import",
    );
    setJob(result.job);
    return result.job;
  }, []);

  useEffect(() => {
    loadProfiles().catch((err) => setError((err as Error).message));
    loadJob().catch(() => undefined);
  }, [loadProfiles, loadJob]);

  // Поля бази для вибору (без файлу — щоб показати збережений профіль)
  useEffect(() => {
    adminFetch<TargetOption[]>("GET", `/import/targets?entity=${entity}`)
      .then(setTargets)
      .catch((err) => setError((err as Error).message));
  }, [entity]);

  useEffect(() => {
    if (job?.status !== "running") return;
    const timer = setInterval(() => {
      loadJob()
        .then((next) => {
          if (next && next.status !== "running") invalidateReference();
        })
        .catch(() => undefined);
    }, 1500);
    return () => clearInterval(timer);
  }, [job?.status, loadJob]);

  // Будь-яка зміна налаштувань робить попередню перевірку неактуальною
  useEffect(
    () => setPreview(null),
    [mapping, options, entity, xmlItemPath, source?.token],
  );

  const applyProfile = (profile: ImportProfile | null) => {
    setProfileId(profile?.id ?? 0);
    setSource(null);
    setFile(null);
    setPreview(null);
    setError(null);
    const settings = profile?.settings;
    const nextEntity = settings?.entity ?? "products";
    setEntity(nextEntity);
    setSourceType(settings?.source.type ?? "file");
    setUrl(settings?.source.url ?? "");
    setXmlItemPath(settings?.xmlItemPath);
    setMapping(settings?.mapping ?? {});
    setOptions(settings?.options ?? DEFAULT_OPTIONS(nextEntity));
  };

  const settings = (): ImportProfileSettings => ({
    entity,
    source:
      sourceType === "url"
        ? { type: "url", url: url.trim() }
        : { type: "file" },
    xmlItemPath,
    mapping,
    options,
  });

  /** Новий файл: колонки з профілю зберігають своє співставлення, решта — автоматично (лише без профілю) */
  const acceptSource = (info: SourceInfo) => {
    setSource(info);
    setXmlItemPath(info.xml?.itemPath);
    setTargets(info.targets);
    setMapping((previous) => {
      const next: ColumnMapping = {};
      const fromProfile = profileId > 0;
      for (const column of info.columns) {
        next[column.name] =
          column.name in previous
            ? previous[column.name]
            : fromProfile
              ? ""
              : (info.suggested[column.name] ?? "");
      }
      // Колонки профілю, яких немає у файлі, лишаються (щоб не загубити налаштування)
      for (const [column, target] of Object.entries(previous))
        if (!(column in next) && target) next[column] = target;
      return next;
    });
  };

  const readSource = async () => {
    setBusy("read");
    setError(null);
    setMessage(null);
    try {
      let info: SourceInfo;
      if (sourceType === "url") {
        info = await adminFetch<SourceInfo>("POST", "/import/url", {
          url: url.trim(),
          entity,
          xmlItemPath,
        });
      } else {
        if (!file) throw new Error("Оберіть файл");
        const query = new URLSearchParams({
          entity,
          name: file.name,
          ...(xmlItemPath ? { xmlItemPath } : {}),
        });
        const response = await fetch(`/api/admin/import/upload?${query}`, {
          method: "POST",
          headers: { "content-type": "application/octet-stream" },
          body: file,
          cache: "no-store",
        });
        const data = await response.json().catch(() => null);
        if (response.status === 401)
          window.location.href = "/admin/login?next=/admin/import-export";
        if (!response.ok)
          throw new Error(data?.error ?? `Помилка ${response.status}`);
        info = data as SourceInfo;
      }
      acceptSource(info);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const changeXmlItem = async (path: string) => {
    if (!source) return;
    setBusy("read");
    setError(null);
    try {
      setXmlItemPath(path);
      acceptSource(
        await adminFetch<SourceInfo>("POST", "/import/analyze", {
          token: source.token,
          entity,
          xmlItemPath: path,
        }),
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const autoMap = () => {
    if (!source) return;
    setMapping((previous) => {
      const next = { ...previous };
      const used = new Set(
        Object.values(next).filter(
          (target) => target.startsWith("f:") && target !== "f:photos",
        ),
      );
      for (const [column, target] of Object.entries(source.suggested)) {
        if (next[column] || !target || used.has(target)) continue;
        next[column] = target;
        if (target.startsWith("f:") && target !== "f:photos") used.add(target);
      }
      return next;
    });
  };

  const request = () => ({ token: source?.token, ...settings() });

  const cancel = async () => {
    if (
      !window.confirm(
        "Зупинити імпорт? Вже записані товари лишаться зміненими.",
      )
    )
      return;
    try {
      setJob(
        (await adminFetch<{ job: ImportJob }>("POST", "/import/cancel")).job,
      );
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const check = async () => {
    setBusy("preview");
    setError(null);
    setMessage(null);
    try {
      setPreview(
        (
          await adminFetch<{ preview: ImportPreview }>(
            "POST",
            "/import/preview",
            request(),
          )
        ).preview,
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const run = async () => {
    if (!preview) return;
    if (
      !window.confirm(
        `Записати зміни в базу? Буде створено ${preview.create} і оновлено ${preview.update}. Скасувати це не можна — для резервної копії зробіть експорт.`,
      )
    )
      return;
    setBusy("run");
    setError(null);
    try {
      const result = await adminFetch<{ job: ImportJob }>(
        "POST",
        "/import/run",
        request(),
      );
      setJob(result.job);
      setPreview(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  // Рядки таблиці співставлення: колонки файлу + збережені в профілі
  const rows: MappingRow[] = useMemo(() => {
    const list: MappingRow[] = source
      ? source.columns.map((column) => ({
          name: column.name,
          samples: column.samples,
          filled: column.filled,
        }))
      : [];
    const inFile = new Set(list.map((row) => row.name));
    for (const [column, target] of Object.entries(mapping))
      if (!inFile.has(column) && target)
        list.push({ name: column, samples: [], filled: null });
    return onlyMapped ? list.filter((row) => mapping[row.name]) : list;
  }, [source, mapping, onlyMapped]);

  const mappedTargets = new Set(
    Object.entries(mapping)
      .filter(
        ([column, target]) =>
          target &&
          (!source || source.columns.some((item) => item.name === column)),
      )
      .map(([, target]) => target),
  );
  const mappedCount = Object.values(mapping).filter(Boolean).length;
  const matchKey =
    MATCH_KEYS[entity].find((item) => item.value === options.matchBy) ??
    MATCH_KEYS[entity][0];
  const keyMissing = matchKey.needs.filter(
    (target) => !mappedTargets.has(target),
  );
  const isRunning = job?.status === "running";
  const targetLabel = (value: string) =>
    targets.find((target) => target.value === value)?.label ??
    (value.startsWith("n:") ? `Нова: ${value.slice(2)}` : value);
  const duplicates = Object.entries(
    Object.values(mapping)
      .filter(
        (target) =>
          target.startsWith("f:") &&
          !["f:photos", "f:categories", "f:images"].includes(target),
      )
      .reduce<Record<string, number>>(
        (acc, target) => ({ ...acc, [target]: (acc[target] ?? 0) + 1 }),
        {},
      ),
  )
    .filter(([, count]) => count > 1)
    .map(([target]) => targetLabel(target));

  return (
    <div className="grid gap-4">
      <Card title="Профіль імпорту">
        <ProfileBar<ImportProfile>
          kind="import"
          profiles={profiles}
          selectedId={profileId}
          onSelect={applyProfile}
          onDetach={() => setProfileId(0)}
          getSettings={settings}
          onSaved={(profile) => {
            setProfileId(profile.id);
            loadProfiles().catch(() => undefined);
          }}
          onDeleted={() => {
            applyProfile(null);
            loadProfiles().catch(() => undefined);
          }}
          onError={setError}
          onMessage={setMessage}
        />
        <p className="pt-2 text-xs 3xl:text-base text-slate-500">
          Профіль зберігає джерело (посилання на файл), співставлення колонок і
          налаштування. Наступного разу достатньо обрати профіль і файл.
        </p>
      </Card>

      <Card title="1. Джерело">
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Що імпортуємо" htmlFor="import-entity">
            <select
              id="import-entity"
              value={entity}
              onChange={(event) => {
                const next = event.target.value as ImportEntity;
                setEntity(next);
                setOptions(DEFAULT_OPTIONS(next));
                setMapping({});
                setSource(null);
              }}
              className={inputClass}
            >
              <option value="products">Товари</option>
              <option value="categories">Категорії</option>
            </select>
          </Field>
          <Field label="Звідки">
            <div className="flex gap-4 py-2">
              <label className="inline-flex items-center gap-2 text-sm 3xl:text-lg">
                <input
                  type="radio"
                  checked={sourceType === "file"}
                  onChange={() => setSourceType("file")}
                  className="accent-amber-500"
                />{" "}
                Файл з комп’ютера
              </label>
              <label className="inline-flex items-center gap-2 text-sm 3xl:text-lg">
                <input
                  type="radio"
                  checked={sourceType === "url"}
                  onChange={() => setSourceType("url")}
                  className="accent-amber-500"
                />{" "}
                Посилання
              </label>
            </div>
          </Field>
          {sourceType === "file" ? (
            <Field
              key="file"
              label="Файл"
              hint="XLSX, CSV (UTF-8 або Windows-1251) чи XML / YML будь-якої структури, до 120 МБ"
              htmlFor="import-file"
              className="md:col-span-2"
            >
              <input
                id="import-file"
                type="file"
                accept=".xlsx,.csv,.xml,.yml,.txt"
                onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                className="block w-full text-sm 3xl:text-lg file:mr-3 file:rounded-lg file:border file:border-slate-300 file:bg-white file:px-4 file:py-2 file:text-sm hover:file:bg-slate-50"
              />
            </Field>
          ) : (
            <Field
              key="url"
              label="Посилання на файл"
              hint="Напр. XML-прайс постачальника. Посилання зберігається в профілі"
              htmlFor="import-url"
              className="md:col-span-2"
            >
              <input
                id="import-url"
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                placeholder="https://supplier.com/price.xml"
                className={inputClass}
              />
            </Field>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3 pt-4">
          <Button
            variant="primary"
            onClick={readSource}
            disabled={
              busy !== null ||
              isRunning ||
              (sourceType === "file" ? !file : !url.trim())
            }
          >
            {busy === "read"
              ? "Читання…"
              : sourceType === "url"
                ? "Завантажити й прочитати"
                : "Прочитати файл"}
          </Button>
          {source && (
            <span className="text-sm 3xl:text-lg text-slate-600">
              {source.fileName} · {source.format.toUpperCase()} ·{" "}
              {formatSize(source.size)} · рядків:{" "}
              {source.rows.toLocaleString("uk-UA")} · колонок:{" "}
              {source.columns.length}
            </span>
          )}
        </div>
        {source?.xml && (
          <div className="pt-3 max-w-xl">
            <Field
              label="Елемент XML з одним товаром"
              hint="Визначено автоматично; змініть, якщо колонки не ті"
              htmlFor="xml-item"
            >
              <select
                id="xml-item"
                value={source.xml.itemPath}
                onChange={(event) => changeXmlItem(event.target.value)}
                className={inputClass}
              >
                {source.xml.candidates.map((item) => (
                  <option key={item.path} value={item.path}>
                    {item.path} ({item.count.toLocaleString("uk-UA")})
                  </option>
                ))}
              </select>
            </Field>
          </div>
        )}
      </Card>

      <Card
        title={`2. Співставлення полів (${mappedCount})`}
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <Checkbox
              checked={onlyMapped}
              onChange={setOnlyMapped}
              label="Лише співставлені"
            />
            {source && <Button onClick={autoMap}>Доповнити автоматично</Button>}
            <Button
              variant="ghost"
              onClick={() =>
                setMapping((previous) =>
                  Object.fromEntries(
                    Object.keys(previous).map((key) => [key, ""]),
                  ),
                )
              }
            >
              Очистити
            </Button>
          </div>
        }
      >
        {!rows.length ? (
          <p className="text-sm 3xl:text-lg text-slate-500">
            Прочитайте файл — тут з’являться його колонки. Для кожної оберіть
            поле в базі; неспівставлені колонки не імпортуються.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm 3xl:text-lg">
              <thead className="text-left text-slate-500">
                <tr>
                  <th className="py-2 pr-3 font-medium">Колонка у файлі</th>
                  <th className="py-2 pr-3 font-medium">Приклади значень</th>
                  <th className="w-[38%] py-2 font-medium">Поле в базі</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr
                    key={row.name}
                    className={cn(
                      "border-t border-slate-100 align-top",
                      row.filled === null && "opacity-60",
                    )}
                  >
                    <td className="py-2 pr-3 font-medium break-all">
                      {row.name}
                      <div className="text-xs 3xl:text-base font-normal text-slate-500">
                        {row.filled === null
                          ? source
                            ? "немає в цьому файлі"
                            : "з профілю"
                          : `заповнено: ${row.filled.toLocaleString("uk-UA")}`}
                      </div>
                    </td>
                    <td className="py-2 pr-3 text-slate-600">
                      {row.samples.map((sample, index) => (
                        <div key={index} className="line-clamp-1 break-all">
                          {sample}
                        </div>
                      ))}
                    </td>
                    <td className="py-2">
                      <TargetSelect
                        column={row.name}
                        value={mapping[row.name] ?? ""}
                        targets={targets}
                        onChange={(value) =>
                          setMapping((previous) => ({
                            ...previous,
                            [row.name]: value,
                          }))
                        }
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {duplicates.length > 0 && (
          <div className="pt-3">
            <Alert kind="info">
              У поле «{duplicates.join("», «")}» співставлено кілька колонок —
              береться перше непорожнє значення.
            </Alert>
          </div>
        )}
      </Card>

      <Card title="3. Налаштування">
        <div className="grid gap-3 md:grid-cols-2">
          <Field
            label="Шукати наявні за"
            hint={
              keyMissing.length
                ? `Співставте поле: ${keyMissing.map(targetLabel).join(", ")}`
                : undefined
            }
            htmlFor="import-match"
          >
            <select
              id="import-match"
              value={options.matchBy}
              onChange={(event) =>
                setOptions((previous) => ({
                  ...previous,
                  matchBy: event.target.value as ImportOptions["matchBy"],
                }))
              }
              className={inputClass}
            >
              {MATCH_KEYS[entity].map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </Field>
          <div className="grid gap-2 content-end">
            <Checkbox
              checked={options.createNew}
              onChange={(value) =>
                setOptions((previous) => ({ ...previous, createNew: value }))
              }
              label={`Створювати нові ${entity === "products" ? "товари" : "категорії"} (без галки — пропускати)`}
            />
            <Checkbox
              checked={options.skipEmpty}
              onChange={(value) =>
                setOptions((previous) => ({ ...previous, skipEmpty: value }))
              }
              label="Порожні клітинки не змінюють значення"
            />
            <Checkbox
              checked={options.createMissing}
              onChange={(value) =>
                setOptions((previous) => ({
                  ...previous,
                  createMissing: value,
                }))
              }
              label={
                entity === "products"
                  ? "Створювати відсутні категорії, бренди й характеристики"
                  : "Створювати відсутні батьківські категорії"
              }
            />
          </div>
        </div>
        <div className="flex flex-wrap gap-2 pt-4">
          <Button
            variant="primary"
            onClick={check}
            disabled={
              !source ||
              !mappedCount ||
              busy !== null ||
              isRunning ||
              (keyMissing.length > 0 &&
                !(options.matchBy === "id" && options.createNew))
            }
          >
            {busy === "preview" ? "Перевірка…" : "Перевірити"}
          </Button>
          {preview && (
            <Button
              variant="primary"
              onClick={run}
              disabled={
                busy !== null ||
                isRunning ||
                preview.create + preview.update === 0
              }
            >
              {busy === "run" ? "Запуск…" : "Записати зміни"}
            </Button>
          )}
        </div>
        <p className="pt-2 text-xs 3xl:text-base text-slate-500">
          Перевірка нічого не змінює в базі. Оновлюються лише співставлені поля
          і лише ті товари, де щось змінилося.
        </p>
      </Card>

      {message && <Alert kind="success">{message}</Alert>}
      {error && <Alert>{error}</Alert>}

      {preview && (
        <Card title="Результат перевірки">
          <div className="grid gap-3">
            <div className="grid grid-cols-2 gap-2 md:grid-cols-6">
              <Stat label="Рядків" value={preview.total} />
              <Stat label="Буде створено" value={preview.create} tone="green" />
              <Stat label="Буде оновлено" value={preview.update} tone="amber" />
              <Stat label="Без змін" value={preview.unchanged} />
              <Stat label="Пропущено" value={preview.skipped} />
              <Stat
                label="Помилки"
                value={preview.errors}
                tone={preview.errors ? "red" : undefined}
              />
            </div>
            {(preview.imagesToDownload ?? 0) > 0 && (
              <p className="text-sm 3xl:text-lg text-slate-600">
                <span className="font-medium">Фото за посиланнями:</span> буде
                завантажено {preview.imagesToDownload!.toLocaleString("uk-UA")}{" "}
                шт. у папки категорій (/images/…). Раніше завантажені повторно
                не качаються.
              </p>
            )}
            {preview.changedFields.length > 0 && (
              <p className="text-sm 3xl:text-lg text-slate-600">
                <span className="font-medium">Що зміниться:</span>{" "}
                {preview.changedFields
                  .map((item) => `${item.field} (${item.count})`)
                  .join(", ")}
              </p>
            )}
            {(["categories", "manufacturers", "attributes"] as const).map(
              (kind) =>
                preview.willCreate[kind].length ? (
                  <p key={kind} className="text-sm 3xl:text-lg text-slate-600">
                    <span className="font-medium">
                      Буде створено{" "}
                      {kind === "categories"
                        ? "категорії"
                        : kind === "manufacturers"
                          ? "бренди"
                          : "характеристики"}
                      :
                    </span>{" "}
                    {preview.willCreate[kind].slice(0, 20).join("; ")}
                    {preview.willCreate[kind].length > 20 &&
                      ` …і ще ${preview.willCreate[kind].length - 20}`}
                  </p>
                ) : null,
            )}
            {preview.samples.length > 0 && (
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-sm 3xl:text-lg">
                  <thead className="bg-slate-50 text-left text-slate-600">
                    <tr>
                      <th className="px-3 py-2 font-medium">Рядок</th>
                      <th className="px-3 py-2 font-medium">Дія</th>
                      <th className="px-3 py-2 font-medium">
                        {entity === "products" ? "Товар" : "Категорія"}
                      </th>
                      <th className="px-3 py-2 font-medium">Поля</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.samples.map((sample) => (
                      <tr
                        key={sample.line}
                        className="border-t border-slate-100"
                      >
                        <td className="px-3 py-1.5">{sample.line}</td>
                        <td className="px-3 py-1.5">
                          {sample.action === "create"
                            ? "створення"
                            : "оновлення"}
                        </td>
                        <td className="px-3 py-1.5">
                          {sample.name}
                          {sample.id && (
                            <span className="text-slate-400">
                              {" "}
                              · id {sample.id}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-1.5 text-slate-600">
                          {sample.fields.join(", ") || "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <IssueList issues={preview.issues} total={preview.issueCount} />
          </div>
        </Card>
      )}

      {job && (
        <Card title={`Імпорт: ${ENTITY_LABEL[job.entity]} — ${job.fileName}`}>
          <div className="grid gap-3">
            <div className="h-3 overflow-hidden rounded-full bg-slate-100">
              <div
                className={cn(
                  "h-full transition-all",
                  job.status === "failed" ? "bg-red-500" : "bg-amber-400",
                )}
                style={{
                  width: `${job.total ? Math.round((job.processed / job.total) * 100) : job.status === "running" ? 0 : 100}%`,
                }}
              />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-sm 3xl:text-lg">
                {job.status === "running" &&
                  (job.stage ??
                    `Виконується… ${job.processed.toLocaleString("uk-UA")} з ${job.total.toLocaleString("uk-UA")}`)}
                {job.status === "cancelled" &&
                  `Імпорт зупинено: записано ${job.processed.toLocaleString("uk-UA")} з ${job.total.toLocaleString("uk-UA")}`}
                {job.status === "done" &&
                  `Імпорт завершено (${new Date(job.finishedAt ?? job.startedAt).toLocaleString("uk-UA")})`}
                {job.status === "failed" && `Імпорт перервано: ${job.error}`}
              </p>
              {job.status === "running" && (
                <Button
                  variant="danger"
                  onClick={cancel}
                  disabled={job.cancelRequested}
                >
                  {job.cancelRequested ? "Зупиняється…" : "Зупинити імпорт"}
                </Button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
              <Stat label="Створено" value={job.created} tone="green" />
              <Stat label="Оновлено" value={job.updated} tone="amber" />
              <Stat
                label="Помилок запису"
                value={job.failed}
                tone={job.failed ? "red" : undefined}
              />
              <Stat label="Усього до запису" value={job.total} />
            </div>
            <IssueList issues={job.issues} total={job.issues.length} />
          </div>
        </Card>
      )}
    </div>
  );
};
