export function pdf(c) {
  let bytes = Uint8Array.from(
      atob(c.toDataURL("image/jpeg", 0.96).split(",")[1]),
      (ch) => ch.charCodeAt(0),
    ),
    parts = ["%PDF-1.4\n"],
    offset = [0];
  const length = () => parts.reduce((s, a) => s + a.length, 0);
  function obj(...data) {
    offset.push(length());
    parts.push(offset.length - 1 + " 0 obj\n", ...data, "\nendobj\n");
  }
  obj("<< /Type /Catalog /Pages 2 0 R >>");
  obj("<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  obj(
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 800 480] /Resources << /XObject << /I 4 0 R >> >> /Contents 5 0 R >>",
  );
  obj(
    "<< /Type /XObject /Subtype /Image /Width 3200 /Height 1920 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " +
      bytes.length +
      " >>\nstream\n",
    bytes,
    "\nendstream",
  );
  let stream = "q 800 0 0 480 0 0 cm /I Do Q";
  obj("<< /Length " + stream.length + " >>\nstream\n" + stream + "\nendstream");
  let start = length();
  parts.push(
    "xref\n0 6\n0000000000 65535 f \n",
    ...offset.slice(1).map((x) => String(x).padStart(10, "0") + " 00000 n \n"),
    "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n" + start + "\n%%EOF",
  );
  return new Blob(parts, { type: "application/pdf" });
}
