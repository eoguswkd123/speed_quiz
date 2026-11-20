/**
 * 테이블 정의서 생성: docs/DB_테이블정의서.md
 *   실행: pnpm --filter @speed-quiz/db db:docs
 *
 * 합치는 정보
 *   - 실제 DB(DATABASE_URL): 테이블·칼럼·타입·NULL·기본값·키·CHECK·트리거·논리명(COMMENT)·enum 값
 *   - prisma/schema/*.prisma 의 `/// 논리명 — 설명` 주석: 설명
 * 실제 DB를 기준으로 하므로 마이그레이션을 적용한 뒤 실행할 것.
 */
import 'dotenv/config';

import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import pg from 'pg';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SCHEMA_DIR = join(ROOT, 'prisma', 'schema');
const OUT = join(ROOT, '..', '..', 'docs', 'DB_테이블정의서.md');

// ---------- 1. 스키마 파일에서 설명 읽기 ----------

interface Docs {
  tables: Map<string, string>; // 테이블 → 설명
  columns: Map<string, string>; // "테이블.칼럼" → 설명
  enumValues: Map<string, string>; // "타입.값" → 설명
}

/** "논리명 — 설명" 에서 설명 부분만 (구분자가 없으면 전체) */
const descriptionOf = (doc: string): string => {
  const i = doc.indexOf(' — ');
  return i >= 0 ? doc.slice(i + 3).trim() : doc.trim();
};

