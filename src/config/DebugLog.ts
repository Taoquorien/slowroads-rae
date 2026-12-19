/**
 * The debug log the settings menu's "COPY DEBUG LOG" button copies.
 *
 * Evidence: class `Ag` and its instance `Gt` (`conifers.26f84295.js:24840-
 * 24869`). Every `console.error` and `console.warn` of the page is added to
 * the log as it is printed; `add` prefixes each line with the seconds since
 * the log was created and prints it unless told not to.
 */
class DebugLog {
  private readonly messages: string[] = [];
  private readonly initTime = Date.now();

  constructor() {
    const error = console.error;
    console.error = (...args: unknown[]): void => {
      error(...args);
      this.add("ERROR: " + String(args[0]), false);
    };
    const warn = console.warn;
    console.warn = (...args: unknown[]): void => {
      warn(...args);
      this.add("WARNING: " + String(args[0]), false);
    };
  }

  getTime(): string {
    return ((Date.now() - this.initTime) / 1e3).toFixed(3);
  }

  add(message: string, print = true): void {
    const line = this.getTime() + ": " + message;
    if (print) console.log(line);
    this.messages.push(line);
  }

  get(): string {
    return this.messages.join("\n");
  }
}

export const debugLog = new DebugLog();
