import { validAsset, validProject } from "./studio-contract.js";

export const imageLimit = 32 * 1024 * 1024;
export function validImage(ref) {
  return (
    !!ref &&
    validAsset(ref.hash) &&
    ["image/jpeg", "image/png"].includes(ref.type) &&
    Number.isSafeInteger(ref.bytes) &&
    ref.bytes > 0 &&
    ref.bytes <= imageLimit &&
    Object.keys(ref).length === 3
  );
}

export function validObjectProject(row) {
  return validProject(
    row,
    (preview) => validImage(preview) && preview.type === "image/jpeg",
    (layer) =>
      !layer ||
      (!layer.asset &&
        !layer.src &&
        (layer.image
          ? layer.sample == null && validImage(layer.image)
          : [0, 1, 2, 3].includes(layer.sample))),
  );
}

export function references(data) {
  return [
    data.preview,
    ...data.doc.layers.map((layer) => layer?.image).filter(Boolean),
  ];
}
