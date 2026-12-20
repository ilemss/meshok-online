import { execFileSync } from "node:child_process";

export const DEFAULT_TEST_DSN =
  "postgresql://meshok_user:meshok_password@localhost:5433/meshok_test_db";

export function getTestDsn(): string {
  return process.env.TEST_DATABASE_URL || DEFAULT_TEST_DSN;
}

export function getPythonBin(): string {
  return process.env.PYTHON_BIN || (process.platform === "win32" ? "py" : "python3");
}

export function truncateTestDatabase(): void {
  const script = [
    "import sys, psycopg",
    "with psycopg.connect(sys.argv[1], autocommit=True) as conn:",
    "    conn.execute('TRUNCATE TABLE movies, rounds, room_members, rooms, users RESTART IDENTITY CASCADE')",
  ].join("\n");
  execFileSync(getPythonBin(), ["-c", script, getTestDsn()], { stdio: "inherit" });
}
