export function siteHref(path) {
  const isArchivePage = Boolean(document.querySelector("[data-archive]"));
  const root = new URL(isArchivePage ? "../" : "./", document.baseURI);
  return new URL(path, root).href;
}
