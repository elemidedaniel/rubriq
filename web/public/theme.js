// Applies a saved colour theme before the first paint. A file, not inline, so the
// Content-Security-Policy can forbid inline scripts.
try {
  var theme = localStorage.getItem("rubriq-theme");
  if (theme === "light" || theme === "dark") document.documentElement.setAttribute("data-theme", theme);
} catch {
  /* storage can be blocked; the system theme applies */
}
