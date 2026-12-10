/** Minimal typings for the few Node APIs the balance runner uses (the project has no @types/node). */
declare const process: { env: Record<string, string | undefined>; execPath: string; cwd(): string; stdout: { write(s: string): void } };
declare module 'node:child_process' {
  export function spawn(
    cmd: string,
    args: string[],
    opts: { env?: Record<string, string | undefined>; stdio?: string },
  ): { on(ev: 'exit', cb: (code: number | null) => void): void };
}
declare module 'node:fs' {
  export function mkdtempSync(prefix: string): string;
  export function readFileSync(path: string, enc: 'utf8'): string;
  export function writeFileSync(path: string, data: string): void;
}
declare module 'node:os' {
  export function tmpdir(): string;
}
declare module 'node:path' {
  export function join(...parts: string[]): string;
}
