// The balance scripts run under vite-node and need two Node calls; the project has no Node typings on purpose.
declare module "node:fs" {
  export function writeFileSync(path: string, data: string): void;
  export function readFileSync(path: string, encoding: "utf8"): string;
}
