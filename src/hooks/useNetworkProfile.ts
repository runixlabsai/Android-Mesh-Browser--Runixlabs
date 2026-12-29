import { useEffect, useState, useCallback } from 'react';
import { useOnlineStatus } from './useOnlineStatus';

export type BrowserPowerMode = 'normal' | 'balanced' | 'eco' | 'critical';

export interface ClientNetworkProfile {
  online: boolean;
  connectionType: string;
  effectiveType: string;
  downlinkMbps: number | null;
  rttMs: number | null;
  saveData: boolean;
  batteryPercent: number | null;
  charging: boolean | null;
  powerMode: BrowserPowerMode;
}

interface NetworkInformationLike extends EventTarget {
  type?: string;
  effectiveType?: string;
  downlink?: number;
  rtt?: number;
  saveData?: boolean;
}

interface BatteryManagerLike extends EventTarget {
  level: number;
  charging: boolean;
}

function derivePowerMode(input: {
  online: boolean;
  batteryPercent: number | null;
  charging: boolean | null;
  saveData: boolean;
}): BrowserPowerMode {
  if (!input.online) return 'eco';
  if (input.batteryPercent !== null && !input.charging) {
    if (input.batteryPercent <= 10) return 'critical';
    if (input.batteryPercent <= 20) return 'eco';
  }
  if (input.saveData) return 'balanced';
  return 'normal';
}

export function useNetworkProfile() {
  const isOnline = useOnlineStatus();
  const [profile, setProfile] = useState<ClientNetworkProfile>({
    online: isOnline,
    connectionType: 'unknown',
    effectiveType: '4g',
    downlinkMbps: null,
    rttMs: null,
    saveData: false,
    batteryPercent: null,
    charging: null,
    powerMode: isOnline ? 'normal' : 'eco',
  });

  const readSnapshot = useCallback(
    (battery?: { percent: number | null; charging: boolean | null }) => {
      const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { connection?: NetworkInformationLike }) : null;
      const conn = nav?.connection;
      const connectionType = conn?.type || (isOnline ? 'unknown' : 'none');
      const effectiveType = conn?.effectiveType || 'unknown';
      const downlinkMbps = typeof conn?.downlink === 'number' ? conn.downlink : null;
      const rttMs = typeof conn?.rtt === 'number' ? conn.rtt : null;
      const saveData = Boolean(conn?.saveData);

      setProfile((prev) => {
        const batteryPercent = battery ? battery.percent : prev.batteryPercent;
        const charging = battery ? battery.charging : prev.charging;
        const next: ClientNetworkProfile = {
          online: isOnline,
          connectionType,
          effectiveType,
          downlinkMbps,
          rttMs,
          saveData,
          batteryPercent,
          charging,
          powerMode: derivePowerMode({ online: isOnline, batteryPercent, charging, saveData }),
        };
        return next;
      });
    },
    [isOnline]
  );

  useEffect(() => {
    readSnapshot();
    const nav = navigator as Navigator & {
      connection?: NetworkInformationLike;
      getBattery?: () => Promise<BatteryManagerLike>;
    };
    const conn = nav.connection;
    const onConnChange = () => readSnapshot();
    conn?.addEventListener?.('change', onConnChange);

    let batteryObj: BatteryManagerLike | null = null;
    const onBatteryChange = () => {
      if (!batteryObj) return;
      readSnapshot({
        percent: Math.round(batteryObj.level * 100),
        charging: batteryObj.charging,
      });
    };

    if (typeof nav.getBattery === 'function') {
      nav
        .getBattery()
        .then((b) => {
          batteryObj = b;
          onBatteryChange();
          b.addEventListener('levelchange', onBatteryChange);
          b.addEventListener('chargingchange', onBatteryChange);
        })
        .catch(() => {});
    }

    return () => {
      conn?.removeEventListener?.('change', onConnChange);
      if (batteryObj) {
        batteryObj.removeEventListener('levelchange', onBatteryChange);
        batteryObj.removeEventListener('chargingchange', onBatteryChange);
      }
    };
  }, [readSnapshot]);

  // Report live connection profile to the local server resilience engine (debounced implicitly by state change)
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/network/state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        online: profile.online,
        connectionType: profile.connectionType,
        effectiveType: profile.effectiveType,
        downlinkMbps: profile.downlinkMbps,
        rttMs: profile.rttMs,
        saveData: profile.saveData,
        batteryPercent: profile.batteryPercent,
        charging: profile.charging,
        source: 'browser',
      }),
    }).catch(() => {});
    return () => controller.abort();
  }, [
    profile.online,
    profile.connectionType,
    profile.effectiveType,
    profile.downlinkMbps,
    profile.rttMs,
    profile.saveData,
    profile.batteryPercent,
    profile.charging,
  ]);

  return profile;
}
