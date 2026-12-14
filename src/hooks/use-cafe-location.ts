import * as Location from 'expo-location';
import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { PropsWithChildren } from 'react';

export type CafeLocation = {
  latitude: number;
  longitude: number;
};

export type CafeLocationState = 'loading' | 'denied' | 'unavailable' | 'error' | null;

type CafeLocationContextValue = {
  location: CafeLocation | null;
  state: CafeLocationState;
  requestLocation: () => Promise<CafeLocation | null>;
};

const CafeLocationContext = createContext<CafeLocationContextValue | null>(null);

export function CafeLocationProvider({ children }: PropsWithChildren) {
  const [location, setLocation] = useState<CafeLocation | null>(null);
  const [state, setState] = useState<CafeLocationState>(null);

  const requestLocation = useCallback(async () => {
    setState('loading');
    setLocation(null);

    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== 'granted') {
        setState('denied');
        return null;
      }

      if (!(await Location.hasServicesEnabledAsync())) {
        setState('unavailable');
        return null;
      }

      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const nextLocation = {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
      };
      setLocation(nextLocation);
      setState(null);
      return nextLocation;
    } catch {
      setState('error');
      return null;
    }
  }, []);

  useEffect(() => {
    void requestLocation();
  }, [requestLocation]);

  const value = useMemo(() => ({ location, state, requestLocation }), [location, requestLocation, state]);

  return createElement(CafeLocationContext.Provider, { value }, children);
}

export function useCafeLocation() {
  const context = useContext(CafeLocationContext);
  if (!context) throw new Error('useCafeLocation must be used inside CafeLocationProvider');
  return context;
}
