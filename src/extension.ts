// ABOUTME: Entry point for Shush — registers the redacting custom editor and the commands, and swaps
// ABOUTME: files that match an extra pattern into the redacted editor so their values never stay on screen.

import * as vscode from "vscode";
import { RedactedEnvEditorProvider } from "./redactedEditor";
import { basename, matchGlob } from "./glob";
import { isBuiltIn, prefersText, VIEW_TYPE } from "./builtIn";
import { ENABLED_KEY, HistoryStore, MAX_VERSIONS_KEY, storeName } from "./history";
import { HistoryPanel } from "./historyPanel";
import { CONFIG_FILE, ConfigStore, messageOf } from "./config";
import { TabSwapper, type TextTab } from "./swap";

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

function isUserPattern(uri: vscode.Uri, store: ConfigStore): boolean {
  if (uri.scheme !== "file") {
    return false;
  }
  const paths = [vscode.workspace.asRelativePath(uri, false), uri.path, basename(uri.path)];
  return store.extraPatterns.some((pattern) => paths.some((path) => matchGlob(pattern, path)));
}

/** VS Code's own rule for the built-in pattern, for a tab that got past it. A file that was never saved is left alone. */
function isBuiltInFile(uri: vscode.Uri): boolean {
  const associations: unknown = vscode.workspace.getConfiguration("workbench").get("editorAssociations");
  const path = `${uri.scheme}:${uri.path}`;
  return uri.scheme !== "untitled" && isBuiltIn(path) && !prefersText(associations, path);
}

function allTabs(): vscode.Tab[] {
  return vscode.window.tabGroups.all.flatMap((group) => group.tabs);
}

/** The key of a file in the redacted editor, for its tab. */
function redactedKey({ input }: vscode.Tab): string | undefined {
  return input instanceof vscode.TabInputCustom && input.viewType === VIEW_TYPE ? input.uri.toString() : undefined;
}

interface OpenTextTab extends TextTab {
  readonly uri: vscode.Uri;
  readonly tab: vscode.Tab;
}

function toTextTab(tab: vscode.Tab): OpenTextTab[] {
  if (!(tab.input instanceof vscode.TabInputText)) {
    return [];
  }
  const { uri } = tab.input;
  const { isDirty, isActive, group } = tab;
  return [{ key: uri.toString(), isDirty, isActive, group: group.viewColumn, inActiveGroup: group.isActive, uri, tab }];
}

function createSwapper(): TabSwapper<OpenTextTab> {
  return new TabSwapper<OpenTextTab>({
    textTabs: () => allTabs().flatMap(toTextTab),
    hasRedacted: (key) => allTabs().some((tab) => redactedKey(tab) === key),
    openRedacted: async ({ uri, tab, group, isActive, inActiveGroup }) => {
      await vscode.commands.executeCommand("vscode.openWith", uri, VIEW_TYPE, {
        viewColumn: group,
        background: !isActive,
        preserveFocus: !(isActive && inActiveGroup),
        preview: tab.isPreview,
      });
    },
    close: async (tabs) => {
      if (!(await vscode.window.tabGroups.close(tabs.map(({ tab }) => tab), true))) {
        throw new Error("a text tab did not close");
      }
    },
    failed: (key, error) => {
      console.error("[Shush] failed to move a file to the redacted editor", error);
      void vscode.window.showWarningMessage(
        `Shush: ${basename(vscode.Uri.parse(key).path)} may still be open as text. Close it and open it again.`
      );
    },
  });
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

function inBrowser(): boolean {
  return vscode.env.uiKind === vscode.UIKind.Web;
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
      detail: inBrowser()
        ? `Snapshots are kept in ${storeName(true)}, never in the workspace, so they can't be committed. ` +
          "Another browser doesn't have them, and they are gone when you clear the site data. Anyone who can " +
          'use this browser can read them.\n\nRun "Shush: Delete All Stored Version History" to purge.'
        : `Snapshots are stored encrypted in ${storeName(false)} (Keychain on macOS, ` +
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
    if (await history.hasSnapshots(openProtectedUris())) {
      await clearHistory(history);
    }
  }
}

/**
 * Turning history off stops new snapshots but leaves the existing ones in
 * SecretStorage, where nothing in the UI would show them any more. Offer to
 * delete them, because "off" reasonably reads as "gone".
 */
async function offerPurgeOnDisable(history: HistoryStore): Promise<void> {
  if (!(await history.hasSnapshots(openProtectedUris()))) {
    return;
  }
  const choice = await vscode.window.showWarningMessage(
    "Version history is off. Snapshots already taken are still stored.",
    { modal: true, detail: "Delete them now, or keep them in case you turn history back on." },
    "Delete them",
    "Keep them"
  );
  if (choice === "Delete them") {
    await clearHistory(history);
  }
}

async function clearHistory(history: HistoryStore): Promise<void> {
  HistoryPanel.closeAll(); // an open history tab would outlive the data it shows
  try {
    reportHistoryCleared(await history.clearAll(openProtectedUris()));
  } catch (error) {
    void vscode.window.showErrorMessage(
      `Shush: the stored history may not be deleted, because ${messageOf(error)}. Try again.`
    );
  }
}

function reportHistoryCleared(count: number): void {
  void vscode.window.showInformationMessage(
    count === 0
      ? "Shush: there was no stored history to delete."
      : `Shush: cleared stored history for ${count} file${count === 1 ? "" : "s"}.`
  );
}

/** URIs currently open in the redacted editor — a safety net for `clearAll`. */
function openProtectedUris(): string[] {
  return allTabs().flatMap((tab) => redactedKey(tab) ?? []);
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
  const swapper = createSwapper();
  const sweepUserPatterns = () => swapper.sweep(({ uri }) => isUserPattern(uri, store));

  // VS Code opens a file without waiting for an extension it does not know yet, such as right after installing it.
  // Built-in files only now: one that opens as text later was opened that way on purpose.
  void swapper.sweep(({ uri }) => isBuiltInFile(uri));
  void store.reload().then(sweepUserPatterns);

  // React to newly opened tabs.
  context.subscriptions.push(
    vscode.window.tabGroups.onDidChangeTabs((e) => {
      for (const { key, uri } of e.opened.flatMap(toTextTab)) {
        if (isUserPattern(uri, store)) {
          void swapper.protect(key);
        }
      }
      for (const { key } of e.closed.flatMap(toTextTab)) {
        swapper.closed(key);
      }
      for (const { key } of e.changed.flatMap(toTextTab)) {
        void swapper.changed(key);
      }
    })
  );

  // Reload patterns when settings or a .shushrc.json change.
  const reloadAndSweep = () => void store.reload().then(sweepUserPatterns);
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
      swapper.allow(target.toString());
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
        await sweepUserPatterns();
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
      await clearHistory(history);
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
      swapper.allow(uri.toString());
      const doc = await vscode.workspace.openTextDocument(uri);
      await vscode.window.showTextDocument(doc);
    })
  );
}
