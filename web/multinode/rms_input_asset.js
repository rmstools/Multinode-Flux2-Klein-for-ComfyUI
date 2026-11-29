/**
 * URLs for the private files Room 3D keeps under ComfyUI/input.
 *
 * ComfyUI's /view endpoint reduces `filename` with os.path.basename() and only
 * descends into the directory named by the separate `subfolder` parameter, so a
 * stored path such as "RMS/multinode/room_3d/plan.png" must be split before it
 * can be requested — passing it whole silently resolves to the input root.
 *
 * This mirrors internal_nodes/_scene.resolve_input_asset on the Python side:
 * a stored value without any directory comes from a scene saved before Room 3D
 * moved into its own folder, and the one-time startup migration placed that
 * file in the storage directory.
 */

export const RP3D_STORAGE_SUBDIR = "RMS/multinode/room_3d";

/**
 * @param {string} storedPath value recorded in a scene (plan_path / render_path)
 * @param {{cacheKey?: string|number, subfolder?: string}} [options] cache-buster and legacy bare-name directory
 * @returns {string} a /view query path, or "" when the value is unusable
 */
export function inputAssetViewUrl(storedPath, options = {}) {
  const clean = String(storedPath || "").trim().replace(/\\/g, "/").replace(/^\/+/, "");
  // ".." is rejected by /view itself; bail out early so a bad scene value
  // produces an empty preview rather than a failed request.
  if (!clean || clean.split("/").includes("..")) return "";
  const cut = clean.lastIndexOf("/");
  const filename = cut >= 0 ? clean.slice(cut + 1) : clean;
  const subfolder = cut >= 0 ? clean.slice(0, cut) : (options.subfolder ?? RP3D_STORAGE_SUBDIR);
  if (!filename) return "";
  const query = new URLSearchParams({ filename, subfolder, type: "input" });
  query.set("t", String(options.cacheKey ?? Date.now()));
  return `/view?${query.toString()}`;
}
