(function () {
    // Runs inline in <head> of every page, before first paint (no flash): saved theme,
    // and classes that hide banners the visitor dismissed. The build copies this file
    // into each page; edit it here, then run `npm run build`.
    var d = document.documentElement;
    try {
        var t = localStorage.getItem('theme');
        if (t === 'dark' || t === 'light') d.setAttribute('data-bs-theme', t);
        if (localStorage.getItem('wfBannerDismissed') === '1') d.classList.add('wf-banner-off');
        if (localStorage.getItem('leben_install_banner_dismissed') === '1' || navigator.standalone === true ||
            (window.matchMedia && matchMedia('(display-mode: standalone)').matches)) d.classList.add('install-banner-off');
    } catch (e) {}
})();
