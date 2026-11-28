import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { database } from "@/lib/trip-split/database";
import { allMembers, currencies, maxAmount, maxReceiptBytes, type BillItem, type Currency, type Entry } from "@/lib/trip-split/ledger";

const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const tokenPattern = /^([a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})\.([A-Za-z0-9_-]{43})$/i;
const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
const hash = (text: string) => createHash("sha256").update(text).digest("hex");

function json(data: object, status = 200) {
  return Response.json(data, { status, headers });
}

function problem(error: string, status: number) {
  return json({ error }, status);
}

function invalidInvite() {
  return problem("This trip invite could not be opened.", 401);
}

function unavailable() {
  return problem("Trip storage is unavailable. The site owner can check the database setup.", 503);
}

type Sql = NonNullable<ReturnType<typeof database>>;
type Group = { id: string; title: string; people: string[] };

async function groupFor(sql: Sql, request: Request): Promise<Group | undefined> {
  const credentials = request.headers.get("Authorization")?.match(/^Bearer (.+)$/i)?.[1];
  const parts = credentials?.match(tokenPattern);
  if (!parts) return;
  const [, id, secret] = parts;
  const [group] = await sql<Group[]>`
    SELECT id, title, people FROM trip_split_groups WHERE id = ${id} AND token_hash = ${hash(secret)}
  `;
  return group;
}

async function readBody(request: Request): Promise<Record<string, unknown>> {
  if (!request.headers.get("Content-Type")?.startsWith("application/json")) throw new Error();
  const reader = request.body?.getReader();
  if (!reader) throw new Error();
  const parts: Uint8Array[] = [];
  let bytes = 0;
  const maxBytes = Math.ceil(maxReceiptBytes / 3) * 4 + 10_000;
  while (true) {
    const part = await reader.read();
    if (part.done) break;
    bytes += part.value.byteLength;
    if (bytes > maxBytes) {
      await reader.cancel();
      throw new Error();
    }
    parts.push(part.value);
  }
  const body: unknown = JSON.parse(Buffer.concat(parts).toString("utf8"));
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
  return body as Record<string, unknown>;
}

export async function GET(request: Request) {
  try {
    const sql = database();
    if (!sql) return unavailable();
    const group = await groupFor(sql, request);
    if (!group) return invalidInvite();

    const receipt = new URL(request.url).searchParams.get("receipt");
    if (receipt) {
      if (!uuid.test(receipt)) return problem("Receipt not found.", 404);
      const [row] = await sql<{ receipt: Uint8Array | null }[]>`
        SELECT receipt FROM trip_split_entries WHERE group_id = ${group.id} AND id = ${receipt}
      `;
      if (!row?.receipt) return problem("Receipt not found.", 404);
      return new Response(Uint8Array.from(row.receipt), {
        headers: { ...headers, "Content-Type": "image/jpeg", "X-Content-Type-Options": "nosniff" },
      });
    }

    const entries = await sql<Entry[]>`
      SELECT id, kind, title, currency, amount, payer, members, items, day::text, status,
        receipt IS NOT NULL AS "hasReceipt", version
      FROM trip_split_entries WHERE group_id = ${group.id}
      ORDER BY day DESC, created_at DESC, id
    `;
    return json({ title: group.title, people: group.people, entries });
  } catch {
    return unavailable();
  }
}

function isMember(value: unknown): value is number {
  return typeof value === "number" && allMembers.includes(value);
}

function isCurrency(value: unknown): value is Currency {
  return typeof value === "string" && currencies.some(currency => currency === value);
}

