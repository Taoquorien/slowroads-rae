import "./styles.css";
import { Page } from "./app/Page";

const container = document.getElementById("main");
if (!container) throw new Error("#main container missing");
// Recovered `i.focus()` (`nodes/3.da2ad8c8.js:20283`): `#main` takes keyboard
// focus as soon as the page mounts, so its key listeners see every key.
container.focus();

new Page(container).start();
