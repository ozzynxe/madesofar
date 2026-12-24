// Only the exact first-party homepage may use our trusted preview document.
// Never navigate a privileged frame to a URL supplied by a publisher.
export const homePreview = "/?preview=home";

export function isHome(url, origin) {
  return url === origin || url === origin + "/";
}

export function fillMetadata(fields, result) {
  for (const key of ["title", "description"]) {
    if (!fields[key].value.trim() && result[key])
      fields[key].value = result[key];
  }
}
