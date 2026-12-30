// ABOUTME: Entry point for Shush — registers the redacting custom editor and the commands, and swaps
// ABOUTME: files that match an extra pattern into the redacted editor so their values never stay on screen.

import * as vscode from "vscode";
import { RedactedEnvEditorProvider } from "./redactedEditor";
import { basename, matchesAny } from "./glob";
import { ENABLED_KEY, HistoryStore, MAX_VERSIONS_KEY } from "./history";
import { HistoryPanel } from "./historyPanel";
import { CONFIG_FILE, ConfigStore, messageOf } from "./config";

/** URIs the user has explicitly chosen to view as plain text this session. */
const textAllowed = new Set<string>();
/** URIs currently being swapped into the redacted editor (avoids re-entrancy). */
const inFlight = new Set<string>();

function configUri(folder: vscode.Uri): vscode.Uri {
  return vscode.Uri.joinPath(folder, CONFIG_FILE);
}

/** The text of a folder's config file, or undefined when it has none. */
async function readConfig(folder: vscode.Uri): Promise<string | undefined> {
  try {
    return new TextDecoder().decode(await vscode.workspace.fs.readFile(configUri(folder)));
  } catch (error) {
    if (error instanceof vscode.FileSystemError && error.code === "FileNotFound") {
      return undefined;
    }
    throw error;
  }
}

function createConfigStore(): ConfigStore {
  return new ConfigStore({
    folders: () => (vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri.toString()),
    settingsPatterns: () => vscode.workspace.getConfiguration("shush").get<string[]>("patterns", []),
    read: (folder) => readConfig(vscode.Uri.parse(folder)),
    write: async (folder, text) => {
      await vscode.workspace.fs.writeFile(configUri(vscode.Uri.parse(folder)), new TextEncoder().encode(text));
    },
    warn: (message) => void vscode.window.showWarningMessage(message),
  });
}

/** Swap a matching file into the redacted editor if it isn't already there. */
async function protectIfNeeded(uri: vscode.Uri, store: ConfigStore): Promise<void> {
  const key = uri.toString();
  if (
    inFlight.has(key) ||
    textAllowed.has(key) ||
    !matchesAny(uri, store.extraPatterns)
  ) {
    return;
  }
  inFlight.add(key);
  try {
    await vscode.commands.executeCommand(
      "vscode.openWith",
      uri,
      RedactedEnvEditorProvider.viewType
    );
  } finally {
    inFlight.delete(key);
  }
}

/** Re-check every open text tab — used on activation and whenever patterns change. */
function sweepOpenTabs(store: ConfigStore): void {
  for (const group of vscode.window.tabGroups.all) {
    for (const tab of group.tabs) {
      if (tab.input instanceof vscode.TabInputText) {
        void protectIfNeeded(tab.input.uri, store);
      }
    }
  }
}

/** The file in the active tab, in a text editor or in the redacted editor. */
function activeFile(): vscode.Uri | undefined {
  const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
  if (input instanceof vscode.TabInputText || input instanceof vscode.TabInputCustom) {
    return input.uri;
  }
  return vscode.window.activeTextEditor?.document.uri;
}

async function addPattern(store: ConfigStore, pattern: string): Promise<void> {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) {
    void vscode.window.showErrorMessage("Shush: open a folder first to save a config.");
    return;
  }
  try {
    const isNew = await store.add(folder.uri.toString(), pattern);
    void vscode.window.showInformationMessage(
      isNew
        ? `Shush: protecting "${pattern}". Commit ${CONFIG_FILE} to share it with your team.`
        : `Shush: "${pattern}" is already protected.`
    );
  } catch (error) {
    void vscode.window.showErrorMessage(
      `Shush: "${pattern}" was not added, because ${messageOf(error)}. Fix the file and try again.`
    );
  }
}

/**
 * History keeps copies of secrets alive after the file changes, so the first time
 * it is switched on we say plainly where those copies live and let the user back out.
 */
async function confirmHistoryOptIn(history: HistoryStore): Promise<void> {
  const choice = await vscode.window.showWarningMessage(
    "Shush will now keep a version history of protected files.",
    {
      modal: true,
      detail:
        "Snapshots are stored encrypted in your OS credential store (Keychain on macOS, " +
        "Credential Manager on Windows, gnome-keyring/KWallet on Linux), never in the " +
        "workspace, so they can't be committed. They stay on this machine and are readable " +
        "by anything running as you. On Linux without a keyring, VS Code falls back to a " +
        "weaker local store.\n\nRun \"Shush: Delete All Stored Version History\" to purge.",
    },
    "Keep history on",
    "Turn it back off"
  );
  if (choice !== "Keep history on") {
    await vscode.workspace
      .getConfiguration()
      .update(ENABLED_KEY, false, vscode.ConfigurationTarget.Global);
    await history.clearAll(openProtectedUris());
    HistoryPanel.closeAll();
  }
}

/**
 * Turning history off stops new snapshots but leaves the existing ones in the
 * credential store, where nothing in the UI would show them any more. Offer to
 * delete them, because "off" reasonably reads as "gone".
 */
