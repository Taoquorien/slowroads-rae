import { profileManager, storedProfiles } from "../../config/ProfileManager";
import type { StoredProfile } from "../../config/ProfileManager";
import { profileSettings } from "../../config/ProfileSettings";
import type { ProfileSettings } from "../../config/ProfileSettings";
import { touchscreen } from "../../config/LiveState";
import { OVERVIEW_META, formatDistance } from "../../config/profileFormat";
import { ROAD_STYLE_LABELS, SCENE_LABELS, worldCode, worldHistory } from "../../config/WorldSettings";
import type { InputManager } from "../../input/InputManager";
import { el, text } from "./dom";
import type { Destroyable } from "./dom";

/**
 * The PROFILE tab (`yu` / `_u` / `wu`, `nodes/3.da2ad8c8.js:13403-14310`).
 *
 * It shows the profile's name with a list to switch to (or create) another
 * profile, the Export and Load buttons for `.roads` files, the lifetime
 * statistics, and — off on a touchscreen — the worlds driven so far, whose
 * share code is copied by clicking the row.
 *
 * Recovered quirks that are kept as they are:
 *
 * - the committed name `g` only follows the store when the store's new name
 *   differs from what is typed, so after a valid rename it stays stale, and a
 *   later invalid name reverts to that stale name;
 * - a name is invalid when it is empty or already belongs to a stored profile;
 * - the list stays open while the pointer is over its button, because the
 *   window `mouseup` that closes it is ignored while hovering.
 */

interface WorldRow {
  id: number;
  key: string;
  dist: string;
  hash: string;
}

/** A `.roads` file as read from disk: the original only checks that the three parts exist. */
interface LoadedFile {
  profile: { name: string };
  settings: Record<string, unknown>;
  version: unknown;
}

export class ProfileTab implements Destroyable {
  private readonly root: HTMLDivElement;
  private readonly input: HTMLInputElement;
  private readonly selectButton: HTMLDivElement;
  private readonly downloadAnchor: HTMLAnchorElement;
  private readonly fileInput: HTMLInputElement;
  private readonly overviewHeader: HTMLDivElement;
  private readonly overviewValues: Array<{ key: string; node: Text }> = [];
  private list: HTMLDivElement | null = null;
  private message: HTMLDivElement | null = null;
  private worldNodes: HTMLElement[] = [];

  /** `l`: the current profile's name, then every stored profile's. */
  private names: string[] = [];
  /** `a`: the profile's statistics, refreshed whenever its name changes. */
  private profileCopy: ProfileSettings = profileSettings.getCopy();
  /** `o`: what is typed in the name field. */
  private typed: string;
  /** `n`. */
  private invalid = false;
  /** `g`: the name to revert to. */
  private committed: string;
  /** `p`, `v`, `w`, `y`: the overwrite question and the load error. */
  private overwritePrompt = false;
  private overwriteName: string | null = "What";
  private loadedFile: LoadedFile | null = null;
  private loadError = false;
  /** `D`. */
  private worlds: WorldRow[] = [];
  /** `E`: the profile list is open. */
  private listOpen = false;
  /** `U`: the pointer is over the list's button. */
  private hovering = false;
  /** `z`: the world row that was copied last. */
  private lastCopied = -1;
  /** `i`. */
  private touch = touchscreen.value;

