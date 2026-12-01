/**
 * Compact line logger: `17:21:05.123 INFO  [req 3f9a1c +1.84s] page 2 · 40 listings`.
 * `timed` loggers prefix the seconds elapsed since they were created.
 */
type LogLevel = "info" | "warn" | "error";

/** `LOGGING=disabled` (or `false` / `off` / `0`) turns all logs off; anything else, or unset, keeps them on. */
export const parseLoggingEnabled = (value: string | undefined): boolean =>
  !["disabled", "false", "off", "0"].includes((value ?? "").trim().toLowerCase());

let loggingEnabled = true;

export function setLoggingEnabled(enabled: boolean): void {
  loggingEnabled = enabled;
}

export interface Logger {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
  /** Milliseconds since a timed logger was created. */
  elapsedMs(): number;
}

/** Escapes control characters (newlines included) so caller-supplied text can't forge extra log lines. */
const escapeControlCharacters = (text: string) =>
  text.replace(/[\u0000-\u001f\u007f]/g, (char) =>
    char === "\n" ? "\\n" : char === "\r" ? "\\r" : `\\x${char.charCodeAt(0).toString(16).padStart(2, "0")}`,
  );

const clockTime = (date: Date) =>
  `${date.toTimeString().slice(0, 8)}.${String(date.getMilliseconds()).padStart(3, "0")}`;

export function createLogger(scope: string, options: { timed?: boolean } = {}): Logger {
  const startedAt = performance.now();
  const elapsedMs = () => Math.round(performance.now() - startedAt);

  const write = (level: LogLevel, message: string) => {
    if (!loggingEnabled) return;
    const elapsed = options.timed ? ` +${(elapsedMs() / 1000).toFixed(2)}s` : "";
    const line = `${clockTime(new Date())} ${level.toUpperCase().padEnd(5)} [${scope}${elapsed}] ${escapeControlCharacters(message)}`;
    (level === "error" || level === "warn" ? console.error : console.log)(line);
  };

  return {
    info: (message) => write("info", message),
    warn: (message) => write("warn", message),
    error: (message) => write("error", message),
    elapsedMs,
  };
}

/** `1234` -> `1.23s`, `850` -> `850ms`. */
export const formatDuration = (ms: number) => (ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(2)}s`);