async function offerPurgeOnDisable(history: HistoryStore): Promise<void> {
  const choice = await vscode.window.showWarningMessage(
    "Version history is off. Snapshots already taken are still stored.",
    { modal: true, detail: "Delete them now, or keep them in case you turn history back on." },
    "Delete them",
    "Keep them"
  );
  if (choice === "Delete them") {
    const count = await history.clearAll(openProtectedUris());
    HistoryPanel.closeAll();
    reportHistoryCleared(count);
  }
}

function reportHistoryCleared(count: number): void {
  void vscode.window.showInformationMessage(
    `Shush: cleared stored history for ${count} file${count === 1 ? "" : "s"}.`
  );
}

/** URIs currently open in the redacted editor — a safety net for `clearAll`. */
function openProtectedUris(): string[] {
  const uris: string[] = [];
  for (const group of vscode.window.tabGroups.all) {
    for (const tab of group.tabs) {
      if (
        tab.input instanceof vscode.TabInputCustom &&
        tab.input.viewType === RedactedEnvEditorProvider.viewType
      ) {
        uris.push(tab.input.uri.toString());
      }
    }
  }
  return uris;
}

export function activate(context: vscode.ExtensionContext): void {
  const store = createConfigStore();
  const history = new HistoryStore(context.secrets, () => {
    const config = vscode.workspace.getConfiguration();
    return {
      enabled: config.get<boolean>(ENABLED_KEY, false),
      maxVersions: config.get<number>(MAX_VERSIONS_KEY, 10),
    };
  });
  const fonts = vscode.Uri.joinPath(context.extensionUri, "dist", "fonts");
  context.subscriptions.push(RedactedEnvEditorProvider.register(history, fonts));

  void store.reload().then(() => sweepOpenTabs(store));

  // React to newly opened tabs.
  context.subscriptions.push(
    vscode.window.tabGroups.onDidChangeTabs((e) => {
      for (const tab of e.opened) {
        if (tab.input instanceof vscode.TabInputText) {
          void protectIfNeeded(tab.input.uri, store);
        }
      }
      for (const tab of e.closed) {
        if (tab.input instanceof vscode.TabInputText) {
          textAllowed.delete(tab.input.uri.toString());
        }
      }
    })
  );

  // Reload patterns when settings or a .shushrc.json change.
  const reloadAndSweep = () => void store.reload().then(() => sweepOpenTabs(store));
  const watcher = vscode.workspace.createFileSystemWatcher(`**/${CONFIG_FILE}`);
  context.subscriptions.push(
    watcher,
    watcher.onDidChange(reloadAndSweep),
    watcher.onDidCreate(reloadAndSweep),
    watcher.onDidDelete(reloadAndSweep),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("shush.patterns")) {
        reloadAndSweep();
      }
      if (e.affectsConfiguration(ENABLED_KEY)) {
        void (history.enabled ? confirmHistoryOptIn(history) : offerPurgeOnDisable(history));
      }
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(reloadAndSweep)
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("shush.openAsText", async (uri?: vscode.Uri) => {
      const target = uri ?? activeFile();
      if (!target) {
        void vscode.window.showErrorMessage("Shush: no active file to open as text.");
        return;
      }
      textAllowed.add(target.toString());
      await vscode.commands.executeCommand("vscode.openWith", target, "default");
    }),

    vscode.commands.registerCommand("shush.protectActiveFile", async () => {
      const uri = activeFile();
      if (!uri) {
        void vscode.window.showErrorMessage("Shush: no active file to protect.");
        return;
      }
      const name = basename(uri.path);
      const pattern = await vscode.window.showInputBox({
        title: "Shush: protect a file pattern",
        prompt: "Glob pattern to redact (committed to .shushrc.json).",
        value: `**/${name}`,
      });
      if (pattern) {
        await addPattern(store, pattern.trim());
        await store.reload();
        sweepOpenTabs(store);
      }
    }),

    // A setting alone would be invisible from the command palette.
    vscode.commands.registerCommand("shush.toggleHistory", async () => {
      const turningOn = !history.enabled;
      await vscode.workspace
        .getConfiguration()
        .update(ENABLED_KEY, turningOn, vscode.ConfigurationTarget.Global);
      if (!turningOn) {
        void vscode.window.showInformationMessage("Shush: version history is off.");
      }
    }),

    vscode.commands.registerCommand("shush.clearHistory", async () => {
      const confirm = await vscode.window.showWarningMessage(
        "Delete every version snapshot Shush has stored?",
        { modal: true, detail: "This cannot be undone." },
        "Delete all"
      );
      if (confirm !== "Delete all") {
        return;
      }
      const count = await history.clearAll(openProtectedUris());
      HistoryPanel.closeAll(); // an open history tab would outlive the data it shows
      reportHistoryCleared(count);
    }),

    vscode.commands.registerCommand("shush.openConfig", async () => {
      const folder = vscode.workspace.workspaceFolders?.[0];
      if (!folder) {
        void vscode.window.showErrorMessage("Shush: open a folder first.");
        return;
      }
      const uri = configUri(folder.uri);
      try {
        await vscode.workspace.fs.stat(uri);
      } catch {
        const body = JSON.stringify({ patterns: [] }, null, 2) + "\n";
        await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(body));
      }
      textAllowed.add(uri.toString());
      const doc = await vscode.workspace.openTextDocument(uri);
      await vscode.window.showTextDocument(doc);
    })
  );
}

export function deactivate(): void {
  textAllowed.clear();
  inFlight.clear();
}
