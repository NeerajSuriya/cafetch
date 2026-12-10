import * as Location from 'expo-location';
import { useCallback, useState } from 'react';

export type CafeLocation = {
  latitude: number;
  longitude: number;
};

export type CafeLocationState = 'denied' | 'unavailable' | 'error' | null;

export function useCafeLocation() {
  const [location, setLocation] = useState<CafeLocation | null>(null);
  const [state, setState] = useState<CafeLocationState>(null);

  const requestLocation = useCallback(async () => {
    setState(null);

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
      return nextLocation;
    } catch {
      setState('error');
      return null;
    }
  }, []);

  return { location, state, requestLocation };
}
