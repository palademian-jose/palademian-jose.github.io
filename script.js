(function () {
  var root = document.documentElement;

  // Theme: follows the system until the visitor chooses.
  var button = document.getElementById('theme');
  function current() {
    if (root.dataset.theme) return root.dataset.theme;
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  function label() {
    button.textContent = current() === 'dark' ? 'Light theme' : 'Dark theme';
  }
  button.addEventListener('click', function () {
    var next = current() === 'dark' ? 'light' : 'dark';
    root.dataset.theme = next;
    try { localStorage.setItem('theme', next); } catch (e) {}
    label();
  });
  label();

  document.getElementById('year').textContent = new Date().getFullYear();
})();
