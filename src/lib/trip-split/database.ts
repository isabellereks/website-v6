import postgres from "postgres";

let connection: ReturnType<typeof postgres> | undefined;

export function database() {
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  connection ??= postgres(url, {
    prepare: false, max: 2, idle_timeout: 20,
    // Amounts are bigint (for currencies like IDR); they stay well inside Number's safe range.
    types: { bigint: { to: 20, from: [20], serialize: (value: number) => String(value), parse: (value: string) => Number(value) } },
  });
  return connection;
}