  constructor(
    parent: HTMLElement,
    private readonly keys: InputManager,
    private readonly vehicleIndex: () => number,
  ) {
    this.typed = profileSettings.get("name");
    this.committed = this.typed;

    this.root = el("div", "settings-list");
    const selection = el("div", "profile-selection");
    this.input = el("input", "profile-name profile-name-input");
    this.input.placeholder = "Name your profile";
    this.selectButton = el("div", "profile-btn profile-select");
    const symbol = el("div", "profile-btn-symbol", "≡");
    symbol.style.fontSize = "1.8rem";
    this.selectButton.appendChild(symbol);
    const exportButton = el("div", "profile-btn profile-export", "Export\r\n");
    exportButton.title = "Export profile file to disk";
    this.downloadAnchor = el("a");
    this.downloadAnchor.setAttribute("download", "");
    this.downloadAnchor.target = "_blank";
    this.downloadAnchor.rel = "noopener noreferrer";
    this.downloadAnchor.style.display = "none";
    exportButton.appendChild(this.downloadAnchor);
    const loadButton = el("div", "profile-btn profile-export", "Load\r\n");
    loadButton.title = "Load profile file from disk";
    this.fileInput = el("input");
    this.fileInput.style.display = "none";
    this.fileInput.type = "file";
    this.fileInput.accept = ".roads";
    loadButton.appendChild(this.fileInput);
    selection.append(this.input, this.selectButton, exportButton, loadButton);
    this.root.appendChild(selection);

    this.overviewHeader = el("div", "setting-section-header", "Overview");
    this.root.appendChild(this.overviewHeader);
    for (const [key, meta] of Object.entries(OVERVIEW_META)) {
      const row = el("div", "setting-row");
      const value = el("div", "setting-value");
      value.style.fontFamily = "Sono";
      const node = text("");
      value.appendChild(node);
      row.append(el("div", "setting-label", meta.readable), value);
      this.root.appendChild(row);
      this.overviewValues.push({ key, node });
    }
    parent.appendChild(this.root);

    // The original adds two "input" listeners: the first recomputes validity
    // from the old text, the second reads the field.
    this.input.addEventListener("input", () => {
      this.typed = this.input.value;
      this.refreshInvalid();
      this.render();
    });
    this.input.addEventListener("focus", () => this.keys.lockKeys("profile"));
    this.input.addEventListener("blur", this.commitName);
    this.input.addEventListener("keydown", (event) => {
      if (event.code == "Enter") (event.target as HTMLInputElement).blur();
    });
    this.selectButton.addEventListener("click", () => {
      this.listOpen = !this.listOpen;
      this.render();
    });
    this.selectButton.addEventListener("mouseenter", () => {
      this.hovering = true;
    });
    this.selectButton.addEventListener("mouseleave", () => {
      this.hovering = false;
    });
    exportButton.addEventListener("click", this.exportProfile);
    loadButton.addEventListener("click", () => this.fileInput.click());
    this.fileInput.addEventListener("change", this.onFileChange);

    // Recovered `ot(() => { ... })`: the progress is saved as the tab opens.
    profileManager.saveCurrentProgress(this.vehicleIndex());
    this.refreshNames();
    profileSettings.addListener("name", this.onName);
    worldHistory.addListener("any", this.onWorldHistory);
    window.addEventListener("mouseup", this.onWindowMouseUp);
    touchscreen.addListener(this.onTouchscreen);
    this.render();
  }

  /** `r()`. */
  private refreshNames(): void {
    this.names = [profileSettings.get("name"), ...Object.keys(storedProfiles)];
  }

  /** `T()`: recomputed whenever the typed text, the profile or the stored profiles change. */
  private refreshInvalid(): boolean {
    this.invalid = this.typed.length <= 0 || this.typed in storedProfiles;
    return this.invalid;
  }

  /** `$`: the store's name; `g` only follows when it differs from the typed text. */
  private readonly onName = (name: string): void => {
    this.profileCopy = profileSettings.getCopy();
    if (name !== this.typed) {
      this.typed = name;
      this.committed = name;
    }
    this.refreshInvalid();
    this.render();
  };

  /** `L()`: every world in the history, in the order the history stores them. */
  private readonly onWorldHistory = (): void => {
    const history = worldHistory.get("history");
    const worlds: WorldRow[] = [];
    let id = 0;
    for (const scene of Object.keys(history)) {
      const styles = history[Number(scene)] ?? {};
      for (const style of Object.keys(styles)) {
        const seeds = styles[Number(style)] ?? {};
        for (const seed of Object.keys(seeds)) {
          const entry = seeds[seed]!;
          worlds.push({
            id: id++,
            key: (SCENE_LABELS[Number(scene)] ?? "") + " - " + (ROAD_STYLE_LABELS[Number(style)] ?? "") + " - " + seed,
            dist: formatDistance(entry.startNode * 10),
            hash: worldCode(Number(scene), Number(style), seed, entry.startNode),
          });
        }
      }
    }
    this.worlds = worlds;
    this.renderWorlds();
  };

