type DiscoverScrollHandler = () => void;

let discoverScrollHandler: DiscoverScrollHandler | null = null;

export function registerDiscoverScrollHandler(handler: DiscoverScrollHandler) {
  discoverScrollHandler = handler;

  return () => {
    if (discoverScrollHandler === handler) discoverScrollHandler = null;
  };
}

export function requestDiscoverScrollToTop() {
  discoverScrollHandler?.();
}

export function handleDiscoverTabPress(pathname: string, event: { preventDefault: () => void }) {
  if (pathname !== '/explore') return;

  event.preventDefault();
  requestDiscoverScrollToTop();
}
