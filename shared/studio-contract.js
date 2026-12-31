export const assetPartSize = 900_000;
export const maxAssetParts = 32;
export const validAsset = (id) =>
  typeof id === "string" && /^[a-f0-9]{64}$/.test(id);
export const studioLimit = 3_000_000;
export const validStudioId = (id) =>
  typeof id === "string" && /^[a-f0-9-]{36}$/.test(id);
export function validStudio(row) {
  return validProject(
    row,
    (preview) =>
      typeof preview === "string" &&
      preview.startsWith("data:image/jpeg;base64,"),
    (l) =>
      !l ||
      (!l.src &&
        (l.asset
          ? validAsset(l.asset) &&
            Number.isInteger(l.count) &&
            l.count > 0 &&
            l.count <= maxAssetParts
          : [0, 1, 2, 3].includes(l.sample))),
  );
}

export function validProject(row, validPreview, validLayer) {
  const d = row?.doc;
  return (
    validStudioId(row?.id) &&
    d?.id === row.id &&
    d.version === 3 &&
    typeof row.name === "string" &&
    row.name.length > 0 &&
    row.name.length <= 150 &&
    row.name === d.name &&
    Number.isSafeInteger(row.modified) &&
    validPreview(row.preview) &&
    Array.isArray(d.layers) &&
    d.layers.length > 0 &&
    d.layers.length <= 2 &&
    d.layers.every(validLayer) &&
    ["notes", "strokes", "shapes"].every((k) => Array.isArray(d[k])) &&
    (row.folder == null || typeof row.folder === "string") &&
    (row.task == null ||
      typeof row.task === "string" ||
      Number.isSafeInteger(row.task)) &&
    (row.deleted == null || typeof row.deleted === "boolean")
  );
}