  private readonly onTouchscreen = (value: boolean): void => {
    this.touch = value;
    this.renderWorlds();
  };

  /** `J`: a press anywhere else closes the list. */
  private readonly onWindowMouseUp = (): void => {
    if (this.hovering) return;
    if (!this.listOpen) return;
    this.listOpen = false;
    this.render();
  };

  /** `A()`: the field is committed when it loses focus. */
  private readonly commitName = (): void => {
    if (this.refreshInvalid()) profileSettings.set("name", this.committed, false, true);
    else profileSettings.set("name", this.typed);
    this.refreshNames();
    this.keys.unlockKeys("profile");
    this.render();
  };

  /** `X($)`: switch to a stored profile, or to a new one when no name is given. */
  private selectProfile(name: string | undefined): void {
    this.listOpen = false;
    let target = name;
    const isNew = target === undefined;
    if (target != profileSettings.get("name")) {
      profileManager.storeCurrentProfile();
      if (isNew) {
        let index = this.names.length + 1;
        do {
          target = "Profile " + index;
          index++;
        } while (this.names.indexOf(target) >= 0);
      }
      profileManager.loadStoredProfile(target as string);
      this.refreshNames();
    }
    this.render();
  }

  /** `Z()`: the save file is offered as `<typed name>.roads`. */
  private readonly exportProfile = (): void => {
    this.downloadAnchor.setAttribute(
      "href",
      "data:text/json;charset=utf-8," + encodeURIComponent(profileManager.getSaveFile(this.vehicleIndex())),
    );
    this.downloadAnchor.setAttribute("download", this.typed + ".roads");
    this.downloadAnchor.click();
  };

  /** `j($)`. */
  private readonly onFileChange = (event: Event): void => {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (loaded) => {
      try {
        this.importFile(JSON.parse(String(loaded.target?.result)) as LoadedFile);
      } catch (error) {
        console.error("Failed to load profile");
        console.error(error);
        this.loadError = true;
        this.render();
      }
    };
    reader.readAsText(file);
  };

  /** `V($)`: a file whose name is taken asks before it replaces that profile. */
  private importFile(file: LoadedFile): void {
    if (!file.profile || !file.profile.name || !file.settings || !file.version) {
      throw new Error("Invalid file structure");
    }
    const name = file.profile.name;
    if (this.names.indexOf(name) >= 0) {
      this.overwriteName = name;
      this.overwritePrompt = true;
      this.loadedFile = file;
      this.render();
    } else {
      storedProfiles[name] = file as unknown as StoredProfile;
      this.selectProfile(name);
    }
  }

  /** `se()`: OVERWRITE. */
  private readonly overwrite = (): void => {
    if (!this.overwritePrompt || !this.loadedFile) return;
    const name = this.loadedFile.profile.name;
    storedProfiles[name] = this.loadedFile as unknown as StoredProfile;
    if (name !== profileSettings.get("name")) profileManager.storeCurrentProfile();
    profileManager.loadStoredProfile(name);
    this.refreshNames();
    this.dismiss();
    this.render();
  };

  /** `oe()`: OVERWRITE's CANCEL and the error's DISMISS. */
  private readonly dismiss = (): void => {
    this.overwritePrompt = false;
    this.overwriteName = null;
    this.loadedFile = null;
    this.loadError = false;
    this.render();
  };

  /** `M($, ge, Ce)`: a world row copies its share code. */
  private copyWorld(id: number, hash: string): void {
    this.lastCopied = id;
    void navigator.clipboard.writeText(hash);
    this.renderWorlds();
  }

  private render(): void {
    if (this.input.value !== this.typed) this.input.value = this.typed;
    this.input.classList.toggle("profile-name-invalid", this.invalid);
    this.selectButton.classList.toggle("profile-select-active", this.listOpen);
    this.renderList();
    this.renderMessage();
    this.renderOverview();
    this.renderWorlds();
  }

