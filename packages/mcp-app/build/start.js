// Before the page paints: the visitor's theme, and `linked` on <html> for a link that carries a
// source. A file, not inline, so a host's `script-src 'self'` takes the page as it is.
try { document.querySelector('meta[name="color-scheme"]').content = localStorage.getItem('color-scheme') ?? 'light dark' } catch {}
if (new URLSearchParams(location.hash.slice(1)).has('source')) document.documentElement.classList.add('linked')
