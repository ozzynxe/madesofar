import { capture } from "./capture.mjs";
import { listen } from "./bridge.mjs";
listen("/bridge/render.sock", (url) => capture(url));
