/**
 * The privacy page (`/privacy`), linked from the splash screen's small print.
 *
 * The original renders it as a SvelteKit route (`nodes/10.e0dc3db3.js`); its
 * content is static, so the reconstruction writes the markup into
 * `privacy/index.html` and this module only loads the styles: the page-level
 * rules shared with the game, then the page's own.
 */
import "./styles.css";
import "./ui/privacy.css";
