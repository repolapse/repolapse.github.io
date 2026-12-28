// Small HTML helpers. Every value that comes from data goes through `esc`.

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ENTITIES[c]);
}

/** Make a value safe to put inside a <script type="application/json"> block. */
export function jsonForScript(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
}

/** Join a base address and a root-relative path: ('https://x.io/', '/a') -> 'https://x.io/a'. */
export function absolute(base, path) {
  return String(base).replace(/\/+$/, '') + (path.startsWith('/') ? path : '/' + path);
}

/**
 * The <head> tags that make a page shareable: description, canonical address,
 * Open Graph and Twitter card. `path` is root-relative; `base` is the public site address.
 */
export function socialTags({ title, description, path, image, base, type = 'website', siteName = 'repolapse' }) {
  const url = absolute(base, path);
  const tags = [
    `<meta name="description" content="${esc(description)}">`,
    `<link rel="canonical" href="${esc(url)}">`,
    `<meta property="og:site_name" content="${esc(siteName)}">`,
    `<meta property="og:type" content="${esc(type)}">`,
    `<meta property="og:title" content="${esc(title)}">`,
    `<meta property="og:description" content="${esc(description)}">`,
    `<meta property="og:url" content="${esc(url)}">`,
  ];
  if (image) {
    tags.push(`<meta property="og:image" content="${esc(absolute(base, image))}">`);
    tags.push('<meta property="og:image:width" content="800">', '<meta property="og:image:height" content="420">');
  }
  tags.push(`<meta name="twitter:card" content="${image ? 'summary_large_image' : 'summary'}">`);
  tags.push(`<meta name="twitter:title" content="${esc(title)}">`);
  tags.push(`<meta name="twitter:description" content="${esc(description)}">`);
  if (image) tags.push(`<meta name="twitter:image" content="${esc(absolute(base, image))}">`);
  return tags.join('\n');
}