function readSchemaDocs(): Docs {
  const docs: Docs = { tables: new Map(), columns: new Map(), enumValues: new Map() };
  for (const file of readdirSync(SCHEMA_DIR).filter((f) => f.endsWith('.prisma'))) {
    const lines = readFileSync(join(SCHEMA_DIR, file), 'utf8').split(/\r?\n/);
    let pending: string[] = [];
    let block: { kind: 'model' | 'enum'; name: string; dbName: string; doc: string; items: [string, string][] } | null =
      null;

    for (const raw of lines) {
      const line = raw.trim();
      if (line.startsWith('///')) {
        pending.push(line.slice(3).trim());
        continue;
      }
      const open = line.match(/^(model|enum)\s+(\w+)\s*\{/);
      if (open) {
        // 테이블 설명은 첫 줄만 (나머지 줄은 개발자용 메모 — 스키마 파일에서 확인)
        block = { kind: open[1] as 'model' | 'enum', name: open[2]!, dbName: open[2]!, doc: pending[0] ?? '', items: [] };
        pending = [];
        continue;
      }
      if (block && line === '}') {
        const key = block.dbName;
        if (block.kind === 'model') {
          if (block.doc) docs.tables.set(key, descriptionOf(block.doc));
          for (const [col, doc] of block.items) docs.columns.set(`${key}.${col}`, descriptionOf(doc));
        } else {
          for (const [val, doc] of block.items) docs.enumValues.set(`${key}.${val}`, doc);
        }
        block = null;
        pending = [];
        continue;
      }
      if (!block) {
        pending = [];
        continue;
      }
      const tableMap = line.match(/^@@map\("([^"]+)"\)/);
      if (tableMap) {
        block.dbName = tableMap[1]!;
        continue;
      }
      const item = line.match(/^(\w+)\b(.*)$/);
      if (item && pending.length > 0) {
        const mapped = item[2]!.match(/@map\("([^"]+)"\)/);
        block.items.push([mapped ? mapped[1]! : item[1]!, pending.join(' ')]);
      }
      pending = [];
    }
  }
  return docs;
}

// ---------- 2. 실제 DB 구조 읽기 ----------

interface Column {
  name: string;
  type: string;
  nullable: boolean;
  default: string | null;
  comment: string | null;
}

async function readDatabase(client: pg.Client) {
  const tables = (
    await client.query<{ name: string; comment: string | null }>(`
      SELECT c.relname AS name, obj_description(c.oid, 'pg_class') AS comment
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname <> '_prisma_migrations'
      ORDER BY c.relname`)
  ).rows;

  const result = [];
  for (const t of tables) {
    const columns = (
      await client.query<Column>(
        `
        SELECT a.attname AS name,
               format_type(a.atttypid, a.atttypmod) AS type,
               NOT a.attnotnull AS nullable,
               pg_get_expr(d.adbin, d.adrelid) AS default,
               col_description(a.attrelid, a.attnum) AS comment
        FROM pg_attribute a
        LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
        WHERE a.attrelid = $1::regclass AND a.attnum > 0 AND NOT a.attisdropped
        ORDER BY a.attnum`,
        [`public."${t.name}"`],
      )
    ).rows;

    // 키: PK / UK(유니크 색인) / FK
    const keys = new Map<string, string[]>();
    const addKey = (col: string, k: string) => keys.set(col, [...(keys.get(col) ?? []), k]);
    const idx = await client.query<{ cols: string[]; primary: boolean; unique: boolean }>(
      `
      SELECT array_agg(a.attname::text ORDER BY a.attnum) AS cols, i.indisprimary AS primary, i.indisunique AS unique
      FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
      WHERE i.indrelid = $1::regclass GROUP BY i.indexrelid, i.indisprimary, i.indisunique`,
      [`public."${t.name}"`],
    );
    for (const r of idx.rows) {
      for (const c of r.cols) {
        if (r.primary) addKey(c, 'PK');
        else if (r.unique) addKey(c, 'UK');
        else addKey(c, 'IDX');
      }
    }
    const constraints = (
      await client.query<{ name: string; type: string; def: string; cols: string[] }>(
        `
        SELECT con.conname AS name, con.contype AS type, pg_get_constraintdef(con.oid) AS def,
               ARRAY(SELECT attname::text FROM pg_attribute WHERE attrelid = con.conrelid AND attnum = ANY(con.conkey)) AS cols
        FROM pg_constraint con WHERE con.conrelid = $1::regclass ORDER BY con.conname`,
        [`public."${t.name}"`],
      )
    ).rows;
    for (const c of constraints.filter((c) => c.type === 'f')) {
      const ref = c.def.match(/REFERENCES (\S+)\((\w+)\)/);
      for (const col of c.cols) addKey(col, `FK→${ref ? `${ref[1]!.replace(/"/g, '')}.${ref[2]}` : ''}`);
    }

    const triggers = (
      await client.query<{ name: string; def: string }>(
        `SELECT tgname AS name, pg_get_triggerdef(oid) AS def FROM pg_trigger
         WHERE tgrelid = $1::regclass AND NOT tgisinternal ORDER BY tgname`,
        [`public."${t.name}"`],
      )
    ).rows;

    result.push({
      ...t,
      columns,
      keys,
      checks: constraints.filter((c) => c.type === 'c'),
      foreignKeys: constraints.filter((c) => c.type === 'f'),
      triggers,
    });
  }

  const enums = (
    await client.query<{ name: string; comment: string | null; values: string[] }>(`
      SELECT t.typname AS name, obj_description(t.oid, 'pg_type') AS comment,
             array_agg(e.enumlabel::text ORDER BY e.enumsortorder) AS values
      FROM pg_type t JOIN pg_enum e ON e.enumtypid = t.oid
      JOIN pg_namespace n ON n.oid = t.typnamespace WHERE n.nspname = 'public'
      GROUP BY t.typname, t.oid ORDER BY t.typname`)
  ).rows;

  return { tables: result, enums };
}

// ---------- 3. 문서 쓰기 ----------

const cell = (s: string | null | undefined): string => (s ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');

/** 긴 타입 이름을 흔히 쓰는 짧은 이름으로 */
const shortType = (t: string): string =>
  t.replace(/timestamp(\(\d\))? with time zone/, 'timestamptz$1').replace(/^character varying/, 'varchar');

async function main(): Promise<void> {
  const url = process.env['DATABASE_URL'];
  if (!url) throw new Error('DATABASE_URL이 없습니다 (packages/db/.env)');
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  const db = await readDatabase(client);
  await client.end();
  const docs = readSchemaDocs();

  const out: string[] = [];
  out.push('# DB 테이블 정의서');
  out.push('');
  out.push('> **자동 생성 문서 — 직접 수정하지 마세요.** `pnpm --filter @speed-quiz/db db:docs`로 다시 만듭니다.');
  out.push('> 구조·논리명은 실제 DB(마이그레이션 적용 결과), 설명은 `packages/db/prisma/schema/*.prisma`의 `///` 주석에서 가져옵니다.');
  out.push('> 규칙은 [DB_표준.md](DB_표준.md)');
  out.push('');
  out.push('## 목차');
  out.push('| 테이블 | 논리명 | 설명 |');
  out.push('|---|---|---|');
  for (const t of db.tables) out.push(`| [${t.name}](#${t.name}) | ${cell(t.comment)} | ${cell(docs.tables.get(t.name))} |`);
  out.push('');

  for (const t of db.tables) {
    out.push(`## ${t.name}`);
    out.push(`**${cell(t.comment)}** — ${cell(docs.tables.get(t.name))}`);
    out.push('');
    out.push('| # | 칼럼명 | 논리명 | 타입 | NULL | 기본값 | 키 | 설명 |');
    out.push('|---|---|---|---|---|---|---|---|');
    t.columns.forEach((c, i) => {
      out.push(
        `| ${i + 1} | \`${c.name}\` | ${cell(c.comment)} | ${cell(shortType(c.type))} | ${c.nullable ? 'Y' : 'N'} | ${cell(c.default)} | ${cell((t.keys.get(c.name) ?? []).join(', '))} | ${cell(docs.columns.get(`${t.name}.${c.name}`))} |`,
      );
    });
    out.push('');
    if (t.checks.length || t.foreignKeys.length || t.triggers.length) {
      out.push('| 구분 | 이름 | 정의 |');
      out.push('|---|---|---|');
      for (const c of t.foreignKeys) out.push(`| 외래 키 | \`${c.name}\` | ${cell(c.def)} |`);
      for (const c of t.checks) out.push(`| CHECK | \`${c.name}\` | ${cell(c.def)} |`);
      for (const tr of t.triggers) out.push(`| 트리거 | \`${tr.name}\` | ${cell(tr.def)} |`);
      out.push('');
    }
  }

  if (db.enums.length) {
    out.push('## enum 타입 (값 목록)');
    out.push('| 타입 | 논리명 | 값 | 값 설명 |');
    out.push('|---|---|---|---|');
    for (const e of db.enums) {
      e.values.forEach((v, i) => {
        out.push(
          `| ${i === 0 ? `\`${e.name}\`` : ''} | ${i === 0 ? cell(e.comment) : ''} | \`${v}\` | ${cell(docs.enumValues.get(`${e.name}.${v}`))} |`,
        );
      });
    }
    out.push('');
  }

  writeFileSync(OUT, out.join('\n'), 'utf8');
  console.log(`생성: ${OUT} (테이블 ${db.tables.length}개, enum ${db.enums.length}개)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
