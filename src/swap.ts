// ABOUTME: Moves files that are open as text to the redacted editor, and remembers which ones the person wants as text.
// ABOUTME: The tabs are passed in, so it is unit-testable. No vscode import.

/** A text tab. `key` is the URI of its file. */
export interface TextTab {
  readonly key: string;
  readonly isDirty: boolean;
  /** In front in its group. */
  readonly isActive: boolean;
  /** The column of its group. */
  readonly group: number;
  /** Its group is the one in use. */
  readonly inActiveGroup: boolean;
}

/** What the swapper needs from VS Code. */
export interface TabHost<T extends TextTab> {
  textTabs(): T[];
  hasRedacted(key: string): boolean;
  /** Open the redacted editor of the file in the group of the tab. */
  openRedacted(tab: T): Promise<void>;
  close(tabs: T[]): Promise<void>;
  failed(key: string, error: unknown): void;
}

export class TabSwapper<T extends TextTab> {
  /** Files the person chose to see as text. Not saved: after a reload everything is masked again. */
  private readonly allowed = new Set<string>();
  /** Files that are being swapped now. */
  private readonly inFlight = new Set<string>();
  /** Files in the redacted editor with a text tab behind it that has unsaved changes. */
  private readonly waitingForSave = new Set<string>();

  constructor(private readonly host: TabHost<T>) {}

  /** The person wants this file as text. */
  allow(key: string): void {
    this.allowed.add(key);
    this.waitingForSave.delete(key);
  }

  /** Swap the text tabs of a file. A failure is reported and does not stop a sweep. */
  async protect(key: string): Promise<void> {
    if (this.inFlight.has(key) || this.allowed.has(key)) {
      return;
    }
    this.inFlight.add(key);
    try {
      // A file has one redacted editor. The best place for it is where the file is in view.
      const tabs = this.tabsOf(key);
      const tab = tabs.find((each) => each.isActive && each.inActiveGroup) ?? tabs.find((each) => each.isActive) ?? tabs[0];
      if (tab) {
        await this.host.openRedacted(tab);
        await this.closeSwapped(key, tab);
      }
    } catch (error) {
      this.host.failed(key, error);
    } finally {
      this.inFlight.delete(key);
    }
  }

  /**
   * Swap every open file that `matches`: the ones in view first, and one after the other so that no two race for a
   * group. VS Code opens a tab right after the active one, so going backwards keeps the others in order.
   */
  async sweep(matches: (tab: T) => boolean): Promise<void> {
    const tabs = this.host.textTabs().filter(matches);
    const order = [...tabs.filter((each) => each.isActive), ...tabs.filter((each) => !each.isActive).reverse()];
    for (const key of new Set(order.map((each) => each.key))) {
      await this.protect(key);
    }
  }

  /** A text tab changed. A save is the moment to close one that waited for it. */
  async changed(key: string): Promise<void> {
    if (!this.waitingForSave.has(key)) {
      return;
    }
    if (!this.host.hasRedacted(key)) {
      this.waitingForSave.delete(key); // the text tab is the only one left
      return;
    }
    try {
      await this.closeSwapped(key);
    } catch (error) {
      this.host.failed(key, error);
    }
  }

  /** A text tab closed. A tab that moves to another group closes and opens too, so look whether one is left. */
  closed(key: string): void {
    if (this.tabsOf(key).length === 0) {
      this.allowed.delete(key);
      this.waitingForSave.delete(key);
    }
  }

  private tabsOf(key: string): T[] {
    return this.host.textTabs().filter((tab) => tab.key === key);
  }

  /**
   * Close the text tabs of a file that is in the redacted editor now. With unsaved changes, one stays behind the
   * redacted editor until the file is saved: to close the last one, VS Code would ask whether to throw the changes
   * away. `behind` is that tab.
   */
  private async closeSwapped(key: string, behind?: T): Promise<void> {
    let tabs = this.tabsOf(key);
    if (this.allowed.has(key)) {
      return; // chosen while the redacted editor opened
    }
    if (tabs.some((tab) => tab.isDirty)) {
      this.waitingForSave.add(key);
      const kept = tabs.find((tab) => tab.group === behind?.group) ?? tabs[0];
      tabs = tabs.filter((tab) => tab !== kept);
    } else {
      this.waitingForSave.delete(key);
    }
    if (tabs.length > 0) {
      await this.host.close(tabs);
    }
  }
}