  /** `Ka`: the profile names, then "+ New profile". */
  private renderList(): void {
    this.list?.remove();
    this.list = null;
    if (!this.listOpen) return;
    const list = el("div", "profile-select-list");
    for (const name of this.names) {
      const item = el("div", "profile-select-list-item", name);
      item.addEventListener("click", (event) => {
        // `W($, ge)`: the press must not reach the button that toggles the list.
        event.stopPropagation();
        event.preventDefault();
        this.selectProfile(name);
      });
      list.appendChild(item);
    }
    const create = el("div", "profile-select-list-item", "+ New profile");
    create.style.fontStyle = "italic";
    create.style.color = "var(--sr-primary-75)";
    create.addEventListener("click", (event) => {
      event.stopPropagation();
      event.preventDefault();
      this.selectProfile(undefined);
    });
    list.appendChild(create);
    this.selectButton.appendChild(list);
    this.list = list;
  }

  /** `mu` (overwrite?) or `vu` (load error), between the selection and the overview. */
  private renderMessage(): void {
    this.message?.remove();
    this.message = null;
    let message: HTMLDivElement | null = null;
    if (this.overwritePrompt) {
      message = el("div", "profile-msg");
      const text_ = el("div", "profile-msg-msg");
      const name = el("span", undefined, this.overwriteName ?? "");
      name.style.fontWeight = "1000";
      text_.append(text("Overwrite existing profile "), name, text("?"));
      const confirm = el("div", "profile-msg-action", "OVERWRITE");
      confirm.addEventListener("click", this.overwrite);
      const cancel = el("div", "profile-msg-action", "CANCEL");
      cancel.addEventListener("click", this.dismiss);
      message.append(text_, confirm, cancel);
    } else if (this.loadError) {
      message = el("div", "profile-msg");
      const dismiss = el("div", "profile-msg-action", "DISMISS");
      dismiss.addEventListener("click", this.dismiss);
      message.append(el("div", "profile-msg-msg", "Error: Please load a valid .roads file"), dismiss);
    }
    if (message) {
      this.root.insertBefore(message, this.overviewHeader);
      this.message = message;
    }
  }

  /** `Qa`: one row per overview entry. */
  private renderOverview(): void {
    for (const { key, node } of this.overviewValues) {
      const meta = OVERVIEW_META[key]!;
      const next = meta.convert(this.profileCopy[key as keyof ProfileSettings] as number) + "";
      if (node.data !== next) node.data = next;
    }
  }

  /** `Za`: the "Worlds" header and either the rows or the empty note. */
  private renderWorlds(): void {
    for (const node of this.worldNodes) node.remove();
    this.worldNodes = [];
    if (this.touch) return;
    const header = el("div", "setting-section-header", "Worlds");
    this.root.appendChild(header);
    this.worldNodes.push(header);
    if (!this.worlds.length) {
      const empty = el("div", "setting-row", "No worlds yet driven");
      empty.style.textAlign = "center";
      empty.style.fontStyle = "italic";
      this.root.appendChild(empty);
      this.worldNodes.push(empty);
      return;
    }
    const list = el("div", "worlds");
    for (const world of this.worlds) {
      const row = el("div", "setting-row copiable");
      if (world.id == this.lastCopied) row.classList.add("copied");
      const value = el("div", "setting-value", world.hash);
      value.style.fontFamily = "Sono";
      row.append(el("div", "setting-label", world.key + " (" + world.dist + ")"), value);
      row.addEventListener("click", () => this.copyWorld(world.id, world.hash));
      list.appendChild(row);
    }
    this.root.appendChild(list);
    this.worldNodes.push(list);
  }

  destroy(): void {
    profileSettings.removeListener("name", this.onName);
    worldHistory.removeListener("any", this.onWorldHistory);
    window.removeEventListener("mouseup", this.onWindowMouseUp);
    touchscreen.removeListener(this.onTouchscreen);
    this.keys.unlockKeys("profile");
    this.root.remove();
  }
}
