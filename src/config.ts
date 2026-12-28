// ABOUTME: The extra file patterns from the settings and from each folder's committed .shushrc.json.
// ABOUTME: A mistake in that file is reported and never written over. No vscode import, so unit-testable.

export const CONFIG_FILE = ".shushrc.json";

/** Other keys in the file are kept as they are. */
type Config = Record<string, unknown> & { patterns: string[] };

/** What the store needs from VS Code. Folders are the URIs of the workspace folders. */
export interface ConfigSources {
  folders(): string[];
  settingsPatterns(): string[];
  /** The text of a folder's config file, or undefined when it has none. */
  read(folder: string): Promise<string | undefined>;
  write(folder: string, text: string): Promise<void>;
  warn(message: string): void;
}

function isConfig(value: unknown): value is Config {
  return (
    typeof value === "object" &&
    value !== null &&
    "patterns" in value &&
    Array.isArray(value.patterns) &&
    value.patterns.every((pattern) => typeof pattern === "string")
  );
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function parseConfig(text: string | undefined): Config {
  if (text === undefined) {
    return { patterns: [] };
  }
  const parsed: unknown = JSON.parse(text);
  if (!isConfig(parsed)) {
    throw new Error('it needs "patterns", a list of strings');
  }
  return parsed;
}

export class ConfigStore {
  private byFolder = new Map<string, string[]>();
  /** Folders whose mistake was reported, so that each save of a half-written file does not report it again. */
  private readonly reported = new Set<string>();

  constructor(private readonly sources: ConfigSources) {}

  get extraPatterns(): string[] {
    return [...new Set([...this.sources.settingsPatterns(), ...[...this.byFolder.values()].flat()])];
  }

  async reload(): Promise<void> {
    const byFolder = new Map<string, string[]>();
    for (const folder of this.sources.folders()) {
      byFolder.set(folder, await this.patternsOf(folder));
    }
    this.byFolder = byFolder;
  }

  /** Add a pattern to a folder's file. False when it is there already. Throws when the file has a mistake. */
  async add(folder: string, pattern: string): Promise<boolean> {
    const config = await this.load(folder);
    if (config.patterns.includes(pattern)) {
      return false;
    }
    const next: Config = { ...config, patterns: [...config.patterns, pattern] };
    await this.sources.write(folder, JSON.stringify(next, null, 2) + "\n");
    return true;
  }

  private async load(folder: string): Promise<Config> {
    try {
      return parseConfig(await this.sources.read(folder));
    } catch (error) {
      throw new Error(`${CONFIG_FILE} can't be read: ${messageOf(error)}`, { cause: error });
    }
  }

  /** While a file has a mistake, the patterns it had before stay, so its files stay masked. */
  private async patternsOf(folder: string): Promise<string[]> {
    try {
      const { patterns } = await this.load(folder);
      this.reported.delete(folder);
      return patterns;
    } catch (error) {
      if (!this.reported.has(folder)) {
        this.reported.add(folder);
        this.sources.warn(`Shush: ${messageOf(error)}. The files it names can open as plain text until you fix it.`);
      }
      return this.byFolder.get(folder) ?? [];
    }
  }
}