function isDay(value: unknown): value is string {
  if (typeof value !== "string" || !/^20\d\d-\d\d-\d\d$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function validEntry(data: Record<string, unknown>) {
  const { id, kind, currency, amount, payer, day, status } = data;
  const title = typeof data.title === "string" ? data.title.trim() : "";
  if (typeof id !== "string" || !uuid.test(id) || !title || title.length > 100
    || (kind !== "expense" && kind !== "transfer") || !isCurrency(currency)
    || (status !== "confirmed" && status !== "pending")
    || !isMember(payer) || !isDay(day)) return null;

  const members = Array.isArray(data.members) ? [...new Set(data.members)] : [];
  if (!members.length || !members.every(isMember)) return null;
  if (amount !== null && (typeof amount !== "number" || !Number.isInteger(amount)
    || amount < 1 || amount > maxAmount)) return null;
  if ((status === "confirmed" && amount === null) || (kind === "transfer"
    && (status !== "confirmed" || members.length !== 1 || members[0] === payer))) return null;

  const items: BillItem[] = [];
  if (data.items !== undefined) {
    if (!Array.isArray(data.items) || data.items.length > 30) return null;
    for (const item of data.items) {
      if (!item || typeof item !== "object" || Array.isArray(item)) return null;
      const itemTitle = typeof item.title === "string" ? item.title.trim() : "";
      const itemMembers = Array.isArray(item.members) ? [...new Set(item.members)] : [];
      if (!itemTitle || itemTitle.length > 70 || !Number.isInteger(item.amount)
        || item.amount < 1 || item.amount > maxAmount || !itemMembers.length || !itemMembers.every(isMember)) return null;
      items.push({ title: itemTitle, amount: item.amount, members: itemMembers });
    }
  }
  if (items.length && (kind !== "expense" || amount !== items.reduce((sum, item) => sum + item.amount, 0))) return null;
  return { id, kind, title, currency, amount, payer, members, items, day, status };
}

function validReceipt(value: unknown) {
  if (typeof value !== "string" || !value || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return null;
  const bytes = Buffer.from(value, "base64");
  if (bytes.length > maxReceiptBytes || bytes.length < 4
    || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return null;
  return bytes;
}

async function createGroup(sql: Sql, request: Request, body: Record<string, unknown>) {
  const key = process.env.TRIP_SPLIT_SETUP_KEY;
  const given = request.headers.get("X-Trip-Setup-Key");
  if (!key || key.length < 24 || !given || !timingSafeEqual(Buffer.from(hash(key)), Buffer.from(hash(given)))) {
    return problem("The trip setup key is incorrect or setup is disabled.", 403);
  }

  const title = typeof body.title === "string" ? body.title.trim() : "";
  const people = Array.isArray(body.people) && body.people.every(x => typeof x === "string")
    ? body.people.map((x: string) => x.trim()) : [];
  if (!title || title.length > 70 || people.length !== 4 || people.some(name => !name || name.length > 35)
    || new Set(people.map(name => name.toLowerCase())).size !== 4) {
    return problem("Enter a trip name and four distinct names.", 400);
  }

  const id = randomUUID();
  const secret = randomBytes(32).toString("base64url");
  await sql`
    INSERT INTO trip_split_groups(id, token_hash, title, people)
    VALUES (${id}, ${hash(secret)}, ${title}, ${people}::text[])
  `;
  return json({ invite: id + "." + secret, title, people, entries: [] }, 201);
}

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = await readBody(request);
  } catch {
    return problem("The request is invalid or the receipt is too large.", 400);
  }

  try {
    const sql = database();
    if (!sql) return unavailable();
    if (body.action === "create") return await createGroup(sql, request, body);

    const group = await groupFor(sql, request);
    if (!group) return invalidInvite();

    if (body.action === "delete") {
      if (typeof body.id !== "string" || !uuid.test(body.id)
        || typeof body.version !== "number" || !Number.isInteger(body.version)) {
        return problem("The entry could not be identified.", 400);
      }
      const removed = await sql`
        DELETE FROM trip_split_entries
        WHERE group_id = ${group.id} AND id = ${body.id} AND version = ${body.version}
        RETURNING id
      `;
      return removed.length ? json({ saved: true }) : problem("This entry changed. Close it and reopen it.", 409);
    }

    if (body.action !== "save") return problem("Choose a valid action.", 400);
    const entry = validEntry(body);
    const receipt = body.receipt == null ? null : validReceipt(body.receipt);
    if (!entry || (body.receipt != null && (!receipt || entry.kind !== "expense"))
      || (body.version == null && entry.status === "pending" && !receipt)) {
      return problem("Check the amount, date, payer and receipt.", 400);
    }

    if (body.version == null) {
      await sql`
        INSERT INTO trip_split_entries(group_id, id, kind, title, currency, amount, payer, members, items, day, status, receipt)
        VALUES (${group.id}, ${entry.id}, ${entry.kind}, ${entry.title}, ${entry.currency}, ${entry.amount},
          ${entry.payer}, ${entry.members}::smallint[], ${sql.json(entry.items)}, ${entry.day}, ${entry.status}, ${receipt})
        ON CONFLICT (group_id, id) DO NOTHING
      `;
      return json({ saved: true }, 201);
    }

    if (typeof body.version !== "number" || !Number.isInteger(body.version) || body.version < 1) {
      return problem("The entry revision is invalid.", 400);
    }

    const updated = await sql`
      UPDATE trip_split_entries
      SET title = ${entry.title}, currency = ${entry.currency}, amount = ${entry.amount},
        payer = ${entry.payer}, members = ${entry.members}::smallint[], items = ${sql.json(entry.items)}, day = ${entry.day},
        status = ${entry.status}, receipt = coalesce(${receipt}, receipt), version = version + 1
      WHERE group_id = ${group.id} AND id = ${entry.id} AND kind = ${entry.kind} AND version = ${body.version}
      RETURNING id
    `;
    return updated.length ? json({ saved: true }) : problem("This entry changed. Close it and reopen it.", 409);
  } catch {
    return unavailable();
  }
}
