// Keep existing bookmarks on the original camera experience. Resolve the
// destination relative to the app so it also works at a different mount point.
const query = new URLSearchParams(location.search);
if (query.has('scenario') || query.has('style')) {
  location.replace('classic.html' + location.search + location.hash);
} else {
  const get = id => document.getElementById(id);
  // Baylight only needs a 2D canvas. It can launch while the city is loading.
  const baylight = get('baylight');
  baylight.onclick = () => {
    // WebKit cancels the module graph or map fetch when the player leaves
    // immediately. The departing page should never flash a city load error.
    baylight.dataset.leaving = 'true';
    location.assign('baylight.html');
  };
  addEventListener('pageshow', event => {
    if (!event.persisted || !baylight.dataset.leaving) return;
    delete baylight.dataset.leaving;
    if (get('launch').disabled) location.reload();
  });
  const alternate = baylight.cloneNode(true);
  alternate.id = 'play-baylight';
  alternate.onclick = baylight.onclick;
  const options = get('options');
  get('openOptions').onclick = () => options.showModal();
  get('closeOptions').onclick = () => options.close();
  for (const dialog of [options, get('modePicker'), get('flightPanel')]) dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right ||
        event.clientY < box.top || event.clientY > box.bottom) dialog.close();
  });
  import('../skyport/fly.js').then(({requestDeparture}) => {
    alternate.onclick = () => {
      get('modePicker').close();
      requestDeparture(baylight.onclick);
    };
    get('modeChoices').append(alternate);
  }).catch(error => {
    if (baylight.dataset.leaving) return;
    document.body.classList.remove('loading');
    console.error(error);
    get('fault').hidden = false;
    get('fault').textContent = 'Skyport couldn’t start. Refresh the page or open Classic AR.';
    get('launchAR').hidden = get('launch').hidden = true;
  });
  if ('serviceWorker' in navigator && window.isSecureContext) {
    // Keep the offline copy out of the critical download and first paint.
    document.addEventListener('skyport-ready', () => requestAnimationFrame(() => {
      navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(console.warn);
    }), { once: true });
  }
}
