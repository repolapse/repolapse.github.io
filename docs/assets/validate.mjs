// Parsing and validation of GitHub repository names.
//
// This file is loaded both by the Node server (the trust boundary, where the
// result becomes a `git clone` address) and by the browser (for quick feedback
// while typing). It must not import anything.

export const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
export const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;

/**
 * Turn what a visitor typed into { owner, repo }, or { error }.
 *
 * Accepted: `owner/repo`, `github.com/owner/repo`, `https://github.com/owner/repo`,
 * with an optional `.git` suffix and optional trailing path, query or fragment
 * (as copied from a browser address bar). Everything else is refused.
 */
export function parseRepo(input) {
  if (typeof input !== 'string') return { error: 'Enter a repository as owner/repo.' };
  let text = input.trim();
  if (!text) return { error: 'Enter a repository as owner/repo.' };
  if (text.length > 300) return { error: 'That is too long to be a repository name.' };
  // No control characters, whitespace or characters with a meaning to a shell or a URL parser.
  if (/[\u0000-\u0020\u007f\\'"`$;&|<>(){}*?!^~\[\]#%@]/.test(text.replace(/[?#].*$/, ''))) {
    return { error: 'That does not look like a GitHub repository (owner/repo).' };
  }

  // Drop an optional query or fragment, as pasted from a browser.
  text = text.replace(/[?#].*$/, '');

  const url = /^(?:https:\/\/)?(?:www\.)?github\.com\/(.*)$/i.exec(text);
  if (url) {
    text = url[1];
  } else if (/^[a-z][a-z0-9+.-]*:/i.test(text) || text.startsWith('//')) {
    return { error: 'Only github.com repositories can be replayed.' };
  } else if (/^[^/]*\.[a-z]{2,}\//i.test(text) && !/^[^/]*\.git(\/|$)/i.test(text)) {
    // Looks like another host, such as gitlab.com/a/b.
    return { error: 'Only github.com repositories can be replayed.' };
  }

  const parts = text.split('/').filter((p, i, all) => !(p === '' && i === all.length - 1));
  if (parts.length < 2) return { error: 'Enter a repository as owner/repo.' };
  // owner/repo, or a longer GitHub path such as owner/repo/tree/main.
  if (parts.length > 2 && !['tree', 'blob', 'commits', 'commit', 'issues', 'pulls', 'pull', 'releases', 'actions', 'wiki'].includes(parts[2])) {
    return { error: 'Enter a repository as owner/repo.' };
  }
  const owner = parts[0];
  let repo = parts[1];
  if (/\.git$/i.test(repo)) repo = repo.slice(0, -4);

  if (!OWNER_RE.test(owner)) return { error: `"${shorten(owner)}" is not a valid GitHub user or organization name.` };
  if (!REPO_RE.test(repo) || repo === '.' || repo === '..' || repo.startsWith('-')) {
    return { error: `"${shorten(repo)}" is not a valid GitHub repository name.` };
  }
  return { owner, repo, fullName: `${owner}/${repo}`, key: `${owner}/${repo}`.toLowerCase() };
}

function shorten(s) {
  return s.length > 40 ? s.slice(0, 37) + '…' : s;
}

/** The address git clones from. Only call with a validated owner and repo. */
export function cloneUrl(owner, repo) {
  return `https://github.com/${owner}/${repo}.git`;
}
