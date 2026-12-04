export const pageSizes = Object.freeze([20, 50, 100, 500, 1000, 2000]);

export function rememberedPageSize(user, section) {
  try {
    const size = Number(localStorage.getItem(`mpadmin-preview:page-size:${user}:${section}`));
    if (pageSizes.includes(size)) return size;
  } catch {}
  return 20;
}

export function rememberPageSize(user, section, size) {
  if (!pageSizes.includes(size)) return false;
  try { localStorage.setItem(`mpadmin-preview:page-size:${user}:${section}`, String(size)); } catch {}
  return true;
}

export function paginate(rows, requestedPage, size) {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const page = Math.max(1, Math.min(requestedPage, pages));
  return { rows: rows.slice((page - 1) * size, page * size), page, pages, size, total: rows.length };
}

export function pageOptions(size) {
  return pageSizes.map(value => `<option value="${value}"${value===size?' selected':''}>${value}</option>`).join('');
}
