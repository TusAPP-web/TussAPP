// GimAPP · registro y comprobación de actualizaciones PWA.
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  const registerGimappServiceWorker = async () => {
    try {
      const workerUrl = new URL('./sw.js', import.meta.url);
      const scope = new URL('./', import.meta.url).pathname;

      const registration = await navigator.serviceWorker.register(workerUrl.href, {
        scope,
        updateViaCache: 'none'
      });

      // Comprueba el archivo del service worker al abrir GimAPP.
      await registration.update().catch(() => {});

      // También comprueba si se publicó una versión nueva cuando se vuelve a la app.
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          registration.update().catch(() => {});
        }
      });
    } catch (error) {
      // La app sigue funcionando como web aunque el registro PWA falle.
      console.warn('[GimAPP] No se pudo registrar el service worker:', error);
    }
  };

  if (document.readyState === 'complete') {
    registerGimappServiceWorker();
  } else {
    window.addEventListener('load', registerGimappServiceWorker, { once: true });
  }
}
