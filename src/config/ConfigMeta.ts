/**
 * The control types a settings row can be.
 *
 * Evidence: `fe` (`conifers.26f84295.js:24681-24688`), which the settings menu
 * and the config panel switch on to pick a row's control.
 */
export enum ConfigType {
  Boolean = 0,
  Enum = 1,
  Integer = 2,
  Float = 3,
  Range = 4,
  Selection = 5,
}

/** One choice of an enum row: an icon, a label, or both. */
export interface EnumOption {
  /** The option's own name, shown in the settings menu's row. */
  readable?: string;
  /** The short label drawn under the icon in the config panel. */
  label?: string;
  /** Site-root path of the option's icon. */
  icon?: string;
  /** The value stored when the option is chosen (enum rows store the index). */
  key?: string;
}

/** The metadata every settings row carries. */
export interface ConfigMetaEntry {
  /** The row's name in the settings menu. */
  readable: string;
  /** The row's heading in the config panel. */
  label?: string;
  type: ConfigType;
  default: number | boolean;
  /** Shown under the row's name in the settings menu. */
  desc?: string;
  options?: readonly EnumOption[];
  min?: number;
  max?: number;
  precision?: number;
  /** The row is greyed out while the e-bike (vehicle type 2) is selected. */
  disabledForBike?: boolean;
}
