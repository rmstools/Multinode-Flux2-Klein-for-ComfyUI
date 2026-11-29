import { api } from "../../scripts/api.js";

// The only ComfyUI auto-discovered entry. Await registration before the host
// creates node types. Static files must avoid the newer /api route prefix.
// Older ComfyUI frontends used apiURL for both files and API requests.
const assetURL = path => api.fileURL?.(path) ?? api.apiURL(path);
await Promise.all([
  import(assetURL("/multinode/assets/multinode.js")),
  import(assetURL("/multinode/assets/multinode_inpaint.js")),
]);
