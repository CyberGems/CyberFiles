import { useEffect, useState } from 'react';

/** Keeps a modal mounted after its first open so closing it can animate out. */
export function useKeepModalMountedAfterFirstOpen(isOpen: boolean) {
  const [hasOpened, setHasOpened] = useState(isOpen);
  useEffect(() => {
    if (isOpen) setHasOpened(true);
  }, [isOpen]);
  return hasOpened;
}
