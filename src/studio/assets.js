import { assetPartSize, maxAssetParts } from "../../shared/studio-contract.js";

async function fingerprint(source) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(source),
  );
  return Array.from(new Uint8Array(digest), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
}

// Keep the portable JSON intact locally. Only the wire copy uses asset references.
export async function uploadImages(doc, request) {
  const layers = [];
  for (const layer of doc.layers) {
    if (!layer?.src) {
      layers.push(layer);
      continue;
    }
    const { src, ...position } = layer;
    const count = Math.ceil(src.length / assetPartSize);
    if (count > maxAssetParts)
      throw Error("이미지가 너무 커서 기기에만 저장됐어요.");
    const asset = await fingerprint(src);
    const present = await request("asset=" + asset);
    for (let part = 0; part < count; part++) {
      if (present.includes(part)) continue;
      const chunk = src.slice(part * assetPartSize, (part + 1) * assetPartSize);
      await request(
        "asset=" + asset + "&part=" + part,
        JSON.stringify({ chunk }),
      );
    }
    layers.push({ ...position, asset, count });
  }
  return { ...doc, layers };
}
export async function downloadImages(doc, request) {
  const layers = [];
  for (const layer of doc.layers) {
    if (!layer?.asset) {
      layers.push(layer);
      continue;
    }
    const { asset, count, ...position } = layer;
    let src = "";
    for (let part = 0; part < count; part++) {
      const result = await request("asset=" + asset + "&part=" + part);
      src += result.chunk;
    }
    if (
      (await fingerprint(src)) !== asset ||
      !/^data:image\/(jpeg|png);base64,/.test(src)
    )
      throw Error("이미지 복원 실패");
    layers.push({ ...position, src });
  }
  return { ...doc, layers };
}
